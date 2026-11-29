"""
Da de alta los tres módulos de restaurante en el catálogo comercial.

    Menús        menus        el menú del día y los recurrentes
    Mesas y QR   pedidos-mesa el QR de cada mesa y el pedido desde el móvil
    Cocina       cocina       la pantalla de comandas

Mismo procedimiento y misma reconciliación que `0008_producto_reservas`, por la
misma trampa: `billing.0002` siembra los permisos desde `accounts/permisos.py`
TAL COMO ESTÉ HOY, y `0004` deriva un producto por cada nombre de módulo con el
slug sacado de `slugify`. En una base nueva eso ya habrá creado «Menús»
(slug `menus`), «Mesas y QR» (`mesas-y-qr`) y «Cocina» (`cocina`) antes de
llegar aquí. Esta migración no da por hecho ni que existan ni que no: busca
cada producto por sus tres caminos, le fija el slug canónico y recoloca sus
permisos.

# Nacen en BORRADOR

A diferencia de los módulos anteriores, que se dieron de alta cuando ya
funcionaban, estos llegan con su esquema y sin sus pantallas. `BORRADOR` es
exactamente eso: el producto existe y sus permisos se pueden repartir, pero
no se ofrece ni se puede contratar. Pasa a ACTIVO en la fase que lo termina,
y no antes: vender un módulo a medias es peor que no tenerlo.

Tampoco se añaden a ningún plan, por la misma razón que el POS: regalárselo a
los clientes actuales sería una decisión comercial tomada por descuido.
"""
from django.db import migrations

PRODUCTOS = [
    {
        "producto": {
            "slug": "menus",
            "nombre": "Menús",
            "descripcion": "Menú del día y cartas recurrentes, con precio, cupo y horario.",
            "categoria": "Ventas",
            "icono": "book-open",
            "estado": "BORRADOR",
            "orden": 28,
        },
        "permisos": [
            {
                "codename": "menus.view_menu",
                "etiqueta": "Ver los menús",
                "descripcion": "Consultar los menús de cada día y los recurrentes.",
                "orden": 10,
            },
            {
                "codename": "menus.change_menu",
                "etiqueta": "Armar, publicar y pausar menús",
                "descripcion": "Elegir los platos, sus precios y cupos, y decidir cuándo se ven.",
                "orden": 20,
            },
            {
                "codename": "menus.agotar_item",
                "etiqueta": "Marcar platos agotados o repuestos",
                "descripcion": "Dejar de vender un plato que se acabó, o volver a ofrecerlo.",
                "orden": 30,
            },
        ],
    },
    {
        "producto": {
            "slug": "pedidos-mesa",
            "nombre": "Mesas y QR",
            "descripcion": "Un QR por mesa para ver el menú y pedir desde el móvil.",
            "categoria": "Ventas",
            "icono": "qr-code",
            "estado": "BORRADOR",
            "orden": 29,
        },
        "permisos": [
            {
                "codename": "servicio_qr.view_sesionmesa",
                "etiqueta": "Ver el estado de las mesas y su historial",
                "descripcion": "Qué mesas están libres, pidiendo o por cobrar, y qué pidió cada una.",
                "orden": 10,
            },
            {
                "codename": "servicio_qr.change_sesionmesa",
                "etiqueta": "Cerrar mesas",
                "descripcion": "Dar por terminada una mesa para que el siguiente empiece de cero.",
                "orden": 20,
            },
            {
                "codename": "servicio_qr.change_puntoqr",
                "etiqueta": "Generar, imprimir y rotar los QR de las mesas",
                "descripcion": "Descargar los QR y cambiar el de una mesa si se copió.",
                "orden": 30,
            },
        ],
    },
    {
        "producto": {
            "slug": "cocina",
            "nombre": "Cocina",
            "descripcion": "Pantalla de comandas en vivo para la cocina y el bar.",
            "categoria": "Operación",
            "icono": "chef-hat",
            "estado": "BORRADOR",
            "orden": 30,
        },
        "permisos": [
            {
                "codename": "preparacion.view_comanda",
                "etiqueta": "Ver la pantalla de cocina",
                "descripcion": "Las comandas que llegan, sin precios.",
                "orden": 10,
            },
            {
                "codename": "preparacion.change_comanda",
                "etiqueta": "Aceptar, preparar y marcar listas las comandas",
                "descripcion": "Mover una comanda dentro de la cocina.",
                "orden": 20,
            },
            {
                "codename": "preparacion.entregar_comanda",
                "etiqueta": "Marcar comandas como entregadas",
                "descripcion": "Confirmar que el plato llegó a la mesa.",
                "orden": 30,
            },
            {
                "codename": "preparacion.cancelar_comanda",
                "etiqueta": "Cancelar comandas",
                "descripcion": "Anular algo que se pidió y todavía no está listo.",
                "orden": 40,
            },
            {
                "codename": "preparacion.change_estacion",
                "etiqueta": "Administrar las estaciones de preparación",
                "descripcion": "Crear la cocina, el bar o la parrilla y decidir qué le llega a cada una.",
                "orden": 50,
            },
        ],
    },
]


def _dar_de_alta_uno(Producto, PermisoDisponible, datos_producto, permisos):
    codenames = [d["codename"] for d in permisos]

    producto = (
        Producto.objects.filter(slug=datos_producto["slug"]).first()
        or Producto.objects.filter(permisos__codename__in=codenames).first()
        or Producto.objects.filter(nombre=datos_producto["nombre"]).first()
    )

    if producto is None:
        producto = Producto.objects.create(**datos_producto)
    else:
        for campo, valor in datos_producto.items():
            setattr(producto, campo, valor)
        producto.save()

    Producto.objects.filter(nombre=datos_producto["nombre"]).exclude(pk=producto.pk).delete()

    for datos in permisos:
        permiso, creado = PermisoDisponible.objects.get_or_create(
            codename=datos["codename"],
            defaults={
                "producto": producto,
                "modulo": datos_producto["nombre"],
                "etiqueta": datos["etiqueta"],
                "descripcion": datos["descripcion"],
                "orden": datos["orden"],
            },
        )
        if not creado and permiso.producto_id != producto.pk:
            permiso.producto = producto
            permiso.modulo = datos_producto["nombre"]
            permiso.save(update_fields=["producto", "modulo"])


def dar_de_alta(apps, schema_editor):
    Producto = apps.get_model("billing", "Producto")
    PermisoDisponible = apps.get_model("billing", "PermisoDisponible")
    for entrada in PRODUCTOS:
        _dar_de_alta_uno(Producto, PermisoDisponible, entrada["producto"], entrada["permisos"])


def dar_de_baja(apps, schema_editor):
    Producto = apps.get_model("billing", "Producto")
    PermisoDisponible = apps.get_model("billing", "PermisoDisponible")
    Plan = apps.get_model("billing", "Plan")

    codenames = {d["codename"] for e in PRODUCTOS for d in e["permisos"]}
    for plan in Plan.objects.all():
        permisos = [c for c in (plan.permisos or []) if c not in codenames]
        if len(permisos) != len(plan.permisos or []):
            plan.permisos = permisos
            plan.save(update_fields=["permisos"])

    PermisoDisponible.objects.filter(codename__in=codenames).delete()
    Producto.objects.filter(slug__in=[e["producto"]["slug"] for e in PRODUCTOS]).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("billing", "0015_permiso_registrar_pedidos"),
        ("menus", "0001_initial"),
        ("servicio_qr", "0001_initial"),
        ("preparacion", "0001_initial"),
    ]

    operations = [migrations.RunPython(dar_de_alta, dar_de_baja)]
