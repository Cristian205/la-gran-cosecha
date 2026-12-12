"""
Restaurantes, fase 4: dos mesas confirman a la vez por el último plato.

Necesita PostgreSQL: en SQLite las escrituras se serializan solas y el test
pasaría sin demostrar nada. Lo que prueba es que la reserva del cupo es UN
`UPDATE` condicional que decide la base de datos, y no un «leer cuántos
quedan y escribir uno menos» que dos transacciones pueden hacer a la vez.
"""
from datetime import datetime, time
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.conf import settings as ajustes
from django.utils import timezone

from apps.billing.models import Producto as ProductoComercial
from apps.business.models import TenantModulo
from apps.menus.models import ItemMenu, Menu
from apps.orders.models import Pedido
from apps.reservations.models import Recurso
from apps.servicio_qr import operaciones
from apps.servicio_qr.models import Borrador, LineaBorrador, SesionMesa
from apps.servicio_qr.tokens import generar_clave_borrador
from apps.tenancy.context import usar_tenant

MARTES_13H = datetime(2026, 12, 1, 13, 0, tzinfo=ZoneInfo("America/Bogota"))


# El salto va ANTES de pedir la base de datos (y no dentro del test): un test
# transaccional prepara y vacía la base aunque luego se salte, y en SQLite eso
# lo expone a lo que dejen los tests de migraciones que corren antes.
@pytest.mark.postgres
@pytest.mark.skipif(
    not getattr(ajustes, "USA_POSTGRES_EN_TESTS", False),
    reason="Necesita TEST_DATABASE_URL apuntando a PostgreSQL",
)
@pytest.mark.django_db(transaction=True)
def test_dos_confirmaciones_a_la_vez_por_el_ultimo_plato(negocio, presentacion, monkeypatch):
    import threading

    from django.db import connections

    monkeypatch.setattr(timezone, "now", lambda: MARTES_13H)
    for slug in ("menus", "pedidos-mesa"):
        # No se da por sembrado: un test transaccional anterior vacía la base.
        modulo, _ = ProductoComercial.objects.get_or_create(slug=slug, defaults={"nombre": slug})
        TenantModulo.objects.get_or_create(
            tenant=negocio, modulo=modulo, defaults={"activo": True}
        )
    menu = Menu.objects.create(
        nombre="Almuerzo", fecha=MARTES_13H.date(), hora_inicio=time(12), hora_fin=time(15),
        estado=Menu.Estado.PUBLICADO,
    )
    plato = ItemMenu.objects.create(menu=menu, presentacion=presentacion, precio=Decimal("18000"), cupo=1)
    sesion = SesionMesa.objects.create(recurso=Recurso.objects.create(codigo="mesa-1", nombre="Mesa 1"))
    borradores = []
    for _ in range(2):
        _, clave_hash = generar_clave_borrador()
        b = Borrador.objects.create(sesion=sesion, clave_hash=clave_hash)
        LineaBorrador.objects.create(borrador=b, item=plato, cantidad=1)
        borradores.append(b)

    resultados = []

    def confirmar(borrador):
        try:
            with usar_tenant(negocio):
                operaciones.confirmar(borrador.pk, borrador.version)
            resultados.append("pedido")
        except operaciones.ErrorMesa as error:
            resultados.append(error.codigo)
        finally:
            connections.close_all()

    hilos = [threading.Thread(target=confirmar, args=(b,)) for b in borradores]
    for hilo in hilos:
        hilo.start()
    for hilo in hilos:
        hilo.join()

    assert sorted(resultados) == ["AGOTADO", "pedido"]
    plato.refresh_from_db()
    assert plato.vendidos == 1
    assert Pedido.objects.count() == 1
