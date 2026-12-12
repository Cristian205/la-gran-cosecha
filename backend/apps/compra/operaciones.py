"""
Crear una compra, cobrarla y saber en qué quedó.

El navegador propone y el servidor calcula: del carrito solo se lee QUÉ se
pidió y cuánto. Precios, extras y domicilio salen de la base en este momento.
"""
import logging
import secrets
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.catalog import opciones as opciones_de_producto
from apps.delivery import operaciones as reparto
from apps.delivery.models import ConfiguracionEnvios
from apps.notifications.models import Notificacion
from apps.orders.auditoria import registrar, registrar_recibido
from apps.orders.models import Cliente, DetallePedido, Pedido
from apps.orders.serializers import reservar_o_400

from . import wompi
from .models import Compra, ConfiguracionCompra, EstadoPago, IntentoPago

logger = logging.getLogger(__name__)

#: Sin vocales ni caracteres que se confunden: se dicta por teléfono.
ALFABETO = "BCDFGHJKLMNPQRSTVWXZ23456789"
#: Cada cuánto se le vuelve a preguntar a la pasarela por el mismo pago.
PAUSA_ENTRE_CONSULTAS = timedelta(seconds=8)

ESTADOS_WOMPI = {
    "PENDING": EstadoPago.PENDIENTE,
    "APPROVED": EstadoPago.APROBADO,
    "DECLINED": EstadoPago.RECHAZADO,
    "VOIDED": EstadoPago.ANULADO,
    "ERROR": EstadoPago.ERROR,
}

#: Lo que se le dice al cliente. El texto de la pasarela es para quien integra.
MENSAJES = {
    EstadoPago.RECHAZADO: "El banco no aprobó el pago. Prueba otra vez o con otro medio.",
    EstadoPago.ERROR: "La pasarela tuvo un problema y no completó el cobro. Inténtalo otra vez.",
    EstadoPago.ANULADO: "El pago se anuló. Si ya te lo habían cobrado, el dinero vuelve a tu cuenta.",
}


class ErrorCompra(Exception):
    """Un «no» con un código estable y, si aplica, los campos por corregir."""

    def __init__(self, mensaje, codigo, estado=400, **datos):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.codigo = codigo
        self.estado = estado
        self.datos = datos

    def como_respuesta(self) -> dict:
        return {"detail": self.mensaje, "codigo": self.codigo, **self.datos}


# ==========================================================================
# QUÉ SE OFRECE
# ==========================================================================
def configuracion(tenant) -> ConfiguracionCompra:
    """La del negocio, o los valores por defecto sin guardarlos: mirar no escribe."""
    return ConfiguracionCompra.all_tenants.filter(
        tenant=tenant
    ).first() or ConfiguracionCompra(tenant=tenant)


def _reparto_de(tenant) -> ConfiguracionEnvios:
    return ConfiguracionEnvios.all_tenants.filter(
        tenant=tenant
    ).first() or ConfiguracionEnvios(tenant=tenant)


def _pago_en_linea(tenant, config) -> dict | None:
    """
    Sin las cuatro llaves —o sin una dirección a la que volver— no se ofrece:
    un botón de pagar que no puede confirmar es una trampa.
    """
    llaves = wompi.credenciales(config)
    if not llaves or not tenant.url_publica():
        return None
    return {
        "pasarela": "wompi",
        "nombre": "Wompi",
        "pruebas": llaves.pruebas,
        "medios": ["Tarjeta", "PSE", "Nequi", "Bancolombia"],
    }


def opciones(tenant) -> dict:
    config = configuracion(tenant)
    envios = _reparto_de(tenant)
    return {
        "domicilio": {
            "disponible": config.ofrece_domicilio,
            "exige_zona": envios.exige_zona,
            "tarifa_base": float(envios.tarifa_base),
            "minutos": envios.minutos_de_promesa,
            "zonas": [
                {
                    "codigo": z.codigo,
                    "nombre": z.nombre,
                    "tarifa": float(z.tarifa),
                    "minutos": z.minutos_de_promesa or envios.minutos_de_promesa,
                }
                for z in reparto.zonas_activas(tenant)
            ],
        },
        "recoger": {"disponible": config.ofrece_recoger},
        "pago": {
            "en_linea": _pago_en_linea(tenant, config),
            "al_recibir": config.paga_al_recibir,
        },
    }


# ==========================================================================
# CREAR
# ==========================================================================
def _resolver_entrega(tenant, config, entrega) -> tuple[Decimal, int, str]:
    """(tarifa, minutos, nombre de la zona)."""
    if entrega["modo"] == Compra.Entrega.RECOGER:
        if not config.ofrece_recoger:
            raise ErrorCompra("Ahora solo hacemos domicilios.", "ENTREGA_NO_DISPONIBLE")
        return Decimal("0"), 0, ""

    if not config.ofrece_domicilio:
        raise ErrorCompra(
            "Ahora no hacemos domicilios. Puedes recoger tu pedido.", "ENTREGA_NO_DISPONIBLE"
        )
    faltan = {}
    if len(entrega["direccion"]) < 5:
        faltan["direccion"] = "Escribe la dirección de entrega."
    if not entrega["barrio"]:
        faltan["barrio"] = "Escribe el barrio."

    envios = _reparto_de(tenant)
    zonas = {z.codigo: z for z in reparto.zonas_activas(tenant)}
    zona = zonas.get(entrega["zona"])
    # Con zonas publicadas hay que elegir una: la tienda ya la pidió, y cobrar
    # la tarifa base a quien no eligió sería cobrarle un precio que no vio.
    if zona is None and (zonas or envios.exige_zona):
        faltan["zona"] = "Elige tu zona de entrega."
    if faltan:
        raise ErrorCompra("Revisa los datos de entrega.", "DATOS", campos=faltan)
    minutos = int(reparto.promesa_de(envios, zona).total_seconds() // 60)
    return reparto.tarifa_de(envios, zona), minutos, zona.nombre if zona else ""


def _resolver_lineas(items) -> list[dict]:
    lineas = []
    for item in items:
        presentacion = item["presentacion"]
        producto = presentacion.producto
        if (
            not (presentacion.estado_presentacion and producto.estado_producto)
            or presentacion.precio_unitario <= 0
        ):
            raise ErrorCompra(
                f"{producto.nombre_producto} ya no está disponible. Quítalo del pedido.",
                "NO_DISPONIBLE",
                409,
            )
        try:
            elegidas = opciones_de_producto.validar(producto, item["opciones"])
        except opciones_de_producto.OpcionInvalida as error:
            raise ErrorCompra(f"{producto.nombre_producto}: {error}", "OPCIONES", 409) from error
        extras = sum((o.precio_extra for o in elegidas), Decimal("0"))
        lineas.append(
            {**item, "elegidas": elegidas, "unitario": presentacion.precio_unitario + extras}
        )
    return lineas


def _cliente(contacto, *, direccion):
    """
    Siempre por nombre Y teléfono, y sin tocar lo guardado.

    La tienda no verifica quién es nadie: si bastara el nombre, dos «Juan
    Pérez» serían la misma persona, y si se actualizara la ficha, cualquiera
    podría cambiarle la dirección a un cliente conocido.
    """
    datos = {
        "nombre_cliente": contacto["nombre"],
        "telefono_cliente": contacto["telefono"],
    }
    cliente = Cliente.objects.filter(**datos).order_by("id").first()
    if cliente is None:
        return Cliente.objects.create(
            **datos, direccion_cliente=direccion, autorizo_datos_en=timezone.now()
        )
    if cliente.autorizo_datos_en is None:
        cliente.autorizo_datos_en = timezone.now()
        cliente.save(update_fields=["autorizo_datos_en"])
    return cliente


def _guardar_lineas(pedido, lineas, tarifa, zona):
    for linea in lineas:
        detalle = DetallePedido(
            pedido=pedido,
            presentacion=linea["presentacion"],
            cantidad=linea["cantidad"],
            precio_unitario=linea["unitario"],
            es_catalogo=True,
            nota=linea["nota"],
            opciones=[
                {
                    "grupo": o.grupo.nombre,
                    "opcion": o.nombre,
                    "precio_extra": str(o.precio_extra),
                }
                for o in linea["elegidas"]
            ],
        )
        detalle.precio_calculado_en_servidor = True
        detalle.save()
    if tarifa > 0:
        # Va como línea para que el total del pedido, la factura y la caja
        # cuadren con lo que se cobró. La pone el negocio, no el cliente.
        DetallePedido.objects.create(
            pedido=pedido,
            nombre_personalizado=f"Domicilio ({zona})" if zona else "Domicilio",
            cantidad=1,
            precio_unitario=tarifa,
            es_catalogo=False,
            origen="ADMIN",
            estado_revision="ACEPTADO",
        )


@transaction.atomic
def crear(tenant, datos) -> tuple[Compra, str | None]:
    """El pedido con su compra y, si se paga en línea, a dónde ir a pagar."""
    config = configuracion(tenant)
    en_linea = datos["pago"] == "en_linea"
    if en_linea and _pago_en_linea(tenant, config) is None:
        raise ErrorCompra(
            "El pago en línea no está disponible. Elige otra forma de pago.",
            "PAGO_NO_DISPONIBLE",
        )
    if not en_linea and not config.paga_al_recibir:
        raise ErrorCompra("Este negocio solo recibe pagos en línea.", "PAGO_NO_DISPONIBLE")

    entrega = datos["entrega"]
    tarifa, minutos, zona = _resolver_entrega(tenant, config, entrega)
    lineas = _resolver_lineas(datos["items"])
    total = sum((li["unitario"] * li["cantidad"] for li in lineas), Decimal("0")) + tarifa
    if total != datos["total_visto"]:
        # Nadie paga un total que no vio: se le devuelven los precios de hoy
        # para que los revise y confirme.
        raise ErrorCompra(
            "Algunos precios cambiaron mientras armabas el pedido. "
            "Ya los actualizamos: revisa el total y confirma.",
            "PRECIOS_CAMBIARON",
            409,
            precios={li["clave"]: float(li["unitario"]) for li in lineas},
        )

    a_domicilio = entrega["modo"] == Compra.Entrega.DOMICILIO
    direccion = f"{entrega['direccion']}, {entrega['barrio']}" if a_domicilio else ""
    contacto = datos["contacto"]
    pedido = Pedido.objects.create(
        cliente=_cliente(contacto, direccion=direccion),
        estado="PENDIENTE",
        observaciones="Domicilio" if a_domicilio else "Recoge en el local",
        # Siempre en el pedido: la ficha de un cliente conocido puede tener
        # otra dirección.
        direccion_entrega=direccion,
        indicaciones_entrega=entrega["indicaciones"],
        contexto={
            "compra": {
                "entrega": entrega["modo"],
                "zona": zona,
                "correo": contacto["correo"],
            }
        },
    )
    _guardar_lineas(pedido, lineas, tarifa, zona)
    pedido.actualizar_total()
    registrar_recibido(pedido)
    reservar_o_400(pedido)

    compra = Compra.objects.create(
        pedido=pedido,
        referencia=f"P{pedido.pk}-{''.join(secrets.choice(ALFABETO) for _ in range(14))}",
        entrega=entrega["modo"],
        minutos=minutos,
        domicilio=tarifa,
        correo=contacto["correo"],
        estado_pago=EstadoPago.PENDIENTE if en_linea else EstadoPago.AL_RECIBIR,
    )
    _anotar_pago(compra)
    return compra, _abrir_cobro(compra) if en_linea else None


# ==========================================================================
# COBRAR
# ==========================================================================
def _abrir_cobro(compra) -> str:
    """Un intento nuevo con la pasarela, y su dirección de pago."""
    tenant = compra.tenant
    llaves = wompi.credenciales(configuracion(tenant))
    base = tenant.url_publica()
    if not llaves or not base:
        raise ErrorCompra(
            "El pago en línea no está disponible. Escríbenos y lo resolvemos.",
            "PAGO_NO_DISPONIBLE",
        )
    pedido = Pedido.objects.select_related("cliente").get(pk=compra.pedido_id)
    intento = IntentoPago.objects.create(
        compra=compra,
        referencia=f"{compra.referencia}-{compra.intentos.count() + 1}",
        monto_centavos=int(pedido.total_pedido * 100),
        pruebas=llaves.pruebas,
    )
    return wompi.url_de_pago(
        llaves,
        referencia=intento.referencia,
        monto_centavos=intento.monto_centavos,
        regreso=f"{base.rstrip('/')}/tienda/pedido/{compra.referencia}",
        correo=compra.correo,
        nombre=pedido.cliente.nombre_cliente if pedido.cliente else "",
    )


def puede_reintentar(compra) -> bool:
    """
    Cuando el último intento terminó mal, o cuando se abandonó sin llegar a
    pagar (la pasarela nunca nos dio una transacción). Con una en curso no: se
    podría cobrar dos veces.
    """
    if compra.pedido.estado in ("CERRADO", "ENTREGADO"):
        return False
    if compra.estado_pago in (EstadoPago.RECHAZADO, EstadoPago.ERROR):
        return True
    ultimo = compra.intentos.first()
    return (
        compra.estado_pago == EstadoPago.PENDIENTE
        and ultimo is not None
        and not ultimo.transaccion_id
    )


@transaction.atomic
def reintentar(compra) -> str:
    compra = Compra.objects.select_for_update().get(pk=compra.pk)
    if not puede_reintentar(compra):
        raise ErrorCompra("Este pedido ya no admite otro pago.", "NO_REINTENTABLE", 409)
    url = _abrir_cobro(compra)
    compra.estado_pago = EstadoPago.PENDIENTE
    compra.save(update_fields=["estado_pago", "fecha_actualizacion"])
    _anotar_pago(compra)
    return url


@transaction.atomic
def aplicar(intento, datos) -> bool:
    """
    Aplica lo que dijo la pasarela sobre una transacción. Devuelve si se aceptó.

    Es el ÚNICO sitio que marca un pago aprobado. Llega aquí lo que Wompi firmó
    o lo que contestó a nuestra llave privada, y aun así se comprueba que sea
    por esta referencia, este monto y esta moneda.
    """
    # La compra se bloquea primero: el evento y la consulta de la pantalla
    # llegan a la vez, y los dos verían «pendiente».
    compra = Compra.all_tenants.select_for_update().get(pk=intento.compra_id)
    intento = IntentoPago.all_tenants.get(pk=intento.pk)
    nuevo = ESTADOS_WOMPI.get(datos.get("status"))
    coincide = (
        datos.get("reference") == intento.referencia
        and datos.get("amount_in_cents") == intento.monto_centavos
        and datos.get("currency") == wompi.MONEDA
    )
    if nuevo is None or not coincide:
        logger.warning("Transacción de Wompi que no corresponde al intento %s", intento.pk)
        return False

    # Un aprobado solo puede pasar a anulado: los eventos llegan desordenados y
    # un «pendiente» viejo no puede deshacer un pago.
    if intento.estado == EstadoPago.APROBADO and nuevo != EstadoPago.ANULADO:
        return True
    if intento.estado == nuevo and intento.transaccion_id:
        return True

    medio = str(datos.get("payment_method_type") or "")
    intento.estado = nuevo
    intento.transaccion_id = str(datos.get("id") or "")[:80]
    intento.medio = wompi.MEDIOS.get(medio, medio.replace("_", " ").capitalize())[:40]
    intento.mensaje = str(datos.get("status_message") or "")[:255]
    intento.save(update_fields=["estado", "transaccion_id", "medio", "mensaje"])

    otros = IntentoPago.all_tenants.filter(compra=compra).exclude(pk=intento.pk)
    if otros.filter(estado=EstadoPago.APROBADO).exists():
        # Ya estaba pagada por otro intento. No cambia de estado, pero si este
        # también cobró, hay que devolverlo: lo decide una persona.
        if nuevo == EstadoPago.APROBADO:
            registrar(
                compra.pedido, "NOTAS", f"Pago repetido: {intento.medio} {intento.transaccion_id}"
            )
            _avisar(
                compra,
                f"Pago repetido en el pedido #{compra.pedido_id}",
                "La pasarela aprobó dos pagos. Revísalo y devuelve uno.",
            )
        return True
    if nuevo != EstadoPago.APROBADO and otros.filter(pk__gt=intento.pk).exists():
        # Noticias de un intento viejo mientras hay otro en curso: se guardan,
        # pero la compra la cuenta el último.
        return True

    compra.estado_pago = nuevo
    compra.save(update_fields=["estado_pago", "fecha_actualizacion"])
    _anotar_pago(compra, intento)
    prueba = " (PRUEBA, sin dinero real)" if intento.pruebas else ""
    if nuevo == EstadoPago.APROBADO:
        registrar(compra.pedido, "NOTAS", f"Pago aprobado con {intento.medio or 'Wompi'}{prueba}")
        _avisar(compra, f"Pago aprobado: pedido #{compra.pedido_id}{prueba}", "Ya se puede preparar.")
    elif nuevo == EstadoPago.ANULADO:
        registrar(compra.pedido, "NOTAS", f"Pago anulado{prueba}")
        _avisar(compra, f"Pago anulado: pedido #{compra.pedido_id}", "La pasarela anuló el pago.")
    return True


def _avisar(compra, titulo, mensaje):
    Notificacion.all_tenants.create(
        tenant_id=compra.tenant_id,
        tipo="PEDIDO_NUEVO",
        titulo=titulo,
        mensaje=mensaje,
        enlace="/pedidos",
    )


TEXTO_INTERNO = {
    EstadoPago.PENDIENTE: "PAGO EN LÍNEA SIN CONFIRMAR. No preparar todavía.",
    EstadoPago.APROBADO: "PAGADO en línea.",
    EstadoPago.RECHAZADO: "PAGO RECHAZADO. No preparar.",
    EstadoPago.ERROR: "PAGO CON ERROR. No preparar.",
    EstadoPago.ANULADO: "PAGO ANULADO. No entregar sin revisar.",
    EstadoPago.AL_RECIBIR: "Paga al recibir.",
}


def _anotar_pago(compra, intento=None):
    """
    El estado del pago, a la vista en el pedido del panel.

    Va en las notas internas y no en un estado nuevo: quien despacha ya las
    lee, y «sin pagar» es lo que tiene que ver ANTES de encender el fogón.
    """
    nota = TEXTO_INTERNO[compra.estado_pago]
    if intento is not None and intento.transaccion_id:
        nota += f" {intento.medio} · {intento.transaccion_id}"
        if intento.pruebas:
            nota += " · PRUEBA, sin dinero real"
    # Solo se reemplaza la línea propia: el resto lo escribió el equipo.
    pedido = Pedido.all_tenants.get(pk=compra.pedido_id)
    resto = [li for li in pedido.notas_internas.splitlines() if not li.startswith("[Pago] ")]
    pedido.notas_internas = "\n".join([f"[Pago] {nota}", *resto])
    pedido.save(update_fields=["notas_internas"])


# ==========================================================================
# CONSULTAR
# ==========================================================================
def refrescar(compra, transaccion_id="") -> Compra:
    """
    Si el pago sigue pendiente, pregúntale a la pasarela.

    `transaccion_id` lo trae el navegador al volver: no se le cree nada, solo
    dice por cuál transacción preguntar.
    """
    if compra.estado_pago != EstadoPago.PENDIENTE:
        return compra
    intento = compra.intentos.first()
    if intento is None:
        return compra
    por_consultar = intento.transaccion_id or transaccion_id
    ahora = timezone.now()
    reciente = intento.consultado_en and ahora - intento.consultado_en < PAUSA_ENTRE_CONSULTAS
    if not por_consultar or reciente:
        return compra
    llaves = wompi.credenciales(configuracion(compra.tenant))
    if not llaves:
        return compra
    IntentoPago.objects.filter(pk=intento.pk).update(consultado_en=ahora)
    try:
        datos = wompi.consultar(llaves, por_consultar)
    except wompi.ErrorPasarela:
        # Sin respuesta no se sabe nada: sigue pendiente y el evento firmado
        # llegará por su lado.
        return compra
    # Puede ser de un intento anterior (se abrieron dos pestañas de pago).
    suyo = compra.intentos.filter(referencia=str(datos.get("reference") or "")).first()
    if suyo is not None:
        aplicar(suyo, datos)
        compra.refresh_from_db()
    return compra


def _nombre_de(detalle) -> str:
    if not detalle.presentacion_id:
        return detalle.nombre_personalizado or ""
    producto = detalle.presentacion.producto.nombre_producto
    tamano = detalle.presentacion.nombre_presentacion.strip()
    if not tamano or tamano.lower() == producto.lower():
        return producto
    return f"{producto}, {tamano}"


def recibo(compra) -> dict:
    """Lo que se le muestra a quien tiene la referencia."""
    pedido = compra.pedido
    intento = compra.intentos.first()
    domicilio = compra.domicilio
    lineas = [
        {
            "nombre": _nombre_de(d),
            "cantidad": float(d.cantidad),
            "opciones": [o.get("opcion", "") for o in d.opciones],
            "nota": d.nota,
            "subtotal": float(d.subtotal),
        }
        for d in pedido.detalles.select_related("presentacion__producto").order_by("id")
        # El domicilio va en su propio renglón del total.
        if d.presentacion_id or not (d.nombre_personalizado or "").startswith("Domicilio")
    ]
    return {
        "referencia": compra.referencia,
        "pedido_id": pedido.pk,
        "fecha": pedido.fecha_pedido.isoformat(),
        "nombre": pedido.cliente.nombre_cliente if pedido.cliente else "",
        "entrega": compra.entrega,
        "direccion": pedido.direccion_entrega,
        "minutos": compra.minutos,
        "lineas": lineas,
        "subtotal": float(pedido.total_pedido - domicilio),
        "domicilio": float(domicilio),
        "total": float(pedido.total_pedido),
        "pago": {
            "estado": compra.estado_pago,
            "medio": intento.medio if intento else "",
            "mensaje": MENSAJES.get(compra.estado_pago, ""),
            "transaccion": intento.transaccion_id if intento else "",
            "pruebas": bool(intento and intento.pruebas),
            "puede_reintentar": puede_reintentar(compra),
        },
    }
