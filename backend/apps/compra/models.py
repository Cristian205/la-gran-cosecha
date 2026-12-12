"""
La compra directa: un pedido de la tienda con su entrega y su pago.

El pedido sigue siendo `orders.Pedido` —la cocina, el panel y la analítica lo
ven como a cualquier otro—. Aquí solo vive lo que el pedido no sabe: con qué
referencia lo consulta su dueño, cómo se paga y cada intento con la pasarela.

# Qué cuenta como pagado

Solo lo que dijo la pasarela al SERVIDOR: un evento firmado o una consulta
hecha desde aquí con la llave privada. Que el navegador vuelva de la pasarela
no prueba nada, y ningún camino de este módulo marca un pago aprobado sin
haber comprobado la referencia, el monto y la moneda.
"""
from django.db import models

from apps.tenancy.models import ModeloConTenant


class ConfiguracionCompra(ModeloConTenant):
    """Cómo cobra este negocio. Las llaves secretas van cifradas."""

    paga_al_recibir = models.BooleanField(default=True)
    ofrece_domicilio = models.BooleanField(default=True)
    ofrece_recoger = models.BooleanField(default=True)

    #: La llave pública viaja al navegador en la URL de pago: no es secreta.
    wompi_llave_publica = models.CharField(max_length=120, blank=True, default="")
    #: Cifradas con `billing.secretos.cifrar`. Nunca salen por la API.
    wompi_llave_privada = models.TextField(blank=True, default="")
    wompi_secreto_integridad = models.TextField(blank=True, default="")
    wompi_secreto_eventos = models.TextField(blank=True, default="")

    class Meta:
        db_table = "compra_configuracion"
        verbose_name = "Configuración de compra"
        verbose_name_plural = "Configuración de compra"
        constraints = [
            models.UniqueConstraint(fields=["tenant"], name="compra_una_config_por_negocio")
        ]

    def __str__(self):
        return f"Compra del negocio {self.tenant_id}"


class EstadoPago(models.TextChoices):
    PENDIENTE = "PENDIENTE", "Pendiente"
    APROBADO = "APROBADO", "Aprobado"
    RECHAZADO = "RECHAZADO", "Rechazado"
    ANULADO = "ANULADO", "Anulado"
    ERROR = "ERROR", "Error"
    AL_RECIBIR = "AL_RECIBIR", "Se paga al recibir"


class Compra(ModeloConTenant):
    tenant_heredado_de = "pedido"

    class Entrega(models.TextChoices):
        DOMICILIO = "domicilio", "Domicilio"
        RECOGER = "recoger", "Recoger"

    pedido = models.OneToOneField("orders.Pedido", on_delete=models.CASCADE, related_name="compra")
    #: La llave con la que su dueño consulta el pedido sin cuenta. Lleva una
    #: parte aleatoria larga: el número del pedido se adivina, esto no.
    referencia = models.CharField(max_length=60, unique=True)

    entrega = models.CharField(max_length=10, choices=Entrega.choices)
    minutos = models.PositiveIntegerField(default=0)
    domicilio = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    correo = models.EmailField()

    estado_pago = models.CharField(
        max_length=12, choices=EstadoPago.choices, default=EstadoPago.PENDIENTE
    )
    fecha_creacion = models.DateTimeField(auto_now_add=True)
    fecha_actualizacion = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "compra_compra"
        verbose_name = "Compra"
        verbose_name_plural = "Compras"
        ordering = ["-id"]

    def __str__(self):
        return self.referencia


class IntentoPago(ModeloConTenant):
    """
    Un viaje a la pasarela. Uno por intento: Wompi exige que la referencia no se
    repita, y un pago rechazado que se reintenta es otra transacción.
    """

    tenant_heredado_de = "compra"

    compra = models.ForeignKey(Compra, on_delete=models.CASCADE, related_name="intentos")
    referencia = models.CharField(max_length=80, unique=True)
    #: Lo que se mandó a cobrar, en centavos. Una transacción por otro monto
    #: no aprueba esta compra.
    monto_centavos = models.PositiveBigIntegerField()
    pruebas = models.BooleanField(default=False)

    estado = models.CharField(
        max_length=12, choices=EstadoPago.choices, default=EstadoPago.PENDIENTE
    )
    transaccion_id = models.CharField(max_length=80, blank=True, default="")
    medio = models.CharField(max_length=40, blank=True, default="")
    mensaje = models.CharField(max_length=255, blank=True, default="")
    #: Cuándo se le preguntó por última vez a la pasarela: la pantalla de
    #: confirmación pregunta cada pocos segundos y no hay que trasladárselo.
    consultado_en = models.DateTimeField(null=True, blank=True)
    fecha_creacion = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "compra_intentopago"
        verbose_name = "Intento de pago"
        verbose_name_plural = "Intentos de pago"
        ordering = ["-id"]

    def __str__(self):
        return self.referencia
