"""
Pedidos en el sitio: el QR de cada mesa, la mesa abierta y el borrador.

    PuntoQR        el código impreso y pegado en UNA mesa. Permanente.
    SesionMesa     la mesa «abierta»: del primer escaneo hasta que se cobra.
    Borrador       el carrito de un comensal dentro de esa sesión.
    LineaBorrador  cada plato del borrador.

# Por qué no hay ninguna «Mesa» aquí

La mesa ya existe: es `reservations.Recurso`, con su nombre, su zona, su aforo
y su sede. Si este módulo tuviera su propia tabla de mesas, el restaurante
tendría dos listas que mantener y, tarde o temprano, dos «Mesa 4» distintas.
Hay UNA lista de mesas y dos módulos que la usan.

# El borrador no es un pedido

Un pedido sin confirmar no es un pedido. Si viviera en `orders.Pedido` con
estado «borrador», cada estadística, cada listado y cada alerta del panel
tendría que acordarse de excluirlo, y la primera que lo olvide contará pedidos
que nadie hizo. El borrador vive aquí y se convierte en `Pedido` en una sola
transacción al confirmar; `orders` nunca ve uno a medio hacer.

# La dirección de las dependencias

Este módulo importa `orders`, `menus`, `reservations` y, más adelante, el POS.
Ninguno de ellos importa este. Se puede no contratar y el resto sigue entero.
"""
from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from apps.tenancy.models import ModeloConTenant

from .tokens import generar_token

#: Topes de un borrador. No son reglas de negocio sino de cordura: nadie pide
#: 51 bandejas desde el móvil de una mesa, y sin tope un script sí podría.
MAX_UNIDADES_POR_LINEA = 50
MAX_LINEAS_POR_BORRADOR = 30


# ==========================================================================
# 1. EL QR DE UNA MESA
# ==========================================================================
class PuntoQR(ModeloConTenant):
    """
    El código impreso de UNA mesa. Veinte mesas, veinte puntos, veinte QR.

    La URL que lleva el QR es `/m/<codigo-de-la-mesa>/<token>`:

    * `codigo` (mesa-4) es para las personas: se lee en la URL y permite
      comprobar una impresión escaneándola.
    * `token` es lo ÚNICO que identifica la mesa. Es opaco y largo; cambiar
      `mesa-4` por `mesa-7` en la URL no lleva a la mesa 7, y adivinar el
      token de otra mesa no es viable.

    Va en una tabla aparte de `Recurso` para poder ROTAR el token —porque
    alguien fotografió el QR y pide desde fuera— sin tocar la mesa ni su
    historial. Rotar invalida el QR impreso: hay que imprimir el nuevo.
    """

    recurso = models.OneToOneField(
        "reservations.Recurso", on_delete=models.CASCADE, related_name="punto_qr"
    )
    tenant_heredado_de = "recurso"

    token = models.CharField(max_length=32, unique=True, default=generar_token)
    activo = models.BooleanField(default=True)
    rotado_en = models.DateTimeField(null=True, blank=True)

    fecha_creacion = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "servicio_qr_puntoqr"
        verbose_name = "QR de mesa"
        verbose_name_plural = "QR de mesas"

    def __str__(self):
        return f"QR · {self.recurso}"

    def ruta(self) -> str:
        """La parte de la URL después del dominio: /m/mesa-4/Xk9…"""
        return f"/m/{self.recurso.codigo}/{self.token}"


class EventoPuntoQR(ModeloConTenant):
    """
    Lo que se le hizo a un QR: crearlo, rotarlo, desactivarlo.

    Rotar deja inservible un código pegado en una mesa. Si un sábado los
    comensales de la terraza no pueden pedir, la primera pregunta es «¿quién
    tocó el QR y cuándo?», y la respuesta tiene que estar aquí.
    """

    TIPOS = [
        ("CREADO", "QR creado"),
        ("ROTADO", "QR rotado"),
        ("DESACTIVADO", "QR desactivado"),
        ("ACTIVADO", "QR activado"),
    ]

    punto = models.ForeignKey(PuntoQR, on_delete=models.CASCADE, related_name="eventos")
    tenant_heredado_de = "punto"

    tipo = models.CharField(max_length=12, choices=TIPOS)
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    fecha = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "servicio_qr_eventopuntoqr"
        verbose_name = "Evento de QR"
        verbose_name_plural = "Eventos de QR"
        ordering = ["-fecha", "-id"]

    def __str__(self):
        return f"{self.punto} · {self.get_tipo_display()}"


# ==========================================================================
# 2. LA MESA ABIERTA
# ==========================================================================
class SesionMesa(ModeloConTenant):
    """
    Desde que alguien escanea hasta que se cobra la cuenta.

    Los comensales de la misma mesa comparten la sesión: la cuenta es de la
    mesa, no de cada móvil. Solo puede haber una ABIERTA por mesa —lo asegura
    la base de datos, no el código—, así que dos personas que escanean a la
    vez entran en la misma.
    """

    class Estado(models.TextChoices):
        ABIERTA = "ABIERTA", "Abierta"
        CERRADA = "CERRADA", "Cerrada"

    recurso = models.ForeignKey(
        "reservations.Recurso", on_delete=models.PROTECT, related_name="sesiones"
    )
    tenant_heredado_de = "recurso"

    estado = models.CharField(
        max_length=10, choices=Estado.choices, default=Estado.ABIERTA
    )
    abierta_en = models.DateTimeField(auto_now_add=True)
    #: Lo que mira la caducidad: una mesa sin actividad en horas se cierra
    #: sola para que el siguiente que se siente no herede la sesión.
    ultima_actividad = models.DateTimeField(auto_now=True)
    cerrada_en = models.DateTimeField(null=True, blank=True)
    cerrada_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    #: La venta de la caja con la que se cobró. La enlaza el panel «Cuenta de
    #: mesa» del POS; el POS no sabe que este campo existe.
    venta = models.ForeignKey(
        "pos.Venta",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )

    class Meta:
        db_table = "servicio_qr_sesionmesa"
        verbose_name = "Sesión de mesa"
        verbose_name_plural = "Sesiones de mesa"
        ordering = ["-abierta_en"]
        indexes = [
            models.Index(fields=["tenant", "estado"], name="servicio_sesion_estado_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["recurso"],
                condition=Q(estado="ABIERTA"),
                name="servicio_una_sesion_abierta_por_mesa",
            )
        ]

    def __str__(self):
        return f"{self.recurso} · {self.get_estado_display()} ({self.abierta_en:%Y-%m-%d %H:%M})"


# ==========================================================================
# 3. EL BORRADOR DE UN COMENSAL
# ==========================================================================
class Borrador(ModeloConTenant):
    """
    El carrito de UN dispositivo dentro de la sesión de la mesa.

    Uno por móvil para que dos personas editando a la vez no se pisen. Cada
    confirmación es una «ronda»: un pedido. Quien quiere pedir postre después
    abre un borrador nuevo en la misma sesión.

    Es además la llave contra el doble clic: confirmar pasa el borrador de
    BORRADOR a CONFIRMADO con la fila bloqueada, y un segundo clic lo
    encuentra CONFIRMADO y devuelve EL MISMO pedido en vez de crear otro.

    El dispositivo se identifica con un secreto en una cookie httpOnly. Aquí
    se guarda solo su SHA-256: quien lea la base de datos no puede hacerse
    pasar por ningún comensal.

    Los precios NO se guardan en el borrador. Se calculan al mostrarlo y se
    congelan una sola vez, en `DetallePedido`, al confirmar. Si el negocio
    corrige un precio mientras alguien arma su pedido, lo ve antes de
    confirmar, no después.
    """

    class Estado(models.TextChoices):
        BORRADOR = "BORRADOR", "Borrador"
        CONFIRMADO = "CONFIRMADO", "Confirmado"
        ABANDONADO = "ABANDONADO", "Abandonado"

    sesion = models.ForeignKey(
        SesionMesa, on_delete=models.CASCADE, related_name="borradores"
    )
    tenant_heredado_de = "sesion"

    #: El hash del secreto del DISPOSITIVO, no del borrador: el mismo móvil
    #: conserva su cookie de una ronda a la siguiente, y así puede ver sus
    #: pedidos anteriores de la misma mesa. Lo que es único es el borrador
    #: ABIERTO de cada dispositivo (ver la restricción de abajo).
    clave_hash = models.CharField(max_length=64, db_index=True)
    estado = models.CharField(
        max_length=12, choices=Estado.choices, default=Estado.BORRADOR
    )
    #: Opcional: «Ana». Le sirve al mesero para saber a quién llevar cada plato.
    nombre_comensal = models.CharField(max_length=60, blank=True)
    observaciones = models.CharField(max_length=300, blank=True)
    #: Sube con cada cambio. Confirmar exige la versión que el cliente vio:
    #: si otra pestaña del mismo móvil cambió algo, se le muestra antes.
    version = models.PositiveIntegerField(default=1)

    pedido = models.OneToOneField(
        "orders.Pedido",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="borrador_mesa",
    )

    fecha_creacion = models.DateTimeField(auto_now_add=True)
    actualizado_en = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "servicio_qr_borrador"
        verbose_name = "Borrador de pedido"
        verbose_name_plural = "Borradores de pedido"
        ordering = ["-fecha_creacion"]
        constraints = [
            models.UniqueConstraint(
                fields=["clave_hash"],
                condition=Q(estado="BORRADOR"),
                name="servicio_un_borrador_abierto_por_dispositivo",
            ),
            # Confirmado y sin pedido, o con pedido y sin confirmar, es un
            # borrador a medio convertir: justo lo que la transacción única
            # existe para que no se vea nunca.
            models.CheckConstraint(
                condition=(
                    Q(estado="CONFIRMADO", pedido__isnull=False)
                    | (~Q(estado="CONFIRMADO") & Q(pedido__isnull=True))
                ),
                name="servicio_confirmado_si_y_solo_si_tiene_pedido",
            )
        ]

    def __str__(self):
        return f"Borrador {self.pk} · {self.sesion.recurso}"


class LineaBorrador(ModeloConTenant):
    borrador = models.ForeignKey(
        Borrador, on_delete=models.CASCADE, related_name="lineas"
    )
    tenant_heredado_de = "borrador"

    item = models.ForeignKey(
        "menus.ItemMenu", on_delete=models.CASCADE, related_name="+"
    )
    cantidad = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(MAX_UNIDADES_POR_LINEA)]
    )
    #: Ids de `catalog.Opcion`. Se validan contra los grupos del producto al
    #: editar Y otra vez al confirmar: entre una cosa y otra el negocio pudo
    #: desactivar una opción.
    opciones = models.JSONField(default=list, blank=True)
    #: «sin cebolla».
    nota = models.CharField(max_length=200, blank=True)

    class Meta:
        db_table = "servicio_qr_lineaborrador"
        verbose_name = "Línea de borrador"
        verbose_name_plural = "Líneas de borrador"
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(cantidad__gte=1) & Q(cantidad__lte=MAX_UNIDADES_POR_LINEA),
                name="servicio_cantidad_razonable",
            )
        ]

    def __str__(self):
        return f"{self.cantidad} × {self.item}"
