"""
Las vistas del pedido en la mesa: las públicas (el comensal) y las del panel
(las mesas y sus QR).

# Cómo se reconoce al comensal

Por una clave secreta que la tienda guarda en una cookie httpOnly y reenvía en
la cabecera `X-Mesa-Clave`. El navegador nunca la ve (la cookie es del
servidor de la tienda), y aquí solo se compara su SHA-256. Después del
escaneo ninguna petición manda la mesa: la mesa es la del borrador de esa
clave, y punto.
"""
import hashlib
from decimal import Decimal

from django.conf import settings
from django.db.models import Count, Prefetch, Q, Sum, prefetch_related_objects
from django.http import HttpResponse
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.business.aplicar import modulos_activos
from apps.common.permissions import requiere_permiso
from apps.menus.serializers import MenuPublicoSerializer
from apps.menus.views import _items_con_todo
from apps.orders.vistas_tienda import ConsultaClienteThrottle
from apps.reservations.models import Recurso
from apps.tenancy.viewsets import ExigeNegocioMixin, TenantScopedMixin

from . import imagenes, operaciones
from .models import Borrador, PuntoQR, SesionMesa
from .operaciones import ErrorMesa
from .serializers import (
    ConfirmarSerializer,
    DatosBorradorSerializer,
    EventoPuntoQRSerializer,
    LineaCambioSerializer,
    LineaEntradaSerializer,
    MesaSerializer,
)

CABECERA_CLAVE = "HTTP_X_MESA_CLAVE"


def _dinero(valor) -> str:
    """Con dos decimales siempre: SQLite y PostgreSQL no suman igual."""
    return str(Decimal(valor or 0).quantize(Decimal("0.01")))


def _clave(request) -> str:
    return request.META.get(CABECERA_CLAVE, "").strip()


# ==========================================================================
# LÍMITES
# ==========================================================================
class _MesaThrottle(ConsultaClienteThrottle):
    """
    Por dispositivo si trae clave, por visitante si no. Hereda de la consulta
    de cédulas cómo se reconoce la IP real detrás del puente de la tienda.
    """

    ajuste = ""
    por_defecto = ""

    def get_rate(self):
        return getattr(settings, self.ajuste, self.por_defecto)

    def get_cache_key(self, request, view):
        tenant = getattr(request, "tenant", None)
        clave = _clave(request)
        # El hash y no la clave: la caché no debe guardar secretos.
        ident = hashlib.sha256(clave.encode()).hexdigest()[:32] if clave else self._visitante(request)
        return self.cache_format % {
            "scope": self.scope,
            "ident": f"{getattr(tenant, 'pk', '-')}:{ident}",
        }


class EditarMesaThrottle(_MesaThrottle):
    scope = "mesa_editar"
    ajuste = "TASA_MESA_EDITAR"
    por_defecto = "60/min"


class ConfirmarMesaThrottle(_MesaThrottle):
    scope = "mesa_confirmar"
    ajuste = "TASA_MESA_CONFIRMAR"
    por_defecto = "5/min"


# ==========================================================================
# PÚBLICAS
# ==========================================================================
class _VistaMesa(ExigeNegocioMixin, APIView):
    """
    La base de las vistas del comensal. Sin el módulo, 404: para quien
    escanea, un negocio que no recibe pedidos en la mesa simplemente no tiene
    esa página. Las escrituras llevan el límite de edición.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    def get_throttles(self):
        if self.request.method == "GET":
            return []
        return [EditarMesaThrottle()]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if operaciones.MODULO not in modulos_activos(self.obtener_tenant()):
            raise NotFound("Este negocio no recibe pedidos en la mesa.")

    def handle_exception(self, exc):
        if isinstance(exc, ErrorMesa):
            return Response(exc.como_respuesta(), status=exc.estado)
        return super().handle_exception(exc)

    def borrador(self) -> Borrador:
        return operaciones.borrador_del_dispositivo(_clave(self.request))

    def respuesta(self, borrador, estado=200, **extra):
        # Las operaciones trabajan sobre la fila bloqueada, no sobre este
        # objeto: sin recargarlo, la versión que ve el cliente sería la de
        # antes del cambio y su «Confirmar» chocaría consigo mismo.
        borrador.refresh_from_db()
        return Response({"borrador": operaciones.resumen(borrador), **extra}, status=estado)


class EntrarMesaView(_VistaMesa):
    """
    POST /api/publico/mesa/<mesa>/<token>/entrar/

    El escaneo. `<mesa>` está en la URL para que una persona la lea, pero no
    se usa: la mesa la decide el token. La respuesta trae la ruta CORRECTA
    para que la tienda reescriba la URL si alguien cambió «mesa-4» por
    «mesa-7» a mano. `clave` solo viene la primera vez: la tienda la guarda en
    la cookie y no se la pasa al navegador.
    """

    def post(self, request, mesa, token):
        borrador, clave = operaciones.entrar(token, _clave(request) or None)
        recurso = borrador.sesion.recurso
        extra = {"mesa": operaciones.datos_de_mesa(recurso), "ruta": recurso.punto_qr.ruta()}
        if clave:
            extra["clave"] = clave
        return self.respuesta(borrador, **extra)


class MesaView(_VistaMesa):
    """
    GET /api/publico/mesa/

    Todo lo que pinta la pantalla de la mesa en una sola petición: la mesa,
    los menús de hoy de su sede, el borrador y las rondas ya enviadas.
    """

    def get(self, request):
        borrador = self.borrador()
        recurso = borrador.sesion.recurso
        menus = operaciones.menus_de_la_mesa(recurso)
        prefetch_related_objects(menus, Prefetch("items", queryset=_items_con_todo()))
        return self.respuesta(
            borrador,
            mesa=operaciones.datos_de_mesa(recurso),
            menus=MenuPublicoSerializer(menus, many=True, context={"request": request}).data,
            pedidos=operaciones.pedidos_del_dispositivo(borrador),
        )


class LineasView(_VistaMesa):
    """POST /api/publico/mesa/lineas/  {item, cantidad, opciones, nota}"""

    def post(self, request):
        datos = LineaEntradaSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        borrador = self.borrador()
        v = datos.validated_data
        operaciones.agregar_linea(borrador, v["item"], v["cantidad"], v["opciones"], v["nota"])
        return self.respuesta(borrador, estado=status.HTTP_201_CREATED)


class LineaView(_VistaMesa):
    """PATCH | DELETE /api/publico/mesa/lineas/<id>/"""

    def patch(self, request, pk):
        datos = LineaCambioSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        borrador = self.borrador()
        operaciones.cambiar_linea(borrador, pk, **datos.validated_data)
        return self.respuesta(borrador)

    def delete(self, request, pk):
        borrador = self.borrador()
        operaciones.quitar_linea(borrador, pk)
        return self.respuesta(borrador)


class BorradorView(_VistaMesa):
    """PATCH /api/publico/mesa/borrador/  {nombre_comensal, observaciones}"""

    def patch(self, request):
        datos = DatosBorradorSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        borrador = self.borrador()
        operaciones.cambiar_datos(borrador, **datos.validated_data)
        return self.respuesta(borrador)


class ConfirmarView(_VistaMesa):
    """
    POST /api/publico/mesa/confirmar/  {version}

    201 con el pedido nuevo; 200 con el MISMO pedido si es un segundo clic.
    """

    def get_throttles(self):
        return [ConfirmarMesaThrottle()]

    def post(self, request):
        datos = ConfirmarSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        clave = _clave(request)
        if not clave:
            raise ErrorMesa("Escanea el código de tu mesa para pedir.", "SIN_MESA", 404)
        # El borrador ABIERTO de este dispositivo, o el que acaba de confirmar
        # (el segundo clic llega cuando el primero ya lo cerró).
        borrador = (
            Borrador.objects.filter(clave_hash=operaciones.hash_de_clave(clave))
            .exclude(estado=Borrador.Estado.ABANDONADO)
            .order_by("-fecha_creacion", "-pk")
            .first()
        )
        if borrador is None:
            raise ErrorMesa("Escanea el código de tu mesa para pedir.", "SIN_MESA", 404)
        pedido, creado = operaciones.confirmar(borrador.pk, datos.validated_data["version"])
        borrador.refresh_from_db()
        pedidos = operaciones.pedidos_del_dispositivo(borrador)
        actual = next((p for p in pedidos if p["numero"] == pedido.numero_dia), None)
        return Response(
            {"pedido": actual, "pedidos": pedidos},
            status=status.HTTP_201_CREATED if creado else status.HTTP_200_OK,
        )


class PedidosMesaView(_VistaMesa):
    """GET /api/publico/mesa/pedidos/ — las rondas de este móvil, para el polling."""

    def get(self, request):
        borrador = self.borrador()
        return Response({"pedidos": operaciones.pedidos_del_dispositivo(borrador)})


# ==========================================================================
# PANEL
# ==========================================================================
VER = "servicio_qr.view_sesionmesa"
CERRAR = "servicio_qr.change_sesionmesa"
GESTIONAR_QR = "servicio_qr.change_puntoqr"


class ExigeModuloMesasPanel(ExigeNegocioMixin):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if operaciones.MODULO not in modulos_activos(self.obtener_tenant()):
            raise PermissionDenied("Los pedidos en la mesa no están activos en este negocio.")


class _VerMesas:
    """Ver las mesas lo puede quien ve su estado o quien gestiona sus QR."""

    def __init__(self):
        self.ver = requiere_permiso(VER)()
        self.qr = requiere_permiso(GESTIONAR_QR)()

    def has_permission(self, request, view):
        return self.ver.has_permission(request, view) or self.qr.has_permission(request, view)

    def has_object_permission(self, request, view, obj):
        return True


def _estados(recursos) -> dict:
    """
    {recurso_id: estado} de las mesas con sesión abierta.

    LIBRE        nadie la abrió.
    ABIERTA      alguien escaneó y está mirando o armando.
    CON_PEDIDOS  ya envió al menos una ronda: hay cuenta por cobrar.
    """
    sesiones = (
        SesionMesa.objects.filter(recurso__in=recursos, estado=SesionMesa.Estado.ABIERTA)
        .annotate(
            rondas=Count("borradores", filter=Q(borradores__estado=Borrador.Estado.CONFIRMADO)),
            total=Sum(
                "borradores__pedido__total_pedido",
                filter=Q(borradores__estado=Borrador.Estado.CONFIRMADO),
            ),
        )
    )
    return {
        s.recurso_id: {
            "estado": "CON_PEDIDOS" if s.rondas else "ABIERTA",
            "sesion": s.pk,
            "pedidos": s.rondas,
            "total": _dinero(s.total),
            "desde": s.abierta_en,
        }
        for s in sesiones
    }


class MesaViewSet(
    ExigeModuloMesasPanel,
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """
    Las mesas del negocio con su QR y su estado de ahora.

    No se borran: una mesa con historia (sesiones, pedidos) se desactiva.
    """

    modelo = Recurso
    serializer_class = MesaSerializer
    pagination_class = None
    lookup_value_regex = r"\d+"

    def get_permissions(self):
        if self.action in ("list", "retrieve", "historial"):
            return [_VerMesas()]
        if self.action == "cerrar":
            return [requiere_permiso(CERRAR)()]
        return [requiere_permiso(GESTIONAR_QR)()]

    def get_queryset(self):
        return super().get_queryset().select_related("ubicacion", "punto_qr").order_by("orden", "nombre", "id")

    def _contexto(self, recursos):
        # Las mesas creadas desde reservas (o antes de este módulo) reciben su
        # QR la primera vez que se miran: veinte mesas, veinte QR, sin un
        # botón «generar» que alguien olvide pulsar.
        for recurso in recursos:
            if getattr(recurso, "punto_qr", None) is None:
                recurso.punto_qr = operaciones.asegurar_punto(recurso, self.request.user)
        tenant = self.obtener_tenant()
        dominio = imagenes.dominio_publico(tenant)
        urls = {}
        for recurso in recursos:
            recurso.punto_qr.tenant = tenant
            urls[recurso.punto_qr.pk] = imagenes.url_publica(recurso.punto_qr) if dominio else None
        return {**self.get_serializer_context(), "urls": urls, "estados": _estados(recursos)}

    def list(self, request, *args, **kwargs):
        recursos = list(self.get_queryset())
        return Response(MesaSerializer(recursos, many=True, context=self._contexto(recursos)).data)

    def _una(self, recurso, estado=200):
        recurso = self.get_queryset().get(pk=recurso.pk)
        return Response(
            MesaSerializer(recurso, context=self._contexto([recurso])).data, status=estado
        )

    def retrieve(self, request, *args, **kwargs):
        return self._una(self.get_object())

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        operaciones.asegurar_punto(serializer.instance, request.user)
        return self._una(serializer.instance, status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        kwargs["partial"] = True
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return self._una(serializer.instance)

    def _punto(self) -> PuntoQR:
        return operaciones.asegurar_punto(self.get_object(), self.request.user)

    @action(detail=True, methods=["post"])
    def rotar(self, request, pk=None):
        operaciones.rotar(self._punto(), request.user)
        return self._una(self.get_object())

    @action(detail=True, methods=["post"], url_path="qr-activo")
    def qr_activo(self, request, pk=None):
        activo = request.data.get("activo")
        if not isinstance(activo, bool):
            return Response({"activo": "Indica true o false."}, status=status.HTTP_400_BAD_REQUEST)
        operaciones.cambiar_activo(self._punto(), activo, request.user)
        return self._una(self.get_object())

    @action(detail=True, methods=["get"])
    def qr(self, request, pk=None):
        """GET …/qr/?formato=svg|png&tamano=600 — la imagen para imprimir."""
        punto = self._punto()
        url = imagenes.url_publica(punto)
        if not url:
            return Response(
                {"detail": "Este negocio todavía no tiene un dominio: el QR no tendría a dónde llevar.",
                 "codigo": "SIN_DOMINIO"},
                status=status.HTTP_409_CONFLICT,
            )
        nombre = f"qr-{punto.recurso.codigo}"
        if request.query_params.get("formato") == "png":
            tamano = request.query_params.get("tamano", "")
            contenido = imagenes.png(url, int(tamano) if tamano.isdigit() else 600)
            respuesta = HttpResponse(contenido, content_type="image/png")
            respuesta["Content-Disposition"] = f'inline; filename="{nombre}.png"'
        else:
            respuesta = HttpResponse(imagenes.svg(url), content_type="image/svg+xml")
            respuesta["Content-Disposition"] = f'inline; filename="{nombre}.svg"'
        # El token es un secreto: que ninguna caché intermedia guarde la imagen.
        respuesta["Cache-Control"] = "private, no-store"
        return respuesta

    @action(detail=True, methods=["get"])
    def historial(self, request, pk=None):
        recurso = self.get_object()
        punto = getattr(recurso, "punto_qr", None)
        eventos = punto.eventos.select_related("usuario")[:50] if punto else []
        sesiones = (
            SesionMesa.objects.filter(recurso=recurso)
            .annotate(
                rondas=Count("borradores", filter=Q(borradores__estado=Borrador.Estado.CONFIRMADO)),
                total=Sum(
                    "borradores__pedido__total_pedido",
                    filter=Q(borradores__estado=Borrador.Estado.CONFIRMADO),
                ),
            )
            .order_by("-abierta_en")[:30]
        )
        return Response(
            {
                "eventos": EventoPuntoQRSerializer(eventos, many=True).data,
                "sesiones": [
                    {
                        "id": s.pk,
                        "estado": s.estado,
                        "abierta_en": s.abierta_en,
                        "cerrada_en": s.cerrada_en,
                        "pedidos": s.rondas,
                        "total": _dinero(s.total),
                    }
                    for s in sesiones
                ],
            }
        )

    @action(detail=True, methods=["post"])
    def cerrar(self, request, pk=None):
        """
        Libera la mesa. Hoy lo hace a mano quien cobra; en la fase 6 lo hará
        el panel «Cuenta de mesa» del POS al cobrar.
        """
        recurso = self.get_object()
        sesion = SesionMesa.objects.filter(recurso=recurso, estado=SesionMesa.Estado.ABIERTA).first()
        if sesion is None:
            return Response(
                {"detail": "Esta mesa no tiene una sesión abierta.", "codigo": "MESA_LIBRE"},
                status=status.HTTP_409_CONFLICT,
            )
        operaciones.cerrar_sesion(sesion, request.user)
        return self._una(recurso)
