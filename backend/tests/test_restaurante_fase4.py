"""
Restaurantes, fase 4: el QR de la mesa y el pedido desde el móvil.

1. Que la mesa la decide SOLO el token: cambiar el número de la URL no lleva
   a otra mesa, y el token de otro negocio es un 404.
2. Que el borrador se calcula en el servidor: el cliente nunca manda precios,
   las opciones se validan contra el plato y el menú tiene que regir AHORA.
3. Que confirmar es todo o nada e idempotente: el segundo clic devuelve el
   mismo pedido, el precio se congela y el último plato se lo lleva uno solo.
4. Que cada móvil ve lo suyo, que una mesa abandonada caduca y que tras
   confirmar se puede pedir otra ronda en la misma mesa.
5. Que el panel genera un QR por mesa, lo rota (y el viejo deja de servir) y
   cierra la mesa; y que sin permiso no se toca nada de eso.
"""
from datetime import datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.core.cache import cache
from django.utils import timezone

from apps.billing.models import Plan
from apps.billing.models import Producto as ProductoComercial
from apps.business.models import TenantModulo
from apps.catalog.models import GrupoOpciones, Opcion
from apps.menus.models import ItemMenu, Menu
from apps.orders.models import DetallePedido, Pedido
from apps.preparacion.models import Comanda, LineaComanda
from apps.reservations.models import Recurso
from apps.servicio_qr.models import Borrador, EventoPuntoQR, PuntoQR, SesionMesa
from apps.tenancy.context import usar_tenant

pytestmark = pytest.mark.django_db

BOGOTA = ZoneInfo("America/Bogota")
MARTES_13H = datetime(2026, 12, 1, 13, 0, tzinfo=BOGOTA)
HOY = MARTES_13H.date()

URL = "/api/publico/mesa/"
URL_LINEAS = URL + "lineas/"
URL_CONFIRMAR = URL + "confirmar/"
URL_MESAS = "/api/servicio/mesas/"

PERMISOS = [
    "menus.view_menu",
    "menus.change_menu",
    "servicio_qr.view_sesionmesa",
    "servicio_qr.change_sesionmesa",
    "servicio_qr.change_puntoqr",
    "preparacion.view_comanda",
]


@pytest.fixture(autouse=True)
def _limpio(monkeypatch):
    # Los límites de peticiones viven en la caché: sin limpiarla, un test
    # heredaría los clics del anterior.
    cache.clear()
    monkeypatch.setattr(timezone, "now", lambda: MARTES_13H)


@pytest.fixture
def restaurante(negocio):
    plan = Plan.objects.get(suscripciones__tenant=negocio)
    plan.permisos = [*plan.permisos, *PERMISOS]
    plan.save(update_fields=["permisos"])
    for slug in ("menus", "pedidos-mesa", "cocina"):
        TenantModulo.objects.get_or_create(
            tenant=negocio,
            modulo=ProductoComercial.objects.get(slug=slug),
            defaults={"activo": True},
        )
    return negocio


@pytest.fixture
def mesa(restaurante):
    return Recurso.objects.create(codigo="mesa-4", nombre="Mesa 4")


@pytest.fixture
def qr(mesa):
    return PuntoQR.objects.create(recurso=mesa)


@pytest.fixture
def menu(restaurante):
    return Menu.objects.create(
        nombre="Almuerzo",
        fecha=HOY,
        hora_inicio=time(12),
        hora_fin=time(15, 30),
        estado=Menu.Estado.PUBLICADO,
    )


@pytest.fixture
def plato(menu, presentacion):
    """Precio del menú 18 000 (el del catálogo es 10 000)."""
    return ItemMenu.objects.create(menu=menu, presentacion=presentacion, precio=Decimal("18000"), cupo=5)


@pytest.fixture
def acompanamiento(presentacion):
    grupo = GrupoOpciones.objects.create(nombre="Acompañamiento", minimo=1, maximo=1)
    papa = Opcion.objects.create(grupo=grupo, nombre="Papa criolla")
    aguacate = Opcion.objects.create(grupo=grupo, nombre="Aguacate", precio_extra=Decimal("2000"))
    presentacion.producto.grupos_opciones.create(grupo=grupo)
    return papa, aguacate


def _entrar(api, qr, mesa_url="mesa-4", clave=None):
    extra = {"HTTP_X_MESA_CLAVE": clave} if clave else {}
    return api.post(f"{URL}{mesa_url}/{qr.token}/entrar/", {}, format="json", **extra)


def _dispositivo(api, qr):
    r = _entrar(api, qr)
    assert r.status_code == 200, r.content
    return r.json()["clave"]


def _agregar(api, clave, plato, **datos):
    return api.post(
        URL_LINEAS, {"item": plato.pk, "cantidad": 1, **datos}, format="json", HTTP_X_MESA_CLAVE=clave
    )


def _confirmar(api, clave, version):
    return api.post(URL_CONFIRMAR, {"version": version}, format="json", HTTP_X_MESA_CLAVE=clave)


# ==========================================================================
# 1. LA MESA LA DECIDE EL TOKEN
# ==========================================================================
def test_escanear_abre_la_mesa_y_da_una_clave(api, qr):
    r = _entrar(api, qr)
    assert r.status_code == 200, r.content
    datos = r.json()
    assert datos["mesa"]["nombre"] == "Mesa 4"
    assert datos["clave"]
    assert SesionMesa.objects.get(recurso=qr.recurso).estado == "ABIERTA"
    # En la base solo queda el hash de la clave, nunca la clave.
    assert not Borrador.objects.filter(clave_hash=datos["clave"]).exists()


def test_cambiar_el_numero_de_la_url_no_cambia_de_mesa(api, qr):
    Recurso.objects.create(codigo="mesa-7", nombre="Mesa 7")
    r = _entrar(api, qr, mesa_url="mesa-7")
    assert r.status_code == 200
    assert r.json()["mesa"]["codigo"] == "mesa-4"
    assert r.json()["ruta"] == f"/m/mesa-4/{qr.token}"  # la tienda reescribe la URL


def test_dos_moviles_en_la_misma_mesa_comparten_la_sesion(api, qr):
    a, b = _dispositivo(api, qr), _dispositivo(api, qr)
    assert a != b
    assert SesionMesa.objects.filter(recurso=qr.recurso).count() == 1
    assert Borrador.objects.filter(sesion__recurso=qr.recurso).count() == 2


def test_el_token_de_otro_negocio_es_un_404(api, restaurante):
    from apps.tenancy.models import Tenant

    otro = Tenant.objects.create(slug="otro-restaurante", nombre="Otro", estado="ACTIVO")
    with usar_tenant(otro):
        ajeno = PuntoQR.objects.create(recurso=Recurso.objects.create(codigo="mesa-1", nombre="Mesa 1"))
    assert _entrar(api, ajeno, mesa_url="mesa-1").status_code == 404


def test_un_qr_desactivado_no_deja_pedir(api, qr):
    qr.activo = False
    qr.save()
    r = _entrar(api, qr)
    assert r.status_code == 409
    assert r.json()["codigo"] == "MESA_INACTIVA"


def test_sin_el_modulo_la_mesa_no_existe(api, negocio):
    with usar_tenant(negocio):
        punto = PuntoQR.objects.create(recurso=Recurso.objects.create(codigo="mesa-1", nombre="Mesa 1"))
    assert _entrar(api, punto, mesa_url="mesa-1").status_code == 404


def test_sin_clave_no_hay_borrador(api, restaurante):
    r = api.get(URL)
    assert r.status_code == 404
    assert r.json()["codigo"] == "SIN_MESA"


# ==========================================================================
# 2. EL BORRADOR SE CALCULA EN EL SERVIDOR
# ==========================================================================
def test_la_mesa_ve_el_menu_de_hoy_y_su_borrador(api, qr, plato):
    clave = _dispositivo(api, qr)
    r = api.get(URL, HTTP_X_MESA_CLAVE=clave)
    assert r.status_code == 200, r.content
    datos = r.json()
    [menu] = datos["menus"]
    assert menu["se_puede_pedir"] is True
    assert menu["items"][0]["precio"] == "18000.00"
    assert datos["borrador"]["lineas"] == []
    assert datos["pedidos"] == []


def test_el_precio_es_el_del_menu_mas_los_adicionales_y_el_cliente_no_lo_elige(
    api, qr, plato, acompanamiento
):
    _, aguacate = acompanamiento
    clave = _dispositivo(api, qr)
    r = _agregar(api, clave, plato, cantidad=2, opciones=[aguacate.pk], precio_unitario="1")
    assert r.status_code == 201, r.content
    [linea] = r.json()["borrador"]["lineas"]
    assert linea["precio_unitario"] == "20000.00"
    assert linea["subtotal"] == "40000.00"
    assert r.json()["borrador"]["total"] == "40000.00"


def test_dos_veces_el_mismo_plato_igual_es_una_linea(api, qr, plato, acompanamiento):
    papa, aguacate = acompanamiento
    clave = _dispositivo(api, qr)
    _agregar(api, clave, plato, opciones=[papa.pk])
    _agregar(api, clave, plato, opciones=[papa.pk])
    r = _agregar(api, clave, plato, opciones=[aguacate.pk])
    lineas = r.json()["borrador"]["lineas"]
    assert [l["cantidad"] for l in lineas] == [2, 1]


def test_las_opciones_se_validan_contra_el_plato(api, qr, plato, acompanamiento):
    clave = _dispositivo(api, qr)
    # El grupo exige elegir una.
    r = _agregar(api, clave, plato, opciones=[])
    assert r.status_code == 400
    assert r.json()["codigo"] == "OPCIONES_INVALIDAS"
    # Una opción que no es de este plato.
    otro = GrupoOpciones.objects.create(nombre="Bebida")
    ajena = Opcion.objects.create(grupo=otro, nombre="Limonada")
    r = _agregar(api, clave, plato, opciones=[acompanamiento[0].pk, ajena.pk])
    assert r.status_code == 409
    assert r.json()["codigo"] == "OPCIONES_INVALIDAS"


def test_no_se_pide_de_un_menu_pausado_ni_mas_de_lo_que_queda(api, qr, plato, menu):
    clave = _dispositivo(api, qr)
    r = _agregar(api, clave, plato, cantidad=6)
    assert r.status_code == 409
    assert r.json()["codigo"] == "AGOTADO"
    assert r.json()["disponibles"] == 5

    menu.estado = Menu.Estado.PAUSADO
    menu.save()
    r = _agregar(api, clave, plato)
    assert r.status_code == 409
    assert r.json()["codigo"] == "MENU_NO_VIGENTE"


def test_un_plato_que_se_agota_en_el_borrador_queda_marcado(api, qr, plato):
    clave = _dispositivo(api, qr)
    _agregar(api, clave, plato)
    plato.agotado = True
    plato.save()
    borrador = api.get(URL, HTTP_X_MESA_CLAVE=clave).json()["borrador"]
    assert borrador["lineas"][0]["alerta"]["codigo"] == "AGOTADO"
    assert borrador["se_puede_confirmar"] is False


def test_cada_movil_ve_solo_su_borrador(api, qr, plato):
    a, b = _dispositivo(api, qr), _dispositivo(api, qr)
    _agregar(api, a, plato)
    assert api.get(URL, HTTP_X_MESA_CLAVE=b).json()["borrador"]["lineas"] == []
    linea_de_a = api.get(URL, HTTP_X_MESA_CLAVE=a).json()["borrador"]["lineas"][0]["id"]
    r = api.delete(f"{URL_LINEAS}{linea_de_a}/", HTTP_X_MESA_CLAVE=b)
    assert r.status_code == 404


# ==========================================================================
# 3. CONFIRMAR
# ==========================================================================
def test_confirmar_crea_el_pedido_con_el_precio_congelado_y_la_comanda(
    api, qr, plato, acompanamiento
):
    _, aguacate = acompanamiento
    clave = _dispositivo(api, qr)
    api.patch(URL + "borrador/", {"nombre_comensal": "Ana"}, format="json", HTTP_X_MESA_CLAVE=clave)
    borrador = _agregar(api, clave, plato, cantidad=2, opciones=[aguacate.pk], nota="sin cebolla").json()["borrador"]

    r = _confirmar(api, clave, borrador["version"])
    assert r.status_code == 201, r.content
    assert r.json()["pedido"]["numero"] == 1
    assert r.json()["pedido"]["estado"] == "PENDIENTE"

    pedido = Pedido.objects.get()
    assert pedido.canal == "MESA"
    assert pedido.contexto["recurso_nombre"] == "Mesa 4"
    assert pedido.total_pedido == Decimal("40000.00")
    detalle = DetallePedido.objects.get()
    assert detalle.precio_unitario == Decimal("20000.00")
    assert detalle.opciones == [{"grupo": "Acompañamiento", "opcion": "Aguacate", "precio_extra": "2000.00"}]
    plato.refresh_from_db()
    assert plato.vendidos == 2

    comanda = Comanda.objects.get()
    assert comanda.numero == 1
    assert comanda.etiqueta_origen == "Mesa 4 · Ana"
    linea = LineaComanda.objects.get()
    assert linea.opciones == ["Acompañamiento: Aguacate"]
    assert linea.nota == "sin cebolla"

    # Cambiar el precio después no toca lo que ya se vendió.
    plato.precio = Decimal("25000")
    plato.save()
    detalle.refresh_from_db()
    assert detalle.precio_unitario == Decimal("20000.00")


def test_el_segundo_clic_devuelve_el_mismo_pedido(api, qr, plato):
    clave = _dispositivo(api, qr)
    version = _agregar(api, clave, plato).json()["borrador"]["version"]
    assert _confirmar(api, clave, version).status_code == 201
    r = _confirmar(api, clave, version)
    assert r.status_code == 200
    assert r.json()["pedido"]["numero"] == 1
    assert Pedido.objects.count() == 1
    plato.refresh_from_db()
    assert plato.vendidos == 1


def test_no_se_confirma_una_version_vieja(api, qr, plato):
    clave = _dispositivo(api, qr)
    version = _agregar(api, clave, plato).json()["borrador"]["version"]
    _agregar(api, clave, plato)  # otra pestaña sumó uno
    r = _confirmar(api, clave, version)
    assert r.status_code == 409
    assert r.json()["codigo"] == "VERSION_DESACTUALIZADA"
    assert not Pedido.objects.exists()


def test_el_ultimo_plato_se_lo_lleva_uno_solo(api, qr, plato):
    plato.cupo = 1
    plato.save()
    a, b = _dispositivo(api, qr), _dispositivo(api, qr)
    va = _agregar(api, a, plato).json()["borrador"]["version"]
    vb = _agregar(api, b, plato).json()["borrador"]["version"]

    assert _confirmar(api, a, va).status_code == 201
    r = _confirmar(api, b, vb)
    assert r.status_code == 409
    assert r.json()["codigo"] == "AGOTADO"
    plato.refresh_from_db()
    assert plato.vendidos == 1
    assert Pedido.objects.count() == 1


def test_si_un_plato_no_alcanza_no_se_reserva_ninguno(api, qr, plato, menu, presentacion):
    from apps.catalog.models import PresentacionProducto

    otra = PresentacionProducto.objects.create(
        producto=presentacion.producto,
        nombre_presentacion="Media",
        precio_unitario=Decimal("6000"),
        unidad_venta=presentacion.unidad_venta,
        factor_conversion=1,
    )
    sopa = ItemMenu.objects.create(menu=menu, presentacion=otra, cupo=1)
    clave = _dispositivo(api, qr)
    _agregar(api, clave, plato, cantidad=3)
    version = _agregar(api, clave, sopa).json()["borrador"]["version"]
    ItemMenu.objects.filter(pk=sopa.pk).update(vendidos=1)  # otra mesa se la llevó

    r = _confirmar(api, clave, version)
    assert r.status_code == 409
    assert r.json()["items"] == [sopa.pk]
    plato.refresh_from_db()
    assert plato.vendidos == 0  # la reserva del ajiaco también se deshizo
    assert not Pedido.objects.exists()


def test_tras_confirmar_se_pide_otra_ronda_en_la_misma_mesa(api, qr, plato):
    clave = _dispositivo(api, qr)
    version = _agregar(api, clave, plato).json()["borrador"]["version"]
    _confirmar(api, clave, version)

    datos = api.get(URL, HTTP_X_MESA_CLAVE=clave).json()
    assert datos["borrador"]["lineas"] == []
    assert [p["numero"] for p in datos["pedidos"]] == [1]

    version = _agregar(api, clave, plato).json()["borrador"]["version"]
    assert _confirmar(api, clave, version).json()["pedido"]["numero"] == 2
    assert SesionMesa.objects.count() == 1


def test_confirmar_reserva_el_inventario_y_sin_existencias_no_hay_pedido(api, qr, plato, presentacion):
    """Decisión 4 del análisis: el pedido de mesa reserva como el de la tienda."""
    from apps.inventory import operaciones as inventario
    from apps.inventory.models import MovimientoInventario, Ubicacion

    producto = presentacion.producto
    producto.controla_stock = True
    producto.save()
    bodega = Ubicacion.objects.create(nombre="Cocina", codigo="cocina", es_predeterminada=True)
    inventario.entrada(producto, 2, ubicacion=bodega)

    a = _dispositivo(api, qr)
    assert _confirmar(api, a, _agregar(api, a, plato, cantidad=2).json()["borrador"]["version"]).status_code == 201
    pedido = Pedido.objects.get()
    assert MovimientoInventario.objects.filter(
        origen_tipo="orders.Pedido", origen_id=pedido.pk, tipo__in=MovimientoInventario.TIPOS_DE_RESERVA
    ).exists()

    b = _dispositivo(api, qr)
    r = _confirmar(api, b, _agregar(api, b, plato).json()["borrador"]["version"])
    assert r.status_code == 409
    assert r.json()["codigo"] == "AGOTADO"
    assert Pedido.objects.count() == 1
    plato.refresh_from_db()
    assert plato.vendidos == 2  # el cupo del segundo intento también se devolvió


# ==========================================================================
# 4. CADUCIDAD
# ==========================================================================
def test_una_mesa_abandonada_caduca_y_la_siguiente_empieza_de_cero(api, qr, plato, settings):
    clave = _dispositivo(api, qr)
    _agregar(api, clave, plato)
    SesionMesa.objects.update(ultima_actividad=MARTES_13H - timedelta(minutes=settings.MESA_MINUTOS_INACTIVIDAD + 1))

    assert api.get(URL, HTTP_X_MESA_CLAVE=clave).json()["codigo"] == "SIN_MESA"
    nuevo = _dispositivo(api, qr)
    assert api.get(URL, HTTP_X_MESA_CLAVE=nuevo).json()["borrador"]["lineas"] == []
    assert SesionMesa.objects.filter(estado="ABIERTA").count() == 1
    assert Borrador.objects.filter(estado="ABANDONADO").count() == 1


def test_una_mesa_con_pedidos_no_caduca(api, qr, plato, settings):
    clave = _dispositivo(api, qr)
    _confirmar(api, clave, _agregar(api, clave, plato).json()["borrador"]["version"])
    SesionMesa.objects.update(ultima_actividad=MARTES_13H - timedelta(days=1))
    assert api.get(URL, HTTP_X_MESA_CLAVE=clave).status_code == 200


# ==========================================================================
# 5. PANEL
# ==========================================================================
def test_cada_mesa_tiene_su_qr_con_la_direccion_de_la_tienda(api_owner, restaurante):
    Recurso.objects.create(codigo="mesa-1", nombre="Mesa 1")
    Recurso.objects.create(codigo="mesa-2", nombre="Mesa 2")
    r = api_owner.get(URL_MESAS)
    assert r.status_code == 200, r.content
    urls = [m["qr"]["url"] for m in r.json()]
    assert len(set(urls)) == 2
    assert urls[0].startswith("http://testserver/m/mesa-1/")
    assert EventoPuntoQR.objects.filter(tipo="CREADO").count() == 2


def test_crear_una_mesa_le_da_codigo_y_qr(api_owner, restaurante):
    r = api_owner.post(URL_MESAS, {"nombre": "Terraza 3", "zona": "Terraza"}, format="json")
    assert r.status_code == 201, r.content
    assert r.json()["codigo"] == "terraza-3"
    assert r.json()["qr"]["ruta"].startswith("/m/terraza-3/")
    r = api_owner.post(URL_MESAS, {"nombre": "Terraza 3"}, format="json")
    assert r.status_code == 400


def test_rotar_el_qr_deja_inservible_el_impreso(api, api_owner, qr):
    viejo = qr.token
    r = api_owner.post(f"{URL_MESAS}{qr.recurso_id}/rotar/")
    assert r.status_code == 200, r.content
    qr.refresh_from_db()
    assert qr.token != viejo
    assert api.post(f"{URL}mesa-4/{viejo}/entrar/", {}, format="json").status_code == 404
    assert EventoPuntoQR.objects.filter(tipo="ROTADO").exists()


def test_la_imagen_del_qr(api_owner, qr):
    r = api_owner.get(f"{URL_MESAS}{qr.recurso_id}/qr/")
    assert r.status_code == 200
    assert r["Content-Type"] == "image/svg+xml"
    assert b"<svg" in r.content
    r = api_owner.get(f"{URL_MESAS}{qr.recurso_id}/qr/?formato=png&tamano=300")
    assert r["Content-Type"] == "image/png"
    assert r.content[:4] == b"\x89PNG"


def test_el_estado_de_las_mesas_y_cerrarlas(api, api_owner, qr, plato):
    clave = _dispositivo(api, qr)
    [m] = api_owner.get(URL_MESAS).json()
    assert m["estado"]["estado"] == "ABIERTA"
    _confirmar(api, clave, _agregar(api, clave, plato).json()["borrador"]["version"])
    [m] = api_owner.get(URL_MESAS).json()
    assert m["estado"]["estado"] == "CON_PEDIDOS"
    assert m["estado"]["total"] == "18000.00"

    r = api_owner.post(f"{URL_MESAS}{qr.recurso_id}/cerrar/")
    assert r.status_code == 200
    assert r.json()["estado"]["estado"] == "LIBRE"
    assert api.get(URL, HTTP_X_MESA_CLAVE=clave).json()["codigo"] == "SIN_MESA"


def test_sin_permiso_no_se_tocan_las_mesas(api_staff, qr):
    assert api_staff.get(URL_MESAS).status_code == 403
    assert api_staff.post(f"{URL_MESAS}{qr.recurso_id}/rotar/").status_code == 403


def test_sin_el_modulo_el_panel_de_mesas_es_403(api_owner, negocio):
    assert api_owner.get(URL_MESAS).status_code == 403


# ==========================================================================
# 6. CADA NEGOCIO, SU TIENDA
# ==========================================================================
def test_el_panel_sabe_la_direccion_de_la_tienda_de_cada_negocio(api_owner, negocio):
    """
    El panel previsualiza la tienda del negocio ACTIVO. Antes leía una sola
    variable de entorno para todos, y el editor de un restaurante mostraba la
    tienda de otro negocio.
    """
    from apps.tenancy.models import Domain

    [mio] = api_owner.get("/api/auth/me/").json()["negocios"]
    assert mio["url_tienda"] == "http://testserver"  # el dominio del fixture

    Domain.objects.create(tenant=negocio, hostname="mi-restaurante.crafteech.com", es_primario=False)
    Domain.objects.filter(hostname="testserver").update(es_primario=False, verificado=False)
    Domain.objects.filter(hostname="mi-restaurante.crafteech.com").update(es_primario=True)
    [mio] = api_owner.get("/api/auth/me/").json()["negocios"]
    assert mio["url_tienda"] == "https://mi-restaurante.crafteech.com"
