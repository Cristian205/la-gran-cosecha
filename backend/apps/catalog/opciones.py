"""
Comprobar las opciones elegidas de un producto.

Lo usan los dos caminos por los que un cliente arma un plato —la mesa y la
tienda—, para que «elige una» signifique lo mismo en los dos.
"""
from collections import Counter

from .models import Opcion


class OpcionInvalida(Exception):
    """`retirada`: la opción existió pero ya no se ofrece (no es un error de quien pide)."""

    def __init__(self, mensaje: str, *, retirada: bool = False):
        super().__init__(mensaje)
        self.retirada = retirada


def validar(producto, ids) -> list:
    """
    Los objetos `Opcion` elegidos, en el orden de sus grupos: que sean del
    producto, que estén activos y que cada grupo tenga entre su mínimo y su
    máximo.
    """
    if not isinstance(ids, list) or not all(type(i) is int for i in ids):
        raise OpcionInvalida("Las opciones no son válidas.")
    if len(set(ids)) != len(ids):
        raise OpcionInvalida("Elegiste la misma opción dos veces.")

    grupos = {
        e.grupo_id: e.grupo
        for e in producto.grupos_opciones.select_related("grupo").order_by("orden")
        if e.grupo.activo
    }
    opciones = {
        o.pk: o
        for o in Opcion.objects.filter(pk__in=ids, grupo_id__in=grupos, activo=True).select_related("grupo")
    }
    if len(opciones) != len(ids):
        raise OpcionInvalida("Una de las opciones ya no está disponible. Revisa el plato.", retirada=True)

    por_grupo = Counter(o.grupo_id for o in opciones.values())
    for grupo in grupos.values():
        elegidas = por_grupo.get(grupo.pk, 0)
        if elegidas < grupo.minimo:
            raise OpcionInvalida(f"Elige {grupo.nombre.lower()}.")
        if elegidas > grupo.maximo:
            raise OpcionInvalida(f"En {grupo.nombre.lower()} puedes elegir hasta {grupo.maximo}.")

    orden_grupo = {g: i for i, g in enumerate(grupos)}
    return sorted(opciones.values(), key=lambda o: (orden_grupo[o.grupo_id], o.orden, o.pk))
