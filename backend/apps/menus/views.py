"""
Las vistas de menús: la pública (lo que la tienda muestra hoy) y las del
panel (armar, publicar, pausar, duplicar, agotar).
"""
from datetime import timedelta
from decimal import Decimal

from django.db.models import Prefetch, Q, prefetch_related_objects
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.business.aplicar import modulos_activos
from apps.catalog.models import Opcion, ProductoGrupoOpciones
from apps.common.permissions import requiere_permiso
from apps.tenancy.viewsets import ExigeNegocioMixin, TenantScopedMixin

from . import operaciones, vigencia
from .models import ItemMenu, Menu
from .serializers import (
    DuplicarSerializer,
    EventoMenuSerializer,
    ItemMenuPanelSerializer,
    MenuPanelSerializer,
    MenuPublicoSerializer,
)

#: El slug de este módulo en `billing`. Nombrado una sola vez, por la razón que
#: explica `reservations/paneles.py`.
MODULO = "menus"


class ExigeModuloMenus(ExigeNegocioMixin):
    """
    El módulo tiene que estar contratado y encendido.

    En la vista pública responde 404 y no 403: para un visitante de la tienda,
    un negocio sin menús sencillamente no tiene menú. Un 403 le contaría que
    existe algo que no puede ver.
    """

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if MODULO not in modulos_activos(self.obtener_tenant()):
            raise NotFound("Este negocio no publica menús.")


def _items_con_todo():
    """Lo que el serializer público recorre, en cuatro consultas y no en cien."""
    return ItemMenu.objects.select_related(
        "presentacion__producto__categoria"
    ).prefetch_related(
        Prefetch(
            "presentacion__producto__grupos_opciones",
            queryset=ProductoGrupoOpciones.objects.select_related("grupo")
            .prefetch_related(
                Prefetch("grupo__opciones", queryset=Opcion.objects.order_by("orden", "nombre"))
            )
            .order_by("orden"),
        )
    )


class MenusDeHoyView(ExigeModuloMenus, APIView):
    """
    GET /api/menus/publico/hoy/?ubicacion=<id>

    Los menús visibles hoy, con el estado de cada uno: ABIERTO, PAUSADO,
    PROXIMO o CERRADO. La tienda pinta los cuatro; solo en ABIERTO deja pedir.
    """

    permission_classes = [AllowAny]

    def get(self, request):
        ubicacion = request.query_params.get("ubicacion")
        ubicacion = int(ubicacion) if ubicacion and ubicacion.isdigit() else None

        menus = vigencia.menus_de_hoy(ubicacion=ubicacion)
        prefetch_related_objects(menus, Prefetch("items", queryset=_items_con_todo()))
        datos = MenuPublicoSerializer(menus, many=True, context={"request": request}).data
        return Response({"menus": datos})


# ==========================================================================
# PANEL
# ==========================================================================
VER = "menus.view_menu"
EDITAR = "menus.change_menu"
AGOTAR = "menus.agotar_item"

#: Los campos del menú cuyo cambio se apunta en la auditoría, con su nombre
#: para personas.
CAMPOS_AUDITADOS_MENU = {
    "nombre": "nombre",
    "fecha": "fecha",
    "dias_semana": "días",
    "hora_inicio": "hora de inicio",
    "hora_fin": "hora de cierre",
    "prioridad": "prioridad",
    "tipo": "tipo",
}
CAMPOS_AUDITADOS_ITEM = {"precio": "precio", "cupo": "cupo", "descripcion": "descripción"}


def _texto(valor) -> str:
    if valor is None or valor == "":
        return "—"
    if isinstance(valor, Decimal):
        # 21000.00 → "21000"; 2.50 → "2.5": como lo escribe una persona.
        normal = valor.normalize()
        return format(normal, "f") if normal == normal.to_integral() else str(normal)
    if isinstance(valor, list):
        return ", ".join(str(v) for v in valor) or "—"
    return str(valor)


def _cambios(antes: dict, despues, campos: dict) -> dict:
    """{campo: [antes, después]} de lo que de verdad cambió."""
    salida = {}
    for campo in campos:
        nuevo = getattr(despues, campo)
        if antes.get(campo) != nuevo:
            salida[campo] = [_texto(antes.get(campo)), _texto(nuevo)]
    return salida


class ExigeModuloMenusPanel(ExigeNegocioMixin):
    """
    En el panel el guardia responde 403, como reservas y la caja: quien
    trabaja en el negocio sí debe saber que el módulo existe y no lo tiene.
    """

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if MODULO not in modulos_activos(self.obtener_tenant()):
            raise PermissionDenied("Los menús no están activos en este negocio.")


def _conflicto(error: operaciones.OperacionInvalida) -> Response:
    return Response({"detail": str(error), "codigo": error.codigo}, status=status.HTTP_409_CONFLICT)


class MenuViewSet(ExigeModuloMenusPanel, TenantScopedMixin, viewsets.ModelViewSet):
    """
    Los menús del negocio.

    GET /api/menus/?desde=AAAA-MM-DD&hasta=AAAA-MM-DD[&estado=][&tipo=][&ubicacion=]

    Sin rango devuelve los recurrentes y los del día de 30 días atrás a 60
    adelante: lo que cabe en un calendario. Los recurrentes van siempre,
    porque rigen todas las semanas.
    """

    modelo = Menu
    serializer_class = MenuPanelSerializer
    pagination_class = None
    #: Solo números: así `menus/items/` y `menus/publico/` no se confunden con
    #: el id de un menú.
    lookup_value_regex = r"\d+"

    def get_permissions(self):
        if self.action in ("list", "retrieve", "historial"):
            return [requiere_permiso(VER)()]
        return [requiere_permiso(EDITAR)()]

    def get_queryset(self):
        qs = (
            super()
            .get_queryset()
            .select_related("ubicacion", "publicado_por", "duplicado_de")
            .prefetch_related(
                Prefetch(
                    "items",
                    queryset=ItemMenu.objects.select_related(
                        "presentacion__producto__categoria"
                    ).order_by("orden", "id"),
                )
            )
        )
        if self.action != "list":
            return qs

        p = self.request.query_params
        hoy = timezone.localdate()
        desde = parse_date(p.get("desde") or "") or hoy - timedelta(days=30)
        hasta = parse_date(p.get("hasta") or "") or hoy + timedelta(days=60)
        qs = qs.filter(
            Q(tipo=Menu.Tipo.RECURRENTE) | Q(tipo=Menu.Tipo.DIARIO, fecha__range=(desde, hasta))
        )
        if p.get("estado") in Menu.Estado.values:
            qs = qs.filter(estado=p["estado"])
        if p.get("tipo") in Menu.Tipo.values:
            qs = qs.filter(tipo=p["tipo"])
        if (p.get("ubicacion") or "").isdigit():
            qs = qs.filter(Q(ubicacion__isnull=True) | Q(ubicacion_id=int(p["ubicacion"])))
        return qs.order_by("fecha", "-prioridad", "hora_inicio", "id")

    def perform_create(self, serializer):
        super().perform_create(serializer)
        operaciones.registrar(serializer.instance, "CREADO", "Menú creado.", self.request.user)

    def update(self, request, *args, **kwargs):
        menu = self.get_object()
        try:
            operaciones.exigir_editable(menu)
        except operaciones.OperacionInvalida as error:
            return _conflicto(error)
        antes = {campo: getattr(menu, campo) for campo in CAMPOS_AUDITADOS_MENU}
        respuesta = super().update(request, *args, **kwargs)
        menu.refresh_from_db()
        cambios = _cambios(antes, menu, CAMPOS_AUDITADOS_MENU)
        if cambios:
            texto = "; ".join(
                f"{CAMPOS_AUDITADOS_MENU[c]}: {a} → {d}" for c, (a, d) in cambios.items()
            )
            operaciones.registrar(menu, "EDITADO", texto, request.user, {"cambios": cambios})
        return respuesta

    def destroy(self, request, *args, **kwargs):
        """
        Solo se borra un BORRADOR que no vendió nada. Lo que ya se publicó
        es historia del negocio (qué se ofreció, a qué precio): se finaliza.
        """
        menu = self.get_object()
        if menu.estado != Menu.Estado.BORRADOR or menu.items.filter(vendidos__gt=0).exists():
            return _conflicto(
                operaciones.OperacionInvalida(
                    "Un menú que ya se publicó no se borra: finalízalo.", "MENU_CON_HISTORIA"
                )
            )
        menu.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _accion(self, nombre):
        try:
            menu = operaciones.cambiar_estado(self.get_object(), nombre, self.request.user)
        except operaciones.OperacionInvalida as error:
            return _conflicto(error)
        return Response(self.get_serializer(self.get_queryset().get(pk=menu.pk)).data)

    @action(detail=True, methods=["post"])
    def publicar(self, request, pk=None):
        return self._accion("publicar")

    @action(detail=True, methods=["post"])
    def pausar(self, request, pk=None):
        return self._accion("pausar")

    @action(detail=True, methods=["post"])
    def reanudar(self, request, pk=None):
        return self._accion("reanudar")

    @action(detail=True, methods=["post"])
    def finalizar(self, request, pk=None):
        return self._accion("finalizar")

    @action(detail=True, methods=["post"])
    def duplicar(self, request, pk=None):
        entrada = DuplicarSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        try:
            copia = operaciones.duplicar(
                self.get_object(),
                request.user,
                fecha=entrada.validated_data.get("fecha"),
                nombre=entrada.validated_data.get("nombre", ""),
            )
        except operaciones.OperacionInvalida as error:
            return _conflicto(error)
        datos = self.get_serializer(self.get_queryset().get(pk=copia.pk)).data
        return Response(datos, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get"])
    def historial(self, request, pk=None):
        eventos = self.get_object().eventos.select_related("usuario")[:200]
        return Response(EventoMenuSerializer(eventos, many=True).data)


class ItemMenuViewSet(ExigeModuloMenusPanel, TenantScopedMixin, viewsets.ModelViewSet):
    """
    Los platos de un menú. Se crean con `menu` en el cuerpo:

        POST   /api/menus/items/            {menu, presentacion, precio?, cupo?}
        PATCH  /api/menus/items/<id>/       precio, cupo, descripción, orden
        DELETE /api/menus/items/<id>/
        POST   /api/menus/items/<id>/agotar/   y   /reponer/

    Agotar y reponer tienen su propio permiso: es lo que hace la cocina, que
    no debe poder cambiar precios.
    """

    modelo = ItemMenu
    serializer_class = ItemMenuPanelSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [requiere_permiso(VER)()]
        if self.action in ("agotar", "reponer", "de_hoy"):
            return [requiere_permiso(AGOTAR)()]
        return [requiere_permiso(EDITAR)()]

    def get_queryset(self):
        qs = super().get_queryset().select_related("menu", "presentacion__producto__categoria")
        menu = self.request.query_params.get("menu", "")
        return qs.filter(menu_id=int(menu)) if menu.isdigit() else qs

    @action(detail=False, methods=["get"], url_path="de-hoy")
    def de_hoy(self, request):
        """
        GET /api/menus/items/de-hoy/ — lo que la cocina puede agotar AHORA.

        Los platos de los menús que se ven hoy, con lo justo para el
        interruptor: nombre, si está agotado y cuántos quedan. Sin precios: es
        la lista que abre la pantalla de cocina, y la cocina no ve dinero.
        """
        menus = vigencia.menus_de_hoy()
        items = (
            ItemMenu.objects.filter(menu__in=menus)
            .select_related("menu", "presentacion__producto")
            .order_by("menu__hora_inicio", "orden", "id")
        )
        return Response(
            [
                {
                    "id": i.pk,
                    "nombre": i.presentacion.producto.nombre_producto,
                    "menu": i.menu.nombre,
                    "agotado": i.agotado,
                    "cupo": i.cupo,
                    "disponibles": i.disponibles,
                }
                for i in items
            ]
        )

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        menu = serializer.validated_data["menu"]
        try:
            operaciones.exigir_editable(menu)
        except operaciones.OperacionInvalida as error:
            return _conflicto(error)
        if "orden" not in serializer.validated_data:
            serializer.validated_data["orden"] = menu.items.count()
        self.perform_create(serializer)
        item = serializer.instance
        operaciones.registrar(
            menu,
            "PLATO_AGREGADO",
            f"{item.presentacion.producto.nombre_producto} a {_texto(item.precio_vigente)}"
            + (f", cupo {item.cupo}" if item.cupo is not None else ""),
            request.user,
            {"item_id": item.pk, "plato": item.presentacion.producto.nombre_producto},
        )
        return Response(self.get_serializer(item).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        item = self.get_object()
        try:
            operaciones.exigir_editable(item.menu)
        except operaciones.OperacionInvalida as error:
            return _conflicto(error)
        antes = {campo: getattr(item, campo) for campo in CAMPOS_AUDITADOS_ITEM}
        respuesta = super().partial_update(request, *args, **kwargs)
        item.refresh_from_db()
        cambios = _cambios(antes, item, CAMPOS_AUDITADOS_ITEM)
        if cambios:
            nombre = item.presentacion.producto.nombre_producto
            texto = f"{nombre}: " + "; ".join(
                f"{CAMPOS_AUDITADOS_ITEM[c]} {a} → {d}" for c, (a, d) in cambios.items()
            )
            operaciones.registrar(
                item.menu, "PLATO_EDITADO", texto, request.user, {"item_id": item.pk, "cambios": cambios}
            )
        return respuesta

    def destroy(self, request, *args, **kwargs):
        item = self.get_object()
        try:
            operaciones.exigir_editable(item.menu)
        except operaciones.OperacionInvalida as error:
            return _conflicto(error)
        if item.vendidos > 0:
            return _conflicto(
                operaciones.OperacionInvalida(
                    f"Ya se vendieron {item.vendidos}: márcalo agotado en vez de quitarlo.",
                    "PLATO_CON_VENTAS",
                )
            )
        nombre = item.presentacion.producto.nombre_producto
        menu = item.menu
        item.delete()
        operaciones.registrar(menu, "PLATO_QUITADO", f"{nombre} quitado del menú.", request.user, {"plato": nombre})
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _agotado(self, valor):
        try:
            item = operaciones.marcar_agotado(self.get_object(), valor, self.request.user)
        except operaciones.OperacionInvalida as error:
            return _conflicto(error)
        if not requiere_permiso(VER)().has_permission(self.request, self):
            # La cocina agota sin ver el menú: le basta saber que quedó hecho.
            # El plato completo lleva el precio, y la cocina no ve dinero.
            return Response({"id": item.pk, "agotado": item.agotado, "disponibles": item.disponibles})
        return Response(self.get_serializer(item).data)

    @action(detail=True, methods=["post"])
    def agotar(self, request, pk=None):
        return self._agotado(True)

    @action(detail=True, methods=["post"])
    def reponer(self, request, pk=None):
        return self._agotado(False)
