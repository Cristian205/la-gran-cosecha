"""
Lo que se le hace a un menú: publicarlo, pausarlo, cerrarlo, duplicarlo.

Todo cambio de estado pasa por aquí y no por un `save()` en la vista, por dos
razones. Una: las reglas (qué estado lleva a cuál, qué hace falta para
publicar) viven en un solo sitio, igual que la máquina de la comanda. Dos:
cada operación deja su `EventoMenu`, y una vista que cambiara el estado a mano
sería un cambio sin rastro.

Cada operación bloquea la fila del menú (`select_for_update`) antes de mirar
su estado: dos personas que pulsan «Publicar» y «Finalizar» a la vez no pueden
dejarlo en un estado que ninguna de las dos pidió.

# La tabla de estados

    BORRADOR   → PUBLICADO               publicar (hace falta al menos un plato)
    PUBLICADO  → PAUSADO | FINALIZADO    pausar, finalizar
    PAUSADO    → PUBLICADO | FINALIZADO  reanudar, finalizar
    FINALIZADO → (nada)                  se duplica, no se reabre

«Programado» no es un estado: es un PUBLICADO cuya franja aún no llega.
"""
from django.db import transaction
from django.utils import timezone

from .models import EventoMenu, ItemMenu, Menu

E = Menu.Estado

TRANSICIONES = {
    "publicar": ({E.BORRADOR}, E.PUBLICADO, "PUBLICADO"),
    "pausar": ({E.PUBLICADO}, E.PAUSADO, "PAUSADO"),
    "reanudar": ({E.PAUSADO}, E.PUBLICADO, "REANUDADO"),
    "finalizar": ({E.PUBLICADO, E.PAUSADO}, E.FINALIZADO, "FINALIZADO"),
}


class OperacionInvalida(Exception):
    """Lo pedido no se puede hacer con el menú como está. Se responde 409."""

    def __init__(self, mensaje: str, codigo: str = "OPERACION_INVALIDA"):
        self.codigo = codigo
        super().__init__(mensaje)


def registrar(menu, tipo, descripcion, usuario=None, datos=None):
    return EventoMenu.objects.create(
        menu=menu, tipo=tipo, descripcion=descripcion[:300], usuario=usuario, datos=datos or {}
    )


def _hoy():
    return timezone.localdate()


@transaction.atomic
def cambiar_estado(menu: Menu, accion: str, usuario) -> Menu:
    """Aplica `publicar`, `pausar`, `reanudar` o `finalizar`."""
    if accion not in TRANSICIONES:
        raise OperacionInvalida(f"No existe la acción «{accion}».", "ACCION_DESCONOCIDA")
    origenes, destino, tipo_evento = TRANSICIONES[accion]

    menu = Menu.objects.select_for_update().get(pk=menu.pk)
    if menu.estado not in origenes:
        raise OperacionInvalida(
            f"Un menú {menu.get_estado_display().lower()} no se puede {accion}.",
            "TRANSICION_INVALIDA",
        )

    if accion == "publicar":
        if not menu.items.exists():
            raise OperacionInvalida(
                "Agrega al menos un plato antes de publicar.", "MENU_SIN_PLATOS"
            )
        if menu.tipo == Menu.Tipo.DIARIO and menu.fecha and menu.fecha < _hoy():
            raise OperacionInvalida(
                "Ese día ya pasó. Duplica el menú a una fecha de hoy en adelante.",
                "MENU_DE_UN_DIA_PASADO",
            )
        menu.publicado_por = usuario
        menu.fecha_publicacion = timezone.now()

    anterior = menu.estado
    menu.estado = destino
    menu.save()
    registrar(
        menu,
        tipo_evento,
        f"{dict(EventoMenu.TIPOS)[tipo_evento]}.",
        usuario,
        {"antes": anterior, "despues": destino},
    )
    return menu


@transaction.atomic
def duplicar(menu: Menu, usuario, fecha=None, nombre: str = "") -> Menu:
    """
    Una copia en BORRADOR, con los mismos platos, precios y cupos, y nada
    vendido. Es «repetir el menú del martes pasado» y también la única forma
    de volver a ofrecer un menú finalizado.

    Un menú del día necesita fecha nueva; uno recurrente conserva sus días.
    """
    if menu.tipo == Menu.Tipo.DIARIO:
        if fecha is None:
            raise OperacionInvalida("Elige la fecha del nuevo menú.", "FALTA_FECHA")
        if fecha < _hoy():
            raise OperacionInvalida("La fecha del nuevo menú ya pasó.", "FECHA_PASADA")
    else:
        fecha = None

    copia = Menu.objects.create(
        tenant_id=menu.tenant_id,
        ubicacion=menu.ubicacion,
        nombre=(nombre or menu.nombre).strip()[:120],
        descripcion=menu.descripcion,
        imagen=menu.imagen.name if menu.imagen else None,
        tipo=menu.tipo,
        fecha=fecha,
        dias_semana=list(menu.dias_semana or []),
        hora_inicio=menu.hora_inicio,
        hora_fin=menu.hora_fin,
        prioridad=menu.prioridad,
        duplicado_de=menu,
    )
    ItemMenu.objects.bulk_create(
        ItemMenu(
            tenant_id=menu.tenant_id,
            menu=copia,
            presentacion_id=item.presentacion_id,
            precio=item.precio,
            cupo=item.cupo,
            descripcion=item.descripcion,
            orden=item.orden,
        )
        for item in menu.items.all()
    )
    registrar(
        copia,
        "DUPLICADO",
        f"Copia de «{menu}».",
        usuario,
        {"origen_id": menu.pk, "origen": str(menu)},
    )
    return copia


@transaction.atomic
def marcar_agotado(item: ItemMenu, agotado: bool, usuario) -> ItemMenu:
    """
    El interruptor de la cocina. No toca el cupo ni lo vendido: «se acabó» es
    un hecho de la cocina, no una cuenta, y reponer tiene que devolver el
    plato exactamente como estaba.
    """
    item = ItemMenu.objects.select_for_update().select_related("menu", "presentacion__producto").get(
        pk=item.pk
    )
    if item.menu.estado == Menu.Estado.FINALIZADO:
        raise OperacionInvalida("El menú ya está finalizado.", "MENU_FINALIZADO")
    if item.agotado == agotado:
        return item
    item.agotado = agotado
    item.save(update_fields=["agotado"])
    nombre = item.presentacion.producto.nombre_producto
    registrar(
        item.menu,
        "AGOTADO" if agotado else "REPUESTO",
        f"{nombre}: {'agotado' if agotado else 'disponible de nuevo'}.",
        usuario,
        {"item_id": item.pk, "plato": nombre},
    )
    # El panel de menús y la cocina lo ven al instante; la mesa, en su
    # siguiente consulta (ahí la línea aparece marcada «se acabó»).
    from apps.tiempo_real.emitir import emitir  # noqa: PLC0415

    emitir(
        item.tenant_id,
        "menus",
        "item_menu.agotado" if agotado else "item_menu.repuesto",
        {"id": item.pk, "menu": item.menu_id},
    )
    return item


def exigir_editable(menu: Menu):
    if menu.estado == Menu.Estado.FINALIZADO:
        raise OperacionInvalida(
            "Un menú finalizado ya no se edita: duplícalo para volver a ofrecerlo.",
            "MENU_FINALIZADO",
        )
