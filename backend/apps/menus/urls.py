from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import ItemMenuViewSet, MenusDeHoyView, MenuViewSet

router = DefaultRouter()
# `menus/items` antes que `menus`: el id de un menú solo admite números
# (`lookup_value_regex`), pero el orden deja la intención a la vista.
router.register(r"menus/items", ItemMenuViewSet, basename="menus-items")
router.register(r"menus", MenuViewSet, basename="menus")

urlpatterns = [
    path("menus/publico/hoy/", MenusDeHoyView.as_view(), name="menus-de-hoy"),
    *router.urls,
]
