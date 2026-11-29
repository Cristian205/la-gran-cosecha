"""
Avisar al panel de que algo cambió.

    emitir(tenant_id, "cocina", "comanda.creada", {"id": 41})

Se envía AL CONFIRMARSE la transacción (`on_commit`), nunca antes: si el aviso
saliera dentro de la transacción y esta se deshiciera, la cocina iría a buscar
una comanda que no existe. Y si la transacción se confirma, el aviso sale.

Un fallo aquí no puede romper lo que lo provocó. Que Redis no responda es un
problema del tiempo real, no del pedido: el pedido ya está guardado, y el
panel lo verá en su siguiente refresco. Por eso se registra y se sigue.
"""
import logging

from django.db import transaction

from .canales import CANALES, grupo

log = logging.getLogger(__name__)


def _enviar(tenant_id, canal, evento, datos):
    try:
        from asgiref.sync import async_to_sync  # noqa: PLC0415
        from channels.layers import get_channel_layer  # noqa: PLC0415

        capa = get_channel_layer()
        if capa is None:
            return
        async_to_sync(capa.group_send)(
            grupo(tenant_id, canal),
            {"type": "aviso", "canal": canal, "evento": evento, "datos": datos},
        )
    except Exception:  # noqa: BLE001 — ver la nota del módulo
        log.exception("No se pudo enviar el aviso %s al canal %s", evento, canal)


def emitir(tenant_id, canal: str, evento: str, datos: dict | None = None):
    if canal not in CANALES or tenant_id is None:
        return
    transaction.on_commit(lambda: _enviar(tenant_id, canal, evento, datos or {}))
