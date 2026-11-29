"""
Mover una comanda. La regla de QUÉ se puede está en `maquina.py`; aquí está
el CÓMO: con la fila bloqueada, con la versión que vio quien pulsó, sellando
la hora y avisando a las pantallas.

# Dos tablets, una comanda

Dos personas ven «Nuevo» y pulsan «Aceptar» casi a la vez. La primera pasa.
La segunda llega con la versión vieja y recibe 409 `VERSION_DESACTUALIZADA`:
su pantalla se refresca y ve que ya estaba aceptada. Sin la versión, la
segunda no fallaría —«aceptar» lo aceptado no es una transición válida, pero
«listo» sobre algo que otro acaba de devolver, sí— y una tablet desfasada
podría pisar lo que hizo la otra.

# Lo que pasa al entregar

Cuando la ÚLTIMA comanda de un pedido se entrega, el pedido está servido: lo
que se apartó del inventario al confirmarlo se descuenta (el mismo
`despachar_pedido` que usa la tienda al entregar) y el pedido pasa a
ENTREGADO. Con varias estaciones, entregar la limonada no descuenta el ajiaco
que sigue en el fogón.
"""
from django.db import transaction
from django.utils import timezone

from apps.tiempo_real.emitir import emitir

from . import maquina
from .models import Comanda

#: Lo que este módulo NO deja hacer todavía. Cancelar una comanda tiene que
#: devolver el cupo del menú y lo apartado del inventario, y eso llega con la
#: cancelación de pedidos (fase 6). Hasta entonces, un plato que no se puede
#: hacer se marca agotado y se habla con la mesa.
DESTINOS_DESHABILITADOS = frozenset({maquina.CANCELADA})


class ErrorComanda(Exception):
    def __init__(self, mensaje: str, codigo: str, **datos):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.codigo = codigo
        self.datos = datos

    def como_respuesta(self) -> dict:
        return {"detail": self.mensaje, "codigo": self.codigo, **self.datos}


def destinos_posibles(comanda: Comanda) -> list[str]:
    """A dónde puede ir desde donde está (sin mirar permisos)."""
    return [
        d
        for d in maquina.TRANSICIONES.get(comanda.estado, ())
        if d not in DESTINOS_DESHABILITADOS
    ]


def _cerrar_pedido_si_toca(pedido, usuario):
    """La última comanda entregada: se descuenta el inventario y el pedido queda servido."""
    estados = set(pedido.comandas.values_list("estado", flat=True))
    vivas = estados - {maquina.CANCELADA}
    if vivas != {maquina.ENTREGADA}:
        return
    from apps.orders.inventario import despachar_pedido  # noqa: PLC0415

    despachar_pedido(pedido, usuario=usuario)
    if pedido.estado != "ENTREGADO":
        pedido.estado = "ENTREGADO"
        pedido.save(update_fields=["estado", "fecha_modificacion"])


@transaction.atomic
def transicionar(comanda_id: int, destino: str, version, usuario) -> Comanda:
    comanda = Comanda.objects.select_for_update().select_related("pedido").get(pk=comanda_id)
    if version != comanda.version:
        raise ErrorComanda(
            "Otra pantalla ya movió esta comanda.",
            "VERSION_DESACTUALIZADA",
            estado=comanda.estado,
            version=comanda.version,
        )
    if destino in DESTINOS_DESHABILITADOS:
        raise ErrorComanda("Cancelar comandas todavía no está disponible.", "NO_DISPONIBLE")
    try:
        maquina.comprobar(comanda.estado, destino)
    except maquina.TransicionInvalida as error:
        raise ErrorComanda(str(error), error.codigo) from error

    origen = comanda.estado
    comanda.estado = destino
    setattr(comanda, maquina.SELLO_POR_DESTINO[destino], timezone.now())
    if destino in (maquina.ACEPTADA, maquina.EN_PREPARACION) and comanda.responsable_id is None:
        comanda.responsable = usuario
    comanda.version += 1
    comanda.save()

    if destino == maquina.ENTREGADA:
        _cerrar_pedido_si_toca(comanda.pedido, usuario)

    from apps.orders.models import EventoPedido  # noqa: PLC0415

    EventoPedido.objects.create(
        pedido=comanda.pedido,
        tipo="ESTADO",
        descripcion=f"{comanda.estacion.nombre}: {comanda.get_estado_display()}",
        datos={"comanda": comanda.pk, "de": origen, "a": destino},
        usuario=usuario,
    )

    avisar_cambio(comanda)
    return comanda


def avisar_cambio(comanda: Comanda, evento: str = "comanda.cambio_estado"):
    """La cocina refresca la comanda; las mesas, su estado (y el comensal lo ve en su sondeo)."""
    datos = {"id": comanda.pk, "estado": comanda.estado, "estacion": comanda.estacion_id}
    emitir(comanda.tenant_id, "cocina", evento, datos)
    recurso = (comanda.pedido.contexto or {}).get("recurso_id")
    if recurso:
        emitir(comanda.tenant_id, "mesas", "mesa.estado", {"recurso": recurso})
