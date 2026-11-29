"""
Catálogo curado de permisos que se pueden asignar a un usuario que NO es
dueño de la cuenta (GERENTE/superusuario). Se apoya en los permisos de
Django que ya existen automáticamente por modelo (add_/change_/delete_).
"""

CATALOGO_PERMISOS = [
    {
        "modulo": "Catálogo",
        "permisos": [
            {"codename": "catalog.view_producto", "etiqueta": "Ver catálogo"},
            {"codename": "catalog.add_producto", "etiqueta": "Crear productos y aprobar los pendientes"},
            {"codename": "catalog.change_producto", "etiqueta": "Editar productos"},
            {"codename": "catalog.delete_producto", "etiqueta": "Eliminar / desactivar productos"},
        ],
    },
    {
        "modulo": "Pedidos",
        "permisos": [
            {"codename": "orders.view_pedido", "etiqueta": "Ver pedidos y productos pendientes"},
            {"codename": "orders.add_pedido", "etiqueta": "Registrar pedidos desde el panel"},
            {"codename": "orders.change_pedido", "etiqueta": "Editar y entregar pedidos"},
            {"codename": "orders.delete_pedido", "etiqueta": "Eliminar pedidos"},
        ],
    },
    {
        "modulo": "Inventario",
        "permisos": [
            {"codename": "inventory.view_existencia", "etiqueta": "Ver existencias y kardex"},
            {
                "codename": "inventory.change_existencia",
                "etiqueta": "Registrar entradas, ajustes y traslados",
            },
        ],
    },
    {
        "modulo": "Punto de venta",
        "permisos": [
            {"codename": "pos.add_venta", "etiqueta": "Vender en caja"},
            {"codename": "pos.change_turno", "etiqueta": "Abrir y cerrar caja, medios de pago"},
            {"codename": "pos.delete_venta", "etiqueta": "Anular ventas"},
        ],
    },
    {
        "modulo": "Reservas",
        "permisos": [
            {"codename": "reservations.view_reserva", "etiqueta": "Ver la agenda"},
            {"codename": "reservations.add_reserva", "etiqueta": "Crear y mover reservas"},
            {
                "codename": "reservations.change_recurso",
                "etiqueta": "Administrar mesas y recursos",
            },
        ],
    },
    {
        "modulo": "Domicilios",
        "permisos": [
            {"codename": "delivery.view_envio", "etiqueta": "Ver el tablero de envíos"},
            {
                "codename": "delivery.add_envio",
                "etiqueta": "Crear, asignar y despachar envíos",
            },
            {
                "codename": "delivery.change_zona",
                "etiqueta": "Administrar zonas y repartidores",
            },
        ],
    },
    {
        "modulo": "Plano de carga",
        "permisos": [
            {"codename": "logistica.view_planocarga", "etiqueta": "Ver los planos de carga"},
            {"codename": "logistica.add_planocarga", "etiqueta": "Armar y guardar planos de carga"},
            {"codename": "logistica.change_furgon", "etiqueta": "Administrar furgones y canastillas"},
        ],
    },
    # --- Restaurantes -----------------------------------------------------
    # El nombre de cada módulo es, letra por letra, el de su `billing.Producto`
    # (ver `billing/0016`): `billing.0002` siembra los permisos desde ESTA
    # lista y `0004` deriva un producto por cada nombre distinto. Si no
    # coincidieran habría dos productos para lo mismo.
    {
        "modulo": "Menús",
        "permisos": [
            {"codename": "menus.view_menu", "etiqueta": "Ver los menús"},
            {
                "codename": "menus.change_menu",
                "etiqueta": "Armar, publicar y pausar menús",
            },
            {
                "codename": "menus.agotar_item",
                "etiqueta": "Marcar platos agotados o repuestos",
            },
        ],
    },
    {
        "modulo": "Mesas y QR",
        "permisos": [
            {
                "codename": "servicio_qr.view_sesionmesa",
                "etiqueta": "Ver el estado de las mesas y su historial",
            },
            {
                "codename": "servicio_qr.change_sesionmesa",
                "etiqueta": "Cerrar mesas",
            },
            {
                "codename": "servicio_qr.change_puntoqr",
                "etiqueta": "Generar, imprimir y rotar los QR de las mesas",
            },
        ],
    },
    {
        "modulo": "Cocina",
        "permisos": [
            {"codename": "preparacion.view_comanda", "etiqueta": "Ver la pantalla de cocina"},
            {
                "codename": "preparacion.change_comanda",
                "etiqueta": "Aceptar, preparar y marcar listas las comandas",
            },
            {
                "codename": "preparacion.entregar_comanda",
                "etiqueta": "Marcar comandas como entregadas",
            },
            {"codename": "preparacion.cancelar_comanda", "etiqueta": "Cancelar comandas"},
            {
                "codename": "preparacion.change_estacion",
                "etiqueta": "Administrar las estaciones de preparación",
            },
        ],
    },
    {
        "modulo": "Clientes",
        "permisos": [
            {"codename": "orders.view_cliente", "etiqueta": "Ver clientes"},
            {"codename": "orders.change_cliente", "etiqueta": "Editar clientes"},
            {"codename": "orders.delete_cliente", "etiqueta": "Eliminar clientes"},
        ],
    },
    {
        "modulo": "Usuarios",
        "permisos": [
            {"codename": "accounts.view_usuario", "etiqueta": "Ver usuarios"},
            {"codename": "accounts.add_usuario", "etiqueta": "Crear usuarios"},
            {"codename": "accounts.change_usuario", "etiqueta": "Editar usuarios"},
            {"codename": "accounts.delete_usuario", "etiqueta": "Eliminar usuarios"},
        ],
    },
    {
        "modulo": "Contenido",
        "permisos": [
            {"codename": "content.view_promobanner", "etiqueta": "Ver sección de contenido"},
        ],
    },
]

TODOS_LOS_CODENAMES = {
    p["codename"] for modulo in CATALOGO_PERMISOS for p in modulo["permisos"]
}


# ==========================================================================
# PLANTILLAS DE ROL
# ==========================================================================
#: Los permisos con los que NACE una pertenencia de cada rol. Después se
#: ajustan persona a persona desde el panel, como siempre.
#:
#: El rol NOMBRA y el permiso DECIDE: ninguna vista pregunta
#: `rol == "COCINA"`; preguntan `tiene_permiso(...)`, y esto es solo el punto
#: de partida. Por eso añadir «Mesero» o «Cajero» el día que un negocio lo
#: pida será una entrada en este diccionario y un rol en `Membership.ROLES`, y
#: no una rama de código.
#:
#: Los roles con acceso total no tienen plantilla: no la necesitan.
PLANTILLAS_DE_ROL = {
    "COCINA": [
        "preparacion.view_comanda",
        "preparacion.change_comanda",
        # Quien ve que se acabó el ajiaco es la cocina. Sin esto tendría que ir
        # a buscar a alguien del salón para que dejara de venderse.
        "menus.agotar_item",
    ],
}


def plantilla_de_rol(rol: str, disponibles=None) -> list:
    """
    Los permisos iniciales de un rol, ordenados.

    `disponibles`, si se pasa, es el catálogo activo (`PermisoDisponible`):
    se descarta lo que no esté en él, para no conceder un codename que el
    panel ni siquiera sabe mostrar.
    """
    permisos = PLANTILLAS_DE_ROL.get(rol, [])
    if disponibles is not None:
        permisos = [p for p in permisos if p in disponibles]
    return sorted(set(permisos))
