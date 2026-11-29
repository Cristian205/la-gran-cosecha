"""
Restaurantes, fase 3: el editor de menús del panel.

1. Que un menú solo cambia de estado por su tabla (borrador → publicado →
   pausado → finalizado), y que publicar exige platos y un día que no pasó.
2. Que duplicar copia platos, precios y cupos, pero no lo vendido ni lo
   agotado, y que es la única forma de volver a ofrecer uno finalizado.
3. Que el cupo no baja de lo vendido y un plato con ventas no se quita.
4. Que todo cambio deja rastro: quién, cuándo, qué había antes.
5. Que la cocina puede agotar un plato pero no cambiar precios, y que sin el
   módulo contratado el panel no entra (403).
"""
from datetime import time, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.billing.models import Plan
from apps.billing.models import Producto as ProductoComercial
from apps.business.models import TenantModulo
from apps.menus.models import EventoMenu, ItemMenu, Menu
from apps.tenancy.context import usar_tenant

pytestmark = pytest.mark.django_db

URL = "/api/menus/"
URL_ITEMS = "/api/menus/items/"
HOY = timezone.localdate()
MANANA = HOY + timedelta(days=1)


@pytest.fixture
def con_menus(negocio):
    plan = Plan.objects.get(suscripciones__tenant=negocio)
    plan.permisos = [*plan.permisos, "menus.view_menu", "menus.change_menu", "menus.agotar_item"]
    plan.save(update_fields=["permisos"])
    TenantModulo.objects.get_or_create(
        tenant=negocio,
        modulo=ProductoComercial.objects.get(slug="menus"),
        defaults={"activo": True},
    )
    return negocio


@pytest.fixture
def menu(con_menus):
    return Menu.objects.create(
        nombre="Almuerzo", fecha=MANANA, hora_inicio=time(12), hora_fin=time(15, 30)
    )


@pytest.fixture
def plato(menu, presentacion):
    return ItemMenu.objects.create(menu=menu, presentacion=presentacion, cupo=10)


def _cocinero(negocio):
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient

    from apps.tenancy.models import Membership

    usuario = get_user_model().objects.create_user(
        email_usuario="cocina@ejemplo.test",
        nombre_usuario="Cocina",
        password="clave-de-prueba-123",
        rol_usuario="COCINERO",
        is_staff=True,
    )
    Membership.objects.create(
        usuario=usuario,
        tenant=negocio,
        rol="COCINA",
        permisos=["preparacion.view_comanda", "preparacion.change_comanda", "menus.agotar_item"],
    )
    cliente = APIClient()
    cliente.force_authenticate(user=usuario)
    return cliente


# ==========================================================================
# 1. CREAR Y CAMBIAR DE ESTADO
# ==========================================================================
def test_crear_un_menu_del_dia(api_owner, con_menus):
    r = api_owner.post(
        URL,
        {"nombre": " Almuerzo   ejecutivo ", "tipo": "DIARIO", "fecha": str(MANANA), "hora_inicio": "12:00", "hora_fin": "15:30"},
        format="json",
    )
    assert r.status_code == 201, r.json()
    assert r.json()["nombre"] == "Almuerzo ejecutivo"
    assert r.json()["estado"] == "BORRADOR"
    assert EventoMenu.objects.filter(menu_id=r.json()["id"], tipo="CREADO").exists()


@pytest.mark.parametrize(
    "cuerpo,campo",
    [
        ({"tipo": "DIARIO", "hora_inicio": "12:00", "hora_fin": "15:00"}, "fecha"),
        ({"tipo": "DIARIO", "fecha": str(MANANA), "hora_inicio": "15:00", "hora_fin": "12:00"}, "hora_fin"),
        ({"tipo": "RECURRENTE", "dias_semana": [], "hora_inicio": "07:00", "hora_fin": "22:00"}, "dias_semana"),
    ],
)
def test_un_menu_imposible_se_rechaza(api_owner, con_menus, cuerpo, campo):
    r = api_owner.post(URL, {"nombre": "X", **cuerpo}, format="json")
    assert r.status_code == 400
    assert campo in r.json()


def test_pasar_a_recurrente_quita_la_fecha(api_owner, menu):
    r = api_owner.patch(f"{URL}{menu.pk}/", {"tipo": "RECURRENTE", "dias_semana": [0, 1, 2, 3, 4]}, format="json")
    assert r.status_code == 200, r.json()
    menu.refresh_from_db()
    assert menu.fecha is None
    assert menu.dias_semana == [0, 1, 2, 3, 4]


def test_no_se_publica_un_menu_sin_platos(api_owner, menu):
    r = api_owner.post(f"{URL}{menu.pk}/publicar/")
    assert r.status_code == 409
    assert r.json()["codigo"] == "MENU_SIN_PLATOS"


def test_no_se_publica_un_dia_que_ya_paso(api_owner, menu, presentacion):
    Menu.objects.filter(pk=menu.pk).update(fecha=HOY - timedelta(days=1))
    ItemMenu.objects.create(menu=menu, presentacion=presentacion)
    r = api_owner.post(f"{URL}{menu.pk}/publicar/")
    assert r.status_code == 409
    assert r.json()["codigo"] == "MENU_DE_UN_DIA_PASADO"


def test_el_ciclo_completo_deja_rastro(api_owner, plato):
    menu = plato.menu
    r = api_owner.post(f"{URL}{menu.pk}/publicar/")
    assert r.status_code == 200
    assert r.json()["estado"] == "PUBLICADO"
    assert r.json()["programado"] is True, "publicado para mañana = programado"
    assert r.json()["publicado_por_nombre"] == "Dueña de la cuenta"

    assert api_owner.post(f"{URL}{menu.pk}/pausar/").json()["estado"] == "PAUSADO"
    assert api_owner.post(f"{URL}{menu.pk}/reanudar/").json()["estado"] == "PUBLICADO"
    assert api_owner.post(f"{URL}{menu.pk}/finalizar/").json()["estado"] == "FINALIZADO"

    tipos = list(menu.eventos.order_by("fecha", "id").values_list("tipo", flat=True))
    assert tipos == ["PUBLICADO", "PAUSADO", "REANUDADO", "FINALIZADO"]
    historial = api_owner.get(f"{URL}{menu.pk}/historial/").json()
    assert historial[0]["tipo"] == "FINALIZADO"
    assert historial[0]["usuario_nombre"] == "Dueña de la cuenta"


@pytest.mark.parametrize(
    "estado,accion",
    [
        ("BORRADOR", "pausar"),
        ("BORRADOR", "finalizar"),
        ("PUBLICADO", "publicar"),
        ("FINALIZADO", "reanudar"),
        ("FINALIZADO", "publicar"),
    ],
)
def test_solo_se_mueve_por_su_tabla(api_owner, plato, estado, accion):
    Menu.objects.filter(pk=plato.menu_id).update(estado=estado)
    r = api_owner.post(f"{URL}{plato.menu_id}/{accion}/")
    assert r.status_code == 409
    assert r.json()["codigo"] == "TRANSICION_INVALIDA"


def test_un_menu_finalizado_ya_no_se_edita(api_owner, plato):
    Menu.objects.filter(pk=plato.menu_id).update(estado="FINALIZADO")
    assert api_owner.patch(f"{URL}{plato.menu_id}/", {"nombre": "Otro"}, format="json").status_code == 409
    assert api_owner.patch(f"{URL_ITEMS}{plato.pk}/", {"precio": "1"}, format="json").status_code == 409


def test_solo_se_borra_un_borrador_sin_ventas(api_owner, plato):
    Menu.objects.filter(pk=plato.menu_id).update(estado="PUBLICADO")
    r = api_owner.delete(f"{URL}{plato.menu_id}/")
    assert r.status_code == 409
    assert r.json()["codigo"] == "MENU_CON_HISTORIA"

    Menu.objects.filter(pk=plato.menu_id).update(estado="BORRADOR")
    assert api_owner.delete(f"{URL}{plato.menu_id}/").status_code == 204


# ==========================================================================
# 2. DUPLICAR
# ==========================================================================
def test_duplicar_copia_platos_pero_no_lo_vendido(api_owner, plato):
    ItemMenu.objects.filter(pk=plato.pk).update(vendidos=7, agotado=True, precio=Decimal("18000"))
    Menu.objects.filter(pk=plato.menu_id).update(estado="FINALIZADO")
    dentro_de_una_semana = HOY + timedelta(days=7)

    r = api_owner.post(f"{URL}{plato.menu_id}/duplicar/", {"fecha": str(dentro_de_una_semana)}, format="json")
    assert r.status_code == 201, r.json()
    copia = Menu.objects.get(pk=r.json()["id"])
    assert copia.estado == "BORRADOR"
    assert copia.fecha == dentro_de_una_semana
    assert copia.duplicado_de_id == plato.menu_id

    [item] = copia.items.all()
    assert item.precio == Decimal("18000")
    assert item.cupo == 10
    assert item.vendidos == 0
    assert item.agotado is False
    assert copia.eventos.filter(tipo="DUPLICADO").exists()


def test_duplicar_un_menu_del_dia_pide_fecha_futura(api_owner, plato):
    r = api_owner.post(f"{URL}{plato.menu_id}/duplicar/", {}, format="json")
    assert r.json()["codigo"] == "FALTA_FECHA"
    r = api_owner.post(f"{URL}{plato.menu_id}/duplicar/", {"fecha": str(HOY - timedelta(days=1))}, format="json")
    assert r.json()["codigo"] == "FECHA_PASADA"


# ==========================================================================
# 3. PLATOS
# ==========================================================================
def test_agregar_un_plato_y_no_repetirlo(api_owner, menu, presentacion):
    r = api_owner.post(URL_ITEMS, {"menu": menu.pk, "presentacion": presentacion.pk, "precio": "15000", "cupo": 20}, format="json")
    assert r.status_code == 201, r.json()
    assert r.json()["precio_vigente"] == "15000.00"
    assert r.json()["producto_nombre"] == "Producto de prueba"
    assert menu.eventos.filter(tipo="PLATO_AGREGADO").exists()

    r = api_owner.post(URL_ITEMS, {"menu": menu.pk, "presentacion": presentacion.pk}, format="json")
    assert r.status_code == 400
    assert "presentacion" in r.json()


def test_el_cupo_no_baja_de_lo_vendido(api_owner, plato):
    ItemMenu.objects.filter(pk=plato.pk).update(vendidos=6)
    r = api_owner.patch(f"{URL_ITEMS}{plato.pk}/", {"cupo": 5}, format="json")
    assert r.status_code == 400
    assert "cupo" in r.json()
    assert api_owner.patch(f"{URL_ITEMS}{plato.pk}/", {"cupo": 6}, format="json").status_code == 200


def test_cambiar_el_precio_queda_en_el_historial(api_owner, plato):
    r = api_owner.patch(f"{URL_ITEMS}{plato.pk}/", {"precio": "21000"}, format="json")
    assert r.status_code == 200, r.json()
    evento = plato.menu.eventos.get(tipo="PLATO_EDITADO")
    assert evento.datos["cambios"]["precio"] == ["—", "21000"]
    assert "precio" in evento.descripcion


def test_un_plato_con_ventas_no_se_quita(api_owner, plato):
    ItemMenu.objects.filter(pk=plato.pk).update(vendidos=1)
    r = api_owner.delete(f"{URL_ITEMS}{plato.pk}/")
    assert r.status_code == 409
    assert r.json()["codigo"] == "PLATO_CON_VENTAS"


def test_un_producto_desactivado_no_se_agrega(api_owner, menu, presentacion):
    presentacion.producto.estado_producto = False
    presentacion.producto.save()
    r = api_owner.post(URL_ITEMS, {"menu": menu.pk, "presentacion": presentacion.pk}, format="json")
    assert r.status_code == 400


def test_un_plato_de_otro_negocio_no_se_agrega(api_owner, menu, tenant_b):
    from apps.catalog.models import Categoria, PresentacionProducto, Producto, UnidadMedida

    with usar_tenant(tenant_b):
        u = UnidadMedida.objects.create(nombre_unidad="Unidad", abreviatura_unidad="u")
        c = Categoria.objects.create(nombre_categoria="Ajena", abreviatura="AJE")
        p = Producto.objects.create(nombre_producto="Ajeno", categoria=c)
        ajena = PresentacionProducto.objects.create(
            producto=p, nombre_presentacion="U", unidad_venta=u, factor_conversion=1, precio_unitario=1
        )
    r = api_owner.post(URL_ITEMS, {"menu": menu.pk, "presentacion": ajena.pk}, format="json")
    assert r.status_code == 400


# ==========================================================================
# 4. LA COCINA Y LOS PERMISOS
# ==========================================================================
def test_la_cocina_agota_pero_no_cambia_precios(plato):
    cocina = _cocinero(plato.tenant)

    r = cocina.post(f"{URL_ITEMS}{plato.pk}/agotar/")
    assert r.status_code == 200, r.json()
    assert r.json()["agotado"] is True
    assert plato.menu.eventos.filter(tipo="AGOTADO").exists()

    assert cocina.patch(f"{URL_ITEMS}{plato.pk}/", {"precio": "1"}, format="json").status_code == 403
    assert cocina.post(f"{URL}{plato.menu_id}/publicar/").status_code == 403

    assert cocina.post(f"{URL_ITEMS}{plato.pk}/reponer/").json()["agotado"] is False


def test_sin_el_modulo_el_panel_no_entra(api_owner, negocio):
    assert api_owner.get(URL).status_code == 403


def test_el_listado_trae_el_rango_y_los_recurrentes(api_owner, con_menus):
    Menu.objects.create(nombre="Dentro", fecha=MANANA, hora_inicio=time(12), hora_fin=time(15))
    Menu.objects.create(nombre="Fuera", fecha=HOY + timedelta(days=40), hora_inicio=time(12), hora_fin=time(15))
    Menu.objects.create(
        nombre="Carta", tipo="RECURRENTE", dias_semana=[0], hora_inicio=time(8), hora_fin=time(22)
    )
    r = api_owner.get(URL, {"desde": str(HOY), "hasta": str(HOY + timedelta(days=7))})
    assert {m["nombre"] for m in r.json()} == {"Dentro", "Carta"}
