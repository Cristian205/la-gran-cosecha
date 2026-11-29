"""
La plantilla «Restaurante» y su enlace con el preset del mismo nombre.

Es la cuarta tienda entera compuesta desde el motor y, como las anteriores, el
reparto entre código y datos es la medida de que sigue siendo una plantilla:

    componentes nuevos    3   (menu-del-dia, platos-destacados,
                               horarios-ubicacion; los da de alta la 0074)
    colores en el CSS     0   (la marca PROPONE un primario terracota y la
                               tienda deriva su escala entera de él)
    filas de datos      todo lo demás

El orden del inicio sigue lo que busca quien llega a la página de un
restaurante, en ese orden: qué hay hoy, qué es lo que mejor les sale, cómo se
ve, qué dicen otros y dónde queda.

Un restaurante que NO contrató Menús puede adoptarla igual: `menu-del-dia` no
pinta nada sin el módulo (el backend responde 404 y el bloque recibe `null`),
y los platos destacados salen del catálogo, que es de todos.
"""
from django.db import migrations

SLUG = "restaurante"

MARCA = {
    "color_primario": "#b4532a",
    "color_primario_texto": "#ffffff",
    "color_secundario": "#f3d9b1",
    "color_secundario_texto": "#3b2416",
    "color_fondo": "#fffaf3",
    "color_superficie": "#ffffff",
    "color_texto": "#2b1d14",
    "fuente": "jakarta",
    "radio_boton": "suave",
}

#: Ajustes por token. Uno que no exista en el catálogo se ignora al resolver.
TOKENS = {
    "navbar-fondo": "#fffaf3",
    "navbar-fondo-2": "#fffaf3",
    "navbar-texto": "#2b1d14",
    "navbar-opacidad": "1",
    "navbar-desenfoque": "0",
    "color-borde": "#efe2d0",
    "footer-fondo": "#2b1d14",
    "footer-texto": "#ffffff",
    "radio-tarjeta": "18",
    # El serif en los titulares es lo que separa una carta de una tienda.
    "fuente-titulos": "playfair",
    "titulo-peso": "600",
    "seccion-espacio": "3",
    "estilo-tarjeta": "editorial",
    "densidad-escala": "1.1",
    "columnas-catalogo": "3",
}

MENU = [
    {"texto": "Inicio", "href": "/", "exacto": True},
    {"texto": "Menú del día", "href": "/menu-del-dia", "exacto": False},
    {"texto": "Carta", "href": "/tienda", "exacto": False},
    {"texto": "Nosotros", "href": "/nosotros", "exacto": False},
    {"texto": "Contacto", "href": "/contacto", "exacto": False},
]

ARMAZON = [
    {
        "tipo": "cabecera",
        "variante": "clasica",
        "props": {"enlaces": MENU, "mostrar_buscador": False, "cta_texto": "Mi pedido"},
    },
    {
        "tipo": "pie",
        "variante": "columnas",
        "props": {
            "mostrar_cta": True,
            "cta_titulo": "¿Con hambre?",
            "cta_texto": "Mira lo que preparamos hoy y pide sin hacer fila.",
            "cta_boton": "Ver el menú del día",
            "cta_href": "/menu-del-dia",
            "lema": "Cocina hecha cada día, con lo mejor del mercado.",
            "mostrar_categorias": True,
            "max_categorias": 6,
            "navegacion_titulo": "El restaurante",
            "enlaces": MENU,
            "mostrar_redes": True,
        },
    },
]

HOME = [
    {
        "tipo": "portada",
        "variante": "imagen",
        "props": {
            "kicker": "Cocina de todos los días",
            "titulo": "Hecho hoy,",
            "titulo_resaltado": "servido caliente",
            "texto": "Almuerzos, platos de la casa y bebidas. Mira el menú de hoy y pide desde tu mesa.",
            "cta_texto": "Ver el menú del día",
            "cta_href": "/menu-del-dia",
            "cta2_texto": "Ver la carta",
            "cta2_href": "/tienda",
            "imagen": "",
            "imagen_alt": "Un plato servido en la mesa del restaurante",
        },
    },
    {"tipo": "menu-del-dia", "variante": "", "props": {"kicker": "Hoy", "titulo": "Menú del día", "limite": 8}},
    {"tipo": "platos-destacados", "variante": "", "props": {"limite": 5}},
    {
        "tipo": "categorias-destacadas",
        "variante": "tarjetas",
        "props": {"kicker": "La carta", "titulo": "Desayunos, almuerzos, bebidas y más"},
    },
    {"tipo": "galeria", "variante": "mosaico", "props": {"kicker": "La casa", "titulo": "Así se ve", "imagenes": []}},
    {"tipo": "testimonios", "variante": "carrusel", "props": {}},
    {
        "tipo": "horarios-ubicacion",
        "variante": "",
        "props": {
            "horarios": [
                {"dias": "Lunes a viernes", "horas": "7:00 a. m. – 4:00 p. m."},
                {"dias": "Sábados", "horas": "8:00 a. m. – 3:00 p. m."},
            ],
            "direccion": "",
        },
    },
]


def normalizar(bruto, indice):
    return {
        "id": f"{bruto['tipo']}-{indice}",
        "tipo": bruto["tipo"],
        "variante": bruto.get("variante", ""),
        "props": bruto.get("props", {}),
        "visible": {"movil": True, "tablet": True, "escritorio": True},
    }


def componer(lista):
    return [normalizar(b, i) for i, b in enumerate(lista)]


def sembrar(apps, schema_editor):
    Plantilla = apps.get_model("storefront", "Plantilla")
    Preset = apps.get_model("business", "Preset")

    plantilla, _ = Plantilla.objects.get_or_create(
        slug=SLUG,
        defaults={
            "nombre": "Restaurante",
            "descripcion": (
                "Menú del día, platos destacados con foto grande, galería y "
                "horario con mapa. Para restaurantes, cafeterías y panaderías."
            ),
            "sector": "Restaurantes",
            "paginas": {"/_layout": componer(ARMAZON), "/": componer(HOME)},
            "tema_valores": TOKENS,
            "marca": MARCA,
            "activa": True,
            "es_predeterminada": False,
            "orden": 9,
        },
    )
    # Solo si nadie le eligió otra: una decisión tomada en el panel de la
    # plataforma no la pisa una migración.
    Preset.objects.filter(slug=SLUG, plantilla__isnull=True).update(plantilla=plantilla)


def retirar(apps, schema_editor):
    Plantilla = apps.get_model("storefront", "Plantilla")
    Preset = apps.get_model("business", "Preset")
    Preset.objects.filter(slug=SLUG, plantilla__slug=SLUG).update(plantilla=None)
    Plantilla.objects.filter(slug=SLUG).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("storefront", "0074_bloques_de_restaurante"),
        ("business", "0006_paneles_laterales_en_lista"),
    ]

    operations = [migrations.RunPython(sembrar, retirar)]
