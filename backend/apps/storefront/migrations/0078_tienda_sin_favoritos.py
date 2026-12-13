"""
La Gran Cosecha, /tienda: se retira «Para empezar tu pedido» (el bloque
`favoritos-negocios`) y la onda que llevaba encima. Del encabezado se pasa
directo a las categorías y los productos.

Los pedidos anteriores, que vivían en el panel de ese bloque, siguen a un
toque: el encabezado del catálogo lleva su propio enlace «Mis pedidos».

El bloque sigue en el catálogo: se puede volver a poner desde el
constructor. Como en 0066/0068, lo publicado se archiva con una versión nueva
y cada paso comprueba antes de escribir.
"""
from django.db import migrations
from django.utils import timezone

TENANT_SLUG = "la-gran-cosecha"
PLANTILLA_SLUG = "la-gran-cosecha"
RUTA = "/tienda"
# La pone 0068 encima de los favoritos. La de abajo se queda: separa el
# encabezado de las categorías.
ID_ONDA = "separador-onda-favoritos"


def _sin_favoritos(composicion):
    if not isinstance(composicion, list):
        return None
    if not any(isinstance(b, dict) and b.get("tipo") == "favoritos-negocios" for b in composicion):
        return None
    return [
        b
        for b in composicion
        if not (isinstance(b, dict) and (b.get("tipo") == "favoritos-negocios" or b.get("id") == ID_ONDA))
    ]


def aplicar(apps, schema_editor):
    Pagina = apps.get_model("storefront", "Pagina")
    VersionPagina = apps.get_model("storefront", "VersionPagina")
    Plantilla = apps.get_model("storefront", "Plantilla")
    Tenant = apps.get_model("tenancy", "Tenant")

    plantilla = Plantilla.objects.filter(slug=PLANTILLA_SLUG).first()
    if plantilla is not None:
        paginas = dict(plantilla.paginas or {})
        nueva = _sin_favoritos(paginas.get(RUTA))
        if nueva is not None:
            paginas[RUTA] = nueva
            plantilla.paginas = paginas
            plantilla.save(update_fields=["paginas"])

    tenant = Tenant.objects.filter(slug=TENANT_SLUG).first()
    if tenant is None:
        return
    pagina = Pagina.objects.filter(tenant=tenant, ruta=RUTA).first()
    if pagina is None:
        return

    for borrador in pagina.versiones.filter(estado="BORRADOR"):
        nueva = _sin_favoritos(borrador.composicion)
        if nueva is not None:
            borrador.composicion = nueva
            borrador.save(update_fields=["composicion"])

    publicada = pagina.versiones.filter(estado="PUBLICADA").first()
    if publicada is None:
        return
    nueva = _sin_favoritos(publicada.composicion)
    if nueva is None:
        return

    publicada.estado = "ARCHIVADA"
    publicada.save(update_fields=["estado"])
    ultimo_numero = pagina.versiones.order_by("-numero").values_list("numero", flat=True).first() or 0
    VersionPagina.objects.create(
        tenant=tenant,
        pagina=pagina,
        numero=ultimo_numero + 1,
        estado="PUBLICADA",
        composicion=nueva,
        nota="Tienda sin «Para empezar tu pedido»: del encabezado a los productos.",
        fecha_publicacion=timezone.now(),
    )


class Migration(migrations.Migration):
    dependencies = [("storefront", "0077_plantilla_carta")]

    operations = [migrations.RunPython(aplicar, migrations.RunPython.noop)]
