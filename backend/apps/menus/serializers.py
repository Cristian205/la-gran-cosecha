"""
Cómo ve la tienda un menú.

Solo lectura en esta fase. Lo que se escribe —armar, publicar, duplicar— llega
con el editor del panel en la fase 3.
"""
from rest_framework import serializers

from . import vigencia
from .models import ItemMenu, Menu


class ItemMenuPublicoSerializer(serializers.ModelSerializer):
    """
    Un plato del menú tal como lo ve el comensal.

    Aplana lo que la tienda necesita del producto para no obligarla a cruzar
    el menú con el catálogo. Los grupos de opciones salen del mismo serializer
    que usa la ficha del producto, para que el plato se elija igual desde el
    menú y desde la carta.
    """

    producto_id = serializers.IntegerField(source="presentacion.producto_id")
    nombre = serializers.CharField(source="presentacion.producto.nombre_producto")
    slug = serializers.CharField(source="presentacion.producto.slug")
    presentacion = serializers.SerializerMethodField()
    descripcion = serializers.SerializerMethodField()
    imagen_url = serializers.SerializerMethodField()
    imagen_alt = serializers.SerializerMethodField()
    etiquetas = serializers.ListField(source="presentacion.producto.etiquetas")
    ingredientes = serializers.ListField(source="presentacion.producto.ingredientes")
    alergenos = serializers.ListField(source="presentacion.producto.alergenos")
    destacado = serializers.BooleanField(source="presentacion.producto.destacado")
    categoria = serializers.CharField(source="presentacion.producto.categoria.nombre_categoria")
    precio = serializers.DecimalField(
        source="precio_vigente", max_digits=12, decimal_places=2
    )
    precio_catalogo = serializers.DecimalField(
        source="presentacion.precio_unitario", max_digits=12, decimal_places=2
    )
    disponibles = serializers.IntegerField(allow_null=True)
    disponible = serializers.BooleanField(source="esta_disponible")
    grupos_opciones = serializers.SerializerMethodField()

    class Meta:
        model = ItemMenu
        fields = [
            "id",
            "producto_id",
            "nombre",
            "slug",
            "presentacion",
            "descripcion",
            "imagen_url",
            "imagen_alt",
            "etiquetas",
            "ingredientes",
            "alergenos",
            "destacado",
            "categoria",
            "precio",
            "precio_catalogo",
            "disponibles",
            "disponible",
            "grupos_opciones",
        ]

    def get_presentacion(self, obj):
        # «Porción», «Unidad»… Solo se muestra si el producto tiene más de una
        # forma de venderse; la tienda decide. Aquí se entrega el nombre tal cual.
        return obj.presentacion.nombre_presentacion

    def get_descripcion(self, obj):
        return obj.descripcion or obj.presentacion.producto.descripcion

    def get_imagen_url(self, obj):
        imagen = obj.presentacion.imagen or obj.presentacion.producto.imagen
        if not imagen:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(imagen.url) if request else imagen.url

    def get_imagen_alt(self, obj):
        producto = obj.presentacion.producto
        return producto.imagen_alt or producto.nombre_producto

    def get_grupos_opciones(self, obj):
        from apps.catalog.serializers import ProductoSerializer  # noqa: PLC0415

        return ProductoSerializer().get_grupos_opciones(obj.presentacion.producto)


class MenuPublicoSerializer(serializers.ModelSerializer):
    estado_publico = serializers.SerializerMethodField()
    se_puede_pedir = serializers.SerializerMethodField()
    imagen_url = serializers.SerializerMethodField()
    items = serializers.SerializerMethodField()

    class Meta:
        model = Menu
        fields = [
            "id",
            "nombre",
            "descripcion",
            "imagen_url",
            "tipo",
            "fecha",
            "hora_inicio",
            "hora_fin",
            "estado_publico",
            "se_puede_pedir",
            "items",
        ]

    def get_estado_publico(self, obj):
        return vigencia.estado_publico(obj, self.context.get("ahora"))

    def get_se_puede_pedir(self, obj):
        return vigencia.se_puede_pedir(obj, self.context.get("ahora"))

    def get_imagen_url(self, obj):
        if not obj.imagen:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(obj.imagen.url) if request else obj.imagen.url

    def get_items(self, obj):
        # Un plato cuyo producto o presentación se desactivó en el catálogo
        # deja de ofrecerse en el menú, sin tener que editar el menú.
        items = [
            i
            for i in obj.items.all()
            if i.presentacion.estado_presentacion and i.presentacion.producto.estado_producto
        ]
        return ItemMenuPublicoSerializer(items, many=True, context=self.context).data
