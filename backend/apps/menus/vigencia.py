"""
¿Qué menú rige ahora? La respuesta se calcula; no se guarda.

Es la pieza que hace que «finalizar automáticamente» no necesite una tarea
programada. Un menú del almuerzo de 12:00 a 15:30 deja de poder pedirse a las
15:30 porque a las 15:30 esta función deja de devolverlo, no porque algo lo
haya cambiado de estado. No hay nada que se pueda olvidar de correr.

Todo se evalúa en hora LOCAL (`TIME_ZONE`, hoy `America/Bogota` para todos los
negocios). Comparar con la hora UTC haría que el almuerzo de un restaurante en
Bogotá «abriera» a las 7 de la mañana.

Las funciones usan el manager con ámbito: se llaman dentro de una petición o
de un `usar_tenant()`, y nunca ven menús de otro negocio.
"""
from django.db.models import Q
from django.utils import timezone

from .models import Menu

#: Lo que un visitante puede ver. BORRADOR no se ve; FINALIZADO, tampoco: si
#: se cerró a mano es porque ya no hay nada que ofrecer.
VISIBLES = (Menu.Estado.PUBLICADO, Menu.Estado.PAUSADO)


class EstadoPublico:
    """Lo que la tienda le dice al comensal de cada menú de hoy."""

    ABIERTO = "ABIERTO"  # se puede pedir
    PAUSADO = "PAUSADO"  # dentro de su franja, pero la cocina lo detuvo
    PROXIMO = "PROXIMO"  # más tarde hoy
    CERRADO = "CERRADO"  # su franja de hoy ya pasó


def _local(ahora=None):
    return timezone.localtime(ahora or timezone.now())


def _rige_el_dia(menu: Menu, dia) -> bool:
    if menu.tipo == Menu.Tipo.DIARIO:
        return menu.fecha == dia
    return dia.weekday() in (menu.dias_semana or [])


def menus_de_hoy(ahora=None, ubicacion=None) -> list:
    """
    Los menús visibles hoy, por prioridad y luego por hora de inicio.

    Incluye los que aún no abren y los que ya cerraron: la tienda los muestra
    distinto («desde las 12:00», «hasta mañana»), pero los muestra. Un
    restaurante que a las 10 de la mañana enseña un menú vacío parece cerrado.

    Los recurrentes se filtran por día en Python y no con `dias_semana__contains`:
    SQLite, la base de la suite, no sabe buscar dentro de un JSON, y un menú
    por negocio y día son pocas filas.
    """
    local = _local(ahora)
    hoy = local.date()

    consulta = Menu.objects.filter(estado__in=VISIBLES).filter(
        Q(tipo=Menu.Tipo.DIARIO, fecha=hoy) | Q(tipo=Menu.Tipo.RECURRENTE)
    )
    if ubicacion is not None:
        consulta = consulta.filter(Q(ubicacion__isnull=True) | Q(ubicacion=ubicacion))

    menus = [m for m in consulta if _rige_el_dia(m, hoy)]
    menus.sort(key=lambda m: (-m.prioridad, m.hora_inicio, m.pk))
    return menus


def estado_publico(menu: Menu, ahora=None) -> str:
    local = _local(ahora)
    hora = local.time()
    if hora < menu.hora_inicio:
        return EstadoPublico.PROXIMO
    if hora >= menu.hora_fin:
        return EstadoPublico.CERRADO
    if menu.estado == Menu.Estado.PAUSADO:
        return EstadoPublico.PAUSADO
    return EstadoPublico.ABIERTO


def se_puede_pedir(menu: Menu, ahora=None) -> bool:
    """
    La pregunta que hará la confirmación del pedido en la fase 4.

    Repite la comprobación del día además de la de la franja: un borrador
    abierto anoche con el menú de ayer no debe poder confirmarse hoy a la misma
    hora.
    """
    local = _local(ahora)
    return (
        menu.estado == Menu.Estado.PUBLICADO
        and _rige_el_dia(menu, local.date())
        and estado_publico(menu, ahora) == EstadoPublico.ABIERTO
    )


def menus_vigentes(ahora=None, ubicacion=None) -> list:
    """Los que se pueden pedir en este instante."""
    return [m for m in menus_de_hoy(ahora, ubicacion) if se_puede_pedir(m, ahora)]
