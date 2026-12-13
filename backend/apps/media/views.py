from django.db.models import Sum
from django.http import FileResponse
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser

from apps.common.pagination import DefaultPagination
from apps.common.permissions import requiere_permiso
from apps.tenancy.viewsets import TenantScopedMixin

from .models import Archivo
from .serializers import ArchivoSerializer


class PaginacionArchivos(DefaultPagination):
    """
    Añade el peso de TODO lo que coincide con el filtro, no solo el de la
    página: el panel muestra la biblioteca por partes, y sumar lo cargado daría
    un total que crece al bajar.
    """

    def paginate_queryset(self, queryset, request, view=None):
        self.tamano_total = queryset.aggregate(total=Sum("tamano"))["total"] or 0
        return super().paginate_queryset(queryset, request, view)

    def get_paginated_response(self, data):
        respuesta = super().get_paginated_response(data)
        respuesta.data["tamano_total"] = self.tamano_total
        return respuesta


class ArchivoViewSet(TenantScopedMixin, viewsets.ModelViewSet):
    """
    Biblioteca de medios del panel (herramienta de administración, sin
    lectura pública). Los bytes de un archivo son inmutables una vez
    subidos: `patch` solo permite cambiar el nombre y el texto
    alternativo, no reemplazar el archivo.
    """

    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    serializer_class = ArchivoSerializer
    permission_classes = [requiere_permiso("content.view_promobanner")]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    pagination_class = PaginacionArchivos
    modelo = Archivo

    def get_queryset(self):
        return super().get_queryset().select_related("subido_por")
    filterset_fields = ["tipo"]
    search_fields = ["nombre_original", "texto_alternativo"]
    # El id desempata: sin él, dos archivos de la misma fecha podrían repetirse
    # en una página y faltar en la siguiente.
    ordering = ["-fecha_creacion", "-id"]

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        instance.archivo.delete(save=False)
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["get"])
    def contenido(self, request, pk=None):
        """
        Los bytes del archivo, servidos por este mismo API.

        El bucket público de R2 no tiene CORS configurado —ni le hace falta
        para lo que fue pensado: servir la tienda, que nunca lo pide con
        `fetch`—, así que "elegir de la biblioteca" no puede simplemente
        descargar `archivo.url` desde el navegador del panel: el navegador
        rechaza esa respuesta antes de que el código la vea. Pedirla aquí en
        cambio es una petición más al API de siempre: el backend habla con R2
        por su cuenta —sin navegador de por medio, sin CORS que aplique— y
        entrega los bytes ya en el origen del panel.
        """
        archivo = self.get_object()
        return FileResponse(archivo.archivo.open("rb"), content_type=archivo.content_type)
