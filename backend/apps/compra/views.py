"""
La API pública de la compra directa, y el webhook de Wompi.

Todo es POST, también lo que solo lee: el puente de la tienda guarda las GET en
la CDN, y ni una tarifa ni el estado de un pago pueden llegar con retraso. La
referencia va en el cuerpo por lo mismo que la cédula en `orders`: que no quede
en los registros de acceso.
"""
import json
import re

from django.conf import settings
from django.http import HttpResponseForbidden, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.business.consulta import puede
from apps.catalog.models import PresentacionProducto
from apps.orders.vistas_tienda import ConsultaClienteThrottle
from apps.tenancy.context import usar_tenant
from apps.tenancy.fields import ClaveDelNegocio
from apps.tenancy.viewsets import ExigeNegocioMixin

from . import operaciones, wompi
from .models import Compra, IntentoPago


class CrearThrottle(ConsultaClienteThrottle):
    scope = "compra_crear"

    def get_rate(self):
        return settings.TASA_COMPRA_CREAR


class LeerThrottle(ConsultaClienteThrottle):
    scope = "compra_leer"

    def get_rate(self):
        return settings.TASA_COMPRA_LEER


# ==========================================================================
# ENTRADA
# ==========================================================================
class ContactoSerializer(serializers.Serializer):
    nombre = serializers.CharField(min_length=3, max_length=120)
    telefono = serializers.CharField(max_length=20)
    correo = serializers.EmailField()

    def validate_telefono(self, valor):
        digitos = re.sub(r"\D", "", valor)
        if not re.fullmatch(r"(57)?3\d{9}", digitos):
            raise serializers.ValidationError("Escribe un celular de 10 dígitos.")
        return digitos[-10:]


class EntregaSerializer(serializers.Serializer):
    modo = serializers.ChoiceField(choices=Compra.Entrega.choices)
    zona = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    direccion = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    barrio = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    indicaciones = serializers.CharField(
        max_length=300, required=False, allow_blank=True, default=""
    )


class ItemSerializer(serializers.Serializer):
    clave = serializers.CharField(max_length=400)
    presentacion_id = ClaveDelNegocio(PresentacionProducto, source="presentacion")
    cantidad = serializers.IntegerField(min_value=1, max_value=99)
    opciones = serializers.ListField(
        child=serializers.IntegerField(), max_length=40, required=False, default=list
    )
    nota = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


class CrearCompraSerializer(serializers.Serializer):
    contacto = ContactoSerializer()
    entrega = EntregaSerializer()
    items = ItemSerializer(many=True, allow_empty=False, max_length=60)
    pago = serializers.ChoiceField(choices=["en_linea", "al_recibir"])
    autoriza_datos = serializers.BooleanField()
    total_visto = serializers.DecimalField(max_digits=12, decimal_places=2)

    def validate_autoriza_datos(self, valor):
        if not valor:
            raise serializers.ValidationError(
                "Necesitamos tu autorización para procesar el pedido."
            )
        return valor


def _campos_con_error(errores) -> dict:
    """Los errores anidados de DRF, planos por campo: así los pinta el formulario."""
    planos = {}
    for campo, detalle in errores.items():
        if campo in ("contacto", "entrega") and isinstance(detalle, dict):
            planos.update({k: str(v[0]) for k, v in detalle.items() if isinstance(v, list) and v})
        elif campo in ("autoriza_datos", "pago") and detalle:
            planos[campo] = str(detalle[0])
    return planos


# ==========================================================================
# VISTAS
# ==========================================================================
class _VistaCompra(ExigeNegocioMixin, APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [LeerThrottle]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not puede(request.tenant, "compra_directa"):
            raise operaciones.ErrorCompra("No disponible.", "NO_EXISTE", 404)

    def handle_exception(self, exc):
        if isinstance(exc, operaciones.ErrorCompra):
            return Response(exc.como_respuesta(), status=exc.estado)
        return super().handle_exception(exc)

    def _compra(self, request) -> Compra:
        compra = (
            Compra.objects.select_related("pedido__cliente", "tenant")
            .filter(referencia=str(request.data.get("referencia") or "")[:60])
            .first()
        )
        if compra is None:
            raise operaciones.ErrorCompra(
                "Revisa el enlace o escríbenos con el número de tu pedido.", "NO_EXISTE", 404
            )
        return compra


class OpcionesView(_VistaCompra):
    def post(self, request):
        return Response(operaciones.opciones(request.tenant))


class CrearView(_VistaCompra):
    throttle_classes = [CrearThrottle]

    def post(self, request):
        if not puede(request.tenant, "acepta_pedidos_online"):
            raise operaciones.ErrorCompra(
                "Ahora no recibimos pedidos por internet.", "CERRADO", 409
            )
        entrada = CrearCompraSerializer(data=request.data, context={"request": request})
        if not entrada.is_valid():
            campos = _campos_con_error(entrada.errors)
            raise operaciones.ErrorCompra(
                "Revisa los datos marcados."
                if campos
                else "Algo de tu pedido ya no está disponible. Quítalo y agrégalo otra vez.",
                "DATOS",
                campos=campos,
            )
        try:
            compra, url = operaciones.crear(request.tenant, entrada.validated_data)
        except serializers.ValidationError as error:
            # La falta de existencias, que `orders` traduce a un 400.
            detalle = error.detail.get("stock") if isinstance(error.detail, dict) else None
            if isinstance(detalle, list):
                detalle = detalle[0] if detalle else None
            raise operaciones.ErrorCompra(
                str(detalle or "No pudimos guardar el pedido."), "SIN_EXISTENCIAS", 409
            ) from error
        return Response({"referencia": compra.referencia, "url_pago": url}, status=201)


class EstadoView(_VistaCompra):
    def post(self, request):
        transaccion = str(request.data.get("transaccion") or "")[:80]
        compra = operaciones.refrescar(self._compra(request), transaccion)
        return Response(operaciones.recibo(compra))


class ReintentarView(_VistaCompra):
    throttle_classes = [CrearThrottle]

    def post(self, request):
        compra = operaciones.refrescar(self._compra(request))
        return Response(
            {"referencia": compra.referencia, "url_pago": operaciones.reintentar(compra)}
        )


# ==========================================================================
# WEBHOOK
# ==========================================================================
@csrf_exempt
@require_POST
def webhook_wompi(request):
    """
    Lo que Wompi avisa. Público: lo único que lo protege es la firma.

    Llega al dominio del backend, sin negocio en la petición: se deduce de la
    referencia, y la firma se comprueba con el secreto de ESE negocio. Así el
    secreto de un cliente no sirve para aprobar los pagos de otro.
    """
    try:
        evento = json.loads(request.body or b"{}")
        datos = evento["data"]["transaction"]
        referencia = str(datos["reference"])
    except (ValueError, KeyError, TypeError):
        return JsonResponse({"ok": False}, status=400)

    intento = (
        IntentoPago.all_tenants.select_related("tenant").filter(referencia=referencia[:80]).first()
    )
    if intento is None:
        # Un cobro que no nació aquí (un datáfono, otro sitio del comercio). Se
        # responde 200 para que Wompi no lo siga reintentando.
        return JsonResponse({"ok": True})

    llaves = wompi.credenciales(operaciones.configuracion(intento.tenant))
    if llaves is None or not wompi.evento_valido(evento, llaves.eventos):
        return HttpResponseForbidden("Firma inválida.")
    with usar_tenant(intento.tenant):
        operaciones.aplicar(intento, datos)
    return JsonResponse({"ok": True})
