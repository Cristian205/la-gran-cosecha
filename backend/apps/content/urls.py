from django.urls import path
from rest_framework.routers import DefaultRouter

from .app_panel import IconoPanelView, ManifiestoPanelView

from .views import (
    AnuncioViewSet,
    BeneficioComercialViewSet,
    LegalView,
    OfertaProductoViewSet,
    PromoBannerViewSet,
    SiteConfigView,
    TestimonioViewSet,
    TrustBadgeViewSet,
)

router = DefaultRouter()
router.register(r"banners", PromoBannerViewSet, basename="banners")
router.register(r"anuncios", AnuncioViewSet, basename="anuncios")
router.register(r"testimonials", TestimonioViewSet, basename="testimonials")
router.register(r"trust-badges", TrustBadgeViewSet, basename="trust-badges")
router.register(r"beneficios", BeneficioComercialViewSet, basename="beneficios")
router.register(r"ofertas", OfertaProductoViewSet, basename="ofertas")

urlpatterns = [
    path("site-config/", SiteConfigView.as_view(), name="site-config"),
    # La app instalable del panel: manifiesto e ícono por negocio (ver app_panel.py).
    path("app-panel/manifiesto/", ManifiestoPanelView.as_view(), name="app-panel-manifiesto"),
    path("app-panel/icono/<int:tamano>/", IconoPanelView.as_view(), name="app-panel-icono"),
    path("legal/", LegalView.as_view(), name="legal"),
]

urlpatterns += router.urls
