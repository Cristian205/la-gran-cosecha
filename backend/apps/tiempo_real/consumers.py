"""
El WebSocket del panel: `/ws/panel/?ticket=<ticket>`.

Protocolo, en JSON:

    → {"suscribir": "cocina"}        ← {"suscrito": "cocina"}
                                      ← {"error": "SIN_PERMISO", "canal": "cocina"}
    → {"desuscribir": "cocina"}
    → {"ping": 1}                    ← {"pong": 1}
                                      ← {"canal": "cocina", "evento": "comanda.creada", "datos": {...}}

Sin ticket válido se cierra con 4401 sin aceptar. El negocio sale del ticket y
no se puede cambiar después: para escuchar otro negocio hay que pedir otro
ticket, y para eso hay que pertenecer a él.
"""
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from . import tickets
from .canales import grupo, puede_escuchar

#: Cerrado por credenciales (como un 401). Los códigos 4000-4999 son de la aplicación.
CIERRE_SIN_CREDENCIALES = 4401


@database_sync_to_async
def _resolver(usuario_id: int, tenant_id: int):
    from django.contrib.auth import get_user_model  # noqa: PLC0415

    from apps.tenancy.models import Membership, Tenant  # noqa: PLC0415

    usuario = get_user_model().objects.filter(pk=usuario_id, is_active=True).first()
    tenant = Tenant.objects.filter(pk=tenant_id).first()
    if usuario is None or tenant is None:
        return None, None
    if not usuario.is_superuser and not Membership.objects.filter(
        usuario=usuario, tenant=tenant, activo=True
    ).exists():
        return None, None
    return usuario, tenant


@database_sync_to_async
def _puede(usuario, tenant, canal):
    from apps.tenancy.context import usar_tenant  # noqa: PLC0415

    with usar_tenant(tenant):
        return puede_escuchar(usuario, tenant, canal)


class PanelConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.usuario = None
        self.tenant = None
        self.canales = set()
        consulta = parse_qs(self.scope.get("query_string", b"").decode())
        credencial = tickets.leer((consulta.get("ticket") or [""])[0])
        if credencial is None:
            await self.close(code=CIERRE_SIN_CREDENCIALES)
            return
        self.usuario, self.tenant = await _resolver(*credencial)
        if self.usuario is None:
            await self.close(code=CIERRE_SIN_CREDENCIALES)
            return
        await self.accept()

    async def disconnect(self, code):
        for canal in list(getattr(self, "canales", ())):
            await self.channel_layer.group_discard(grupo(self.tenant.pk, canal), self.channel_name)
        self.canales = set()

    async def receive_json(self, contenido, **kwargs):
        if not isinstance(contenido, dict):
            return
        if "ping" in contenido:
            await self.send_json({"pong": contenido["ping"]})
            return
        canal = contenido.get("suscribir")
        if isinstance(canal, str):
            if canal in self.canales:
                await self.send_json({"suscrito": canal})
            elif await _puede(self.usuario, self.tenant, canal):
                await self.channel_layer.group_add(grupo(self.tenant.pk, canal), self.channel_name)
                self.canales.add(canal)
                await self.send_json({"suscrito": canal})
            else:
                await self.send_json({"error": "SIN_PERMISO", "canal": canal})
            return
        canal = contenido.get("desuscribir")
        if isinstance(canal, str) and canal in self.canales:
            await self.channel_layer.group_discard(grupo(self.tenant.pk, canal), self.channel_name)
            self.canales.discard(canal)

    async def aviso(self, evento):
        """Lo que llega por `group_send` (ver `emitir.py`)."""
        await self.send_json(
            {"canal": evento["canal"], "evento": evento["evento"], "datos": evento.get("datos", {})}
        )
