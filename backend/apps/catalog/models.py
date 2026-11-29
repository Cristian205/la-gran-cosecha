from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models, transaction
from django.utils.text import slugify

from apps.tenancy.almacenamiento import ruta_categoria, ruta_presentacion, ruta_producto
from apps.tenancy.models import ModeloConTenant


# ==========================================================================
# SLUGS
# ==========================================================================
def generar_slug_unico(modelo, texto, tenant_id, excluir_pk=None, maximo=50):
    """
    Slug único dentro del negocio, derivado del nombre.

    Los slugs son por tenant, no globales: dos negocios pueden vender ambos un
    "mango" y cada uno merece /productos/mango. El sufijo numérico solo aparece
    cuando hay choque real dentro del mismo negocio.

    `slugify` puede devolver cadena vacía si el nombre es todo signos o está en
    un alfabeto que no translitera; en ese caso se cae a un identificador
    genérico antes que dejar el campo en blanco y romper la URL.
    """
    base = slugify(texto)[:maximo] or "sin-nombre"
    candidato = base

    # `all_tenants` y no `objects`: aquí el negocio ya viene dado por
    # parámetro, así que filtrar es explícito y no debe depender de que haya un
    # contexto declarado — este código corre también desde una migración.
    hermanos = modelo.all_tenants.filter(tenant=tenant_id)
    if excluir_pk:
        hermanos = hermanos.exclude(pk=excluir_pk)

    sufijo = 2
    while hermanos.filter(slug=candidato).exists():
        candidato = f"{base}-{sufijo}"
        sufijo += 1

    return candidato


# ==========================================================================
# 1. CATEGORÍA
# ==========================================================================
class Categoria(ModeloConTenant):
    # La unicidad pasa a ser (tenant, nombre): dos negocios tienen que poder
    # llamar "Ofertas" a una categoría cada uno. Ver Meta.constraints.
    nombre_categoria = models.CharField(max_length=150)
    slug = models.SlugField(max_length=160, blank=True)
    estado_categoria = models.BooleanField(default=True)
    abreviatura = models.CharField(max_length=50)
    orden = models.PositiveIntegerField(default=0)
    imagen = models.ImageField(upload_to=ruta_categoria, blank=True, null=True)
    # Copy publicitario opcional para la vidriera de Inicio (ver
    # CategoriasDestacadas variante "vidriera" en la tienda). Vacío por
    # defecto: un negocio que no los llena sigue viendo el tile simple de
    # siempre, no una tarjeta con huecos en blanco.
    subtitulo = models.CharField(max_length=160, blank=True, default="")
    cta_texto = models.CharField(max_length=60, blank=True, default="")

    # --- SEO de la página /tienda/<slug> -------------------------------------
    # Todo opcional: vacío, la tienda arma el título, la descripción y la
    # introducción con los datos reales de la categoría (cuántos productos,
    # cuáles, por qué unidades se venden). Se llenan solo para decir algo que
    # el catálogo no sabe: a quién se le vende, cómo se trabaja.
    descripcion = models.TextField(max_length=1200, blank=True, default="")
    seo_titulo = models.CharField(max_length=70, blank=True, default="")
    seo_descripcion = models.CharField(max_length=160, blank=True, default="")
    #: [{"pregunta": "...", "respuesta": "..."}], en el orden en que se muestran.
    preguntas_frecuentes = models.JSONField(default=list, blank=True)

    fecha_creacion = models.DateTimeField(auto_now_add=True)
    fecha_actualizacion = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "ui_categoria"
        verbose_name_plural = "Categorías"
        ordering = ["orden", "nombre_categoria"]
        indexes = [
            models.Index(fields=["tenant", "nombre_categoria"], name="ui_categori_tenant_nombre_idx"),
            models.Index(fields=["tenant", "orden"], name="ui_categori_tenant_orden_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "nombre_categoria"], name="catalog_categoria_unica_por_negocio"
            ),
            models.UniqueConstraint(
                fields=["tenant", "slug"], name="catalog_categoria_slug_unico_por_negocio"
            ),
        ]

    def __str__(self):
        return self.nombre_categoria

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = generar_slug_unico(Categoria, self.nombre_categoria, self.tenant_id)
        super().save(*args, **kwargs)


# ==========================================================================
# 2. UNIDAD DE MEDIDA
# ==========================================================================
class UnidadMedida(ModeloConTenant):
    # Sin esto, dos negocios no podrían tener ambos un "Kilogramo".
    nombre_unidad = models.CharField(max_length=100)
    abreviatura_unidad = models.CharField(max_length=10)
    estado_unidad = models.BooleanField(default=True)

    class Meta:
        db_table = "ui_unidadmedida"
        verbose_name_plural = "Unidades de Medida"
        ordering = ["nombre_unidad"]
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "nombre_unidad"], name="catalog_unidad_unica_por_negocio"
            )
        ]

    def __str__(self):
        return f"{self.nombre_unidad} ({self.abreviatura_unidad})"


# ==========================================================================
# 3. PRODUCTO
# ==========================================================================
class Producto(ModeloConTenant):
    # El código deja de ser único globalmente: cada negocio lleva su propia
    # numeración, así que "FRU-001" existe una vez por negocio.
    codigo_producto = models.CharField(max_length=50, editable=False)
    nombre_producto = models.CharField(max_length=200)
    slug = models.SlugField(max_length=220, blank=True)

    estado_producto = models.BooleanField(default=True)
    permite_fraccion = models.BooleanField(default=False)

    # El producto lleva cuenta de sus existencias. Nace en False para TODOS los
    # productos que ya existen: encender el inventario no puede empezar a
    # rechazar pedidos de un catálogo cuyo stock nadie ha cargado todavía. Se
    # activa producto a producto —o de golpe desde el panel— cuando el negocio
    # ya ha contado. Desde la fase 9 el preset propone el valor inicial.
    controla_stock = models.BooleanField(default=False)

    # Lo lee el lector del POS y también la búsqueda del panel. Va en el
    # producto y no en la presentación porque identifica el artículo, no su
    # empaque; el código de la caja de 12, cuando el negocio lo necesite, es un
    # atributo de la presentación.
    codigo_barras = models.CharField(max_length=64, blank=True, db_index=True)

    imagen = models.ImageField(upload_to=ruta_producto, blank=True, null=True)

    # Texto corto que la tienda muestra en la ficha del producto y que también
    # alimenta los datos estructurados para Google. Opcional: sin él la ficha
    # queda como siempre.
    descripcion = models.CharField(max_length=500, blank=True, default="")

    # --- SEO de la ficha /productos/<slug> ----------------------------------
    # Opcionales a propósito: vacíos, la tienda los genera con las
    # presentaciones reales (variedades, unidades, precios) — ver
    # `frontend/tienda/src/lib/seo.ts`. Solo hacen falta para afinar una ficha
    # concreta, no para que funcione.
    seo_titulo = models.CharField(max_length=70, blank=True, default="")
    seo_descripcion = models.CharField(max_length=160, blank=True, default="")
    #: Texto alternativo de la foto principal; vacío = nombre y variedad.
    imagen_alt = models.CharField(max_length=125, blank=True, default="")
    #: La búsqueda por la que debería encontrarse esta ficha («mango tommy»).
    #: No se pinta en ninguna parte: guía al redactar y la usa el indicador
    #: de estado SEO del panel.
    palabra_clave = models.CharField(max_length=80, blank=True, default="")

    # --- Ficha descriptiva -------------------------------------------------
    # Ninguno de estos campos es «de restaurante»: una tienda de cosmética
    # también declara ingredientes y alérgenos, y cualquier negocio destaca
    # productos. Vacíos por defecto, así que los catálogos que ya existen no
    # cambian.

    #: Lista cerrada (ver `ETIQUETAS`), para que la tienda pinte cada una con
    #: su estilo. «Más vendido» NO está aquí a propósito: sale de las ventas
    #: (`orders/analitica.py`). Marcarlo a mano sería una afirmación que nadie
    #: comprueba.
    ETIQUETAS = (
        ("recomendado", "Recomendado"),
        ("nuevo", "Nuevo"),
        ("picante", "Picante"),
        ("vegetariano", "Vegetariano"),
        ("vegano", "Vegano"),
        ("sin_gluten", "Sin gluten"),
    )
    etiquetas = models.JSONField(default=list, blank=True, db_default=[])
    #: ["arroz", "pollo", "papa criolla"]. Lista y no texto para poder
    #: mostrarla como chips y buscar por ingrediente sin partir cadenas.
    ingredientes = models.JSONField(default=list, blank=True, db_default=[])
    alergenos = models.JSONField(default=list, blank=True, db_default=[])
    #: Lo que la tienda presenta aparte, con un tratamiento visual propio
    #: («Platos destacados»), y no como una tarjeta más de la rejilla.
    destacado = models.BooleanField(default=False, db_default=False)

    categoria = models.ForeignKey(
        Categoria, on_delete=models.PROTECT, related_name="productos"
    )

    orden = models.PositiveIntegerField(editable=False)

    tipo_cantidad = models.CharField(
        max_length=20,
        choices=[("entero", "Entero"), ("medio", "Medio"), ("cuarto", "Cuartos")],
        default="entero",
    )

    unidad_base = models.ForeignKey(
        UnidadMedida,
        on_delete=models.PROTECT,
        related_name="productos_base",
        null=True,
        blank=True,
    )

    fecha_creacion = models.DateTimeField(auto_now_add=True)
    fecha_actualizacion = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "ui_producto"
        ordering = ["orden", "nombre_producto"]
        indexes = [
            models.Index(fields=["tenant", "nombre_producto"], name="ui_producto_tenant_nombre_idx"),
            models.Index(fields=["tenant", "codigo_producto"], name="ui_producto_tenant_codigo_idx"),
            models.Index(fields=["tenant", "orden"], name="ui_producto_tenant_orden_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "codigo_producto"], name="catalog_producto_codigo_unico_por_negocio"
            ),
            models.UniqueConstraint(
                fields=["tenant", "slug"], name="catalog_producto_slug_unico_por_negocio"
            ),
        ]

    def __str__(self):
        return f"{self.codigo_producto}-{self.nombre_producto}"

    def clean(self):
        super().clean()
        validas = {codigo for codigo, _ in self.ETIQUETAS}
        desconocidas = set(self.etiquetas or []) - validas
        if desconocidas:
            raise ValidationError(
                {"etiquetas": f"Etiquetas desconocidas: {', '.join(sorted(desconocidas))}."}
            )
        for campo in ("ingredientes", "alergenos"):
            valor = getattr(self, campo)
            if not isinstance(valor, list) or not all(isinstance(v, str) for v in valor):
                raise ValidationError({campo: "Debe ser una lista de textos."})

    def save(self, *args, **kwargs):
        """
        Genera `orden`, `codigo_producto` y `slug` por negocio.

        Cambia respecto al original en dos cosas. La primera es el ámbito: la
        numeración era un barrido global de la tabla, así que el segundo
        negocio habría continuado la cuenta del primero. Ahora cada uno empieza
        en 001.

        La segunda es la carrera. El código original leía el máximo y escribía
        sin bloqueo: dos altas simultáneas en la misma categoría calculaban el
        mismo consecutivo y una de las dos moría contra el índice único. Se
        bloquea la fila de la categoría, que es la granularidad natural del
        contador y no serializa el catálogo entero.
        """
        # Antes que nada: sin tenant no se puede numerar por negocio.
        self.asegurar_tenant()

        with transaction.atomic():
            if not self.pk:
                # `all_tenants` con filtro explícito: la numeración es del
                # negocio de este producto, se declare o no un contexto.
                del_negocio = Producto.all_tenants.filter(tenant=self.tenant_id)

                # Bloquea el contador de esta categoría hasta el commit.
                categoria = Categoria.all_tenants.select_for_update().get(
                    pk=self.categoria_id
                )

                ultimo = del_negocio.order_by("-orden").first()
                self.orden = (ultimo.orden + 1) if ultimo else 1

                abrev = categoria.abreviatura.upper()
                consecutivo = del_negocio.filter(categoria=categoria).count() + 1
                nuevo_codigo = f"{abrev}-{consecutivo:03d}"

                while del_negocio.filter(codigo_producto=nuevo_codigo).exists():
                    consecutivo += 1
                    nuevo_codigo = f"{abrev}-{consecutivo:03d}"

                self.codigo_producto = nuevo_codigo

            if not self.slug:
                self.slug = generar_slug_unico(
                    Producto, self.nombre_producto, self.tenant_id, excluir_pk=self.pk
                )

            super().save(*args, **kwargs)


# ==========================================================================
# 4. PRESENTACIÓN PRODUCTO
# ==========================================================================
class PresentacionProducto(ModeloConTenant):
    tenant_heredado_de = "producto"

    producto = models.ForeignKey(
        Producto, on_delete=models.CASCADE, related_name="presentaciones"
    )
    nombre_presentacion = models.CharField(max_length=200)

    unidad_venta = models.ForeignKey(
        UnidadMedida, on_delete=models.CASCADE, related_name="presentaciones_venta"
    )

    factor_conversion = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        default=1,
        validators=[MinValueValidator(0.0001)],
    )
    precio_unitario = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(0)]
    )
    unidad_manual = models.CharField(max_length=20, blank=True, null=True)
    estado_presentacion = models.BooleanField(default=True)

    # En qué se diferencia esta presentación de las otras del mismo producto:
    # {"talla": "M", "color": "negro"} en una boutique, {"empaque": "caja 100"}
    # en una ferretería. Es JSON y no una tabla por tipo de negocio porque los
    # ejes los declara el negocio, no el código: crear `ProductoBoutique` con
    # columnas de talla y color obligaría a una migración por cada sector nuevo,
    # que es exactamente lo que esta plataforma no puede permitirse.
    #
    # Quién lo valida: desde la fase 9, el `esquema_atributos` del perfil del
    # negocio. Hasta entonces se guarda libre y solo se muestra.
    #
    # Cuándo dejará de ser JSON: el día que haya que FILTRAR el catálogo público
    # por talla con paginación. Buscar puntualmente dentro de un JSONB va bien;
    # recorrerlos todos para paginar, no. El disparador es esa consulta, no una
    # intuición.
    atributos = models.JSONField(default=dict, blank=True)

    # Cómo se ve ESTA presentación: el bulto no es la libra, y la caja de 20
    # no es la unidad. Opcional: sin ella, la tienda muestra la foto del
    # producto. La ficha la usa como galería —elegir la presentación cambia
    # la foto— y el pedido la guarda en la línea.
    imagen = models.ImageField(upload_to=ruta_presentacion, blank=True, null=True)

    # Desde cuánto y de cuánto en cuánto se pide ESTA presentación. Antes era
    # una regla del producto (`Producto.tipo_cantidad`), y no alcanzaba: el
    # kilo de papa se vende de 0,5 en 0,5 y el bulto de la misma papa, entero.
    # Las reglas y su validación viven en `catalog/cantidades.py`.
    # Dos decimales como tope porque es lo que guarda `DetallePedido.cantidad`.
    cantidad_minima = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("1")
    )
    incremento_cantidad = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("1")
    )
    decimales_cantidad = models.PositiveSmallIntegerField(default=0)

    # Posición dentro del producto: la tienda y el panel la respetan. El
    # desempate por id mantiene el orden de alta de las que comparten número.
    orden = models.PositiveIntegerField(default=0)

    # Concurrencia optimista: quien edita manda la versión que leyó y, si
    # alguien guardó entre medias, recibe un 409 en vez de pisar el cambio
    # ajeno. Un entero y no `fecha_actualizacion` porque comparar fechas que
    # han dado la vuelta por JSON depende de la precisión de cada base.
    version = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "ui_presentacionproducto"
        unique_together = ["producto", "nombre_presentacion", "unidad_venta"]
        ordering = ["orden", "id"]
        indexes = [
            models.Index(fields=["producto"]),
            models.Index(fields=["producto", "orden"], name="ui_present_producto_orden_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(cantidad_minima__gt=0),
                name="catalog_presentacion_minima_positiva",
            ),
            models.CheckConstraint(
                condition=models.Q(incremento_cantidad__gt=0),
                name="catalog_presentacion_incremento_positivo",
            ),
            models.CheckConstraint(
                condition=models.Q(decimales_cantidad__lte=2),
                name="catalog_presentacion_decimales_maximo",
            ),
        ]

    def save(self, *args, **kwargs):
        # Toda escritura de una fila existente sube la versión, también las
        # parciales (`update_fields`), para que la detección de conflictos no
        # dependa de por qué camino se guardó.
        if self.pk:
            self.version = (self.version or 0) + 1
            campos = kwargs.get("update_fields")
            if campos is not None:
                kwargs["update_fields"] = {*campos, "version"}
        super().save(*args, **kwargs)

    def __str__(self):
        return (
            f"{self.producto.nombre_producto} "
            f"({self.nombre_presentacion} x {self.factor_conversion} "
            f"{self.unidad_venta.nombre_unidad}) - ${self.precio_unitario:,.0f}"
        )


# ==========================================================================
# 5. HISTORIAL DE PRECIOS
# ==========================================================================
class HistorialPrecio(ModeloConTenant):
    tenant_heredado_de = "presentacion"

    presentacion = models.ForeignKey(
        PresentacionProducto,
        on_delete=models.CASCADE,
        related_name="historial_precios",
    )
    precio_anterior = models.DecimalField(max_digits=12, decimal_places=2)
    precio_nuevo = models.DecimalField(max_digits=12, decimal_places=2)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    fecha_cambio = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "ui_historialprecio"
        ordering = ["-fecha_cambio"]

    def __str__(self):
        return f"{self.presentacion} {self.precio_anterior} → {self.precio_nuevo}"


# ==========================================================================
# 6. OPCIONES DE UN PRODUCTO
# ==========================================================================
class GrupoOpciones(ModeloConTenant):
    """
    Una elección que acompaña al producto: «Acompañamiento», «Término de la
    carne», «Adicionales».

    Es genérico a propósito. A una pizzería le sirve para «Ingredientes extra»
    y a una boutique para «Grabado». No hay nada de restaurante en el esquema,
    igual que `reservations.Recurso` no se llama «Mesa».

    `minimo` y `maximo` cubren los tres casos reales con dos números:

        obligatorio, elige uno     minimo=1, maximo=1
        opcional, elige uno        minimo=0, maximo=1
        opcional, hasta tres       minimo=0, maximo=3

    El grupo se define una vez y se reutiliza en varios productos: «Bebida del
    almuerzo» es la misma en los seis platos que la incluyen.
    """

    nombre = models.CharField(max_length=80)
    minimo = models.PositiveSmallIntegerField(default=0)
    maximo = models.PositiveSmallIntegerField(default=1)
    orden = models.PositiveIntegerField(default=0)
    activo = models.BooleanField(default=True)

    fecha_creacion = models.DateTimeField(auto_now_add=True)
    fecha_actualizacion = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "catalog_grupoopciones"
        verbose_name = "Grupo de opciones"
        verbose_name_plural = "Grupos de opciones"
        ordering = ["orden", "nombre"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(maximo__gte=1),
                name="catalog_grupo_maximo_al_menos_uno",
            ),
            models.CheckConstraint(
                condition=models.Q(maximo__gte=models.F("minimo")),
                name="catalog_grupo_maximo_no_menor_que_minimo",
            ),
        ]

    def __str__(self):
        return self.nombre

    @property
    def es_obligatorio(self) -> bool:
        return self.minimo > 0


class Opcion(ModeloConTenant):
    """Una de las respuestas posibles de un grupo: «Papa criolla», «+ Aguacate»."""

    grupo = models.ForeignKey(
        GrupoOpciones, on_delete=models.CASCADE, related_name="opciones"
    )
    tenant_heredado_de = "grupo"

    nombre = models.CharField(max_length=80)
    precio_extra = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0"),
        validators=[MinValueValidator(Decimal("0"))],
    )
    #: Cuando la opción consume algo que se lleva en inventario —una gaseosa
    #: como adicional—. Vacío en la mayoría: «sin cebolla» no descuenta nada.
    presentacion = models.ForeignKey(
        PresentacionProducto,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="usada_como_opcion",
    )
    activo = models.BooleanField(default=True)
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "catalog_opcion"
        verbose_name = "Opción"
        verbose_name_plural = "Opciones"
        ordering = ["orden", "nombre"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(precio_extra__gte=0),
                name="catalog_opcion_precio_extra_no_negativo",
            ),
        ]

    def __str__(self):
        return f"{self.grupo} · {self.nombre}"


class ProductoGrupoOpciones(ModeloConTenant):
    """Qué grupos de opciones ofrece un producto, y en qué orden."""

    producto = models.ForeignKey(
        Producto, on_delete=models.CASCADE, related_name="grupos_opciones"
    )
    tenant_heredado_de = "producto"
    # PROTECT: borrar un grupo que algún producto ofrece dejaría ese producto
    # sin una elección obligatoria sin que nadie lo decidiera. Se desactiva.
    grupo = models.ForeignKey(
        GrupoOpciones, on_delete=models.PROTECT, related_name="productos"
    )
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "catalog_productogrupoopciones"
        verbose_name = "Grupo de opciones del producto"
        verbose_name_plural = "Grupos de opciones del producto"
        ordering = ["orden"]
        constraints = [
            models.UniqueConstraint(
                fields=["producto", "grupo"], name="catalog_un_grupo_por_producto"
            )
        ]

    def __str__(self):
        return f"{self.producto} → {self.grupo}"
