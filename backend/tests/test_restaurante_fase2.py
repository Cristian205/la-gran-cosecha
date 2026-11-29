"""
Restaurantes, fase 2: la ficha del plato, sus opciones y el menú de hoy.

1. Que el menú que rige se CALCULA a partir de la hora local: abre, cierra y
   deja de poder pedirse sin que nada lo cambie de estado.
2. Que la tienda solo ve lo publicado de hoy, y que un negocio sin el módulo
   no tiene menú (404, no 403).
3. Que el editor de productos guarda la ficha del plato y sus grupos de
   opciones, y que no acepta un grupo de otro negocio.
4. Que una opción que sale de un grupo se desactiva y no se borra: los
   pedidos de ayer tienen que poder seguir nombrándola.
"""
from datetime import datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest

from apps.billing.models import Plan
from apps.billing.models import Producto as ProductoComercial
from apps.business.models import TenantModulo
from apps.catalog.models import GrupoOpciones, Opcion, Producto
from apps.menus import vigencia
from apps.menus.models import ItemMenu, Menu
from apps.tenancy.context import usar_tenant

pytestmark = pytest.mark.django_db

BOGOTA = ZoneInfo("America/Bogota")
#: Un martes a las 13:00 en Bogotá: dentro del almuerzo de los tests.
MARTES_13H = datetime(2026, 12, 1, 13, 0, tzinfo=BOGOTA)
HOY = MARTES_13H.date()


@pytest.fixture
def con_menus(negocio):
    """Mismo motivo que `con_reservas`: `billing.0016` no regala el módulo."""
    plan = Plan.objects.get(suscripciones__tenant=negocio)
    plan.permisos = [*plan.permisos, "menus.view_menu", "menus.change_menu"]
    plan.save(update_fields=["permisos"])
    TenantModulo.objects.get_or_create(
        tenant=negocio,
        modulo=ProductoComercial.objects.get(slug="menus"),
        defaults={"activo": True},
    )
    return negocio


def _menu(**campos):
    datos = {
        "nombre": "Almuerzo",
        "tipo": Menu.Tipo.DIARIO,
        "fecha": HOY,
        "hora_inicio": time(12, 0),
        "hora_fin": time(15, 30),
        "estado": Menu.Estado.PUBLICADO,
    }
    datos.update(campos)
    return Menu.objects.create(**datos)


# ==========================================================================
# 1. VIGENCIA
# ==========================================================================
@pytest.mark.parametrize(
    "hora,esperado",
    [
        (time(11, 59), vigencia.EstadoPublico.PROXIMO),
        (time(12, 0), vigencia.EstadoPublico.ABIERTO),
        (time(15, 29), vigencia.EstadoPublico.ABIERTO),
        (time(15, 30), vigencia.EstadoPublico.CERRADO),  # cierra solo, sin tarea programada
    ],
)
def test_el_menu_abre_y_cierra_por_la_hora_local(negocio, hora, esperado):
    menu = _menu()
    ahora = datetime.combine(HOY, hora, tzinfo=BOGOTA)
    assert vigencia.estado_publico(menu, ahora) == esperado
    assert vigencia.se_puede_pedir(menu, ahora) is (esperado == vigencia.EstadoPublico.ABIERTO)


def test_la_hora_que_cuenta_es_la_local_y_no_la_utc(negocio):
    """Las 17:00 UTC son las 12:00 en Bogotá: el almuerzo ya abrió."""
    menu = _menu()
    ahora_utc = datetime(2026, 12, 1, 17, 0, tzinfo=ZoneInfo("UTC"))
    assert vigencia.se_puede_pedir(menu, ahora_utc)


def test_pausado_se_ve_pero_no_se_pide(negocio):
    menu = _menu(estado=Menu.Estado.PAUSADO)
    assert menu in vigencia.menus_de_hoy(MARTES_13H)
    assert vigencia.estado_publico(menu, MARTES_13H) == vigencia.EstadoPublico.PAUSADO
    assert not vigencia.se_puede_pedir(menu, MARTES_13H)


@pytest.mark.parametrize("estado", [Menu.Estado.BORRADOR, Menu.Estado.FINALIZADO])
def test_lo_no_publicado_no_se_ve(negocio, estado):
    _menu(estado=estado)
    assert vigencia.menus_de_hoy(MARTES_13H) == []


def test_el_menu_de_ayer_no_se_pide_hoy_a_la_misma_hora(negocio):
    ayer = _menu(fecha=HOY - timedelta(days=1))
    assert vigencia.menus_de_hoy(MARTES_13H) == []
    assert not vigencia.se_puede_pedir(ayer, MARTES_13H)


def test_el_recurrente_rige_solo_sus_dias(negocio):
    carta = _menu(
        nombre="Carta",
        tipo=Menu.Tipo.RECURRENTE,
        fecha=None,
        dias_semana=[1],  # martes
        hora_inicio=time(8),
        hora_fin=time(22),
    )
    assert vigencia.menus_vigentes(MARTES_13H) == [carta]
    assert vigencia.menus_vigentes(MARTES_13H + timedelta(days=1)) == []


def test_varios_menus_a_la_vez_salen_por_prioridad(negocio):
    carta = _menu(
        nombre="Carta", tipo=Menu.Tipo.RECURRENTE, fecha=None,
        dias_semana=list(range(7)), hora_inicio=time(8), hora_fin=time(22),
    )
    almuerzo = _menu(prioridad=10)
    assert vigencia.menus_vigentes(MARTES_13H) == [almuerzo, carta]


def test_la_sede_filtra_pero_lo_de_todas_las_sedes_siempre_se_ve(negocio):
    from apps.inventory.models import Ubicacion

    centro = Ubicacion.objects.create(nombre="Centro", codigo="centro")
    norte = Ubicacion.objects.create(nombre="Norte", codigo="norte")
    general = _menu(nombre="General")
    del_centro = _menu(nombre="Centro", ubicacion=centro)
    _menu(nombre="Norte", ubicacion=norte)

    assert set(vigencia.menus_de_hoy(MARTES_13H, ubicacion=centro.pk)) == {general, del_centro}


# ==========================================================================
# 2. LA VISTA PÚBLICA
# ==========================================================================
URL_HOY = "/api/menus/publico/hoy/"


def test_sin_el_modulo_no_hay_menu(api, negocio):
    assert api.get(URL_HOY).status_code == 404


def test_la_tienda_recibe_los_menus_de_hoy_con_sus_platos(api, con_menus, presentacion, monkeypatch):
    monkeypatch.setattr(vigencia.timezone, "now", lambda: MARTES_13H)
    producto = presentacion.producto
    producto.etiquetas = ["recomendado"]
    producto.ingredientes = ["arroz", "pollo"]
    producto.save()
    grupo = GrupoOpciones.objects.create(nombre="Acompañamiento", minimo=1, maximo=1)
    Opcion.objects.create(grupo=grupo, nombre="Papa criolla")
    Opcion.objects.create(grupo=grupo, nombre="Retirada", activo=False)
    producto.grupos_opciones.create(grupo=grupo)

    menu = _menu()
    ItemMenu.objects.create(menu=menu, presentacion=presentacion, precio=Decimal("18000"), cupo=5)

    respuesta = api.get(URL_HOY)
    assert respuesta.status_code == 200, respuesta.content
    [datos] = respuesta.json()["menus"]
    assert datos["estado_publico"] == "ABIERTO"
    assert datos["se_puede_pedir"] is True

    [plato] = datos["items"]
    assert plato["precio"] == "18000.00"
    assert plato["precio_catalogo"] == "10000.00"
    assert plato["disponibles"] == 5
    assert plato["etiquetas"] == ["recomendado"]
    assert plato["ingredientes"] == ["arroz", "pollo"]
    [grupo_publico] = plato["grupos_opciones"]
    assert [o["nombre"] for o in grupo_publico["opciones"]] == ["Papa criolla"]


def test_un_producto_desactivado_desaparece_del_menu(api, con_menus, presentacion, monkeypatch):
    monkeypatch.setattr(vigencia.timezone, "now", lambda: MARTES_13H)
    ItemMenu.objects.create(menu=_menu(), presentacion=presentacion)
    Producto.objects.filter(pk=presentacion.producto_id).update(estado_producto=False)

    [datos] = api.get(URL_HOY).json()["menus"]
    assert datos["items"] == []


def test_el_menu_de_otro_negocio_no_se_ve(api, con_menus, tenant_b, monkeypatch):
    monkeypatch.setattr(vigencia.timezone, "now", lambda: MARTES_13H)
    with usar_tenant(tenant_b):
        _menu(nombre="Del vecino")
    assert api.get(URL_HOY).json()["menus"] == []


# ==========================================================================
# 3. LA FICHA DEL PLATO EN EL EDITOR
# ==========================================================================
URL_PRODUCTOS = "/api/catalog/products/"


def test_el_editor_guarda_la_ficha_del_plato(api_owner, producto):
    grupo = GrupoOpciones.objects.create(nombre="Término", minimo=1, maximo=1)
    respuesta = api_owner.patch(
        f"{URL_PRODUCTOS}{producto.pk}/",
        {
            "etiquetas": ["picante", "nuevo", "picante"],
            "ingredientes": ["  Arroz ", "arroz", "Pollo", ""],
            "alergenos": ["Maní"],
            "destacado": True,
            "grupos_opciones": [grupo.pk],
        },
        format="json",
    )
    assert respuesta.status_code == 200, respuesta.json()

    datos = respuesta.json()
    assert datos["etiquetas"] == ["picante", "nuevo"]
    assert datos["ingredientes"] == ["Arroz", "Pollo"], "sin espacios, vacíos ni repetidos"
    assert datos["destacado"] is True
    assert [g["nombre"] for g in datos["grupos_opciones"]] == ["Término"]


def test_una_etiqueta_inventada_se_rechaza(api_owner, producto):
    respuesta = api_owner.patch(
        f"{URL_PRODUCTOS}{producto.pk}/", {"etiquetas": ["mas_vendido"]}, format="json"
    )
    assert respuesta.status_code == 400
    assert "etiquetas" in respuesta.json()


def test_no_se_ofrece_un_grupo_de_otro_negocio(api_owner, producto, tenant_b):
    with usar_tenant(tenant_b):
        ajeno = GrupoOpciones.objects.create(nombre="Del vecino")
    respuesta = api_owner.patch(
        f"{URL_PRODUCTOS}{producto.pk}/", {"grupos_opciones": [ajeno.pk]}, format="json"
    )
    assert respuesta.status_code == 400
    assert not producto.grupos_opciones.exists()


def test_el_orden_de_los_grupos_es_el_que_manda_el_editor(api_owner, producto):
    a = GrupoOpciones.objects.create(nombre="A")
    b = GrupoOpciones.objects.create(nombre="B")
    api_owner.patch(f"{URL_PRODUCTOS}{producto.pk}/", {"grupos_opciones": [b.pk, a.pk]}, format="json")
    datos = api_owner.get(f"{URL_PRODUCTOS}{producto.pk}/").json()
    assert [g["nombre"] for g in datos["grupos_opciones"]] == ["B", "A"]


# ==========================================================================
# 4. GRUPOS DE OPCIONES
# ==========================================================================
URL_GRUPOS = "/api/catalog/option-groups/"


def test_crear_un_grupo_con_sus_opciones(api_owner, negocio):
    respuesta = api_owner.post(
        URL_GRUPOS,
        {
            "nombre": "Adicionales",
            "minimo": 0,
            "maximo": 3,
            "opciones": [
                {"nombre": "Aguacate", "precio_extra": "2000"},
                {"nombre": "Huevo", "precio_extra": "1500"},
            ],
        },
        format="json",
    )
    assert respuesta.status_code == 201, respuesta.json()
    grupo = GrupoOpciones.objects.get(pk=respuesta.json()["id"])
    assert grupo.tenant_id == negocio.pk
    assert [o.nombre for o in grupo.opciones.order_by("orden")] == ["Aguacate", "Huevo"]


@pytest.mark.parametrize(
    "cuerpo,campo",
    [
        ({"nombre": "X", "minimo": 2, "maximo": 1}, "minimo"),
        ({"nombre": "X", "minimo": 0, "maximo": 0}, "maximo"),
        ({"nombre": "X", "minimo": 1, "maximo": 1, "opciones": []}, "opciones"),
        (
            {"nombre": "X", "maximo": 2, "opciones": [{"nombre": "Uno"}, {"nombre": "uno"}]},
            "opciones",
        ),
        ({"nombre": "X", "opciones": [{"nombre": "Uno", "precio_extra": "-1"}]}, "opciones"),
    ],
)
def test_un_grupo_imposible_se_rechaza(api_owner, negocio, cuerpo, campo):
    respuesta = api_owner.post(URL_GRUPOS, cuerpo, format="json")
    assert respuesta.status_code == 400
    assert campo in respuesta.json()


def test_la_opcion_que_sale_se_desactiva_y_no_se_borra(api_owner, negocio):
    grupo = GrupoOpciones.objects.create(nombre="Bebida", maximo=1)
    limonada = Opcion.objects.create(grupo=grupo, nombre="Limonada")
    gaseosa = Opcion.objects.create(grupo=grupo, nombre="Gaseosa")

    respuesta = api_owner.patch(
        f"{URL_GRUPOS}{grupo.pk}/",
        {"opciones": [{"id": limonada.pk, "nombre": "Limonada natural"}]},
        format="json",
    )
    assert respuesta.status_code == 200, respuesta.json()
    assert [o["nombre"] for o in respuesta.json()["opciones"]] == ["Limonada natural"]

    gaseosa.refresh_from_db()
    assert gaseosa.activo is False


def test_un_grupo_en_uso_no_se_borra(api_owner, producto):
    grupo = GrupoOpciones.objects.create(nombre="Término")
    producto.grupos_opciones.create(grupo=grupo)

    respuesta = api_owner.delete(f"{URL_GRUPOS}{grupo.pk}/")
    assert respuesta.status_code == 409
    assert respuesta.json()["codigo"] == "GRUPO_EN_USO"


def test_sin_permiso_de_catalogo_no_se_crean_grupos(api_staff, negocio):
    assert api_staff.post(URL_GRUPOS, {"nombre": "X"}, format="json").status_code == 403
    assert api_staff.get(URL_GRUPOS).status_code == 200
