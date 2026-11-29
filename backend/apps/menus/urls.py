from django.urls import path

from .views import MenusDeHoyView

urlpatterns = [
    path("menus/publico/hoy/", MenusDeHoyView.as_view(), name="menus-de-hoy"),
]
