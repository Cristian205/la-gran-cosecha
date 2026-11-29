"""POST /api/tiempo-real/ticket/ — el pase de 60 segundos para abrir el socket."""
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.tenancy.viewsets import ExigeNegocioMixin

from . import tickets


class TicketView(ExigeNegocioMixin, APIView):
    """
    Quien pide el ticket tiene que estar autenticado y pertenecer al negocio
    de la petición (`ExigeNegocioMixin`). Qué canales puede escuchar se decide
    después, canal por canal, al suscribirse.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        tenant = self.obtener_tenant()
        return Response(
            {"ticket": tickets.emitir(request.user.pk, tenant.pk), "vigencia": tickets.VIGENCIA_SEGUNDOS}
        )
