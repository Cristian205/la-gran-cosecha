"""
A qué estación va cada plato de un pedido: las comandas.

Lo llama quien origina el pedido (hoy, la confirmación de la mesa) dentro de
SU transacción: un pedido sin comanda es un pedido que la cocina no ve, y eso
no puede quedar a medias si algo falla después.

La regla de reparto, de la más concreta a la más general:

1. la estación que tiene la categoría del plato entre las suyas;
2. si ninguna la reclama, la primera estación SIN categorías (la «general»);
3. si todas tienen categorías y ninguna la reclama, la primera estación.

Y si el negocio todavía no creó ninguna, se crea «Cocina». Con una sola
estación —el caso normal al empezar— todo va a ella sin configurar nada.
"""
from collections import defaultdict

from django.utils import timezone

from apps.business.consulta import puede

from .models import Comanda, Estacion, LineaComanda

NOMBRE_ESTACION_INICIAL = "Cocina"


def _estaciones() -> list:
    estaciones = list(Estacion.objects.filter(activo=True).prefetch_related("categorias"))
    if not estaciones:
        estacion, _ = Estacion.objects.get_or_create(nombre=NOMBRE_ESTACION_INICIAL)
        if not estacion.activo:
            estacion.activo = True
            estacion.save(update_fields=["activo"])
        estaciones = [estacion]
    return estaciones


def estacion_para(categoria_id, estaciones) -> Estacion:
    for estacion in estaciones:
        if any(c.pk == categoria_id for c in estacion.categorias.all()):
            return estacion
    generales = [e for e in estaciones if not e.categorias.all()]
    return (generales or estaciones)[0]


def crear_comandas(pedido, detalles, etiqueta_origen: str) -> list:
    """
    Una comanda por estación con las líneas que le tocan. Sin precios.

    `detalles` son los `DetallePedido` recién creados, con su presentación y
    su producto ya cargados.
    """
    estaciones = _estaciones()
    por_estacion = defaultdict(list)
    for detalle in detalles:
        categoria_id = detalle.presentacion.producto.categoria_id if detalle.presentacion else None
        por_estacion[estacion_para(categoria_id, estaciones)].append(detalle)

    # Por defecto alguien de la cocina acepta cada pedido (ver la capacidad
    # `pedido_requiere_aceptacion`). El negocio que confía en sus mesas lo
    # apaga y la comanda llega lista para preparar.
    aceptar = not puede(pedido.tenant, "pedido_requiere_aceptacion")
    comandas = []
    for estacion, suyos in por_estacion.items():
        comanda = Comanda.objects.create(
            pedido=pedido,
            estacion=estacion,
            etiqueta_origen=etiqueta_origen,
            numero=pedido.numero_dia or pedido.pk,
            estado=Comanda.Estado.ACEPTADA if aceptar else Comanda.Estado.PENDIENTE,
            aceptada_en=timezone.now() if aceptar else None,
        )
        LineaComanda.objects.bulk_create(
            [
                LineaComanda(
                    comanda=comanda,
                    tenant=pedido.tenant,
                    detalle=d,
                    nombre=d.nombre_congelado,
                    cantidad=d.cantidad,
                    # La cocina necesita saber QUÉ lleva, no cuánto costó.
                    opciones=[f"{o['grupo']}: {o['opcion']}" for o in d.opciones],
                    nota=(d.nota or "")[:255],
                )
                for d in suyos
            ]
        )
        comandas.append(comanda)
    return comandas


#: Del más atrasado al más avanzado. CANCELADA aparte.
_ORDEN = [
    Comanda.Estado.PENDIENTE,
    Comanda.Estado.ACEPTADA,
    Comanda.Estado.EN_PREPARACION,
    Comanda.Estado.LISTA,
    Comanda.Estado.ENTREGADA,
]


def estado_del_pedido(comandas) -> str | None:
    """
    El estado que se le cuenta a quien pidió: el de la comanda MÁS ATRASADA.

    «Listo» con la limonada lista y el ajiaco todavía en el fogón sería
    mentirle a la mesa. Las canceladas no cuentan, salvo que lo estén todas.
    None si el pedido no tiene comandas (el negocio no tiene cocina).
    """
    estados = [c.estado for c in comandas]
    if not estados:
        return None
    vivos = [e for e in estados if e != Comanda.Estado.CANCELADA]
    if not vivos:
        return Comanda.Estado.CANCELADA
    return min(vivos, key=_ORDEN.index)
