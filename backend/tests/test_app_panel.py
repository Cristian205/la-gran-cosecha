"""
La app instalable del panel: manifiesto e ícono por negocio.

Protege tres promesas: cada dominio de panel recibe el nombre y el color de SU
negocio, el ícono es un PNG del tamaño pedido (también sin logo), y un dominio
desconocido no rompe nada — recibe una app neutra.
"""
import io

import pytest
from django.core.cache import cache
from PIL import Image

from apps.content.models import StoreSettings

pytestmark = pytest.mark.django_db

DOMINIO = "panel.negocio-de-pruebas.com"


@pytest.fixture
def panel(negocio, settings):
    cache.clear()
    settings.TENANCY_ORIGENES_PANEL = {DOMINIO: negocio.slug}
    StoreSettings.objects.update_or_create(
        tenant=negocio, defaults={"nombre_empresa": "La Huerta", "color_primario": "#7c3aed"}
    )
    return negocio


def test_manifiesto_del_negocio(client, panel):
    r = client.get(f"/api/content/app-panel/manifiesto/?panel={DOMINIO}")
    assert r.status_code == 200
    assert r["Content-Type"].startswith("application/manifest+json")
    m = r.json()
    assert m["name"] == "Panel La Huerta"
    assert m["theme_color"] == "#7c3aed"
    assert m["display"] == "standalone"
    assert {i["purpose"] for i in m["icons"]} == {"any", "maskable"}
    assert all(f"panel={DOMINIO}" in i["src"] for i in m["icons"])


def test_dominio_desconocido_recibe_una_app_neutra(client, negocio):
    cache.clear()
    m = client.get("/api/content/app-panel/manifiesto/?panel=nadie.com").json()
    assert m["name"] == "Panel de negocio"
    assert m["theme_color"] == "#16a34a"


@pytest.mark.parametrize("tamano", [180, 192, 512])
@pytest.mark.parametrize("mascara", ["", "&maskable=1"])
def test_icono_png_del_tamano_pedido(client, panel, tamano, mascara):
    r = client.get(f"/api/content/app-panel/icono/{tamano}/?panel={DOMINIO}{mascara}")
    assert r.status_code == 200
    assert r["Content-Type"] == "image/png"
    imagen = Image.open(io.BytesIO(r.content))
    assert imagen.size == (tamano, tamano)
    # La franja «PANEL» va en el color de la marca.
    x, y = tamano // 2, int(tamano * (0.73 if mascara else 0.86))
    r_, g_, b_, *_ = imagen.convert("RGBA").getpixel((x // 4, y))
    assert (r_, g_, b_) == (0x7C, 0x3A, 0xED)


def test_tamano_no_permitido(client, panel):
    assert client.get(f"/api/content/app-panel/icono/64/?panel={DOMINIO}").status_code == 404
