"""
Las políticas de RLS dejan de reventar en una conexión sin negocio declarado.

La condición original era::

    current_setting(...) IS NULL OR current_setting(...) = ''
        OR tenant_id = current_setting(...)::bigint

y da por hecho que el `OR` se detiene en la segunda parte. PostgreSQL no lo
garantiza: el planificador calcula `''::bigint` por su cuenta para estimar
filas, y la consulta muere con «invalid input syntax for type bigint: ""».

No se ve en una conexión nueva, donde el ajuste es NULL. Aparece cuando la
conexión ya atendió a un negocio: al terminar un `SET LOCAL`, el ajuste no
vuelve a NULL sino a cadena vacía. `NULLIF` convierte esa cadena en NULL antes
del cambio de tipo; quién ve qué filas no cambia.

Las tablas se leen de `pg_policies` en vez de listarse: son todas las que ya
tienen la política. Las dependencias son la última migración de RLS de cada
app, para que todas existan cuando esto corra.
"""
from django.db import migrations

CONDICION = """(
    current_setting('app.current_tenant', true) IS NULL
    OR current_setting('app.current_tenant', true) = ''
    OR tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint
)"""


def corregir(apps, schema_editor):
    # En SQLite no existe RLS.
    if schema_editor.connection.vendor != "postgresql":
        return
    citar = schema_editor.connection.ops.quote_name
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "SELECT tablename FROM pg_policies "
            "WHERE schemaname = current_schema() "
            "AND policyname = 'aislamiento_por_negocio' ORDER BY tablename"
        )
        for (tabla,) in cursor.fetchall():
            cursor.execute(
                f"ALTER POLICY aislamiento_por_negocio ON {citar(tabla)} "
                f"USING {CONDICION} WITH CHECK {CONDICION}"
            )


class Migration(migrations.Migration):

    # Cada ALTER bloquea su tabla un instante. Sin una transacción común no se
    # acumulan los bloqueos de todas mientras la tienda atiende; y si se corta a
    # medias, repetirla no hace daño.
    atomic = False

    dependencies = [
        ("tenancy", "0005_rol_cocina"),
        ("business", "0004_row_level_security"),
        ("catalog", "0019_row_level_security"),
        ("compra", "0002_row_level_security"),
        ("contact", "0006_row_level_security"),
        ("content", "0014_row_level_security_anuncio"),
        ("delivery", "0002_row_level_security"),
        ("inventory", "0002_row_level_security"),
        ("logistica", "0012_row_level_security_lotes"),
        ("mensajeria", "0002_row_level_security"),
        ("menus", "0004_row_level_security_auditoria"),
        ("orders", "0014_row_level_security_y_originales"),
        ("pos", "0002_row_level_security"),
        ("preparacion", "0002_row_level_security"),
        ("reservations", "0002_row_level_security"),
        ("servicio_qr", "0004_row_level_security_eventos"),
        ("storefront", "0010_row_level_security"),
    ]

    # Revertir no deshace nada: volver a la condición que revienta no le sirve
    # a nadie.
    operations = [migrations.RunPython(corregir, migrations.RunPython.noop)]
