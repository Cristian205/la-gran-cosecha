"""
El ticket con el que el panel abre el WebSocket.

El navegador no puede mandar cabeceras al abrir un WebSocket, así que el JWT
del panel no sirve tal cual: habría que ponerlo en la URL, y una URL termina
en logs, en el historial y en las herramientas de cualquier proxy. En su lugar
el panel pide por HTTP (con su JWT, en cabecera) un ticket que:

* dura 60 segundos: lo justo para abrir el socket;
* nombra a la persona Y al negocio: el socket queda atado a ese negocio;
* va firmado con la SECRET_KEY: no se puede fabricar ni alterar.

Si alguien lo ve en un log, para cuando lo lea ya no sirve.
"""
from django.core import signing

SAL = "tiempo-real.ticket"
VIGENCIA_SEGUNDOS = 60


def emitir(usuario_id: int, tenant_id: int) -> str:
    return signing.dumps({"u": usuario_id, "t": tenant_id}, salt=SAL, compress=False)


def leer(ticket: str) -> tuple[int, int] | None:
    """`(usuario_id, tenant_id)`, o None si no es válido o ya venció."""
    try:
        datos = signing.loads(ticket or "", salt=SAL, max_age=VIGENCIA_SEGUNDOS)
        return int(datos["u"]), int(datos["t"])
    except (signing.BadSignature, KeyError, TypeError, ValueError):
        return None
