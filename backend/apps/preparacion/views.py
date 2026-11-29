"""
La pantalla de cocina por HTTP. El tiempo real solo AVISA (ver
`apps/tiempo_real`); los datos se piden siempre aquí, con estos permisos.
"""
from datetime import datetime, time, timedelta

from django.db.models import Prefetch
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.business.aplicar import modulos_activos
from apps.common.permissions import pertenencia_actual, requiere_permiso
from apps.tenancy.viewsets import ExigeNegocioMixin, TenantScopedMixin

from . import maquina, operaciones
from .models import Comanda, Estacion, LineaComanda
from .serializers import ComandaSerializer, EstacionSerializer, TransicionSerializer

MODULO = "cocina"
VER = "preparacion.view_comanda"
CONFIGURAR = "preparacion.change_estacion"

#: Lo que la pantalla muestra: todo lo que no terminó. Lo entregado se va del
#: tablero (está en el historial).
ACTIVOS = (
    Comanda.Estado.PENDIENTE,
    Comanda.Estado.ACEPTADA,
    Comanda.Estado.EN_PREPARACION,
    Comanda.Estado.LISTA,
)


class ExigeModuloCocina(ExigeNegocioMixin):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if MODULO not in modulos_activos(self.obtener_tenant()):
            raise PermissionDenied("La cocina no está activa en este negocio.")


def _puede(request):
    """Un `tiene_permiso` para el serializer, con una sola consulta por petición."""
    if request.user.is_superuser:
        return lambda _codename: True
    pertenencia = pertenencia_actual(request)
    return (lambda c: pertenencia.tiene_permiso(c)) if pertenencia else (lambda _c: False)


class ComandaViewSet(ExigeModuloCocina, TenantScopedMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """
    GET  /api/preparacion/comandas/?estacion=<id>     el tablero (lo no terminado)
    GET  /api/preparacion/comandas/historial/?fecha=  lo del día, con sus tiempos
    POST /api/preparacion/comandas/<id>/transicion/   {destino, version}
    """

    modelo = Comanda
    serializer_class = ComandaSerializer
    pagination_class = None
    lookup_value_regex = r"\d+"

    def get_permissions(self):
        # Mover pide el permiso del DESTINO, que se comprueba en la acción.
        return [requiere_permiso(VER)()]

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "puede": _puede(self.request)}

    def get_queryset(self):
        qs = (
            super()
            .get_queryset()
            .select_related("estacion", "pedido")
            .prefetch_related(Prefetch("lineas", queryset=LineaComanda.objects.order_by("id")))
        )
        estacion = self.request.query_params.get("estacion") or ""
        if estacion.isdigit():
            qs = qs.filter(estacion_id=int(estacion))
        return qs

    def list(self, request, *args, **kwargs):
        # Un tope de seguridad: una cocina con más de 200 comandas abiertas
        # tiene otro problema, y la pantalla no debe caerse por él.
        qs = self.get_queryset().filter(estado__in=ACTIVOS).order_by("recibida_en", "id")[:200]
        return Response(self.get_serializer(qs, many=True).data)

    @action(detail=False, methods=["get"])
    def historial(self, request):
        fecha = parse_date(request.query_params.get("fecha") or "") or timezone.localdate()
        desde = timezone.make_aware(datetime.combine(fecha, time.min))
        qs = (
            self.get_queryset()
            .filter(recibida_en__gte=desde, recibida_en__lt=desde + timedelta(days=1))
            .order_by("-recibida_en", "-id")[:300]
        )
        return Response(self.get_serializer(qs, many=True).data)

    @action(detail=True, methods=["post"])
    def transicion(self, request, pk=None):
        datos = TransicionSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        destino = datos.validated_data["destino"]
        if not _puede(request)(maquina.permiso_para(destino)):
            raise PermissionDenied("No tienes permiso para mover la comanda a ese estado.")
        comanda = self.get_object()
        try:
            comanda = operaciones.transicionar(comanda.pk, destino, datos.validated_data["version"], request.user)
        except operaciones.ErrorComanda as error:
            return Response(error.como_respuesta(), status=status.HTTP_409_CONFLICT)
        return Response(self.get_serializer(self.get_queryset().get(pk=comanda.pk)).data)


class EstacionViewSet(
    ExigeModuloCocina,
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """
    Las estaciones: «Cocina», «Bar», «Parrilla», y qué categorías van a cada una.
    No se borran: tienen comandas. Se desactivan.
    """

    modelo = Estacion
    serializer_class = EstacionSerializer
    pagination_class = None

    def get_permissions(self):
        if self.action == "list":
            return [requiere_permiso(VER)()]
        return [requiere_permiso(CONFIGURAR)()]

    def get_queryset(self):
        return super().get_queryset().prefetch_related("categorias").order_by("orden", "nombre")
