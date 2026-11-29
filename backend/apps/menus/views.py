"""
Las vistas de menús.

En esta fase solo existe la pública: lo que la tienda muestra hoy. El editor
del panel llega en la fase 3.
"""
from django.db.models import Prefetch, prefetch_related_objects
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.business.aplicar import modulos_activos
from apps.catalog.models import Opcion, ProductoGrupoOpciones
from apps.tenancy.viewsets import ExigeNegocioMixin

from . import vigencia
from .models import ItemMenu
from .serializers import MenuPublicoSerializer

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
