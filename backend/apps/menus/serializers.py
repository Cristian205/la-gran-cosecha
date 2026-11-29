"""
Cómo ve la tienda un menú.

Dos familias: la PÚBLICA (lo que ve el comensal, sin lo vendido ni el estado
interno) y la del PANEL (lo que administra el negocio).
"""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework import serializers

from apps.catalog.models import PresentacionProducto
from apps.inventory.models import Ubicacion
from apps.tenancy.fields import ClaveDelNegocio

from . import vigencia
from .models import EventoMenu, ItemMenu, Menu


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


# ==========================================================================
# PANEL
# ==========================================================================
class ItemMenuPanelSerializer(serializers.ModelSerializer):
    """
    Un plato del menú como lo edita el panel: con lo vendido y lo que queda.

    `vendidos` es de solo lectura: lo mueven las confirmaciones de pedidos, no
    una persona. Y el cupo no puede bajar de lo ya vendido: dejaría un menú
    que la base de datos rechaza y, peor, una promesa a clientes que ya
    pidieron.
    """

    menu = ClaveDelNegocio(Menu)
    presentacion = ClaveDelNegocio(PresentacionProducto)
    producto_id = serializers.IntegerField(source="presentacion.producto_id", read_only=True)
    producto_nombre = serializers.CharField(
        source="presentacion.producto.nombre_producto", read_only=True
    )
    presentacion_nombre = serializers.CharField(
        source="presentacion.nombre_presentacion", read_only=True
    )
    categoria_nombre = serializers.CharField(
        source="presentacion.producto.categoria.nombre_categoria", read_only=True
    )
    imagen_url = serializers.SerializerMethodField()
    precio_catalogo = serializers.DecimalField(
        source="presentacion.precio_unitario", max_digits=12, decimal_places=2, read_only=True
    )
    precio_vigente = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    disponibles = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = ItemMenu
        fields = [
            "id",
            "menu",
            "presentacion",
            "producto_id",
            "producto_nombre",
            "presentacion_nombre",
            "categoria_nombre",
            "imagen_url",
            "precio",
            "precio_catalogo",
            "precio_vigente",
            "cupo",
            "vendidos",
            "disponibles",
            "agotado",
            "descripcion",
            "orden",
        ]
        read_only_fields = ["vendidos", "agotado"]
        # La unicidad (un plato una vez por menú) la valida `validate` con un
        # mensaje propio; el validador automático de DRF exigiría además los
        # dos campos en cada PATCH.
        validators = []

    def get_imagen_url(self, obj):
        imagen = obj.presentacion.imagen or obj.presentacion.producto.imagen
        if not imagen:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(imagen.url) if request else imagen.url

    def validate(self, attrs):
        if self.instance is not None and "menu" in attrs and attrs["menu"] != self.instance.menu:
            raise serializers.ValidationError(
                {"menu": "Un plato no se cambia de menú: quítalo y agrégalo al otro."}
            )
        menu = attrs.get("menu", getattr(self.instance, "menu", None))
        presentacion = attrs.get("presentacion")

        if presentacion is not None:
            if not (presentacion.estado_presentacion and presentacion.producto.estado_producto):
                raise serializers.ValidationError(
                    {"presentacion": "Ese producto está desactivado en el catálogo."}
                )
            repetido = ItemMenu.objects.filter(menu=menu, presentacion=presentacion)
            if self.instance is not None:
                repetido = repetido.exclude(pk=self.instance.pk)
            if repetido.exists():
                raise serializers.ValidationError({"presentacion": "Ese plato ya está en el menú."})

        cupo = attrs.get("cupo", getattr(self.instance, "cupo", None))
        vendidos = getattr(self.instance, "vendidos", 0)
        if cupo is not None and cupo < vendidos:
            raise serializers.ValidationError(
                {"cupo": f"Ya se vendieron {vendidos}: el cupo no puede ser menor."}
            )
        precio = attrs.get("precio")
        if precio is not None and precio < 0:
            raise serializers.ValidationError({"precio": "El precio no puede ser negativo."})
        return attrs


class MenuPanelSerializer(serializers.ModelSerializer):
    """
    Un menú como lo administra el panel.

    `estado` no se escribe aquí: se cambia con las acciones (publicar, pausar…)
    para que cada cambio pase por sus reglas y deje rastro.
    """

    ubicacion = ClaveDelNegocio(Ubicacion, allow_null=True, required=False)
    ubicacion_nombre = serializers.CharField(source="ubicacion.nombre", read_only=True, default=None)
    imagen_url = serializers.SerializerMethodField()
    publicado_por_nombre = serializers.CharField(
        source="publicado_por.nombre_usuario", read_only=True, default=None
    )
    duplicado_de_nombre = serializers.SerializerMethodField()
    #: Solo para los que rigen hoy: ABIERTO, PAUSADO, PROXIMO o CERRADO.
    #: Nulo los demás días, donde la pregunta no tiene sentido.
    estado_publico = serializers.SerializerMethodField()
    #: Publicado y todavía por llegar: lo que el panel enseña como «Programado».
    programado = serializers.SerializerMethodField()
    items = ItemMenuPanelSerializer(many=True, read_only=True)

    class Meta:
        model = Menu
        fields = [
            "id",
            "nombre",
            "descripcion",
            "imagen_url",
            "tipo",
            "fecha",
            "dias_semana",
            "hora_inicio",
            "hora_fin",
            "prioridad",
            "ubicacion",
            "ubicacion_nombre",
            "estado",
            "estado_publico",
            "programado",
            "publicado_por_nombre",
            "fecha_publicacion",
            "duplicado_de",
            "duplicado_de_nombre",
            "items",
            "fecha_creacion",
            "fecha_actualizacion",
        ]
        read_only_fields = [
            "estado",
            "duplicado_de",
            "fecha_publicacion",
            "fecha_creacion",
            "fecha_actualizacion",
        ]

    def get_imagen_url(self, obj):
        if not obj.imagen:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(obj.imagen.url) if request else obj.imagen.url

    def get_duplicado_de_nombre(self, obj):
        return str(obj.duplicado_de) if obj.duplicado_de_id else None

    def get_estado_publico(self, obj):
        if obj.estado not in vigencia.VISIBLES:
            return None
        if not vigencia.rige_el_dia(obj, timezone.localdate()):
            return None
        return vigencia.estado_publico(obj)

    def get_programado(self, obj):
        return (
            obj.estado == Menu.Estado.PUBLICADO
            and obj.tipo == Menu.Tipo.DIARIO
            and obj.fecha is not None
            and obj.fecha > timezone.localdate()
        )

    def validate_nombre(self, valor):
        valor = " ".join((valor or "").split())
        if not valor:
            raise serializers.ValidationError("Escribe el nombre del menú.")
        return valor

    def validate(self, attrs):
        # Cambiar de tipo limpia lo que el otro tipo no usa: un menú que pasa
        # a recurrente pierde su fecha, y uno que pasa a diario, sus días.
        if attrs.get("tipo") == Menu.Tipo.RECURRENTE:
            attrs["fecha"] = None
        elif attrs.get("tipo") == Menu.Tipo.DIARIO:
            attrs["dias_semana"] = []

        # Las reglas de forma (fecha según el tipo, franja en orden, días
        # válidos) viven en `Menu.clean()` y se aplican al menú TAL COMO
        # QUEDARÁ, para que un PATCH parcial se valide igual que un alta.
        def valor(campo, defecto=None):
            return attrs.get(campo, getattr(self.instance, campo, defecto))

        borrador = Menu(
            nombre=valor("nombre", ""),
            tipo=valor("tipo", Menu.Tipo.DIARIO),
            fecha=valor("fecha"),
            dias_semana=valor("dias_semana", []),
            hora_inicio=valor("hora_inicio"),
            hora_fin=valor("hora_fin"),
        )
        try:
            borrador.clean()
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        return attrs


class DuplicarSerializer(serializers.Serializer):
    fecha = serializers.DateField(required=False, allow_null=True)
    nombre = serializers.CharField(max_length=120, required=False, allow_blank=True)


class EventoMenuSerializer(serializers.ModelSerializer):
    usuario_nombre = serializers.CharField(
        source="usuario.nombre_usuario", read_only=True, default=None
    )
    tipo_nombre = serializers.CharField(source="get_tipo_display", read_only=True)

    class Meta:
        model = EventoMenu
        fields = ["id", "tipo", "tipo_nombre", "descripcion", "datos", "usuario_nombre", "fecha"]
