"""
Preparación: lo que la cocina tiene que hacer, y en qué va.

    Estacion       dónde se prepara: «Cocina», «Bar», «Parrilla».
    Comanda        lo que una estación tiene que preparar de un pedido.
    LineaComanda   cada plato de la comanda, sin precio.

# Por qué la comanda no es el pedido

`orders.Pedido.estado` ya significa algo —pendiente, editado, cerrado,
entregado, impreso— y lo usan los negocios mayoristas. El ciclo de la cocina
(aceptado, preparando, listo) es OTRO eje, y mezclarlos en un solo campo
obligaría a cada negocio a convivir con los estados del otro.

Además, un pedido con un plato y una limonada va a dos sitios distintos que
terminan a distinta hora. Un pedido tiene una comanda POR ESTACIÓN, y cada una
lleva su estado.

# Por qué aquí no hay precios

La pantalla de cocina no debe ver dinero. No basta con que el frontend lo
oculte: si el dato llega al navegador, está a un clic de las herramientas de
desarrollo. Así que la comanda simplemente no lo tiene. `LineaComanda` copia
el nombre, la cantidad, las opciones y la nota del `DetallePedido`, y nada más.

# Nada de «cocina» en el esquema

`Estacion` y `Comanda` le sirven igual a una panadería que hornea por encargo
o a una imprenta. Cómo se llama la pantalla lo dice el dato, como siempre.
"""
from django.conf import settings
from django.db import models

from apps.tenancy.models import ModeloConTenant

from . import maquina


# ==========================================================================
# 1. ESTACIÓN
# ==========================================================================
class Estacion(ModeloConTenant):
    """
    Un sitio donde se prepara algo, con su propia pantalla.

    `categorias` decide qué le llega: «Bebidas» va al bar. Una estación sin
    categorías recibe todo lo que ninguna otra reclama, de modo que con una
    sola estación —el caso normal al empezar— todo va a ella sin configurar
    nada.
    """

    nombre = models.CharField(max_length=60)
    categorias = models.ManyToManyField(
        "catalog.Categoria", blank=True, related_name="estaciones"
    )
    activo = models.BooleanField(default=True)
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "preparacion_estacion"
        verbose_name = "Estación"
        verbose_name_plural = "Estaciones"
        ordering = ["orden", "nombre"]
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "nombre"], name="preparacion_estacion_nombre_unico"
            )
        ]

    def __str__(self):
        return self.nombre


# ==========================================================================
# 2. COMANDA
# ==========================================================================
class Comanda(ModeloConTenant):
    class Estado(models.TextChoices):
        PENDIENTE = maquina.PENDIENTE, "Nuevo"
        ACEPTADA = maquina.ACEPTADA, "Aceptado"
        EN_PREPARACION = maquina.EN_PREPARACION, "En preparación"
        LISTA = maquina.LISTA, "Listo"
        ENTREGADA = maquina.ENTREGADA, "Entregado"
        CANCELADA = maquina.CANCELADA, "Cancelado"

    pedido = models.ForeignKey(
        "orders.Pedido", on_delete=models.PROTECT, related_name="comandas"
    )
    tenant_heredado_de = "pedido"
    estacion = models.ForeignKey(
        Estacion, on_delete=models.PROTECT, related_name="comandas"
    )

    estado = models.CharField(
        max_length=16, choices=Estado.choices, default=Estado.PENDIENTE
    )
    #: «Mesa 4 · Terraza», copiado al crear. Si mañana la mesa se renombra, la
    #: comanda de hoy sigue diciendo a qué mesa se llevó.
    etiqueta_origen = models.CharField(max_length=80)
    #: El número que se canta: el `numero_dia` del pedido.
    numero = models.PositiveIntegerField()

    responsable = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )

    recibida_en = models.DateTimeField(auto_now_add=True)
    aceptada_en = models.DateTimeField(null=True, blank=True)
    iniciada_en = models.DateTimeField(null=True, blank=True)
    lista_en = models.DateTimeField(null=True, blank=True)
    entregada_en = models.DateTimeField(null=True, blank=True)
    cancelada_en = models.DateTimeField(null=True, blank=True)
    motivo_cancelacion = models.CharField(max_length=200, blank=True)

    #: Bloqueo optimista entre tablets: mover la comanda exige la versión que
    #: se vio. Si otra pantalla la movió antes, la segunda recibe un 409 y
    #: refresca, en vez de deshacer lo que hizo la primera.
    version = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "preparacion_comanda"
        verbose_name = "Comanda"
        verbose_name_plural = "Comandas"
        ordering = ["recibida_en"]
        indexes = [
            models.Index(
                fields=["tenant", "estacion", "estado", "recibida_en"],
                name="preparacion_tablero_idx",
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["pedido", "estacion"], name="preparacion_una_comanda_por_estacion"
            )
        ]
        permissions = [
            ("entregar_comanda", "Marcar una comanda como entregada en la mesa"),
            ("cancelar_comanda", "Cancelar una comanda"),
        ]

    def __str__(self):
        return f"#{self.numero} · {self.etiqueta_origen} · {self.get_estado_display()}"

    @property
    def es_final(self) -> bool:
        return self.estado in maquina.FINALES


class LineaComanda(ModeloConTenant):
    """Lo que la cocina necesita saber de un plato, y nada más."""

    comanda = models.ForeignKey(
        Comanda, on_delete=models.CASCADE, related_name="lineas"
    )
    tenant_heredado_de = "comanda"
    detalle = models.ForeignKey(
        "orders.DetallePedido", on_delete=models.PROTECT, related_name="lineas_comanda"
    )

    nombre = models.CharField(max_length=255)
    cantidad = models.DecimalField(max_digits=10, decimal_places=2)
    #: Solo los nombres: ["Papa criolla", "+ Aguacate"].
    opciones = models.JSONField(default=list, blank=True)
    nota = models.CharField(max_length=255, blank=True)

    class Meta:
        db_table = "preparacion_lineacomanda"
        verbose_name = "Línea de comanda"
        verbose_name_plural = "Líneas de comanda"
        ordering = ["id"]

    def __str__(self):
        return f"{self.cantidad} × {self.nombre}"
