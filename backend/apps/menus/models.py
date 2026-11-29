"""
Menús: qué se puede pedir, a qué precio y en qué franja.

El catálogo dice qué EXISTE; un menú dice qué se OFRECE ahora. El plato es el
mismo en todos los menús —una sola ficha, una sola foto, un solo historial de
precios— y lo que cambia de un día a otro (el precio del almuerzo, cuántas
porciones salieron, si ya se acabó) vive en `ItemMenu`. Por eso un plato se
puede reutilizar en cien menús sin copiarlo.

Dos tipos en una sola tabla:

    DIARIO      «Almuerzo del martes 3». Tiene fecha.
    RECURRENTE  «Carta», «Desayunos». Días de la semana, sin fecha.

Sin el recurrente, un restaurante de carta fija tendría que crear un menú cada
mañana, y el día que lo olvidara no podría vender nada.

# «Finalizar automáticamente» no es una tarea programada

La vigencia se CALCULA a partir de la fecha, los días y el horario. No hay un
proceso de fondo que pase los menús a «finalizado» a las 15:30: un proceso que
no corre deja un menú abierto toda la noche, y un cálculo no puede dejar de
correr. `FINALIZADO` existe solo para el cierre manual, antes de la hora («se
acabó todo, cerramos cocina»).

Del mismo modo, «programado» no es un estado: es un menú PUBLICADO cuya franja
aún no llega. Guardarlo como estado obligaría a alguien a cambiarlo cuando
llegue la hora, que es el mismo problema de antes.

# Lo que NO está aquí

Ni sesiones de mesa ni pedidos. Este módulo no sabe que existen los QR: los
QR dependen de él, no al revés. Una tienda puede usar menús para su «pan del
día» sin haber contratado nada de mesas.
"""
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q

from apps.tenancy.almacenamiento import ruta_menu
from apps.tenancy.models import ModeloConTenant

#: 0 = lunes … 6 = domingo, como `date.weekday()`. Se fija aquí para que nadie
#: tenga que adivinar si el domingo es 0 o 6.
DIAS_SEMANA = tuple(range(7))


# ==========================================================================
# 1. MENÚ
# ==========================================================================
class Menu(ModeloConTenant):
    class Tipo(models.TextChoices):
        DIARIO = "DIARIO", "Del día"
        RECURRENTE = "RECURRENTE", "Recurrente"

    class Estado(models.TextChoices):
        #: No se ve en ninguna parte. Es donde se arma.
        BORRADOR = "BORRADOR", "Borrador"
        #: Se ve y se puede pedir DENTRO de su franja. Con la franja aún por
        #: llegar, el panel lo muestra como «programado».
        PUBLICADO = "PUBLICADO", "Publicado"
        #: Se ve, pero no se puede pedir: la cocina se desbordó un rato.
        PAUSADO = "PAUSADO", "Pausado"
        #: Cerrado a mano antes de su hora. No se reabre: se duplica.
        FINALIZADO = "FINALIZADO", "Finalizado"

    #: La sede. Vacío = vale para todas, que es lo normal con una sola.
    ubicacion = models.ForeignKey(
        "inventory.Ubicacion",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="menus",
    )

    nombre = models.CharField(max_length=120)
    descripcion = models.CharField(max_length=500, blank=True)
    imagen = models.ImageField(upload_to=ruta_menu, blank=True, null=True)

    tipo = models.CharField(max_length=12, choices=Tipo.choices, default=Tipo.DIARIO)
    #: Solo en DIARIO.
    fecha = models.DateField(null=True, blank=True)
    #: Solo en RECURRENTE: [0, 1, 2, 3, 4] = de lunes a viernes.
    dias_semana = models.JSONField(default=list, blank=True)
    hora_inicio = models.TimeField()
    hora_fin = models.TimeField()

    estado = models.CharField(
        max_length=12, choices=Estado.choices, default=Estado.BORRADOR
    )
    #: Si dos menús rigen a la vez —la carta y el almuerzo del día—, el de
    #: mayor prioridad se muestra primero. No excluye al otro.
    prioridad = models.PositiveSmallIntegerField(default=0)

    #: De dónde salió, cuando se duplicó. Sirve para «repetir el del martes
    #: pasado» y para saber qué menús son variaciones de cuál.
    duplicado_de = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="duplicados",
    )

    publicado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    fecha_publicacion = models.DateTimeField(null=True, blank=True)

    fecha_creacion = models.DateTimeField(auto_now_add=True)
    fecha_actualizacion = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "menus_menu"
        verbose_name = "Menú"
        verbose_name_plural = "Menús"
        ordering = ["-fecha", "-prioridad", "hora_inicio"]
        indexes = [
            models.Index(fields=["tenant", "estado", "fecha"], name="menus_menu_vigencia_idx"),
        ]
        constraints = [
            # La franja no cruza la medianoche. Un servicio de 22:00 a 02:00
            # son dos menús, uno por día: es como lo cuenta la caja, y evita
            # que «el menú de hoy» dependa de a qué hora se pregunte.
            models.CheckConstraint(
                condition=Q(hora_fin__gt=F("hora_inicio")),
                name="menus_franja_en_orden",
            ),
            models.CheckConstraint(
                condition=(
                    Q(tipo="DIARIO", fecha__isnull=False)
                    | Q(tipo="RECURRENTE", fecha__isnull=True)
                ),
                name="menus_fecha_segun_tipo",
            ),
        ]
        permissions = [
            ("agotar_item", "Marcar un plato del menú como agotado o repuesto"),
        ]

    def __str__(self):
        if self.tipo == self.Tipo.DIARIO and self.fecha:
            return f"{self.nombre} · {self.fecha:%Y-%m-%d}"
        return self.nombre

    def clean(self):
        super().clean()
        errores = {}

        if self.hora_inicio and self.hora_fin and self.hora_fin <= self.hora_inicio:
            errores["hora_fin"] = (
                "Debe ser posterior a la hora de inicio. Un servicio que pasa "
                "de medianoche se arma como dos menús, uno por día."
            )

        if self.tipo == self.Tipo.DIARIO:
            if not self.fecha:
                errores["fecha"] = "Un menú del día necesita su fecha."
            if self.dias_semana:
                errores["dias_semana"] = "Un menú del día no repite: se quita la fecha o los días."
        else:
            if self.fecha:
                errores["fecha"] = "Un menú recurrente no lleva fecha: se repite por días."
            dias = self.dias_semana
            if (
                not isinstance(dias, list)
                or not dias
                or not all(isinstance(d, int) and d in DIAS_SEMANA for d in dias)
                or len(set(dias)) != len(dias)
            ):
                errores["dias_semana"] = (
                    "Elige al menos un día, sin repetir (0 = lunes … 6 = domingo)."
                )

        if errores:
            raise ValidationError(errores)


# ==========================================================================
# 2. PLATO DENTRO DE UN MENÚ
# ==========================================================================
class ItemMenu(ModeloConTenant):
    """
    Un plato del catálogo, ofrecido en un menú con su precio y su cupo del día.

    `vendidos` no se edita a mano ni desde un serializer: lo mueven solo las
    operaciones de confirmar y cancelar, con un UPDATE condicional que no deja
    pasar de `cupo` aunque dos clientes pidan el último a la vez. La
    `CheckConstraint` es la segunda red, por si alguien escribe por otro lado.
    """

    menu = models.ForeignKey(Menu, on_delete=models.CASCADE, related_name="items")
    tenant_heredado_de = "menu"

    presentacion = models.ForeignKey(
        "catalog.PresentacionProducto",
        on_delete=models.PROTECT,
        related_name="items_menu",
    )

    #: Vacío = el precio del catálogo. Se guarda solo cuando el plato cuesta
    #: distinto en este menú (el almuerzo ejecutivo, la promoción del día), y
    #: así un cambio en el catálogo se refleja solo en los menús que no lo
    #: fijaron.
    precio = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0"))],
    )
    #: Cuántas porciones hay. Vacío = sin límite.
    cupo = models.PositiveIntegerField(null=True, blank=True)
    vendidos = models.PositiveIntegerField(default=0, editable=False)
    #: El interruptor de la cocina: se acabó antes de agotar el cupo, o no
    #: había cupo y se acabó igual.
    agotado = models.BooleanField(default=False)

    #: Sobrescribe la descripción del catálogo solo para este menú («hoy con
    #: frijol cargamanto»). Vacío = la del catálogo.
    descripcion = models.CharField(max_length=300, blank=True)
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "menus_itemmenu"
        verbose_name = "Plato del menú"
        verbose_name_plural = "Platos del menú"
        ordering = ["orden", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["menu", "presentacion"], name="menus_un_plato_una_vez_por_menu"
            ),
            models.CheckConstraint(
                condition=Q(cupo__isnull=True) | Q(vendidos__lte=F("cupo")),
                name="menus_no_sobrevender",
            ),
            models.CheckConstraint(
                condition=Q(precio__isnull=True) | Q(precio__gte=0),
                name="menus_precio_no_negativo",
            ),
        ]

    def __str__(self):
        return f"{self.menu} · {self.presentacion}"

    @property
    def precio_vigente(self) -> Decimal:
        if self.precio is not None:
            return self.precio
        return self.presentacion.precio_unitario

    @property
    def disponibles(self):
        """Cuántas quedan; None si no hay límite."""
        if self.cupo is None:
            return None
        return max(self.cupo - self.vendidos, 0)

    @property
    def esta_disponible(self) -> bool:
        return not self.agotado and (self.cupo is None or self.vendidos < self.cupo)


# ==========================================================================
# 3. AUDITORÍA
# ==========================================================================
class EventoMenu(ModeloConTenant):
    """
    Lo que le pasó a un menú, quién y cuándo. Solo se añade; nunca se edita.

    Cuelga del MENÚ y no del plato, y guarda en `datos` una copia de lo que
    había (nombre del plato, precio antes y después): quitar un plato o
    borrarlo del catálogo no puede borrar la prueba de que costó lo que costó.
    Es el mismo criterio que `orders.EventoPedido`.
    """

    TIPOS = [
        ("CREADO", "Menú creado"),
        ("EDITADO", "Datos del menú editados"),
        ("PUBLICADO", "Publicado"),
        ("PAUSADO", "Pausado"),
        ("REANUDADO", "Reanudado"),
        ("FINALIZADO", "Finalizado"),
        ("DUPLICADO", "Creado como copia"),
        ("PLATO_AGREGADO", "Plato agregado"),
        ("PLATO_QUITADO", "Plato quitado"),
        ("PLATO_EDITADO", "Plato editado"),
        ("AGOTADO", "Plato agotado"),
        ("REPUESTO", "Plato repuesto"),
    ]

    menu = models.ForeignKey(Menu, on_delete=models.CASCADE, related_name="eventos")
    tenant_heredado_de = "menu"
    tipo = models.CharField(max_length=20, choices=TIPOS)
    descripcion = models.CharField(max_length=300)
    datos = models.JSONField(default=dict, blank=True)
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    fecha = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "menus_eventomenu"
        verbose_name = "Evento de menú"
        verbose_name_plural = "Eventos de menú"
        ordering = ["-fecha", "-id"]

    def __str__(self):
        return f"{self.menu} · {self.get_tipo_display()}"
