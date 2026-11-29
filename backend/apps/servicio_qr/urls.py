from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    BorradorView,
    ConfirmarView,
    EntrarMesaView,
    LineasView,
    LineaView,
    MesaView,
    MesaViewSet,
    PedidosMesaView,
)

router = DefaultRouter()
router.register(r"servicio/mesas", MesaViewSet, basename="servicio-mesas")

urlpatterns = [
    # El comensal. Todo bajo `publico/mesa/` para que el puente de la tienda
    # lo deje pasar con una sola regla.
    path("publico/mesa/", MesaView.as_view(), name="mesa"),
    path("publico/mesa/lineas/", LineasView.as_view(), name="mesa-lineas"),
    path("publico/mesa/lineas/<int:pk>/", LineaView.as_view(), name="mesa-linea"),
    path("publico/mesa/borrador/", BorradorView.as_view(), name="mesa-borrador"),
    path("publico/mesa/confirmar/", ConfirmarView.as_view(), name="mesa-confirmar"),
    path("publico/mesa/pedidos/", PedidosMesaView.as_view(), name="mesa-pedidos"),
    path(
        "publico/mesa/<slug:mesa>/<str:token>/entrar/",
        EntrarMesaView.as_view(),
        name="mesa-entrar",
    ),
    *router.urls,
]
