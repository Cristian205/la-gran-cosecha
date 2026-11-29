"""
El pedido en la mesa, de punta a punta.

    entrar(token)            el escaneo: abre o se une a la sesión de la mesa
    borrador_del_dispositivo la cookie de vuelta: el borrador de ESTE móvil
    agregar / cambiar / quitar las líneas
    confirmar                el borrador se vuelve pedido, en UNA transacción
    resumen                  lo que la tienda pinta, con precios calculados

Todo se valida dos veces: al editar, para avisar pronto («ya no hay ajiaco»), y
otra vez dentro de la confirmación, con las filas bloqueadas, porque entre una
cosa y otra el negocio pudo pausar el menú, agotar el plato o retirar una
opción. La primera es cortesía; la segunda es la que cuenta.

El cliente NUNCA manda precios. Ni siquiera los ve como dato de entrada: el
precio de una línea se calcula aquí, del menú de hoy y de las opciones, y se
congela una sola vez, en `DetallePedido`, al confirmar.
"""
from collections import Counter, defaultdict
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import F, Max, Q
from django.utils import timezone

from apps.business.aplicar import modulos_activos
from apps.catalog.models import Opcion
from apps.menus import vigencia
from apps.menus.models import ItemMenu
from apps.orders.models import DetallePedido, EventoPedido, Pedido

from .models import (
    MAX_LINEAS_POR_BORRADOR,
    MAX_UNIDADES_POR_LINEA,
    Borrador,
    EventoPuntoQR,
    LineaBorrador,
    PuntoQR,
    SesionMesa,
)
from .tokens import generar_clave_borrador, generar_token, hash_de_clave


def _avisar_mesa(recurso):
    """El panel de mesas refresca esta mesa (si alguien lo está mirando)."""
    from apps.tiempo_real.emitir import emitir  # noqa: PLC0415

    emitir(recurso.tenant_id, "mesas", "mesa.estado", {"recurso": recurso.pk})

#: Los slugs de `billing` que este flujo consulta, nombrados una vez.
MODULO = "pedidos-mesa"
MODULO_COCINA = "cocina"


class ErrorMesa(Exception):
    """
    Un «no» del negocio con un código estable que la tienda sabe pintar.

    `estado` es el HTTP: 404 cuando para el comensal la cosa sencillamente no
    existe (un token que no es de este negocio), 409 cuando existe pero ahora
    no se puede.
    """

    def __init__(self, mensaje: str, codigo: str, estado: int = 409, **datos):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.codigo = codigo
        self.estado = estado
        self.datos = datos

    def como_respuesta(self) -> dict:
        return {"detail": self.mensaje, "codigo": self.codigo, **self.datos}


# ==========================================================================
# 1. ENTRAR A LA MESA
# ==========================================================================
def _caducar_si_toca(sesion: SesionMesa, ahora=None) -> bool:
    """
    Cierra una sesión abandonada. Devuelve True si la cerró.

    Solo las que NO tienen pedidos: una mesa con pedidos tiene una cuenta por
    cobrar, y esa solo la cierra la caja. Las demás —alguien escaneó, miró y
    se fue— caducan para que el siguiente que se siente no herede el borrador
    del anterior.
    """
    ahora = ahora or timezone.now()
    limite = ahora - timedelta(minutes=settings.MESA_MINUTOS_INACTIVIDAD)
    if sesion.ultima_actividad >= limite:
        return False
    if sesion.borradores.filter(estado=Borrador.Estado.CONFIRMADO).exists():
        return False
    cerrar_sesion(sesion, usuario=None)
    return True


def cerrar_sesion(sesion: SesionMesa, usuario=None) -> SesionMesa:
    """La mesa queda libre. Lo que estaba a medio armar se da por abandonado."""
    sesion.borradores.filter(estado=Borrador.Estado.BORRADOR).update(
        estado=Borrador.Estado.ABANDONADO
    )
    sesion.estado = SesionMesa.Estado.CERRADA
    sesion.cerrada_en = timezone.now()
    sesion.cerrada_por = usuario
    sesion.save(update_fields=["estado", "cerrada_en", "cerrada_por", "ultima_actividad"])
    _avisar_mesa(sesion.recurso)
    return sesion


def _sesion_abierta(recurso) -> SesionMesa:
    """
    La sesión ABIERTA de la mesa, o una nueva.

    Dos móviles que escanean a la vez pueden intentar crearla los dos; la
    restricción única de la base de datos deja pasar a uno y el otro se une a
    la que ganó. Sin el `atomic` interno, el error dejaría inservible la
    transacción de afuera en PostgreSQL.
    """
    sesion = SesionMesa.objects.filter(recurso=recurso, estado=SesionMesa.Estado.ABIERTA).first()
    if sesion is not None and _caducar_si_toca(sesion):
        sesion = None
    if sesion is not None:
        return sesion
    try:
        with transaction.atomic():
            sesion = SesionMesa.objects.create(recurso=recurso)
        _avisar_mesa(recurso)
        return sesion
    except IntegrityError:
        return SesionMesa.objects.get(recurso=recurso, estado=SesionMesa.Estado.ABIERTA)


def punto_por_token(token: str) -> PuntoQR:
    """
    El QR de ESTE negocio con ese token. El manager con ámbito ya descarta los
    de otros negocios: un token válido en otro dominio es un 404 aquí.
    """
    punto = (
        PuntoQR.objects.select_related("recurso", "recurso__ubicacion")
        .filter(token=token or "")
        .first()
    )
    if punto is None:
        raise ErrorMesa("Este código no corresponde a ninguna mesa.", "QR_INVALIDO", 404)
    if not (punto.activo and punto.recurso.activo):
        raise ErrorMesa(
            "Este código no está activo. Pide ayuda al personal.", "MESA_INACTIVA"
        )
    return punto


@transaction.atomic
def entrar(token: str, clave: str | None = None):
    """
    El escaneo. Devuelve `(borrador, clave_nueva)`.

    `clave_nueva` es None si el dispositivo ya traía una cookie válida: no se
    le cambia, para que conserve sus rondas anteriores. Si la traía de OTRA
    mesa (se cambió de mesa), el borrador de allá se abandona: un móvil arma
    un pedido a la vez, en la mesa donde está sentado.
    """
    punto = punto_por_token(token)
    sesion = _sesion_abierta(punto.recurso)

    clave_nueva = None
    if clave:
        clave_hash = hash_de_clave(clave)
    else:
        clave_nueva, clave_hash = generar_clave_borrador()

    abierto = Borrador.objects.filter(clave_hash=clave_hash, estado=Borrador.Estado.BORRADOR).first()
    if abierto is not None and abierto.sesion_id == sesion.pk:
        borrador = abierto
    else:
        if abierto is not None:
            abierto.estado = Borrador.Estado.ABANDONADO
            abierto.save(update_fields=["estado", "actualizado_en"])
        borrador = Borrador.objects.create(sesion=sesion, clave_hash=clave_hash)

    _tocar(sesion)
    return borrador, clave_nueva


def borrador_del_dispositivo(clave: str | None) -> Borrador:
    """
    El borrador abierto de este móvil, o el de la ronda siguiente.

    Si su último borrador ya se confirmó y la mesa sigue abierta, se le abre
    uno nuevo en la misma sesión: es la «otra ronda» (el postre, el café). Si
    la mesa ya se cerró —se cobró, o caducó—, la cookie no sirve: hay que
    volver a escanear, y eso es lo correcto, porque quizá ya es otra mesa.
    """
    if not clave:
        raise ErrorMesa("Escanea el código de tu mesa para pedir.", "SIN_MESA", 404)
    clave_hash = hash_de_clave(clave)
    ultimo = (
        Borrador.objects.select_related("sesion", "sesion__recurso", "sesion__recurso__ubicacion")
        .filter(clave_hash=clave_hash)
        .order_by("-fecha_creacion", "-pk")
        .first()
    )
    if ultimo is None or ultimo.sesion.estado != SesionMesa.Estado.ABIERTA:
        raise ErrorMesa("Escanea el código de tu mesa para pedir.", "SIN_MESA", 404)
    if _caducar_si_toca(ultimo.sesion):
        raise ErrorMesa("Escanea el código de tu mesa para pedir.", "SIN_MESA", 404)
    if ultimo.estado == Borrador.Estado.BORRADOR:
        return ultimo
    if ultimo.estado == Borrador.Estado.ABANDONADO:
        raise ErrorMesa("Escanea el código de tu mesa para pedir.", "SIN_MESA", 404)
    try:
        with transaction.atomic():
            nuevo = Borrador.objects.create(sesion=ultimo.sesion, clave_hash=clave_hash)
    except IntegrityError:
        # Dos pestañas pidieron la ronda nueva a la vez: se queda la que ganó.
        nuevo = Borrador.objects.get(clave_hash=clave_hash, estado=Borrador.Estado.BORRADOR)
    return Borrador.objects.select_related(
        "sesion", "sesion__recurso", "sesion__recurso__ubicacion"
    ).get(pk=nuevo.pk)


def _tocar(sesion: SesionMesa):
    """La mesa tuvo actividad: aleja su caducidad."""
    sesion.save(update_fields=["ultima_actividad"])


# ==========================================================================
# 2. QUÉ SE PUEDE PEDIR EN ESTA MESA
# ==========================================================================
def menus_de_la_mesa(recurso, ahora=None) -> list:
    """Los menús de hoy que valen para la sede de la mesa."""
    return vigencia.menus_de_hoy(ahora=ahora, ubicacion=recurso.ubicacion_id)


def _item_pedible(item: ItemMenu, recurso, ahora=None):
    """
    Lanza el error que corresponda si este plato no se puede pedir AHORA en
    esta mesa. Es la regla única: la usan editar y confirmar.
    """
    menu = item.menu
    # Una mesa sin sede (el negocio tiene un solo local) ve todos los menús,
    # igual que `menus_de_hoy(ubicacion=None)`.
    if menu.ubicacion_id and recurso.ubicacion_id and menu.ubicacion_id != recurso.ubicacion_id:
        raise ErrorMesa("Ese plato no se ofrece en esta sede.", "MENU_NO_VIGENTE", item=item.pk)
    if not vigencia.se_puede_pedir(menu, ahora):
        estado = vigencia.estado_publico(menu, ahora)
        mensaje = {
            vigencia.EstadoPublico.PAUSADO: f"«{menu.nombre}» está en pausa un momento.",
            vigencia.EstadoPublico.PROXIMO: f"«{menu.nombre}» abre a las {menu.hora_inicio:%H:%M}.",
        }.get(estado, f"«{menu.nombre}» ya no está disponible.")
        raise ErrorMesa(mensaje, "MENU_NO_VIGENTE", item=item.pk)
    presentacion = item.presentacion
    if not (presentacion.estado_presentacion and presentacion.producto.estado_producto):
        raise ErrorMesa("Ese plato ya no se ofrece.", "AGOTADO", item=item.pk)
    if item.agotado:
        raise ErrorMesa(
            f"Se acabó {presentacion.producto.nombre_producto}.", "AGOTADO", item=item.pk
        )


def _opciones_validas(item: ItemMenu, ids) -> list:
    """
    Las opciones elegidas, comprobadas contra los grupos del plato: que sean
    suyas, que estén activas y que cada grupo tenga entre su mínimo y su
    máximo. Devuelve los objetos `Opcion` en el orden de los grupos.
    """
    if not isinstance(ids, list) or not all(isinstance(i, int) for i in ids):
        raise ErrorMesa("Las opciones no son válidas.", "OPCIONES_INVALIDAS", 400)
    if len(set(ids)) != len(ids):
        raise ErrorMesa("Elegiste la misma opción dos veces.", "OPCIONES_INVALIDAS", 400)

    enlaces = [
        e
        for e in item.presentacion.producto.grupos_opciones.select_related("grupo").order_by("orden")
        if e.grupo.activo
    ]
    grupos = {e.grupo_id: e.grupo for e in enlaces}
    opciones = {
        o.pk: o
        for o in Opcion.objects.filter(pk__in=ids, grupo_id__in=grupos, activo=True).select_related("grupo")
    }
    if len(opciones) != len(ids):
        raise ErrorMesa(
            "Una de las opciones ya no está disponible. Revisa el plato.",
            "OPCIONES_INVALIDAS",
            item=item.pk,
        )

    por_grupo = Counter(o.grupo_id for o in opciones.values())
    for grupo in grupos.values():
        elegidas = por_grupo.get(grupo.pk, 0)
        if elegidas < grupo.minimo:
            raise ErrorMesa(
                f"Elige {grupo.nombre.lower()}.", "OPCIONES_INVALIDAS", 400, item=item.pk
            )
        if elegidas > grupo.maximo:
            raise ErrorMesa(
                f"En {grupo.nombre.lower()} puedes elegir hasta {grupo.maximo}.",
                "OPCIONES_INVALIDAS",
                400,
                item=item.pk,
            )

    orden_grupo = {g: i for i, g in enumerate(grupos)}
    return sorted(opciones.values(), key=lambda o: (orden_grupo[o.grupo_id], o.orden, o.pk))


def precio_de_linea(item: ItemMenu, opciones) -> Decimal:
    """El precio por unidad: el del menú de hoy más los adicionales."""
    return item.precio_vigente + sum((o.precio_extra for o in opciones), Decimal("0"))


def _comprobar_cupo(item: ItemMenu, cantidad_total: int):
    if item.cupo is not None and cantidad_total > item.disponibles:
        quedan = item.disponibles
        nombre = item.presentacion.producto.nombre_producto
        raise ErrorMesa(
            f"De {nombre} solo quedan {quedan}." if quedan else f"Se acabó {nombre}.",
            "AGOTADO",
            item=item.pk,
            disponibles=quedan,
        )


def _item(item_id) -> ItemMenu:
    item = (
        ItemMenu.objects.select_related("menu", "presentacion__producto")
        .filter(pk=item_id)
        .first()
    )
    if item is None:
        raise ErrorMesa("Ese plato no está en el menú.", "MENU_NO_VIGENTE", 404)
    return item


# ==========================================================================
# 3. EDITAR EL BORRADOR
# ==========================================================================
def _exigir_abierto(borrador: Borrador):
    if borrador.estado != Borrador.Estado.BORRADOR:
        raise ErrorMesa("Este pedido ya se envió.", "BORRADOR_CERRADO")


def _subir_version(borrador: Borrador):
    Borrador.objects.filter(pk=borrador.pk).update(version=F("version") + 1)
    borrador.refresh_from_db(fields=["version", "actualizado_en"])
    _tocar(borrador.sesion)


def _unidades_del_item(borrador: Borrador, item_id, excepto=None) -> int:
    lineas = borrador.lineas.filter(item_id=item_id)
    if excepto is not None:
        lineas = lineas.exclude(pk=excepto)
    return sum(lineas.values_list("cantidad", flat=True))


def _cantidad(valor) -> int:
    if isinstance(valor, bool) or not isinstance(valor, int):
        raise ErrorMesa("La cantidad no es válida.", "CANTIDAD_INVALIDA", 400)
    if not 1 <= valor <= MAX_UNIDADES_POR_LINEA:
        raise ErrorMesa(
            f"Puedes pedir entre 1 y {MAX_UNIDADES_POR_LINEA} de cada plato.",
            "CANTIDAD_INVALIDA",
            400,
        )
    return valor


def _nota(valor) -> str:
    return " ".join(str(valor or "").split())[:200]


@transaction.atomic
def agregar_linea(borrador: Borrador, item_id, cantidad, opciones=None, nota="") -> LineaBorrador:
    """
    Agrega un plato. Si ya hay una línea IGUAL (mismo plato, mismas opciones,
    misma nota), le suma la cantidad: dos «ajiaco sin cebolla» son una línea
    de 2, no dos líneas de 1.
    """
    borrador = Borrador.objects.select_for_update().get(pk=borrador.pk)
    _exigir_abierto(borrador)
    cantidad = _cantidad(cantidad)
    nota = _nota(nota)
    item = _item(item_id)
    recurso = borrador.sesion.recurso
    _item_pedible(item, recurso)
    elegidas = _opciones_validas(item, opciones or [])
    ids = [o.pk for o in elegidas]

    igual = next(
        (
            linea
            for linea in borrador.lineas.filter(item=item, nota=nota)
            if sorted(linea.opciones) == sorted(ids)
        ),
        None,
    )
    if igual is not None:
        nueva = igual.cantidad + cantidad
        _cantidad(nueva)
        _comprobar_cupo(item, _unidades_del_item(borrador, item.pk) + cantidad)
        igual.cantidad = nueva
        igual.save(update_fields=["cantidad"])
        linea = igual
    else:
        if borrador.lineas.count() >= MAX_LINEAS_POR_BORRADOR:
            raise ErrorMesa(
                "Tu pedido ya tiene demasiados platos distintos. Envíalo y pide otra ronda.",
                "DEMASIADAS_LINEAS",
            )
        _comprobar_cupo(item, _unidades_del_item(borrador, item.pk) + cantidad)
        linea = LineaBorrador.objects.create(
            borrador=borrador, item=item, cantidad=cantidad, opciones=ids, nota=nota
        )
    _subir_version(borrador)
    return linea


def _linea(borrador: Borrador, linea_id) -> LineaBorrador:
    linea = borrador.lineas.select_related("item__menu", "item__presentacion__producto").filter(
        pk=linea_id
    ).first()
    if linea is None:
        raise ErrorMesa("Ese plato ya no está en tu pedido.", "LINEA_INEXISTENTE", 404)
    return linea


@transaction.atomic
def cambiar_linea(borrador: Borrador, linea_id, **cambios) -> LineaBorrador:
    """Cambia cantidad, opciones o nota. Solo lo que venga."""
    borrador = Borrador.objects.select_for_update().get(pk=borrador.pk)
    _exigir_abierto(borrador)
    linea = _linea(borrador, linea_id)
    item = linea.item

    if "cantidad" in cambios:
        cantidad = _cantidad(cambios["cantidad"])
        # Bajar la cantidad de un plato agotado se permite: es lo que la
        # tienda le pide al comensal que haga. Subirla, no.
        if cantidad > linea.cantidad:
            _item_pedible(item, borrador.sesion.recurso)
            _comprobar_cupo(item, _unidades_del_item(borrador, item.pk, excepto=linea.pk) + cantidad)
        linea.cantidad = cantidad
    if "opciones" in cambios:
        _item_pedible(item, borrador.sesion.recurso)
        linea.opciones = [o.pk for o in _opciones_validas(item, cambios["opciones"] or [])]
    if "nota" in cambios:
        linea.nota = _nota(cambios["nota"])

    linea.save()
    _subir_version(borrador)
    return linea


@transaction.atomic
def quitar_linea(borrador: Borrador, linea_id):
    borrador = Borrador.objects.select_for_update().get(pk=borrador.pk)
    _exigir_abierto(borrador)
    _linea(borrador, linea_id).delete()
    _subir_version(borrador)


@transaction.atomic
def cambiar_datos(borrador: Borrador, **datos) -> Borrador:
    """El nombre de quien pide («Ana») y las observaciones del pedido."""
    borrador = Borrador.objects.select_for_update().get(pk=borrador.pk)
    _exigir_abierto(borrador)
    campos = []
    if "nombre_comensal" in datos:
        borrador.nombre_comensal = " ".join(str(datos["nombre_comensal"] or "").split())[:60]
        campos.append("nombre_comensal")
    if "observaciones" in datos:
        borrador.observaciones = str(datos["observaciones"] or "").strip()[:300]
        campos.append("observaciones")
    if campos:
        borrador.save(update_fields=[*campos, "actualizado_en"])
        _subir_version(borrador)
    return borrador


# ==========================================================================
# 4. LO QUE VE EL COMENSAL
# ==========================================================================
def resumen(borrador: Borrador, ahora=None) -> dict:
    """
    El borrador con precios y alertas calculados AHORA.

    Las alertas son lo que impediría confirmar: la tienda marca esas líneas y
    deja quitarlas o cambiarlas, en vez de esperar al «Confirmar» para decir
    que no.
    """
    recurso = borrador.sesion.recurso
    lineas = list(
        borrador.lineas.select_related("item__menu", "item__presentacion__producto")
    )
    ids = {i for linea in lineas for i in linea.opciones}
    opciones = {o.pk: o for o in Opcion.objects.filter(pk__in=ids).select_related("grupo")}
    unidades = Counter()
    for linea in lineas:
        unidades[linea.item_id] += linea.cantidad

    salida, total = [], Decimal("0")
    for linea in lineas:
        item = linea.item
        elegidas = [opciones[i] for i in linea.opciones if i in opciones]
        alerta = None
        try:
            _item_pedible(item, recurso, ahora)
            if any(not o.activo for o in elegidas) or len(elegidas) != len(linea.opciones):
                raise ErrorMesa("Una de las opciones ya no está disponible.", "OPCIONES_INVALIDAS")
            _comprobar_cupo(item, unidades[item.pk])
        except ErrorMesa as error:
            alerta = {"codigo": error.codigo, "mensaje": error.mensaje}
        precio = precio_de_linea(item, elegidas)
        subtotal = precio * linea.cantidad
        total += subtotal
        producto = item.presentacion.producto
        salida.append(
            {
                "id": linea.pk,
                "item": item.pk,
                "nombre": producto.nombre_producto,
                "cantidad": linea.cantidad,
                "opciones": [
                    {"id": o.pk, "grupo": o.grupo.nombre, "nombre": o.nombre, "precio_extra": str(o.precio_extra)}
                    for o in elegidas
                ],
                "nota": linea.nota,
                "precio_unitario": str(precio),
                "subtotal": str(subtotal),
                "alerta": alerta,
            }
        )
    return {
        "version": borrador.version,
        "estado": borrador.estado,
        "nombre_comensal": borrador.nombre_comensal,
        "observaciones": borrador.observaciones,
        "lineas": salida,
        "unidades": sum(unidades.values()),
        "total": str(total),
        "se_puede_confirmar": bool(salida) and not any(l["alerta"] for l in salida),
    }


def datos_de_mesa(recurso) -> dict:
    return {
        "codigo": recurso.codigo,
        "nombre": recurso.nombre,
        "zona": recurso.zona,
        "ubicacion": recurso.ubicacion_id,
    }


# ==========================================================================
# 5. CONFIRMAR
# ==========================================================================
def _siguiente_numero(hoy) -> int:
    ultimo = Pedido.objects.filter(fecha_operacion=hoy, numero_dia__isnull=False).aggregate(
        m=Max("numero_dia")
    )["m"]
    return (ultimo or 0) + 1


def _crear_pedido(borrador: Borrador, total_lineas) -> Pedido:
    """
    El pedido con el número del día. Dos mesas que confirman en el mismo
    instante pueden calcular el mismo número; la restricción única deja pasar
    a una y la otra lo intenta con el siguiente.
    """
    hoy = timezone.localdate()
    recurso = borrador.sesion.recurso
    for _ in range(10):
        try:
            with transaction.atomic():
                return Pedido.objects.create(
                    canal="MESA",
                    numero_dia=_siguiente_numero(hoy),
                    fecha_operacion=hoy,
                    observaciones=borrador.observaciones or None,
                    contexto={
                        "recurso_id": recurso.pk,
                        "recurso_nombre": recurso.nombre,
                        "sesion_id": borrador.sesion_id,
                        "borrador_id": borrador.pk,
                        "nombre_comensal": borrador.nombre_comensal,
                    },
                )
        except IntegrityError:
            continue
    raise ErrorMesa("No pudimos registrar tu pedido. Inténtalo de nuevo.", "REINTENTAR", 503)


def confirmar(borrador_id: int, version) -> tuple[Pedido, bool]:
    """
    El borrador se vuelve pedido. Devuelve `(pedido, creado)`.

    Todo o nada: si un plato no alcanza, no se reserva el cupo de ninguno, no
    nace el pedido y el borrador queda como estaba. Es idempotente: el segundo
    clic encuentra el borrador CONFIRMADO, con la fila bloqueada mientras el
    primero terminaba, y devuelve EL MISMO pedido con `creado=False`.
    """
    with transaction.atomic():
        borrador = (
            Borrador.objects.select_for_update()
            .select_related("sesion__recurso")
            .get(pk=borrador_id)
        )
        if borrador.estado == Borrador.Estado.CONFIRMADO:
            return borrador.pedido, False
        _exigir_abierto(borrador)
        if borrador.sesion.estado != SesionMesa.Estado.ABIERTA:
            raise ErrorMesa("Esta mesa ya se cerró. Escanea el código otra vez.", "SIN_MESA", 404)
        if version != borrador.version:
            raise ErrorMesa(
                "Tu pedido cambió en otra pestaña. Revísalo antes de enviarlo.",
                "VERSION_DESACTUALIZADA",
                version=borrador.version,
            )

        lineas = list(borrador.lineas.select_related("item__menu", "item__presentacion__producto"))
        if not lineas:
            raise ErrorMesa("Tu pedido está vacío.", "BORRADOR_VACIO")

        recurso = borrador.sesion.recurso
        unidades = defaultdict(int)
        congeladas = []
        for linea in lineas:
            _item_pedible(linea.item, recurso)
            elegidas = _opciones_validas(linea.item, linea.opciones)
            unidades[linea.item_id] += linea.cantidad
            congeladas.append((linea, elegidas))

        # La reserva del cupo: un UPDATE condicional por plato. La base de
        # datos decide quién se lleva la última porción; nadie lee «quedan 1»
        # y luego escribe «vendidos + 1» con lo que leyó.
        sin_cupo = []
        for item_id, cantidad in unidades.items():
            reservado = (
                ItemMenu.objects.filter(pk=item_id, agotado=False)
                .filter(Q(cupo__isnull=True) | Q(vendidos__lte=F("cupo") - cantidad))
                .update(vendidos=F("vendidos") + cantidad)
            )
            if not reservado:
                sin_cupo.append(item_id)
        if sin_cupo:
            # La excepción deshace también las reservas que sí se hicieron.
            raise ErrorMesa(
                "Algunos platos se acabaron mientras armabas tu pedido.",
                "AGOTADO",
                items=sin_cupo,
            )

        pedido = _crear_pedido(borrador, lineas)
        detalles = []
        for linea, elegidas in congeladas:
            detalle = DetallePedido(
                pedido=pedido,
                presentacion=linea.item.presentacion,
                cantidad=linea.cantidad,
                precio_unitario=precio_de_linea(linea.item, elegidas),
                opciones=[
                    {"grupo": o.grupo.nombre, "opcion": o.nombre, "precio_extra": str(o.precio_extra)}
                    for o in elegidas
                ],
                nota=linea.nota,
                es_catalogo=True,
                estado_revision="ACEPTADO",
            )
            detalle.precio_calculado_en_servidor = True
            detalle.save()
            detalles.append(detalle)
        pedido.actualizar_total()

        # El inventario, por el mismo camino que la tienda: el pedido RESERVA
        # al confirmarse y descuenta al entregarse (decisión 4 del análisis).
        # Solo mueve los productos con `controla_stock`; un plato que se cocina
        # al momento no lo tiene y no se toca. Si falta mercancía, se deshace
        # todo, cupo incluido.
        from apps.inventory.operaciones import ErrorDeInventario  # noqa: PLC0415
        from apps.orders.inventario import resincronizar_reserva  # noqa: PLC0415

        try:
            resincronizar_reserva(pedido)
        except ErrorDeInventario as error:
            raise ErrorMesa(str(error), "AGOTADO") from error

        etiqueta = recurso.nombre
        if borrador.nombre_comensal:
            etiqueta = f"{recurso.nombre} · {borrador.nombre_comensal}"
        EventoPedido.objects.create(
            pedido=pedido,
            tipo="RECIBIDO",
            descripcion=f"Pedido #{pedido.numero_dia} desde {etiqueta[:250]} (QR)",
            datos={"sesion_id": borrador.sesion_id, "lineas": len(detalles)},
        )

        if MODULO_COCINA in modulos_activos(pedido.tenant):
            from apps.preparacion.operaciones import avisar_cambio  # noqa: PLC0415
            from apps.preparacion.reparto import crear_comandas  # noqa: PLC0415

            for comanda in crear_comandas(pedido, detalles, etiqueta_origen=etiqueta[:80]):
                avisar_cambio(comanda, "comanda.creada")
        _avisar_mesa(recurso)

        borrador.estado = Borrador.Estado.CONFIRMADO
        borrador.pedido = pedido
        borrador.save(update_fields=["estado", "pedido", "actualizado_en"])
        _tocar(borrador.sesion)
        return pedido, True


# ==========================================================================
# 6. LOS PEDIDOS DE ESTE DISPOSITIVO
# ==========================================================================
def pedidos_del_dispositivo(borrador: Borrador) -> list:
    """
    Las rondas que este móvil envió en esta mesa, con su estado.

    Solo las suyas: la cookie identifica un dispositivo, no la mesa entera. Lo
    que pidió el de enfrente no es asunto de este móvil.
    """
    from apps.preparacion.reparto import estado_del_pedido  # noqa: PLC0415

    confirmados = (
        Borrador.objects.filter(
            sesion_id=borrador.sesion_id,
            clave_hash=borrador.clave_hash,
            estado=Borrador.Estado.CONFIRMADO,
        )
        .select_related("pedido")
        .prefetch_related("pedido__comandas", "pedido__detalles")
        .order_by("fecha_creacion")
    )
    salida = []
    for b in confirmados:
        pedido = b.pedido
        salida.append(
            {
                "numero": pedido.numero_dia,
                "fecha": pedido.fecha_pedido.isoformat(),
                "estado": estado_del_pedido(list(pedido.comandas.all())) or "RECIBIDO",
                "total": str(pedido.total_pedido),
                "lineas": [
                    {
                        "nombre": d.nombre_congelado,
                        "cantidad": int(d.cantidad),
                        "opciones": [o.get("opcion") for o in d.opciones],
                        "nota": d.nota,
                    }
                    for d in pedido.detalles.all()
                ],
            }
        )
    return salida


# ==========================================================================
# 7. PANEL: EL QR DE CADA MESA
# ==========================================================================
def asegurar_punto(recurso, usuario=None) -> PuntoQR:
    punto = PuntoQR.objects.filter(recurso=recurso).first()
    if punto is None:
        punto = PuntoQR.objects.create(recurso=recurso)
        EventoPuntoQR.objects.create(punto=punto, tipo="CREADO", usuario=usuario)
    return punto


@transaction.atomic
def rotar(punto: PuntoQR, usuario) -> PuntoQR:
    """
    Un token nuevo. El QR impreso deja de funcionar EN ESTE INSTANTE: quien
    lo fotografió ya no puede pedir desde fuera. Las sesiones abiertas siguen
    (los que ya están sentados no pierden su pedido).
    """
    punto = PuntoQR.objects.select_for_update().get(pk=punto.pk)
    punto.token = generar_token()
    punto.rotado_en = timezone.now()
    punto.save(update_fields=["token", "rotado_en"])
    EventoPuntoQR.objects.create(punto=punto, tipo="ROTADO", usuario=usuario)
    return punto


def cambiar_activo(punto: PuntoQR, activo: bool, usuario) -> PuntoQR:
    if punto.activo != activo:
        punto.activo = activo
        punto.save(update_fields=["activo"])
        EventoPuntoQR.objects.create(
            punto=punto, tipo="ACTIVADO" if activo else "DESACTIVADO", usuario=usuario
        )
    return punto
