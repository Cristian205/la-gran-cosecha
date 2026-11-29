"""
Restaurantes, fase 1: el modelo de datos y los permisos.

Esta fase no tiene pantallas. Lo que promete es que el esquema ya impide, por
sí solo, los errores que las fases siguientes no deben poder cometer:

1. Que no se puede vender más de lo que hay, aunque dos personas pidan el
   último plato a la vez (la base de datos lo rechaza).
2. Que cada mesa tiene su propio QR, con un token que no se adivina y que se
   busca DENTRO del negocio.
3. Que una mesa no puede tener dos sesiones abiertas, y que un borrador no
   puede quedar confirmado a medias.
4. Que una comanda solo se mueve por su tabla de transiciones, y que cada
   movimiento exige su permiso.
5. Que un cocinero nace con la pantalla de cocina y nada más, y que al dejar
   de ser cocinero la pierde.
6. Que los tres módulos existen en el catálogo comercial, sin venderse
   todavía, y que nada de esto se ramifica por sector.
"""
from datetime import date, time
from decimal import Decimal

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from apps.catalog.models import GrupoOpciones, Opcion, Producto, ProductoGrupoOpciones
from apps.menus.models import ItemMenu, Menu
from apps.orders.models import Pedido
from apps.preparacion import maquina
from apps.preparacion.models import Comanda
from apps.reservations.models import Recurso
from apps.servicio_qr.models import Borrador, PuntoQR, SesionMesa
from apps.servicio_qr.tokens import generar_clave_borrador, hash_de_clave
from apps.tenancy.context import usar_tenant
from apps.tenancy.models import Membership

pytestmark = pytest.mark.django_db


# ==========================================================================
# FIXTURES
# ==========================================================================
@pytest.fixture
def mesa(negocio):
    return Recurso.objects.create(codigo="mesa-4", nombre="Mesa 4", zona="Terraza", capacidad=4)


@pytest.fixture
def almuerzo(negocio):
    return Menu.objects.create(
        nombre="Almuerzo",
        tipo=Menu.Tipo.DIARIO,
        fecha=date(2026, 12, 1),
        hora_inicio=time(12, 0),
        hora_fin=time(15, 30),
    )


def _integridad(funcion):
    """Ejecuta y espera un IntegrityError sin romper la transacción del test."""
    with pytest.raises(IntegrityError), transaction.atomic():
        funcion()


# ==========================================================================
# 1. CATÁLOGO: FICHA Y OPCIONES
# ==========================================================================
def test_los_productos_de_siempre_nacen_sin_ficha_de_plato(producto):
    producto.refresh_from_db()
    assert producto.etiquetas == []
    assert producto.ingredientes == []
    assert producto.destacado is False


def test_una_etiqueta_desconocida_no_se_acepta(producto):
    producto.etiquetas = ["recomendado", "mas_vendido"]
    with pytest.raises(ValidationError) as error:
        producto.clean()
    # «Más vendido» se calcula con las ventas: no se marca a mano.
    assert "mas_vendido" in str(error.value)


def test_un_grupo_no_puede_exigir_mas_de_lo_que_deja_elegir(negocio):
    _integridad(lambda: GrupoOpciones.objects.create(nombre="Malo", minimo=2, maximo=1))
    _integridad(lambda: GrupoOpciones.objects.create(nombre="Vacío", minimo=0, maximo=0))


def test_un_grupo_se_reutiliza_pero_no_se_repite_en_el_mismo_producto(producto, categoria):
    bebida = GrupoOpciones.objects.create(nombre="Bebida", minimo=1, maximo=1)
    Opcion.objects.create(grupo=bebida, nombre="Limonada")
    otro = Producto.objects.create(nombre_producto="Otro plato", categoria=categoria)

    ProductoGrupoOpciones.objects.create(producto=producto, grupo=bebida)
    ProductoGrupoOpciones.objects.create(producto=otro, grupo=bebida)
    _integridad(lambda: ProductoGrupoOpciones.objects.create(producto=producto, grupo=bebida))

    assert bebida.es_obligatorio
    assert bebida.productos.count() == 2


def test_la_opcion_hereda_el_negocio_de_su_grupo(negocio):
    grupo = GrupoOpciones.objects.create(nombre="Adicionales", maximo=3)
    opcion = Opcion.objects.create(grupo=grupo, nombre="Aguacate", precio_extra=Decimal("2000"))
    assert opcion.tenant_id == negocio.pk


# ==========================================================================
# 2. MENÚS
# ==========================================================================
def test_la_franja_no_puede_ir_al_reves(negocio):
    _integridad(
        lambda: Menu.objects.create(
            nombre="Al revés", fecha=date(2026, 12, 1), hora_inicio=time(15), hora_fin=time(12)
        )
    )


def test_un_menu_del_dia_necesita_fecha_y_uno_recurrente_no_la_lleva(negocio):
    _integridad(
        lambda: Menu.objects.create(nombre="Sin fecha", hora_inicio=time(7), hora_fin=time(10))
    )
    _integridad(
        lambda: Menu.objects.create(
            nombre="Carta con fecha",
            tipo=Menu.Tipo.RECURRENTE,
            fecha=date(2026, 12, 1),
            hora_inicio=time(7),
            hora_fin=time(22),
        )
    )


@pytest.mark.parametrize("dias", [[], [7], [1, 1], ["lunes"]])
def test_un_menu_recurrente_exige_dias_validos(negocio, dias):
    menu = Menu(
        nombre="Carta",
        tipo=Menu.Tipo.RECURRENTE,
        dias_semana=dias,
        hora_inicio=time(7),
        hora_fin=time(22),
    )
    with pytest.raises(ValidationError) as error:
        menu.clean()
    assert "dias_semana" in error.value.message_dict


def test_el_plato_toma_el_precio_del_catalogo_salvo_que_el_menu_lo_fije(almuerzo, presentacion):
    item = ItemMenu.objects.create(menu=almuerzo, presentacion=presentacion)
    assert item.precio_vigente == presentacion.precio_unitario

    item.precio = Decimal("18000")
    assert item.precio_vigente == Decimal("18000")


def test_no_se_puede_vender_mas_del_cupo(almuerzo, presentacion):
    item = ItemMenu.objects.create(menu=almuerzo, presentacion=presentacion, cupo=3)
    ItemMenu.objects.filter(pk=item.pk).update(vendidos=3)
    item.refresh_from_db()
    assert item.disponibles == 0
    assert not item.esta_disponible

    # Aunque alguien escriba saltándose las operaciones, la base de datos no
    # deja pasar del cupo.
    _integridad(lambda: ItemMenu.objects.filter(pk=item.pk).update(vendidos=4))


def test_un_plato_no_se_repite_en_el_mismo_menu(almuerzo, presentacion):
    ItemMenu.objects.create(menu=almuerzo, presentacion=presentacion)
    _integridad(lambda: ItemMenu.objects.create(menu=almuerzo, presentacion=presentacion))


def test_agotado_a_mano_gana_aunque_quede_cupo(almuerzo, presentacion):
    item = ItemMenu.objects.create(menu=almuerzo, presentacion=presentacion, agotado=True)
    assert item.disponibles is None
    assert not item.esta_disponible


# ==========================================================================
# 3. QR DE MESA
# ==========================================================================
def test_cada_mesa_tiene_su_propio_qr(negocio):
    mesas = [
        Recurso.objects.create(codigo=f"mesa-{n}", nombre=f"Mesa {n}") for n in range(1, 21)
    ]
    puntos = [PuntoQR.objects.create(recurso=m) for m in mesas]

    tokens = {p.token for p in puntos}
    assert len(tokens) == 20, "veinte mesas, veinte QR distintos"
    assert all(len(t) >= 22 for t in tokens), "128 bits de azar, no un número de mesa"


def test_la_ruta_lleva_el_numero_de_mesa_y_el_token(mesa):
    punto = PuntoQR.objects.create(recurso=mesa)
    assert punto.ruta() == f"/m/mesa-4/{punto.token}"
    assert punto.tenant_id == mesa.tenant_id


def test_una_mesa_no_tiene_dos_qr(mesa):
    PuntoQR.objects.create(recurso=mesa)
    _integridad(lambda: PuntoQR.objects.create(recurso=mesa))


def test_el_token_de_otro_negocio_no_se_encuentra(negocio, tenant_b):
    """La primera capa: el token se busca DENTRO del negocio del dominio."""
    with usar_tenant(tenant_b):
        ajena = Recurso.objects.create(codigo="mesa-1", nombre="Mesa 1")
        token_ajeno = PuntoQR.objects.create(recurso=ajena).token

    assert not PuntoQR.objects.filter(token=token_ajeno).exists()


# ==========================================================================
# 4. SESIÓN Y BORRADOR
# ==========================================================================
def test_una_mesa_no_tiene_dos_sesiones_abiertas(mesa):
    primera = SesionMesa.objects.create(recurso=mesa)
    _integridad(lambda: SesionMesa.objects.create(recurso=mesa))

    # Cerrada la primera, la siguiente mesa empieza de cero.
    primera.estado = SesionMesa.Estado.CERRADA
    primera.save()
    SesionMesa.objects.create(recurso=mesa)
    assert mesa.sesiones.count() == 2


def test_la_clave_del_borrador_no_se_guarda_en_claro(mesa):
    clave, huella = generar_clave_borrador()
    borrador = Borrador.objects.create(sesion=SesionMesa.objects.create(recurso=mesa), clave_hash=huella)

    assert borrador.clave_hash != clave
    assert Borrador.objects.get(clave_hash=hash_de_clave(clave)) == borrador


def test_un_borrador_no_queda_confirmado_a_medias(mesa):
    sesion = SesionMesa.objects.create(recurso=mesa)
    _, huella = generar_clave_borrador()
    _integridad(
        lambda: Borrador.objects.create(
            sesion=sesion, clave_hash=huella, estado=Borrador.Estado.CONFIRMADO
        )
    )

    pedido = Pedido.objects.create(canal="MESA")
    _, otra = generar_clave_borrador()
    _integridad(lambda: Borrador.objects.create(sesion=sesion, clave_hash=otra, pedido=pedido))

    confirmado = Borrador.objects.create(
        sesion=sesion, clave_hash=otra, estado=Borrador.Estado.CONFIRMADO, pedido=pedido
    )
    assert pedido.borrador_mesa == confirmado


# ==========================================================================
# 5. PEDIDOS
# ==========================================================================
def test_el_panel_no_puede_registrar_un_pedido_de_mesa():
    canales = {c for c, _ in Pedido.CANALES_DEL_PANEL}
    assert "MESA" not in canales
    assert {"TELEFONO", "WHATSAPP", "MOSTRADOR"} <= canales


def test_el_numero_del_dia_no_se_repite_en_el_mismo_dia(negocio):
    hoy = date(2026, 12, 1)
    Pedido.objects.create(canal="MESA", numero_dia=37, fecha_operacion=hoy)
    _integridad(lambda: Pedido.objects.create(canal="MESA", numero_dia=37, fecha_operacion=hoy))

    # Otro día empieza de nuevo, y los pedidos sin número no chocan entre sí.
    Pedido.objects.create(canal="MESA", numero_dia=37, fecha_operacion=date(2026, 12, 2))
    Pedido.objects.create()
    Pedido.objects.create()


# ==========================================================================
# 6. LA MÁQUINA DE LA COMANDA
# ==========================================================================
def test_los_estados_del_modelo_son_los_de_la_maquina():
    assert {e for e, _ in Comanda.Estado.choices} == set(maquina.TRANSICIONES)


@pytest.mark.parametrize(
    "origen,destino,valida",
    [
        ("PENDIENTE", "ACEPTADA", True),
        ("ACEPTADA", "EN_PREPARACION", True),
        ("EN_PREPARACION", "LISTA", True),
        ("LISTA", "ENTREGADA", True),
        ("PENDIENTE", "LISTA", False),  # nadie se salta la cocina
        ("PENDIENTE", "ENTREGADA", False),
        ("LISTA", "CANCELADA", False),  # lo que ya está hecho no se anula aquí
        ("ENTREGADA", "PENDIENTE", False),
        ("CANCELADA", "ACEPTADA", False),  # una cancelada no revive
    ],
)
def test_una_comanda_solo_se_mueve_por_su_tabla(origen, destino, valida):
    assert maquina.puede_pasar(origen, destino) is valida
    if not valida:
        with pytest.raises(maquina.TransicionInvalida):
            maquina.comprobar(origen, destino)


def test_cada_destino_tiene_su_permiso_y_su_sello():
    alcanzables = {d for destinos in maquina.TRANSICIONES.values() for d in destinos}
    assert alcanzables == set(maquina.PERMISO_POR_DESTINO) == set(maquina.SELLO_POR_DESTINO)
    for campo in maquina.SELLO_POR_DESTINO.values():
        assert hasattr(Comanda, campo), f"la comanda no tiene el campo {campo}"


# ==========================================================================
# 7. ROLES: EL COCINERO
# ==========================================================================
DATOS_COCINERO = {
    "email": "cocina@ejemplo.test",
    "nombre": "Cocinero de prueba",
    "rol": "COCINERO",
    "telefono_usuario": "+57 300 765 4321",
    "direccion_usuario": "Calle 1 # 2-3",
    "tipo_documento": "CC",
    "numero_documento": "1023456780",
}


def _pertenencia(api_owner, datos):
    respuesta = api_owner.post("/api/auth/users/", datos, format="json")
    assert respuesta.status_code == 201, respuesta.json()
    return respuesta.json()["usuario"]["id"], Membership.objects.get(
        usuario_id=respuesta.json()["usuario"]["id"]
    )


def test_un_cocinero_nace_con_la_pantalla_de_cocina_y_nada_mas(api_owner):
    _, pertenencia = _pertenencia(api_owner, DATOS_COCINERO)

    assert pertenencia.rol == "COCINA"
    assert not pertenencia.tiene_acceso_total
    assert set(pertenencia.permisos) == {
        "preparacion.view_comanda",
        "preparacion.change_comanda",
        "menus.agotar_item",
    }
    # Ni cancela, ni entrega, ni ve precios del catálogo, ni usuarios.
    for ajeno in (
        "preparacion.cancelar_comanda",
        "preparacion.entregar_comanda",
        "catalog.change_producto",
        "accounts.view_usuario",
        "menus.change_menu",
    ):
        assert not pertenencia.tiene_permiso(ajeno)


def test_quien_deja_de_ser_cocinero_pierde_la_cocina(api_owner):
    usuario_id, _ = _pertenencia(api_owner, DATOS_COCINERO)

    respuesta = api_owner.patch(
        f"/api/auth/users/{usuario_id}/", {"rol_usuario": "ANALISTA"}, format="json"
    )
    assert respuesta.status_code == 200, respuesta.json()

    pertenencia = Membership.objects.get(usuario_id=usuario_id)
    assert pertenencia.rol == "STAFF"
    assert pertenencia.permisos == []


def test_cambiar_entre_roles_sin_plantilla_conserva_los_permisos(api_owner):
    """Lo de antes no cambia: un analista con permisos sueltos los conserva."""
    usuario_id, pertenencia = _pertenencia(
        api_owner, {**DATOS_COCINERO, "rol": "ANALISTA", "email": "a@ejemplo.test"}
    )
    pertenencia.permisos = ["orders.view_pedido"]
    pertenencia.save()

    api_owner.patch(f"/api/auth/users/{usuario_id}/", {"rol_usuario": "ADMIN"}, format="json")
    pertenencia.refresh_from_db()
    assert pertenencia.rol == "ADMIN"
    assert pertenencia.permisos == ["orders.view_pedido"]


# ==========================================================================
# 8. CATÁLOGO COMERCIAL
# ==========================================================================
@pytest.mark.parametrize(
    "slug,prefijos",
    [
        ("menus", ("menus.",)),
        ("pedidos-mesa", ("servicio_qr.",)),
        ("cocina", ("preparacion.",)),
    ],
)
def test_los_modulos_existen_sin_venderse_todavia(slug, prefijos):
    from apps.billing.models import PermisoDisponible
    from apps.billing.models import Producto as ProductoComercial

    producto = ProductoComercial.objects.get(slug=slug)
    assert producto.estado == "BORRADOR", "no se vende un módulo sin pantallas"

    for prefijo in prefijos:
        duenos = set(
            PermisoDisponible.objects.filter(codename__startswith=prefijo).values_list(
                "producto__slug", flat=True
            )
        )
        assert duenos == {slug}


def test_la_plantilla_del_cocinero_solo_usa_permisos_del_catalogo():
    from apps.accounts.permisos import PLANTILLAS_DE_ROL, TODOS_LOS_CODENAMES

    for rol, permisos in PLANTILLAS_DE_ROL.items():
        assert set(permisos) <= TODOS_LOS_CODENAMES, rol
        assert rol in dict(Membership.ROLES), rol
        assert rol not in Membership.ROLES_CON_ACCESO_TOTAL, rol
