"""
Lo que ve la pantalla de cocina. Ningún campo de dinero: la comanda no lo
tiene, y del pedido solo se asoman el número, la mesa y las observaciones.
"""
from rest_framework import serializers

from apps.catalog.models import Categoria
from apps.tenancy.fields import ClaveDelNegocio

from . import maquina
from .models import Comanda, Estacion, LineaComanda
from .operaciones import destinos_posibles


class LineaComandaSerializer(serializers.ModelSerializer):
    cantidad = serializers.SerializerMethodField()

    class Meta:
        model = LineaComanda
        fields = ["id", "nombre", "cantidad", "opciones", "nota"]

    def get_cantidad(self, obj):
        # 2.00 → 2: en la cocina se cuentan platos, no kilos.
        return int(obj.cantidad) if obj.cantidad == int(obj.cantidad) else float(obj.cantidad)


class ComandaSerializer(serializers.ModelSerializer):
    estacion_nombre = serializers.CharField(source="estacion.nombre", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    observaciones = serializers.SerializerMethodField()
    comensal = serializers.SerializerMethodField()
    lineas = LineaComandaSerializer(many=True, read_only=True)
    acciones = serializers.SerializerMethodField()

    class Meta:
        model = Comanda
        fields = [
            "id",
            "numero",
            "pedido",
            "etiqueta_origen",
            "comensal",
            "estacion",
            "estacion_nombre",
            "estado",
            "estado_display",
            "version",
            "recibida_en",
            "aceptada_en",
            "iniciada_en",
            "lista_en",
            "entregada_en",
            "observaciones",
            "lineas",
            "acciones",
        ]

    def get_observaciones(self, obj):
        return obj.pedido.observaciones or ""

    def get_comensal(self, obj):
        return (obj.pedido.contexto or {}).get("nombre_comensal", "")

    def get_acciones(self, obj):
        """
        Los botones que ESTA persona puede pulsar en esta comanda. Se calculan
        aquí para que la pantalla no repita la regla de permisos: si el
        servidor no lo ofrece, no hay botón.
        """
        puede = self.context.get("puede", lambda _codename: False)
        return [d for d in destinos_posibles(obj) if puede(maquina.permiso_para(d))]


class TransicionSerializer(serializers.Serializer):
    destino = serializers.ChoiceField(choices=list(maquina.TRANSICIONES))
    version = serializers.IntegerField(min_value=1)


class EstacionSerializer(serializers.ModelSerializer):
    categorias = serializers.ListField(
        child=ClaveDelNegocio(Categoria), required=False, write_only=True
    )

    class Meta:
        model = Estacion
        fields = ["id", "nombre", "categorias", "activo", "orden"]
        validators = []

    def to_representation(self, instance):
        datos = super().to_representation(instance)
        datos["categorias"] = [c.pk for c in instance.categorias.all()]
        return datos

    def validate_nombre(self, valor):
        valor = " ".join(valor.split())
        repetida = Estacion.objects.filter(nombre__iexact=valor)
        if self.instance is not None:
            repetida = repetida.exclude(pk=self.instance.pk)
        if repetida.exists():
            raise serializers.ValidationError("Ya hay una estación con ese nombre.")
        return valor

    def create(self, datos):
        categorias = datos.pop("categorias", [])
        estacion = super().create(datos)
        estacion.categorias.set(categorias)
        return estacion

    def update(self, instance, datos):
        categorias = datos.pop("categorias", None)
        estacion = super().update(instance, datos)
        if categorias is not None:
            estacion.categorias.set(categorias)
        return estacion
