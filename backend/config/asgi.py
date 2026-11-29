"""
El punto de entrada ASGI: HTTP de siempre + el WebSocket del panel.

En producción lo sirve Gunicorn con workers de Uvicorn (ver gunicorn.conf.py):
mismo proceso, mismos settings, misma base de datos; solo cambia que ahora
también se aceptan conexiones que se quedan abiertas.

El WebSocket no valida el Origin a propósito: no usa cookies, se autentica con
un ticket de 60 segundos que el panel pide con su JWT (ver
`apps/tiempo_real/tickets.py`). Una página ajena no tiene cómo conseguir ese
ticket, que es justo lo que la validación del Origin protege en los sockets
que sí dependen de cookies.
"""
import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")

# Django primero: cargar las rutas de websocket importa consumers, que importan
# modelos, y eso exige las apps listas.
django_asgi = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402

from apps.tiempo_real.routing import websocket_urlpatterns  # noqa: E402

application = ProtocolTypeRouter(
    {
        "http": django_asgi,
        "websocket": URLRouter(websocket_urlpatterns),
    }
)
