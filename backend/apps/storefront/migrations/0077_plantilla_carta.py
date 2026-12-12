"""
La plantilla «Carta» y el preset que la estrena: «Restaurante con venta en línea».

El preset «Restaurante» de siempre NO cambia. Describe un negocio cuyo canal es
el salón y cuya web es una carta para mirar; este es el que además cobra por la
web, y la diferencia son dos capacidades (`acepta_pedidos_online` y
`compra_directa`) y su plantilla.

Los textos no afirman nada que la plantilla no pueda saber: ni años de
historia, ni premios, ni horarios. Lo que el negocio tiene que escribir sale
vacío y su bloque se acomoda.
"""
from django.db import migrations

SLUG = "carta"
PRESET = "restaurante-en-linea"

MARCA = {
    "color_primario": "#123C70",
    "color_primario_texto": "#FFFFFF",
    "color_secundario": "#FFFFFF",
    "color_secundario_texto": "#123C70",
    "color_fondo": "#FFFFFF",
    "color_superficie": "#FFFFFF",
    "color_texto": "#151515",
    "fuente": "work-sans",
    "radio_boton": "suave",
}

TOKENS = {
    # El catálogo de tokens trae sus propios valores y ganan a la marca: hay que
    # decir aquí también que el fondo es blanco y la tinta, negra.
    "color-fondo": "#FFFFFF",
    "color-texto": "#151515",
    "navbar-fondo": "#FFFFFF",
    "navbar-fondo-2": "#FFFFFF",
    "navbar-texto": "#151515",
    "navbar-opacidad": "1",
    "navbar-desenfoque": "0",
    "footer-fondo": "#123C70",
    "footer-texto": "#FFFFFF",
    "fuente-titulos": "dm-serif",
    # DM Serif solo tiene un peso: pedirle negrita la engorda a la fuerza.
    "titulo-peso": "400",
}

MENU = [
    {"texto": "Inicio", "href": "/", "exacto": True},
    {"texto": "Menú", "href": "/tienda", "exacto": False},
    {"texto": "Nosotros", "href": "/nosotros", "exacto": False},
    {"texto": "Contacto", "href": "/contacto", "exacto": False},
]

ARMAZON = [
    {
        "tipo": "cabecera",
        "variante": "carta",
        "props": {
            "enlaces": MENU,
            "mostrar_buscador": True,
            "boton_texto": "Pedir ahora",
            "boton_href": "/tienda#catalogo",
        },
    },
    {
        "tipo": "pie",
        "variante": "carta",
        "props": {
            "lema": "Cocina típica colombiana, hecha cada día.",
            "enlaces": MENU,
            "max_categorias": 7,
            "mostrar_redes": True,
        },
    },
]

HISTORIA = {
    "titulo": "La receta no tiene secreto: tiene tiempo",
    "texto": (
        "Los fríjoles se remojan desde la noche anterior, el hogao se hace a fuego bajo y la "
        "arepa va a la parrilla cuando llega tu pedido. Así se cocina en las casas de Colombia, "
        "y así cocinamos aquí."
    ),
    "imagen": "",
    "imagen_alt": "La cocina del restaurante",
    "imagen2": "",
    "imagen2_alt": "Un plato servido",
}

HOME = [
    {
        "tipo": "carta-hero",
        "props": {
            "titulo": "Comida típica, servida como en casa",
            "texto": (
                "Bandeja paisa, ajiaco, sancocho y arepas hechas al momento. "
                "Pide a domicilio o recoge en el restaurante."
            ),
            "boton_texto": "Explorar nuestro menú",
            "boton_href": "/tienda#catalogo",
            "boton2_texto": "Conocer el restaurante",
            "boton2_href": "/nosotros",
            "imagen": "",
            "imagen_alt": "Bandeja paisa servida, vista desde arriba",
        },
    },
    {"tipo": "carta-categorias", "props": {"titulo": "¿Qué se te antoja?"}},
    {"tipo": "carta-favoritos", "props": {"limite": 4}},
    {
        # Sin título no se muestra: una oferta la decide el negocio.
        "tipo": "carta-promo",
        "props": {"titulo": "", "boton_href": "/tienda#catalogo"},
    },
    {
        "tipo": "carta-historia",
        "props": {**HISTORIA, "boton_texto": "Conocer el restaurante", "boton_href": "/nosotros"},
    },
    {"tipo": "carta-testimonios", "props": {"limite": 3}},
    {"tipo": "carta-visita", "props": {"titulo": "Ven a comer", "horarios": []}},
]

TIENDA = [
    {
        "tipo": "carta-catalogo",
        "props": {
            "titulo": "Nuestro menú",
            "texto": "Elige un plato, arréglalo a tu gusto y lo llevamos a tu mesa.",
        },
    }
]

NOSOTROS = [
    {"tipo": "carta-historia", "props": {**HISTORIA, "principal": True}},
    {
        "tipo": "carta-historia",
        "props": {
            "titulo": "Cómo cocinamos",
            "puntos": [
                {
                    "titulo": "Del mercado a la olla",
                    "texto": "Compramos el plátano, la yuca y las hierbas en plaza, y cocinamos lo que llegó.",
                },
                {
                    "titulo": "Nada recalentado",
                    "texto": "Las sopas se hacen para el día. Cuando se acaban, se acaban.",
                },
                {
                    "titulo": "Como lo pidas",
                    "texto": "Sin cebolla, con más ají o con el hogao aparte: escríbelo en tu pedido.",
                },
            ],
            "boton_texto": "Ver el menú",
            "boton_href": "/tienda",
            "imagen": "",
            "imagen_alt": "Preparación en la cocina",
            "invertida": True,
        },
    },
    {"tipo": "carta-testimonios", "props": {"limite": 3}},
]

CONTACTO = [
    {
        "tipo": "carta-visita",
        "props": {
            "titulo": "Ven a comer, o escríbenos",
            "texto": "Reservas, pedidos grandes o una duda del menú: te respondemos.",
            "horarios": [],
            "mostrar_formulario": True,
            "principal": True,
        },
    }
]

DATOS_PRESET = {
    "nombre": "Restaurante con venta en línea",
    "descripcion": "Vende su carta por la web: personaliza, entrega a domicilio y cobra en línea.",
    "sector": "Restaurantes",
    "icono": "utensils",
    "orden": 31,
    "es_predeterminado": False,
    "modulos": ["catalogo", "clientes", "pos", "domicilios", "contenido"],
    "capacidades": {
        "acepta_pedidos_online": True,
        "compra_directa": True,
        # Igual que el preset «Restaurante»: un plato no se cuenta por unidades.
        "controla_stock": False,
        "vende_por_peso": False,
    },
    "politica_stock": {"permite_negativo": True},
    "esquema_atributos": [],
    "perfil_pos": {
        "busqueda": "categorias",
        "muestra_imagenes": True,
        "pide_atributos_en_linea": False,
        "permite_nota_por_linea": True,
        "panel_lateral": ["domicilio"],
    },
    "dashboard": ["ventas_dia", "productos_top"],
    "senales": {},
}


def componer(lista):
    return [
        {
            "id": f"{b['tipo']}-{i}",
            "tipo": b["tipo"],
            "variante": b.get("variante", ""),
            "props": b.get("props", {}),
            "visible": {"movil": True, "tablet": True, "escritorio": True},
        }
        for i, b in enumerate(lista)
    ]


def sembrar(apps, schema_editor):
    Plantilla = apps.get_model("storefront", "Plantilla")
    Preset = apps.get_model("business", "Preset")

    plantilla, _ = Plantilla.objects.get_or_create(
        slug=SLUG,
        defaults={
            "nombre": "Carta",
            "descripcion": (
                "Restaurante que vende por la web: plato protagonista, menú con "
                "personalización, carrito y pago. Pide la capacidad de compra directa."
            ),
            "sector": "Restaurantes",
            "paginas": {
                "/_layout": componer(ARMAZON),
                "/": componer(HOME),
                "/tienda": componer(TIENDA),
                "/nosotros": componer(NOSOTROS),
                "/contacto": componer(CONTACTO),
            },
            "tema_valores": TOKENS,
            "marca": MARCA,
            "activa": True,
            "es_predeterminada": False,
            "orden": 10,
        },
    )
    Preset.objects.get_or_create(slug=PRESET, defaults={**DATOS_PRESET, "plantilla": plantilla})


def retirar(apps, schema_editor):
    # El preset se apaga y no se borra, por la razón de business/0005.
    apps.get_model("business", "Preset").objects.filter(slug=PRESET).update(
        activo=False, plantilla=None
    )
    apps.get_model("storefront", "Plantilla").objects.filter(slug=SLUG).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("storefront", "0076_bloques_de_carta"),
        ("business", "0006_paneles_laterales_en_lista"),
    ]

    operations = [migrations.RunPython(sembrar, retirar)]
