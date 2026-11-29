from rest_framework.routers import DefaultRouter

from .views import ComandaViewSet, EstacionViewSet

router = DefaultRouter()
router.register(r"preparacion/comandas", ComandaViewSet, basename="preparacion-comandas")
router.register(r"preparacion/estaciones", EstacionViewSet, basename="preparacion-estaciones")

urlpatterns = router.urls
