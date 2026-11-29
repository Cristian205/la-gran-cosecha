"""
La app instalable del PANEL de cada negocio: su manifiesto y su ícono.

El panel es una SPA estática (Vite) que sirven todas las empresas desde sus
propios dominios, así que no tiene un servidor que sepa de qué negocio es cada
dirección. Este módulo hace ese trabajo: recibe el dominio del panel
(`?panel=panel.lagrancosecha.com`) y responde con el nombre, los colores y el
ícono de ESE negocio. El manifiesto lo sirve desde el propio dominio del panel
una función de Vercel (`frontend/admin-panel/api/manifiesto.js`), que es
requisito del navegador para ofrecer instalar.

El dominio llega por parámetro y no por la cabecera `Origin` porque el
navegador no la manda al pedir un ícono. Se resuelve con la misma regla que el
resto del panel (`tenant_del_panel`). Todo lo que se devuelve es público: el
nombre y el logo ya se ven en la pantalla de acceso sin sesión.

# El ícono

El logo del negocio con una franja «PANEL» en su color de marca. Sin esa
franja, en un teléfono con las dos apps —la tienda y el panel— habría dos
íconos idénticos y nadie sabría cuál abre qué. Va en dos versiones:

- `any`: azulejo blanco redondeado, franja abajo, para escritorio e iOS.
- `maskable`: a sangre, con todo dentro de la zona segura (el 80 % central),
  para que Android lo recorte en círculo o «squircle» sin comerse el logo.
"""
import hashlib
import io
import logging

from django.core.cache import cache
from django.http import HttpResponse, JsonResponse
from django.views import View
from PIL import Image, ImageDraw, ImageFont, ImageOps

from apps.tenancy.middleware import tenant_del_panel

from .models import StoreSettings

logger = logging.getLogger(__name__)

TAMANOS = {180, 192, 512}
COLOR_POR_DEFECTO = "#16a34a"
CACHE_ICONO = 24 * 60 * 60

#: Fuentes en negrita que suelen estar en el servidor (la imagen de Docker y la
#: de Render traen DejaVu). Si no hay ninguna, la de Pillow, que no es negrita
#: pero se lee igual.
FUENTES_NEGRITA = (
    "DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "arialbd.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
)


def _hex_valido(valor) -> bool:
    return isinstance(valor, str) and len(valor) == 7 and valor.startswith("#") and all(
        c in "0123456789abcdefABCDEF" for c in valor[1:]
    )


def _rgb(hexa: str) -> tuple[int, int, int]:
    return tuple(int(hexa[i : i + 2], 16) for i in (1, 3, 5))


def _texto_sobre(color: tuple[int, int, int]) -> tuple[int, int, int]:
    """Blanco o casi negro, el que más contraste dé sobre el color de marca."""
    r, g, b = (c / 255 for c in color)
    lineal = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b)]
    luminancia = 0.2126 * lineal[0] + 0.7152 * lineal[1] + 0.0722 * lineal[2]
    return (255, 255, 255) if luminancia < 0.45 else (17, 24, 39)


def _fuente(tam: int):
    for ruta in FUENTES_NEGRITA:
        try:
            return ImageFont.truetype(ruta, tam)
        except OSError:
            continue
    return ImageFont.load_default(size=tam)


def _color_de_marca(config) -> str:
    """
    El mismo color que usa la app de la tienda (`colorDeMarca` en
    `frontend/tienda/src/lib/tema.ts`): el token `--marca-500` del tema, luego
    `color_primario`, luego el verde por defecto. Así las dos apps del negocio
    llevan el mismo color en la barra del sistema.
    """
    if config is None:
        return COLOR_POR_DEFECTO
    try:
        from apps.storefront.tema import variables_css  # noqa: PLC0415

        token = (variables_css(config) or {}).get("--marca-500", "").strip()
    except Exception:  # noqa: BLE001 — el tema roto no puede dejar sin ícono
        token = ""
    if _hex_valido(token):
        return token
    return config.color_primario if _hex_valido(config.color_primario) else COLOR_POR_DEFECTO


def datos_del_panel(dominio: str) -> dict:
    """Nombre, color y logo del negocio de ese dominio de panel (o neutros)."""
    tenant = tenant_del_panel(dominio) if dominio else None
    config = StoreSettings.objects.filter(tenant=tenant).first() if tenant else None
    nombre = (config.nombre_empresa or "").strip() if config else ""
    if not nombre and tenant:
        nombre = tenant.nombre
    color = _color_de_marca(config)
    logo = config.logo if config and config.logo else None
    # Cambia con el logo o el color: va en la URL del ícono para que un logo
    # nuevo no se quede escondido detrás de la caché del navegador.
    version = hashlib.sha1(f"{logo.name if logo else ''}|{color}|{nombre}".encode()).hexdigest()[:10]
    return {"tenant": tenant, "nombre": nombre, "color": color, "logo": logo, "version": version}


def _leer_logo(logo) -> Image.Image | None:
    try:
        with logo.open("rb") as archivo:
            imagen = Image.open(io.BytesIO(archivo.read()))
            imagen.load()
        return ImageOps.exif_transpose(imagen).convert("RGBA")
    except Exception:  # noqa: BLE001 — un logo ilegible no puede tumbar el ícono
        logger.warning("No se pudo leer el logo %s para el ícono del panel", getattr(logo, "name", ""), exc_info=True)
        return None


def dibujar_icono(logo: Image.Image | None, nombre: str, color: str, tam: int, mascara: bool) -> bytes:
    """El PNG del ícono. Se dibuja a 512 y se reduce: los bordes salen limpios."""
    base = 512
    marca = _rgb(color)
    texto = _texto_sobre(marca)
    lienzo = Image.new("RGBA", (base, base), (0, 0, 0, 0))
    dibujo = ImageDraw.Draw(lienzo)

    if mascara:
        # A sangre: Android recorta con su propia forma.
        dibujo.rectangle((0, 0, base, base), fill=(255, 255, 255, 255))
        caja_logo = (int(base * 0.22), int(base * 0.17), int(base * 0.78), int(base * 0.60))
        franja = (0, int(base * 0.64), base, int(base * 0.82))
    else:
        dibujo.rounded_rectangle((0, 0, base - 1, base - 1), radius=int(base * 0.22), fill=(255, 255, 255, 255))
        caja_logo = (int(base * 0.12), int(base * 0.09), int(base * 0.88), int(base * 0.66))
        franja = (0, int(base * 0.72), base, base)

    ancho_caja = caja_logo[2] - caja_logo[0]
    alto_caja = caja_logo[3] - caja_logo[1]
    if logo is not None:
        imagen = logo.copy()
        imagen.thumbnail((ancho_caja, alto_caja), Image.LANCZOS)
        x = caja_logo[0] + (ancho_caja - imagen.width) // 2
        y = caja_logo[1] + (alto_caja - imagen.height) // 2
        lienzo.alpha_composite(imagen, (x, y))
    else:
        # Sin logo, la inicial del negocio en su color: reconocible y honesto.
        inicial = (nombre[:1] or "P").upper()
        fuente = _fuente(int(alto_caja * 0.85))
        dibujo.text(
            ((caja_logo[0] + caja_logo[2]) / 2, (caja_logo[1] + caja_logo[3]) / 2),
            inicial,
            fill=marca,
            font=fuente,
            anchor="mm",
        )

    # La franja «PANEL». En el ícono redondeado se recorta con la misma forma
    # del azulejo, para que no asome por las esquinas de abajo.
    capa = Image.new("RGBA", (base, base), (0, 0, 0, 0))
    ImageDraw.Draw(capa).rectangle(franja, fill=(*marca, 255))
    if not mascara:
        forma = Image.new("L", (base, base), 0)
        ImageDraw.Draw(forma).rounded_rectangle((0, 0, base - 1, base - 1), radius=int(base * 0.22), fill=255)
        capa.putalpha(Image.composite(capa.getchannel("A"), Image.new("L", (base, base), 0), forma))
    lienzo.alpha_composite(capa)
    alto_franja = franja[3] - franja[1]
    fuente = _fuente(int(alto_franja * 0.46))
    ImageDraw.Draw(lienzo).text(
        (base / 2, (franja[1] + franja[3]) / 2),
        "PANEL",
        fill=texto,
        font=fuente,
        anchor="mm",
    )

    if tam != base:
        lienzo = lienzo.resize((tam, tam), Image.LANCZOS)
    salida = io.BytesIO()
    lienzo.save(salida, format="PNG", optimize=True)
    return salida.getvalue()


class IconoPanelView(View):
    """GET /api/content/app-panel/icono/<tam>/?panel=<dominio>[&maskable=1]"""

    def get(self, request, tamano: int):
        if tamano not in TAMANOS:
            return HttpResponse(status=404)
        mascara = request.GET.get("maskable") == "1"
        datos = datos_del_panel(request.GET.get("panel", ""))
        clave = f"icono-panel:{datos['tenant'].pk if datos['tenant'] else 0}:{tamano}:{int(mascara)}:{datos['version']}"
        png = cache.get(clave)
        if png is None:
            logo = _leer_logo(datos["logo"]) if datos["logo"] else None
            png = dibujar_icono(logo, datos["nombre"], datos["color"], tamano, mascara)
            cache.set(clave, png, CACHE_ICONO)
        respuesta = HttpResponse(png, content_type="image/png")
        respuesta["Cache-Control"] = "public, max-age=86400, stale-while-revalidate=604800"
        return respuesta


class ManifiestoPanelView(View):
    """GET /api/content/app-panel/manifiesto/?panel=<dominio>"""

    def get(self, request):
        dominio = request.GET.get("panel", "").strip().lower()
        datos = datos_del_panel(dominio)
        nombre = f"Panel {datos['nombre']}".strip() if datos["nombre"] else "Panel de negocio"

        def icono(tam, mascara=False):
            url = request.build_absolute_uri(f"/api/content/app-panel/icono/{tam}/")
            parametros = f"?panel={dominio}&v={datos['version']}" + ("&maskable=1" if mascara else "")
            return url + parametros

        manifiesto = {
            # El `id` fija la identidad de la app instalada aunque cambie la URL
            # de inicio.
            "id": "/",
            "name": nombre,
            # El sistema recorta lo que no quepa bajo el ícono; cortarlo aquí
            # por palabras dejaba cosas como «Panel La».
            "short_name": nombre,
            "description": f"Pedidos, productos, clientes y despachos de {datos['nombre'] or 'tu negocio'}.",
            "lang": "es",
            "start_url": "/?origen=app",
            "scope": "/",
            "display": "standalone",
            # El panel se usa en el PC tanto como en el teléfono: sin fijar
            # orientación.
            "background_color": "#ffffff",
            "theme_color": datos["color"],
            "categories": ["business", "productivity"],
            "icons": [
                {"src": icono(192), "sizes": "192x192", "type": "image/png", "purpose": "any"},
                {"src": icono(512), "sizes": "512x512", "type": "image/png", "purpose": "any"},
                {"src": icono(512, True), "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
            ],
            # Al mantener pulsado el ícono (Android) o con clic derecho (PC):
            # lo que el equipo abre primero en el día.
            "shortcuts": [
                {"name": "Pedidos", "url": "/pedidos", "icons": [{"src": icono(192), "sizes": "192x192"}]},
                {"name": "Productos", "url": "/productos", "icons": [{"src": icono(192), "sizes": "192x192"}]},
                {"name": "Clientes", "url": "/clientes", "icons": [{"src": icono(192), "sizes": "192x192"}]},
            ],
        }
        respuesta = JsonResponse(manifiesto, json_dumps_params={"ensure_ascii": False})
        respuesta["Content-Type"] = "application/manifest+json; charset=utf-8"
        respuesta["Cache-Control"] = "public, max-age=3600"
        return respuesta
