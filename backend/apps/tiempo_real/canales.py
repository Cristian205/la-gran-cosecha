"""
Los canales del panel en tiempo real, y quién puede escuchar cada uno.

    cocina   las comandas: llegan, cambian de estado.
    mesas    el estado de las mesas: alguien escaneó, pidió, se liberó.
    menus    un plato se agotó o se repuso.

Un canal es de UN negocio: el grupo de Channels lleva el id del tenant
(`t12.cocina`) y el consumer solo suscribe al del negocio del ticket. Así un
evento de un restaurante no puede llegarle nunca a otro.

Para escuchar hacen falta dos cosas, las mismas que para ver la pantalla por
HTTP: el módulo contratado y ALGUNO de los permisos del canal.

Los mensajes son AVISOS, no datos: «la comanda 41 cambió», no la comanda
entera. Quien escucha vuelve a pedir lo que le interesa por la API normal, con
sus permisos de siempre. Así el socket nunca es una puerta lateral a datos que
la API no le daría a esa persona (la cocina, por ejemplo, nunca ve precios), y
un aviso perdido no deja la pantalla con datos viejos: el siguiente lo corrige.
"""

CANALES = {
    "cocina": {
        "modulo": "cocina",
        "permisos": ("preparacion.view_comanda",),
    },
    "mesas": {
        "modulo": "pedidos-mesa",
        "permisos": ("servicio_qr.view_sesionmesa", "servicio_qr.change_puntoqr"),
    },
    "menus": {
        "modulo": "menus",
        "permisos": ("menus.view_menu", "menus.agotar_item"),
    },
}


def grupo(tenant_id: int, canal: str) -> str:
    """El nombre del grupo de Channels: solo letras, números, guiones y puntos."""
    return f"t{int(tenant_id)}.{canal}"


def puede_escuchar(usuario, tenant, canal: str) -> bool:
    """La misma regla que la vista HTTP de ese canal. Corre en un hilo con base de datos."""
    definicion = CANALES.get(canal)
    if definicion is None or usuario is None or not usuario.is_active:
        return False

    from apps.business.aplicar import modulos_activos  # noqa: PLC0415
    from apps.tenancy.models import Membership  # noqa: PLC0415

    if definicion["modulo"] not in modulos_activos(tenant):
        return False
    if usuario.is_superuser:
        return True
    pertenencia = Membership.objects.filter(usuario=usuario, tenant=tenant, activo=True).first()
    if pertenencia is None:
        return False
    return any(pertenencia.tiene_permiso(p) for p in definicion["permisos"])
