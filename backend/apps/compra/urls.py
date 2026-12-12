from django.urls import path

from . import views

urlpatterns = [
    path("compra/", views.CrearView.as_view(), name="compra-crear"),
    path("compra/opciones/", views.OpcionesView.as_view(), name="compra-opciones"),
    path("compra/estado/", views.EstadoView.as_view(), name="compra-estado"),
    path("compra/reintentar/", views.ReintentarView.as_view(), name="compra-reintentar"),
    path("webhooks/pagos/wompi/", views.webhook_wompi, name="webhook-wompi"),
]
