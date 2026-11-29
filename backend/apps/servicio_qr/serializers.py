"""
Lo que entra desde la mesa y lo que ve el panel de las mesas.

Los de entrada solo comprueban TIPOS. Las reglas (que el plato esté en el menú
de hoy, que las opciones sean suyas, que alcance el cupo) viven en
`operaciones`, porque la confirmación tiene que volver a aplicarlas con las
filas bloqueadas y no puede depender de un serializer.
"""
from django.utils.text import slugify
from rest_framework import serializers

from apps.inventory.models import Ubicacion
from apps.reservations.models import Recurso
from apps.tenancy.fields import ClaveDelNegocio

from .models import MAX_UNIDADES_POR_LINEA, EventoPuntoQR


# ==========================================================================
# MESA (público)
# ==========================================================================
class LineaEntradaSerializer(serializers.Serializer):
    item = serializers.IntegerField(min_value=1)
    cantidad = serializers.IntegerField(min_value=1, max_value=MAX_UNIDADES_POR_LINEA, default=1)
    opciones = serializers.ListField(
        child=serializers.IntegerField(min_value=1), max_length=30, default=list
    )
    nota = serializers.CharField(max_length=200, allow_blank=True, default="")


class LineaCambioSerializer(serializers.Serializer):
    cantidad = serializers.IntegerField(min_value=1, max_value=MAX_UNIDADES_POR_LINEA, required=False)
    opciones = serializers.ListField(
        child=serializers.IntegerField(min_value=1), max_length=30, required=False
    )
    nota = serializers.CharField(max_length=200, allow_blank=True, required=False)


class DatosBorradorSerializer(serializers.Serializer):
    nombre_comensal = serializers.CharField(max_length=60, allow_blank=True, required=False)
    observaciones = serializers.CharField(max_length=300, allow_blank=True, required=False)


class ConfirmarSerializer(serializers.Serializer):
    version = serializers.IntegerField(min_value=1)


# ==========================================================================
# PANEL
# ==========================================================================
class MesaSerializer(serializers.ModelSerializer):
    """
    Una mesa: es un `reservations.Recurso`. La lista de mesas es UNA, la usen
    las reservas o los QR; esta vista solo le añade lo que el QR necesita.
    """

    codigo = serializers.SlugField(max_length=40, required=False)
    ubicacion = ClaveDelNegocio(Ubicacion, required=False, allow_null=True)
    ubicacion_nombre = serializers.CharField(source="ubicacion.nombre", read_only=True, default=None)
    qr = serializers.SerializerMethodField()
    estado = serializers.SerializerMethodField()

    class Meta:
        model = Recurso
        fields = [
            "id",
            "codigo",
            "nombre",
            "zona",
            "capacidad",
            "ubicacion",
            "ubicacion_nombre",
            "activo",
            "orden",
            "qr",
            "estado",
        ]
        # La unicidad (negocio, código) se comprueba a mano: el negocio no es
        # un campo del serializer y DRF no sabría armar ese validador.
        validators = []

    def validate_nombre(self, valor):
        valor = " ".join(valor.split())
        if not valor:
            raise serializers.ValidationError("Ponle un nombre a la mesa.")
        return valor

    def validate(self, datos):
        if not datos.get("codigo") and self.instance is None:
            datos["codigo"] = slugify(datos.get("nombre", ""))[:40]
        codigo = datos.get("codigo")
        if codigo:
            repetida = Recurso.objects.filter(codigo=codigo)
            if self.instance is not None:
                repetida = repetida.exclude(pk=self.instance.pk)
            if repetida.exists():
                raise serializers.ValidationError(
                    {"codigo": f"Ya hay una mesa con el código «{codigo}»."}
                )
        if self.instance is None and not codigo:
            raise serializers.ValidationError({"codigo": "Escribe un código para la mesa."})
        return datos

    def get_qr(self, obj):
        punto = getattr(obj, "punto_qr", None)
        if punto is None:
            return None
        url = self.context.get("urls", {}).get(punto.pk)
        return {
            "id": punto.pk,
            "activo": punto.activo,
            "ruta": punto.ruta(),
            "url": url,
            "rotado_en": punto.rotado_en,
        }

    def get_estado(self, obj):
        return self.context.get("estados", {}).get(
            obj.pk, {"estado": "LIBRE", "sesion": None, "pedidos": 0, "total": "0", "desde": None}
        )


class EventoPuntoQRSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(source="get_tipo_display")
    usuario = serializers.CharField(source="usuario.nombre_usuario", default=None)

    class Meta:
        model = EventoPuntoQR
        fields = ["id", "tipo", "tipo_display", "usuario", "fecha"]
