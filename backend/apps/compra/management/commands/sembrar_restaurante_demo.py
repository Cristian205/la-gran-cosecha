"""
Un restaurante típico de DEMOSTRACIÓN, para ver la tienda llena en local.

    python manage.py sembrar_restaurante_demo --dominio localhost

Todo lo que inventa va rotulado: el negocio se llama «… (demo)», las opiniones
dicen que son de ejemplo y el teléfono no existe. Se niega a correr contra una
base que no sea local: un restaurante inventado no puede acabar en producción.
"""
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from apps.business.aplicar import aplicar_preset
from apps.business.models import Preset
from apps.catalog.models import (
    Categoria,
    GrupoOpciones,
    Opcion,
    PresentacionProducto,
    Producto,
    ProductoGrupoOpciones,
    UnidadMedida,
)
from apps.content.models import StoreSettings, Testimonio
from apps.delivery.models import ConfiguracionEnvios, Zona
from apps.storefront.composicion import obtener_borrador, publicar
from apps.storefront.models import Pagina
from apps.tenancy.context import usar_tenant
from apps.tenancy.models import Domain, Tenant

#: grupo: (nombre que ve el cliente, mínimo, máximo, [(opción, precio extra)])
GRUPOS = {
    "proteina": ("Proteína del desayuno", 1, 1, [("Huevos revueltos", 0), ("Huevos pericos", 0), ("Carne desmechada", 5000)]),
    "bebida": ("Bebida caliente", 1, 1, [("Café con leche", 0), ("Aguapanela", 0), ("Chocolate con queso", 3500)]),
    "termino": ("Término de la carne", 1, 1, [("Término medio", 0), ("Tres cuartos", 0), ("Bien asada", 0)]),
    "guarnicion": ("Acompañamiento", 1, 2, [("Papa criolla", 0), ("Yuca frita", 0), ("Patacón", 0), ("Ensalada de la casa", 0)]),
    "adiciones": ("Adiciones", 0, 4, [("Aguacate", 4000), ("Huevo frito", 2500), ("Chicharrón", 9000), ("Arepa", 2500), ("Queso campesino", 4500)]),
    "quitar": ("Quitar ingredientes", 0, 3, [("Sin cebolla", 0), ("Sin cilantro", 0), ("Sin picante", 0)]),
    "tamal": ("Con qué lo acompañas", 1, 1, [("Arepa y chocolate", 0), ("Pan y aguapanela", 0)]),
    "endulzar": ("¿Cómo lo quieres?", 1, 1, [("En agua", 0), ("En leche", 2000)]),
}

#: categoría: [(nombre, precio o {tamaño: precio}, descripción, ingredientes, grupos, marcas)]
MENU = {
    "Desayunos típicos": [
        ("Calentado paisa", 21000, "Fríjoles y arroz de ayer salteados con hogao, huevo y arepa.", ["Fríjol cargamanto", "Arroz", "Hogao", "Huevo", "Arepa"], ["proteina", "bebida", "quitar"], ["recomendado"]),
        ("Changua santafereña", 16000, "Caldo de leche y cebolla larga con huevo, cilantro y calado.", ["Leche", "Cebolla larga", "Huevo", "Cilantro", "Calado"], ["bebida", "quitar"], []),
        ("Tamal tolimense", 19000, "Masa de maíz con pollo, cerdo, arveja y zanahoria, envuelta en hoja de plátano.", ["Maíz", "Pollo", "Cerdo", "Arveja", "Zanahoria"], ["tamal"], []),
    ],
    "Almuerzos": [
        ("Bandeja paisa", {"Personal": 38000, "Para compartir": 64000}, "Fríjoles, arroz, carne molida, chicharrón, chorizo, huevo, maduro, aguacate y arepa.", ["Fríjol cargamanto", "Arroz", "Carne molida", "Chicharrón", "Chorizo", "Huevo", "Plátano maduro", "Aguacate", "Arepa"], ["adiciones", "quitar"], ["recomendado"]),
        ("Arroz atollado", 32000, "Arroz caldoso del Valle con pollo, costilla, longaniza y papa amarilla.", ["Arroz", "Pollo", "Costilla de cerdo", "Longaniza", "Papa amarilla"], ["adiciones", "quitar"], []),
        ("Lentejas de la casa", 24000, "Lentejas guisadas con chorizo, arroz blanco, maduro y ensalada.", ["Lenteja", "Chorizo", "Arroz", "Plátano maduro"], ["adiciones", "quitar"], []),
    ],
    "Platos especiales": [
        ("Posta negra cartagenera", 42000, "Carne de res cocida despacio en panela y especias, con arroz con coco y patacón.", ["Posta de res", "Panela", "Clavo", "Arroz con coco", "Patacón"], ["adiciones"], ["recomendado"]),
        ("Cazuela de fríjoles", 34000, "Fríjoles con chicharrón, maíz tierno, ripio de papa, aguacate y arepa.", ["Fríjol", "Chicharrón", "Maíz tierno", "Papa", "Aguacate"], ["adiciones", "quitar"], []),
        ("Trucha al ajillo", 39000, "Trucha entera a la plancha en mantequilla de ajo, con dos acompañamientos.", ["Trucha", "Ajo", "Mantequilla", "Limón"], ["guarnicion", "quitar"], ["nuevo"]),
    ],
    "Sopas": [
        ("Ajiaco santafereño", {"Taza": 22000, "Plato": 33000}, "Tres papas, pollo, mazorca y guascas. Con crema, alcaparras y aguacate aparte.", ["Papa criolla", "Papa sabanera", "Papa pastusa", "Pollo", "Mazorca", "Guascas"], ["adiciones", "quitar"], ["recomendado"]),
        ("Sancocho de gallina", 35000, "Gallina criolla, plátano, yuca y mazorca en caldo con cilantro. Con arroz.", ["Gallina", "Plátano verde", "Yuca", "Mazorca", "Cilantro"], ["adiciones", "quitar"], []),
        ("Mondongo", 28000, "Callo de res, papa, zanahoria y arveja. Con arroz, banano y aguacate.", ["Callo", "Papa", "Zanahoria", "Arveja"], ["adiciones", "quitar"], []),
    ],
    "Carnes": [
        ("Sobrebarriga en salsa criolla", 37000, "Sobrebarriga blanda bañada en hogao, con dos acompañamientos.", ["Sobrebarriga", "Tomate", "Cebolla larga"], ["guarnicion", "quitar"], []),
        ("Churrasco", 46000, "Chata de 350 g a la parrilla con chimichurri y dos acompañamientos.", ["Chata de res", "Chimichurri"], ["termino", "guarnicion"], []),
        ("Lechona tolimense", 31000, "Cerdo horneado relleno de arroz y arveja, con su cuero tostado y arepa.", ["Cerdo", "Arroz", "Arveja", "Arepa"], ["adiciones"], []),
    ],
    "Bebidas": [
        ("Jugo natural", 9000, "De lulo, mora, maracuyá o guanábana. Dinos cuál en las observaciones.", ["Fruta natural"], ["endulzar"], []),
        ("Limonada de coco", 13000, "Coco, limón y hielo, bien fría.", ["Coco", "Limón"], [], ["recomendado"]),
        ("Aguapanela con limón", 6000, "Panela de caña y limón. Fría o caliente.", ["Panela", "Limón"], [], []),
        ("Chocolate santafereño", 11000, "Con queso campesino para derretir y pan.", ["Chocolate", "Leche", "Queso campesino"], [], []),
    ],
    "Acompañamientos": [
        ("Patacones con hogao", 14000, "Cuatro patacones crocantes con hogao y suero costeño.", ["Plátano verde", "Tomate", "Suero costeño"], [], []),
        ("Arepa de choclo con queso", 12000, "Maíz tierno a la plancha con queso campesino.", ["Maíz tierno", "Queso campesino"], [], ["vegetariano"]),
        ("Empanadas de carne", {"Tres": 10000, "Seis": 18000}, "De maíz, crocantes, con ají de la casa.", ["Maíz", "Carne de res", "Papa"], [], ["picante"]),
        ("Porción de chicharrón", 16000, "Cien gramos de chicharrón carnudo con limón.", ["Tocino carnudo", "Limón"], [], []),
    ],
}

#: Los que la portada enseña mientras no haya ventas.
DESTACADOS = {"Bandeja paisa", "Ajiaco santafereño", "Posta negra cartagenera", "Limonada de coco"}

OPINIONES = [
    ("Cliente de ejemplo 1", "El ajiaco llegó caliente y con la crema aparte. Así se agradece."),
    ("Cliente de ejemplo 2", "Pedí la bandeja sin cebolla y llegó sin cebolla. Parece poco, pero no lo es."),
    ("Cliente de ejemplo 3", "La arepa de choclo es la razón por la que repito. Porción generosa."),
]

HORARIOS = [
    {"dias": "Lunes a viernes", "horas": "7:00 a. m. – 8:00 p. m."},
    {"dias": "Sábados", "horas": "8:00 a. m. – 9:00 p. m."},
    {"dias": "Domingos y festivos", "horas": "8:00 a. m. – 5:00 p. m."},
]


class Command(BaseCommand):
    help = "Crea un restaurante de demostración en una base LOCAL."

    def add_arguments(self, parser):
        parser.add_argument("--dominio", default="localhost", help="Host por el que se abre la tienda.")
        parser.add_argument("--slug", default="restaurante-demo")

    def handle(self, *args, dominio, slug, **opciones):
        base = connection.settings_dict
        if connection.vendor != "sqlite" and base.get("HOST") not in ("", "localhost", "127.0.0.1"):
            raise CommandError("Esta base no es local. La demostración no se siembra en producción.")
        if Tenant.objects.filter(slug=slug).exists():
            raise CommandError(f"Ya existe un negocio «{slug}».")

        with transaction.atomic():
            tenant = Tenant.objects.create(slug=slug, nombre="La Loza (demo)", estado="ACTIVO")
            Domain.objects.create(
                tenant=tenant, hostname=dominio, es_primario=True, verificado=True
            )
            with usar_tenant(tenant):
                aplicar_preset(
                    tenant, Preset.objects.get(slug="restaurante-en-linea"), sobrescribir=True
                )
                self._identidad(tenant)
                self._menu()
                self._domicilios()
                self._textos(tenant)
        self.stdout.write(self.style.SUCCESS(f"Listo: abre la tienda en http://{dominio}:3000"))

    def _identidad(self, tenant):
        tienda, _ = StoreSettings.objects.get_or_create(tenant=tenant)
        tienda.nombre_empresa = "La Loza (demo)"
        # Un número que no puede ser de nadie: los celulares empiezan por 3.
        tienda.whatsapp_numero = "570000000000"
        tienda.telefono = "000 000 0000"
        tienda.email = "demo@example.com"
        tienda.instagram_url = "https://www.instagram.com/"
        tienda.facebook_url = "https://www.facebook.com/"
        tienda.save()
        for orden, (nombre, texto) in enumerate(OPINIONES):
            Testimonio.objects.create(
                nombre=nombre, rol="Opinión de ejemplo", texto=texto, orden=orden
            )

    def _menu(self):
        unidad = UnidadMedida.objects.create(nombre_unidad="Unidad", abreviatura_unidad="und")
        grupos = {}
        for orden, (clave, (nombre, minimo, maximo, elecciones)) in enumerate(GRUPOS.items()):
            grupos[clave] = GrupoOpciones.objects.create(
                nombre=nombre, minimo=minimo, maximo=maximo, orden=orden
            )
            for i, (opcion, extra) in enumerate(elecciones):
                Opcion.objects.create(
                    grupo=grupos[clave], nombre=opcion, precio_extra=Decimal(extra), orden=i
                )

        for orden, (nombre_categoria, platos) in enumerate(MENU.items(), start=1):
            categoria = Categoria.objects.create(
                nombre_categoria=nombre_categoria,
                abreviatura=f"{nombre_categoria[:3].upper()}",
                orden=orden,
            )
            for nombre, precios, descripcion, ingredientes, sus_grupos, marcas in platos:
                plato = Producto.objects.create(
                    nombre_producto=nombre,
                    descripcion=descripcion,
                    ingredientes=ingredientes,
                    etiquetas=marcas,
                    destacado=nombre in DESTACADOS,
                    categoria=categoria,
                    unidad_base=unidad,
                )
                if not isinstance(precios, dict):
                    precios = {nombre: precios}
                for tamano, precio in precios.items():
                    PresentacionProducto.objects.create(
                        producto=plato,
                        nombre_presentacion=tamano,
                        unidad_venta=unidad,
                        factor_conversion=1,
                        precio_unitario=Decimal(precio),
                    )
                for i, clave in enumerate(sus_grupos):
                    ProductoGrupoOpciones.objects.create(producto=plato, grupo=grupos[clave], orden=i)

    def _domicilios(self):
        config, _ = ConfiguracionEnvios.objects.get_or_create()
        config.exige_zona = True
        config.minutos_de_promesa = 45
        config.save()
        for orden, (codigo, nombre, tarifa, minutos) in enumerate(
            [("centro", "Centro", 4000, 30), ("norte", "Norte", 7000, 45), ("sur", "Sur", 8000, 55)]
        ):
            Zona.objects.create(
                codigo=codigo, nombre=nombre, tarifa=tarifa, minutos_de_promesa=minutos, orden=orden
            )

    def _textos(self, tenant):
        """Lo que la plantilla deja vacío a propósito, con datos de muestra."""
        cambios = {
            "carta-hero": {
                "plato_nombre": "Bandeja paisa",
                "plato_detalle": "Desde $ 38.000",
                "plato_href": "/productos/bandeja-paisa",
            },
            "carta-promo": {
                "titulo": "Martes de ajiaco: el segundo a mitad de precio",
                "texto": "Pide dos platos de ajiaco santafereño y el segundo te sale al 50 %.",
                "condiciones": "Promoción de ejemplo. No se aplica al pagar.",
                "boton_texto": "Ver las sopas",
                "boton_href": "/tienda#catalogo",
            },
            "carta-visita": {
                "horarios": HORARIOS,
                "direccion": "Calle 00 # 00-00, barrio de ejemplo",
                "referencia": "Dirección de demostración",
            },
        }
        for pagina in Pagina.objects.filter(tenant=tenant):
            borrador = obtener_borrador(pagina)
            for bloque in borrador.composicion:
                bloque["props"] = {**bloque.get("props", {}), **cambios.get(bloque["tipo"], {})}
            borrador.save(update_fields=["composicion"])
            publicar(pagina)
