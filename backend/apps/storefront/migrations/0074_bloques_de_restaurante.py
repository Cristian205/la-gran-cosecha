"""
Tres bloques para los negocios que publican menús.

    menu-del-dia        lo que se ofrece hoy, con su franja y su estado
                        (abierto, pausado, desde las 12:00, cerrado). Pide los
                        datos al servidor: un rastreador tiene que ver los
                        platos, no un esqueleto de carga.
    platos-destacados   los productos marcados como destacados, con un
                        tratamiento visual propio —foto grande, texto encima—
                        y no como una tarjeta más de la rejilla.
    horarios-ubicacion  horario, dirección y mapa. Es contenido y no datos:
                        lo escribe el negocio en el constructor.

Ninguno dice «restaurante» en su esquema. Una panadería publica «el pan de
hoy» con `menu-del-dia` igual que un restaurante su almuerzo, y cualquier
negocio con local necesita decir a qué hora abre.

Sin variantes a propósito: una variante sin estilo que la aplique es un
desplegable que no hace nada (lo vigila `test_motor_tiendas`). Llegarán cuando
haya un segundo aspecto real que ofrecer.
"""
from django.db import migrations


# Los mismos ayudantes que la 0023, copiados y no importados: una migración
# que importa de otra hace lo que aquella diga DENTRO DE UN AÑO.
def texto(titulo, defecto="", ayuda=""):
    campo = {"tipo": "string", "titulo": titulo}
    if defecto:
        campo["default"] = defecto
    if ayuda:
        campo["ayuda"] = ayuda
    return campo


def numero(titulo, defecto=None, minimo=1, maximo=None, ayuda=""):
    campo = {"tipo": "number", "titulo": titulo, "minimo": minimo}
    if defecto is not None:
        campo["default"] = defecto
    if maximo is not None:
        campo["maximo"] = maximo
    if ayuda:
        campo["ayuda"] = ayuda
    return campo


def bandera(titulo, defecto=False, ayuda=""):
    campo = {"tipo": "boolean", "titulo": titulo, "default": defecto}
    if ayuda:
        campo["ayuda"] = ayuda
    return campo


def objeto(**propiedades):
    return {"tipo": "object", "properties": propiedades}


def encabezado(kicker="", titulo="", subtitulo=""):
    return {
        "kicker": texto("Antetitulo", kicker),
        "titulo": texto("Titulo", titulo),
        "subtitulo": texto("Texto a la derecha", subtitulo),
        "centrado": bandera("Encabezado centrado", False),
    }


BASE = [
    "bloque-fondo",
    "color-texto",
    "color-superficie",
    "color-borde",
    "seccion-espacio",
    "radio-tarjeta",
    "sombra-fuerza",
    "sombra-tinte",
]

NUEVOS = {
    "menu-del-dia": {
        "nombre": "Menu del dia",
        "descripcion": "Lo que se ofrece hoy, con su horario y si ya se puede pedir.",
        "categoria": "CATALOGO",
        "icono": "utensils",
        "esquema_props": objeto(
            **encabezado("Hoy", "Menu del dia"),
            mostrar_cerrados=bandera(
                "Mostrar los menus que ya cerraron",
                False,
                "Apagado, a las 4 de la tarde el almuerzo deja de verse.",
            ),
            limite=numero("Platos por menu", 12, minimo=1, maximo=40),
            texto_sin_menu=texto(
                "Texto cuando no hay menu hoy",
                "Hoy no publicamos menu. Escribenos y te contamos que hay.",
            ),
        ),
        "variantes": [],
        "tokens_admitidos": BASE,
        "requiere_datos": True,
        "orden": 70,
    },
    "platos-destacados": {
        "nombre": "Platos destacados",
        "descripcion": "Los productos marcados como destacados, con foto grande.",
        "categoria": "CATALOGO",
        "icono": "star",
        "esquema_props": objeto(
            **encabezado("La casa recomienda", "Platos destacados"),
            limite=numero("Cuantos mostrar", 6, minimo=1, maximo=12),
        ),
        "variantes": [],
        "tokens_admitidos": BASE + ["radio-boton"],
        "requiere_datos": True,
        "orden": 71,
    },
    "horarios-ubicacion": {
        "nombre": "Horario y ubicacion",
        "descripcion": "A que hora abre, donde queda y como llegar.",
        "categoria": "CONTENIDO",
        "icono": "map-pin",
        "esquema_props": objeto(
            **encabezado("Visitanos", "Horario y ubicacion"),
            horarios={
                "tipo": "array",
                "titulo": "Horario",
                "items": objeto(
                    dias=texto("Dias", ayuda="Ej: Lunes a viernes"),
                    horas=texto("Horas", ayuda="Ej: 7:00 a. m. - 4:00 p. m."),
                ),
            },
            direccion=texto("Direccion"),
            referencia=texto("Como llegar", ayuda="Ej: frente al parque principal"),
            mapa_url=texto(
                "Enlace al mapa",
                ayuda="El enlace de Google Maps para «Como llegar».",
            ),
            mapa_embebido=texto(
                "Mapa embebido (URL)",
                ayuda="La URL de «Insertar un mapa» de Google Maps. Vacio = sin mapa.",
            ),
        ),
        "variantes": [],
        "tokens_admitidos": BASE,
        "requiere_datos": False,
        "orden": 72,
    },
}


def aplicar(apps, schema_editor):
    Bloque = apps.get_model("storefront", "Bloque")
    for codigo, datos in NUEVOS.items():
        Bloque.objects.update_or_create(codigo=codigo, defaults=datos)


def revertir(apps, schema_editor):
    # Se desactivan y no se borran, por la razón de la 0023: una página que
    # los tenga puestos dejaría de validar.
    Bloque = apps.get_model("storefront", "Bloque")
    Bloque.objects.filter(codigo__in=NUEVOS).update(activo=False)


class Migration(migrations.Migration):

    dependencies = [("storefront", "0073_nosotros_hero_publicitario")]

    operations = [migrations.RunPython(aplicar, revertir)]
