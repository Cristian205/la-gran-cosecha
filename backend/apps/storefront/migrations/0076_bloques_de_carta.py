"""
Los bloques de una tienda que vende su carta en firme.

Ocho bloques con un mismo lenguaje (la loza blanca de filete azul: foto
redonda, línea fina, mucho aire) y la variante «carta» de la cabecera y el pie.
Son bloques propios y no variantes de los de siempre porque cambia lo que
muestran, no solo cómo: precio en firme, agregar en un toque, platos pedidos
de verdad.

Sirven a cualquier negocio que encienda `compra_directa`; ninguno pregunta por
el sector.
"""
from django.db import migrations


# Los mismos ayudantes que la 0074, copiados y no importados: una migración que
# importa de otra hace lo que aquella diga DENTRO DE UN AÑO.
def texto(titulo, defecto="", ayuda="", formato=""):
    campo = {"tipo": "string", "titulo": titulo}
    if defecto:
        campo["default"] = defecto
    if ayuda:
        campo["ayuda"] = ayuda
    if formato:
        campo["formato"] = formato
    return campo


def enlace(titulo, defecto=""):
    return texto(titulo, defecto, formato="enlace")


def imagen(titulo, ayuda=""):
    return texto(titulo, ayuda=ayuda, formato="imagen")


def numero(titulo, defecto, minimo, maximo):
    return {
        "tipo": "number",
        "titulo": titulo,
        "default": defecto,
        "minimo": minimo,
        "maximo": maximo,
    }


def bandera(titulo, defecto=False, ayuda=""):
    campo = {"tipo": "boolean", "titulo": titulo, "default": defecto}
    if ayuda:
        campo["ayuda"] = ayuda
    return campo


def lista(titulo, /, **propiedades):
    return {"tipo": "array", "titulo": titulo, "items": objeto(**propiedades)}


def objeto(**propiedades):
    return {"tipo": "object", "properties": propiedades}


BASE = ["bloque-fondo", "color-texto", "color-superficie", "color-borde", "seccion-espacio"]


def bloque(nombre, descripcion, categoria, icono, orden, esquema, *, datos=False, sangre=False):
    return {
        "nombre": nombre,
        "descripcion": descripcion,
        "categoria": categoria,
        "icono": icono,
        "esquema_props": esquema,
        "variantes": [],
        "tokens_admitidos": BASE,
        "requiere_datos": datos,
        "a_sangre": sangre,
        "orden": orden,
        "activo": True,
    }


NUEVOS = {
    "carta-hero": bloque(
        "Carta: portada con plato",
        "Un plato grande visto desde arriba, el título y dos botones.",
        "PORTADA",
        "image",
        80,
        objeto(
            titulo=texto("Título", "Comida típica, servida como en casa"),
            texto=texto("Texto"),
            boton_texto=texto("Botón principal", "Explorar nuestro menú"),
            boton_href=enlace("Destino del botón principal", "/tienda#catalogo"),
            boton2_texto=texto("Segundo botón", "Conocer el restaurante"),
            boton2_href=enlace("Destino del segundo botón", "/nosotros"),
            imagen=imagen(
                "Foto del plato", "Cuadrada y desde arriba: se recorta en círculo. 1200 × 1200."
            ),
            imagen_alt=texto("Qué se ve en la foto"),
            plato_nombre=texto("Nombre del plato", ayuda="La etiqueta sobre la foto."),
            plato_detalle=texto("Detalle del plato", ayuda="Ej: $ 38.000"),
            plato_href=enlace("Destino de la etiqueta"),
        ),
        sangre=True,
    ),
    "carta-categorias": bloque(
        "Carta: categorías",
        "Las categorías del menú, cada una con su foto redonda.",
        "CATALOGO",
        "layout-grid",
        81,
        objeto(titulo=texto("Título", "¿Qué se te antoja?"), texto=texto("Texto")),
        datos=True,
    ),
    "carta-catalogo": bloque(
        "Carta: el menú completo",
        "Los platos con categorías, buscador y orden. Va en la página de la tienda.",
        "CATALOGO",
        "utensils",
        82,
        objeto(titulo=texto("Título", "Nuestro menú"), texto=texto("Texto")),
        datos=True,
    ),
    "carta-favoritos": bloque(
        "Carta: los más pedidos",
        "Los platos que más se venden. Sin ventas todavía, muestra los destacados.",
        "CATALOGO",
        "star",
        83,
        objeto(
            titulo=texto("Título", "Los más pedidos"),
            titulo_sin_ventas=texto(
                "Título mientras no hay ventas",
                "Para empezar",
                "«Más pedidos» solo se dice cuando hay pedidos que lo respalden.",
            ),
            texto=texto("Texto"),
            limite=numero("Cuántos mostrar", 4, 2, 8),
        ),
        datos=True,
    ),
    "carta-promo": bloque(
        "Carta: promoción",
        "Una franja de la marca con una oferta, su foto y sus condiciones.",
        "CONTENIDO",
        "badge-percent",
        84,
        objeto(
            titulo=texto("Título", ayuda="Vacío: la franja no se muestra."),
            texto=texto("Texto"),
            condiciones=texto("Condiciones", ayuda="Qué días, hasta cuándo, qué incluye."),
            boton_texto=texto("Botón"),
            boton_href=enlace("Destino del botón", "/tienda#catalogo"),
            imagen=imagen("Foto", "Horizontal, 1280 × 960."),
            imagen_alt=texto("Qué se ve en la foto"),
        ),
    ),
    "carta-historia": bloque(
        "Carta: la historia",
        "Quiénes cocinan y cómo, con una o dos fotos.",
        "CONTENIDO",
        "book-open",
        85,
        objeto(
            titulo=texto("Título", "Nuestra historia"),
            texto=texto("Texto", ayuda="Un salto de línea separa los párrafos."),
            puntos=lista("Puntos", titulo=texto("Título"), texto=texto("Texto")),
            boton_texto=texto("Botón"),
            boton_href=enlace("Destino del botón", "/nosotros"),
            imagen=imagen("Foto principal", "Horizontal, 1200 × 960."),
            imagen_alt=texto("Qué se ve en la foto principal"),
            imagen2=imagen("Segunda foto", "Cuadrada: se recorta en círculo. 700 × 700."),
            imagen2_alt=texto("Qué se ve en la segunda foto"),
            invertida=bandera("Foto a la derecha"),
            principal=bandera(
                "Es el título de la página", ayuda="Encendido solo si abre la página."
            ),
        ),
    ),
    "carta-testimonios": bloque(
        "Carta: opiniones",
        "Las opiniones publicadas. Sin ninguna, no se muestra.",
        "SOCIAL",
        "quote",
        86,
        objeto(
            titulo=texto("Título", "Lo que dicen en la mesa"),
            limite=numero("Cuántas mostrar", 3, 1, 6),
        ),
        datos=True,
    ),
    "carta-visita": bloque(
        "Carta: horario, mapa y contacto",
        "A qué hora abre, dónde queda y cómo escribir.",
        "CONTENIDO",
        "map-pin",
        87,
        objeto(
            titulo=texto("Título", "Ven a comer"),
            texto=texto("Texto"),
            horarios=lista(
                "Horario",
                dias=texto("Días", ayuda="Ej: Lunes a viernes"),
                horas=texto("Horas", ayuda="Ej: 7:00 a. m. – 8:00 p. m."),
            ),
            direccion=texto("Dirección"),
            referencia=texto("Cómo llegar", ayuda="Ej: frente al parque principal"),
            mapa_url=texto("Enlace al mapa", ayuda="El enlace de Google Maps para «Cómo llegar»."),
            mapa_embebido=texto(
                "Mapa embebido (URL)",
                ayuda="La URL de «Insertar un mapa» de Google Maps. Vacío: sin mapa.",
            ),
            whatsapp_texto=texto("Botón de WhatsApp", "Escribir por WhatsApp"),
            mostrar_formulario=bandera("Mostrar el formulario de contacto"),
            principal=bandera(
                "Es el título de la página", ayuda="Encendido solo si abre la página."
            ),
        ),
    ),
}

VARIANTE = "carta"
VARIANTES = {
    "cabecera": "Carta: blanca, menú en texto y botón de pedir",
    "pie": "Carta: lámina de la marca con todo lo práctico",
}


def aplicar(apps, schema_editor):
    Bloque = apps.get_model("storefront", "Bloque")
    for codigo, datos in NUEVOS.items():
        Bloque.objects.update_or_create(codigo=codigo, defaults=datos)
    for codigo, nombre in VARIANTES.items():
        fila = Bloque.objects.filter(codigo=codigo).first()
        if fila is None:
            continue
        variantes = list(fila.variantes or [])
        if not any(isinstance(v, dict) and v.get("codigo") == VARIANTE for v in variantes):
            variantes.append({"codigo": VARIANTE, "nombre": nombre})
            fila.variantes = variantes
            fila.save(update_fields=["variantes"])


def revertir(apps, schema_editor):
    Bloque = apps.get_model("storefront", "Bloque")
    # Se desactivan y no se borran, por la razón de la 0023: una página que los
    # tenga puestos dejaría de validar.
    Bloque.objects.filter(codigo__in=NUEVOS).update(activo=False)
    for fila in Bloque.objects.filter(codigo__in=VARIANTES):
        fila.variantes = [
            v
            for v in (fila.variantes or [])
            if not (isinstance(v, dict) and v.get("codigo") == VARIANTE)
        ]
        fila.save(update_fields=["variantes"])


class Migration(migrations.Migration):

    dependencies = [("storefront", "0075_plantilla_restaurante")]

    operations = [migrations.RunPython(aplicar, revertir)]
