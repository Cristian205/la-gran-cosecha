from django.urls import path

from .views import TicketView

urlpatterns = [
    path("tiempo-real/ticket/", TicketView.as_view(), name="tiempo-real-ticket"),
]
