"""
Restaurantes, fase 5: la cocina y el tiempo real.

1. Que la comanda nace «Nuevo» y alguien la acepta, salvo que el negocio
   apague `pedido_requiere_aceptacion`.
2. Que la pantalla de cocina no recibe NI UN dato de dinero.
3. Que mover una comanda sigue la máquina de estados, pide el permiso del
   destino y que dos tablets no se pisan (versión).
4. Que entregar la última comanda descuenta el inventario y cierra el pedido;
   entregar una de dos, no.
5. Que el socket exige un ticket válido, solo suscribe a lo que la persona
   puede ver y avisa cuando algo cambia.
"""
from datetime import datetime, time
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from asgiref.sync import async_to_sync, sync_to_async
from django.core.cache import cache
from django.utils import timezone

from apps.billing.models import Plan
from apps.billing.models import Producto as ProductoComercial
from apps.business.models import PerfilNegocio, TenantModulo
from apps.menus.models import ItemMenu, Menu
from apps.orders.models import Pedido
from apps.preparacion.models import Comanda, Estacion
from apps.reservations.models import Recurso
from apps.servicio_qr.models import PuntoQR
from apps.tiempo_real import tickets

pytestmark = pytest.mark.django_db

MARTES_13H = datetime(2026, 12, 1, 13, 0, tzinfo=ZoneInfo("America/Bogota"))
URL_COMANDAS = "/api/preparacion/comandas/"
PERMISOS = [
    "menus.view_menu",
    "menus.agotar_item",
    "servicio_qr.view_sesionmesa",
    "servicio_qr.change_puntoqr",
    "preparacion.view_comanda",
    "preparacion.change_comanda",
    "preparacion.entregar_comanda",
    "preparacion.change_estacion",
]


@pytest.fixture(autouse=True)
def _limpio(monkeypatch):
    cache.clear()
    monkeypatch.setattr(timezone, "now", lambda: MARTES_13H)


@pytest.fixture
def restaurante(negocio):
    plan = Plan.objects.get(suscripciones__tenant=negocio)
    plan.permisos = [*plan.permisos, *PERMISOS]
    plan.save(update_fields=["permisos"])
    for slug in ("menus", "pedidos-mesa", "cocina"):
        TenantModulo.objects.get_or_create(
            tenant=negocio, modulo=ProductoComercial.objects.get(slug=slug), defaults={"activo": True}
        )
    return negocio


@pytest.fixture
def qr(restaurante):
    return PuntoQR.objects.create(recurso=Recurso.objects.create(codigo="mesa-4", nombre="Mesa 4"))


@pytest.fixture
def plato(restaurante, presentacion):
    menu = Menu.objects.create(
        nombre="Almuerzo", fecha=MARTES_13H.date(), hora_inicio=time(12), hora_fin=time(15, 30),
        estado=Menu.Estado.PUBLICADO,
    )
    return ItemMenu.objects.create(menu=menu, presentacion=presentacion, precio=Decimal("18000"), cupo=10)


def _pedir(api, qr, plato, cantidad=1, items=None):
    """Un comensal escanea, agrega y confirma. Devuelve el pedido."""
    clave = api.post(f"/api/publico/mesa/mesa-4/{qr.token}/entrar/", {}, format="json").json()["clave"]
    version = None
    for item in items or [plato]:
        version = api.post(
            "/api/publico/mesa/lineas/", {"item": item.pk, "cantidad": cantidad}, format="json",
            HTTP_X_MESA_CLAVE=clave,
        ).json()["borrador"]["version"]
    r = api.post("/api/publico/mesa/confirmar/", {"version": version}, format="json", HTTP_X_MESA_CLAVE=clave)
    assert r.status_code == 201, r.content
    return Pedido.objects.order_by("-pk").first()


def _mover(cliente, comanda, destino, version=None):
    comanda.refresh_from_db()
    return cliente.post(
        f"{URL_COMANDAS}{comanda.pk}/transicion/",
        {"destino": destino, "version": version or comanda.version},
        format="json",
    )


@pytest.fixture
def conexion_del_test(monkeypatch):
    """
    `database_sync_to_async` cierra las conexiones viejas al entrar y al salir.
    Bajo `async_to_sync` corre en el hilo del test, y la que cerraría es la de su
    transacción. En SQLite en memoria cerrar no hace nada; en PostgreSQL sí.
    """
    monkeypatch.setattr("channels.db.close_old_connections", lambda: None)


class WebsocketCommunicator:
    """
    Lo mínimo de `channels.testing.WebsocketCommunicator`, sobre
    `asgiref.testing`. El de Channels no se usa porque su paquete importa
    `daphne` al cargarse, y `daphne` exige una `cryptography` más nueva que la
    que fija producción.
    """

    def __init__(self, aplicacion, ruta):
        from asgiref.testing import ApplicationCommunicator

        camino, _, consulta = ruta.partition("?")
        self._com = ApplicationCommunicator(
            aplicacion,
            {"type": "websocket", "path": camino, "query_string": consulta.encode(), "headers": [], "subprotocols": []},
        )

    async def connect(self, timeout=2):
        await self._com.send_input({"type": "websocket.connect"})
        salida = await self._com.receive_output(timeout)
        if salida["type"] == "websocket.close":
            return False, salida.get("code", 1000)
        return True, None

    async def send_json_to(self, datos):
        import json

        await self._com.send_input({"type": "websocket.receive", "text": json.dumps(datos)})

    async def receive_json_from(self, timeout=2):
        import json

        return json.loads((await self._com.receive_output(timeout))["text"])

    async def receive_nothing(self, timeout=0.3):
        return await self._com.receive_nothing(timeout)

    async def disconnect(self):
        await self._com.send_input({"type": "websocket.disconnect", "code": 1000})
        await self._com.wait(1)


def _cocinero(negocio):
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient

    from apps.accounts.permisos import plantilla_de_rol
    from apps.tenancy.models import Membership

    usuario = get_user_model().objects.create_user(
        email_usuario="cocina@ejemplo.test", nombre_usuario="Cocina", password="clave-de-prueba-123",
        rol_usuario="COCINERO", is_staff=True,
    )
    Membership.objects.create(usuario=usuario, tenant=negocio, rol="COCINA", permisos=plantilla_de_rol("COCINA"))
    cliente = APIClient()
    cliente.force_authenticate(user=usuario)
    return cliente, usuario


# ==========================================================================
# 1. ACEPTAR POR DEFECTO
# ==========================================================================
def test_la_comanda_nace_nueva_y_hay_que_aceptarla(api, qr, plato):
    pedido = _pedir(api, qr, plato)
    assert pedido.comandas.get().estado == Comanda.Estado.PENDIENTE


def test_sin_aceptacion_llega_aceptada(api, qr, plato, restaurante):
    perfil = PerfilNegocio.objects.get(tenant=restaurante)
    perfil.capacidades = {**(perfil.capacidades or {}), "pedido_requiere_aceptacion": False}
    perfil.save()
    comanda = _pedir(api, qr, plato).comandas.get()
    assert comanda.estado == Comanda.Estado.ACEPTADA
    assert comanda.aceptada_en is not None


def test_cada_estacion_recibe_lo_suyo(api, qr, plato, restaurante, presentacion, categoria):
    from apps.catalog.models import Categoria, PresentacionProducto, Producto

    bebidas = Categoria.objects.create(nombre_categoria="Bebidas", abreviatura="BEB", orden=2)
    bar = Estacion.objects.create(nombre="Bar", orden=2)
    bar.categorias.add(bebidas)
    Estacion.objects.create(nombre="Cocina", orden=1)
    limonada = PresentacionProducto.objects.create(
        producto=Producto.objects.create(nombre_producto="Limonada", categoria=bebidas),
        nombre_presentacion="Vaso", unidad_venta=presentacion.unidad_venta, factor_conversion=1,
        precio_unitario=5000,
    )
    bebida = ItemMenu.objects.create(menu=plato.menu, presentacion=limonada)

    pedido = _pedir(api, qr, plato, items=[plato, bebida])
    por_estacion = {c.estacion.nombre: [l.nombre for l in c.lineas.all()] for c in pedido.comandas.all()}
    assert set(por_estacion) == {"Cocina", "Bar"}
    assert "Limonada" in por_estacion["Bar"][0]


# ==========================================================================
# 2. LA COCINA NO VE DINERO
# ==========================================================================
def test_la_pantalla_de_cocina_no_recibe_precios(api, api_owner, qr, plato):
    _pedir(api, qr, plato, cantidad=2)
    r = api_owner.get(URL_COMANDAS)
    assert r.status_code == 200, r.content
    [comanda] = r.json()
    assert comanda["numero"] == 1
    assert comanda["etiqueta_origen"] == "Mesa 4"
    assert comanda["lineas"][0]["cantidad"] == 2
    texto = r.content.decode().lower()
    for palabra in ("precio", "total", "subtotal", "18000", "valor"):
        assert palabra not in texto


def test_sin_el_modulo_de_cocina_no_hay_pantalla(api_owner, negocio):
    assert api_owner.get(URL_COMANDAS).status_code == 403


# ==========================================================================
# 3. MOVER UNA COMANDA
# ==========================================================================
def test_el_ciclo_completo_de_una_comanda(api, api_owner, qr, plato):
    comanda = _pedir(api, qr, plato).comandas.get()
    for destino in ("ACEPTADA", "EN_PREPARACION", "LISTA", "ENTREGADA"):
        r = _mover(api_owner, comanda, destino)
        assert r.status_code == 200, r.content
        assert r.json()["estado"] == destino
    comanda.refresh_from_db()
    assert comanda.aceptada_en and comanda.iniciada_en and comanda.lista_en and comanda.entregada_en
    # Ya no está en el tablero.
    assert api_owner.get(URL_COMANDAS).json() == []


def test_no_se_salta_pasos_ni_se_cancela_todavia(api, api_owner, qr, plato):
    comanda = _pedir(api, qr, plato).comandas.get()
    r = _mover(api_owner, comanda, "LISTA")
    assert r.status_code == 409
    assert r.json()["codigo"] == "TRANSICION_INVALIDA"
    assert _mover(api_owner, comanda, "CANCELADA").json()["codigo"] == "NO_DISPONIBLE"
    [datos] = api_owner.get(URL_COMANDAS).json()
    assert datos["acciones"] == ["ACEPTADA"]


def test_dos_tablets_no_se_pisan(api, api_owner, qr, plato):
    comanda = _pedir(api, qr, plato).comandas.get()
    vieja = comanda.version
    assert _mover(api_owner, comanda, "ACEPTADA", vieja).status_code == 200
    r = _mover(api_owner, comanda, "EN_PREPARACION", vieja)
    assert r.status_code == 409
    assert r.json()["codigo"] == "VERSION_DESACTUALIZADA"
    assert r.json()["estado"] == "ACEPTADA"


def test_el_cocinero_prepara_pero_no_entrega(api, qr, plato, restaurante):
    cocina, _ = _cocinero(restaurante)
    comanda = _pedir(api, qr, plato).comandas.get()
    for destino in ("ACEPTADA", "EN_PREPARACION", "LISTA"):
        assert _mover(cocina, comanda, destino).status_code == 200
    [datos] = cocina.get(URL_COMANDAS).json()
    assert datos["acciones"] == []  # entregar es de quien lleva el plato
    assert _mover(cocina, comanda, "ENTREGADA").status_code == 403


# ==========================================================================
# 4. ENTREGAR
# ==========================================================================
def test_entregar_la_ultima_comanda_descuenta_el_inventario(api, api_owner, qr, plato, presentacion):
    from apps.inventory import operaciones as inventario
    from apps.inventory.models import MovimientoInventario, Ubicacion

    producto = presentacion.producto
    producto.controla_stock = True
    producto.save()
    bodega = Ubicacion.objects.create(nombre="Cocina", codigo="cocina", es_predeterminada=True)
    inventario.entrada(producto, 5, ubicacion=bodega)

    pedido = _pedir(api, qr, plato, cantidad=2)
    comanda = pedido.comandas.get()
    for destino in ("ACEPTADA", "EN_PREPARACION", "LISTA"):
        _mover(api_owner, comanda, destino)
    assert not MovimientoInventario.objects.filter(origen_id=pedido.pk, tipo="DESPACHO").exists()

    _mover(api_owner, comanda, "ENTREGADA")
    pedido.refresh_from_db()
    assert pedido.estado == "ENTREGADO"
    assert inventario.disponible(producto, bodega) == Decimal("3.000")


def test_entregar_una_de_dos_estaciones_no_cierra_el_pedido(api, api_owner, qr, plato, presentacion):
    from apps.catalog.models import Categoria, PresentacionProducto, Producto

    bebidas = Categoria.objects.create(nombre_categoria="Bebidas", abreviatura="BEB", orden=2)
    Estacion.objects.create(nombre="Cocina", orden=1)
    Estacion.objects.create(nombre="Bar", orden=2).categorias.add(bebidas)
    limonada = PresentacionProducto.objects.create(
        producto=Producto.objects.create(nombre_producto="Limonada", categoria=bebidas),
        nombre_presentacion="Vaso", unidad_venta=presentacion.unidad_venta, factor_conversion=1,
        precio_unitario=5000,
    )
    bebida = ItemMenu.objects.create(menu=plato.menu, presentacion=limonada)
    pedido = _pedir(api, qr, plato, items=[plato, bebida])

    bar = pedido.comandas.get(estacion__nombre="Bar")
    for destino in ("ACEPTADA", "EN_PREPARACION", "LISTA", "ENTREGADA"):
        _mover(api_owner, bar, destino)
    pedido.refresh_from_db()
    assert pedido.estado != "ENTREGADO"


def test_el_comensal_ve_el_estado_de_la_comanda_mas_atrasada(api, api_owner, qr, plato):
    clave = api.post(f"/api/publico/mesa/mesa-4/{qr.token}/entrar/", {}, format="json").json()["clave"]
    version = api.post(
        "/api/publico/mesa/lineas/", {"item": plato.pk}, format="json", HTTP_X_MESA_CLAVE=clave
    ).json()["borrador"]["version"]
    api.post("/api/publico/mesa/confirmar/", {"version": version}, format="json", HTTP_X_MESA_CLAVE=clave)
    comanda = Comanda.objects.get()
    _mover(api_owner, comanda, "ACEPTADA")
    _mover(api_owner, comanda, "EN_PREPARACION")
    [pedido] = api.get("/api/publico/mesa/pedidos/", HTTP_X_MESA_CLAVE=clave).json()["pedidos"]
    assert pedido["estado"] == "EN_PREPARACION"


# ==========================================================================
# 5. ESTACIONES
# ==========================================================================
def test_crear_una_estacion_con_sus_categorias(api_owner, restaurante, categoria):
    r = api_owner.post(
        "/api/preparacion/estaciones/", {"nombre": "Parrilla", "categorias": [categoria.pk]}, format="json"
    )
    assert r.status_code == 201, r.content
    assert r.json()["categorias"] == [categoria.pk]
    assert api_owner.post("/api/preparacion/estaciones/", {"nombre": "parrilla"}, format="json").status_code == 400


# ==========================================================================
# 6. EL TICKET Y EL SOCKET
# ==========================================================================
def test_el_ticket_exige_sesion_y_nombra_al_negocio(api, api_owner, restaurante, usuario_owner):
    assert api.post("/api/tiempo-real/ticket/").status_code in (401, 403)
    r = api_owner.post("/api/tiempo-real/ticket/")
    assert r.status_code == 200
    assert tickets.leer(r.json()["ticket"]) == (usuario_owner.pk, restaurante.pk)


def test_un_ticket_vencido_o_alterado_no_sirve(usuario_owner, restaurante, monkeypatch):
    import time as reloj

    ticket = tickets.emitir(usuario_owner.pk, restaurante.pk)
    assert tickets.leer(ticket + "x") is None
    ahora = reloj.time()
    monkeypatch.setattr(reloj, "time", lambda: ahora + tickets.VIGENCIA_SEGUNDOS + 5)
    assert tickets.leer(ticket) is None


def test_el_socket_avisa_a_la_cocina_y_solo_a_quien_puede(
    restaurante, usuario_owner, usuario_staff, django_capture_on_commit_callbacks, conexion_del_test
):
    """
    Sin `transaction=True`: bajo `async_to_sync`, lo que el consumer hace con
    `database_sync_to_async` corre en el hilo del test, con su misma conexión,
    y ve los datos del test. El aviso sale en `on_commit`; aquí se dispara a
    mano al cerrar el bloque `django_capture_on_commit_callbacks`.
    """
    negocio = restaurante
    from config.asgi import application

    async def escenario():
        # Sin ticket: ni se acepta.
        sin = WebsocketCommunicator(application, "/ws/panel/")
        conectado, codigo = await sin.connect()
        assert not conectado and codigo == 4401

        # La analista no tiene permisos de cocina: se conecta, pero no escucha.
        analista = WebsocketCommunicator(
            application, f"/ws/panel/?ticket={tickets.emitir(usuario_staff.pk, negocio.pk)}"
        )
        assert (await analista.connect())[0]
        await analista.send_json_to({"suscribir": "cocina"})
        assert await analista.receive_json_from() == {"error": "SIN_PERMISO", "canal": "cocina"}

        duena = WebsocketCommunicator(
            application, f"/ws/panel/?ticket={tickets.emitir(usuario_owner.pk, negocio.pk)}"
        )
        assert (await duena.connect())[0]
        await duena.send_json_to({"suscribir": "cocina"})
        assert await duena.receive_json_from() == {"suscrito": "cocina"}
        await duena.send_json_to({"suscribir": "inventado"})
        assert (await duena.receive_json_from())["error"] == "SIN_PERMISO"

        def emitir_algo():
            from apps.tiempo_real.emitir import emitir

            with django_capture_on_commit_callbacks(execute=True):
                emitir(negocio.pk, "cocina", "comanda.creada", {"id": 41})

        await sync_to_async(emitir_algo)()
        aviso = await duena.receive_json_from(timeout=2)
        assert aviso == {"canal": "cocina", "evento": "comanda.creada", "datos": {"id": 41}}
        assert await analista.receive_nothing()

        await duena.disconnect()
        await analista.disconnect()

    async_to_sync(escenario)()


def test_el_aviso_de_un_negocio_no_le_llega_a_otro(
    restaurante, usuario_owner, django_capture_on_commit_callbacks, conexion_del_test
):
    negocio = restaurante
    from apps.tenancy.models import Tenant
    from config.asgi import application

    otro = Tenant.objects.create(slug="otro", nombre="Otro", estado="ACTIVO")

    async def escenario():
        duena = WebsocketCommunicator(
            application, f"/ws/panel/?ticket={tickets.emitir(usuario_owner.pk, negocio.pk)}"
        )
        assert (await duena.connect())[0]
        await duena.send_json_to({"suscribir": "cocina"})
        await duena.receive_json_from()

        def emitir_en_otro():
            from apps.tiempo_real.emitir import emitir

            with django_capture_on_commit_callbacks(execute=True):
                emitir(otro.pk, "cocina", "comanda.creada", {"id": 1})

        await sync_to_async(emitir_en_otro)()
        assert await duena.receive_nothing()
        await duena.disconnect()

    async_to_sync(escenario)()


def test_no_se_abre_un_socket_para_un_negocio_ajeno(negocio, usuario_owner, conexion_del_test):
    from apps.tenancy.models import Tenant
    from config.asgi import application

    otro = Tenant.objects.create(slug="otro", nombre="Otro", estado="ACTIVO")

    async def escenario():
        intruso = WebsocketCommunicator(
            application, f"/ws/panel/?ticket={tickets.emitir(usuario_owner.pk, otro.pk)}"
        )
        conectado, codigo = await intruso.connect()
        assert not conectado and codigo == 4401

    async_to_sync(escenario)()


# ==========================================================================
# 7. LA COCINA AGOTA PLATOS
# ==========================================================================
def test_la_cocina_ve_los_platos_de_hoy_y_los_agota_sin_ver_precios(plato, restaurante):
    cocina, _ = _cocinero(restaurante)
    r = cocina.get("/api/menus/items/de-hoy/")
    assert r.status_code == 200, r.content
    assert r.json() == [
        {"id": plato.pk, "nombre": plato.presentacion.producto.nombre_producto, "menu": "Almuerzo",
         "agotado": False, "cupo": 10, "disponibles": 10}
    ]
    r = cocina.post(f"/api/menus/items/{plato.pk}/agotar/")
    assert r.status_code == 200
    assert r.json() == {"id": plato.pk, "agotado": True, "disponibles": 10}
    assert "precio" not in r.content.decode()


def test_el_http_de_siempre_pasa_por_la_aplicacion_asgi():
    """Producción ahora corre `config.asgi`: la API normal tiene que seguir respondiendo por ahí."""
    from asgiref.testing import ApplicationCommunicator

    from config.asgi import application

    async def escenario():
        com = ApplicationCommunicator(
            application,
            {
                "type": "http", "method": "GET", "path": "/healthz", "query_string": b"",
                "headers": [(b"host", b"testserver")], "scheme": "http", "server": ("testserver", 80),
            },
        )
        await com.send_input({"type": "http.request", "body": b""})
        inicio = await com.receive_output(5)
        return inicio["status"]

    assert async_to_sync(escenario)() == 200
