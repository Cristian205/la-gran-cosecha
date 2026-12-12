from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve as serve_static

from apps.business import urls as rutas_de_negocio
from apps.mensajeria import urls as rutas_whatsapp
from apps.storefront import urls as rutas_de_tienda

from .health import healthz_db

urlpatterns = [
    # /healthz lo responde HealthzMiddleware antes de llegar aqui (health.py).
    # Esta es la comprobacion completa, con base de datos, para diagnostico.
    path("healthz/db", healthz_db),
    path("admin/", admin.site.urls),

    # API REST — un prefijo por dominio de negocio
    path("api/auth/", include("apps.accounts.urls")),
    path("api/", include("apps.catalog.urls")),
    path("api/", include("apps.inventory.urls")),
    path("api/", include("apps.orders.urls")),
    path("api/", include("apps.pos.urls")),
    path("api/", include("apps.reservations.urls")),
    path("api/", include("apps.delivery.urls")),
    path("api/", include("apps.logistica.urls")),
    path("api/", include("apps.menus.urls")),
    path("api/", include("apps.servicio_qr.urls")),
    path("api/", include("apps.preparacion.urls")),
    path("api/", include("apps.tiempo_real.urls")),
    path("api/", include("apps.compra.urls")),
    path("api/contact/", include("apps.contact.urls")),
    path("api/content/", include("apps.content.urls")),
    path("api/notifications/", include("apps.notifications.urls")),
    path("api/whatsapp/", include(rutas_whatsapp.del_negocio)),
    path("api/webhooks/whatsapp/", include(rutas_whatsapp.webhooks)),
    path("api/media/", include("apps.media.urls")),

    # El panel de Kryon X: planes, permisos y negocios. Va bajo su propio
    # prefijo para que la separacion del punto 9 se lea en la URL.
    path("api/platform/", include("apps.billing.urls")),
    # El motor de tiendas reparte sus rutas en tres publicos distintos, asi que
    # se montan por separado: la tienda las lee sin sesion, el panel del
    # negocio edita las suyas y Kryon X administra el catalogo global.
    path("api/storefront/", include(rutas_de_tienda.publicas)),
    path("api/content/", include(rutas_de_tienda.del_negocio)),
    path("api/platform/", include(rutas_de_tienda.de_plataforma)),
    # El perfil del negocio: que modulos usa, que sabe hacer y de que
    # preset nacio. Mismo reparto por publico que el motor de tiendas.
    path("api/business/", include(rutas_de_negocio.del_negocio)),
    path("api/platform/", include(rutas_de_negocio.de_plataforma)),
]

if getattr(settings, "USE_R2", False):
    # Los archivos viven en Cloudflare R2 y se sirven desde su dominio publico:
    # Django no interviene, asi que no hay ninguna ruta /media/ que montar.
    pass
elif settings.DEBUG:
    # Servir archivos multimedia en desarrollo
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
else:
    # WhiteNoise sirve /static/, pero NO /media/ (lo que suben los usuarios).
    # Sin esta ruta las imagenes de productos y categorias darian 404 en
    # produccion, porque el helper static() de arriba devuelve [] con DEBUG=False.
    #
    # serve_static no es eficiente para trafico alto, pero para el volumen de
    # este catalogo es suficiente. Es solo el camino de respaldo: en cuanto se
    # configuren las credenciales de Cloudflare R2 (ver USE_R2 en base.py) los
    # archivos se sirven desde el dominio del bucket y esta rama no se usa.
    urlpatterns += [
        re_path(
            r"^media/(?P<path>.*)$",
            serve_static,
            {"document_root": settings.MEDIA_ROOT},
        ),
    ]
