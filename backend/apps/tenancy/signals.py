"""
Invalidación del caché de dominios.

Sin esto, conectar o mover un dominio tardaría hasta cinco minutos en surtir
efecto — y en el caso de un traslado entre negocios, ese hueco serviría el
catálogo equivocado.
"""
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from .middleware import limpiar_cache_de_dominio, tenant_del_panel
from .models import Domain, Tenant


@receiver(post_save, sender=Domain)
@receiver(post_delete, sender=Domain)
def invalidar_cache_de_dominio(sender, instance, **kwargs):
    limpiar_cache_de_dominio(instance.hostname)


@receiver(post_save, sender=Tenant)
def crear_configuracion_de_tienda(sender, instance, created, **kwargs):
    """
    Un negocio nace con su configuración de tienda.

    Sin esto, `tenant.settings` no existiría hasta que alguien abriera el panel
    de apariencia, y la tienda pública respondería 404 a un negocio recién
    creado. Los valores por defecto del modelo ya son un tema completo y
    utilizable.
    """
    if not created:
        return
    from apps.content.models import StoreSettings  # noqa: PLC0415

    StoreSettings.objects.get_or_create(tenant=instance)


# ==========================================================================
# CORS: cada panel de negocio puede hablar con la API
# ==========================================================================
from corsheaders.signals import check_request_enabled  # noqa: E402


@receiver(check_request_enabled)
def permitir_paneles_de_negocio(sender, request, **kwargs):
    """
    Deja pasar las peticiones del panel abierto desde el dominio VERIFICADO de
    un negocio (`panel-restaurante.crafteech.com`).

    Cada negocio puede tener su propia entrada al panel, con su marca. Si cada
    una exigiera además añadirla a `CORS_ALLOWED_ORIGINS` en Railway, registrar
    el dominio en el Control Center no bastaría y el panel nuevo no podría ni
    iniciar sesión, sin un mensaje que dijera por qué.

    Solo dominios verificados por la plataforma, y con la misma consulta (y la
    misma caché) que resuelve la marca del panel. El panel se autentica con un
    token en cabecera, no con cookies, así que abrirle CORS a una dirección
    registrada no le da a nadie una sesión ajena.
    """
    origen = request.META.get("HTTP_ORIGIN", "")
    if not origen.startswith("https://"):
        return False
    return tenant_del_panel(origen) is not None
