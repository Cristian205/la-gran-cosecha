"""
La compra directa: lo que se cobra lo decide el servidor, y solo la pasarela
puede decir que algo está pagado.
"""
import hashlib
import json
from decimal import Decimal
from urllib.parse import parse_qs, urlparse

import pytest

from apps.billing.secretos import cifrar
from apps.business.models import PerfilNegocio
from apps.catalog.models import GrupoOpciones, Opcion, ProductoGrupoOpciones
from apps.compra import wompi
from apps.compra.models import Compra, ConfiguracionCompra, IntentoPago
from apps.delivery.models import ConfiguracionEnvios, Zona
from apps.orders.models import Pedido
from apps.tenancy.context import usar_tenant
from apps.tenancy.models import Domain, Tenant

pytestmark = pytest.mark.django_db

SECRETO_EVENTOS = "test_events_secreto"
SECRETO_INTEGRIDAD = "test_integrity_secreto"


@pytest.fixture(autouse=True)
def sin_limites(settings):
    settings.TASA_COMPRA_CREAR = "1000/min"
    settings.TASA_COMPRA_LEER = "1000/min"


@pytest.fixture
def tienda(negocio):
    """Un negocio que vende en firme, con una zona de $5.000."""
    Domain.objects.filter(tenant=negocio).update(verificado=True)
    perfil, _ = PerfilNegocio.objects.get_or_create(tenant=negocio)
    perfil.capacidades = {
        **perfil.capacidades,
        "compra_directa": True,
        "acepta_pedidos_online": True,
    }
    perfil.save()
    envios, _ = ConfiguracionEnvios.objects.get_or_create(tenant=negocio)
    envios.exige_zona = True
    envios.save()
    Zona.objects.create(codigo="centro", nombre="Centro", tarifa=5000, minutos_de_promesa=30)
    return negocio


@pytest.fixture
def con_wompi(tienda):
    ConfiguracionCompra.objects.create(
        wompi_llave_publica="pub_test_abc",
        wompi_llave_privada=cifrar("prv_test_abc"),
        wompi_secreto_integridad=cifrar(SECRETO_INTEGRIDAD),
        wompi_secreto_eventos=cifrar(SECRETO_EVENTOS),
    )
    return tienda


@pytest.fixture
def adicion(producto):
    grupo = GrupoOpciones.objects.create(nombre="Adiciones", minimo=0, maximo=2)
    ProductoGrupoOpciones.objects.create(producto=producto, grupo=grupo)
    return Opcion.objects.create(grupo=grupo, nombre="Aguacate", precio_extra=4000)


def cuerpo(presentacion, total, **cambios):
    datos = {
        "contacto": {
            "nombre": "Ana Prueba",
            "telefono": "300 123 4567",
            "correo": "ana@example.com",
        },
        "entrega": {
            "modo": "domicilio",
            "zona": "centro",
            "direccion": "Calle 1 # 2-3",
            "barrio": "Centro",
            "indicaciones": "",
        },
        "pago": "al_recibir",
        "autoriza_datos": True,
        "items": [
            {
                "clave": "a",
                "presentacion_id": presentacion.pk,
                "cantidad": 2,
                "opciones": [],
                "nota": "Sin cebolla",
            }
        ],
        "total_visto": str(total),
    }
    datos.update(cambios)
    return datos


def crear(api, datos):
    return api.post("/api/compra/", datos, format="json")


def total_de(presentacion, extra=0, domicilio=5000, cantidad=2):
    return (presentacion.precio_unitario + extra) * cantidad + domicilio


def transaccion(intento, estado="APPROVED", **cambios):
    return {
        "id": "tx-1",
        "reference": intento.referencia,
        "amount_in_cents": intento.monto_centavos,
        "currency": "COP",
        "status": estado,
        "payment_method_type": "NEQUI",
        **cambios,
    }


def evento(datos, secreto=SECRETO_EVENTOS):
    propiedades = ["transaction.id", "transaction.status", "transaction.amount_in_cents"]
    marca = 1765000000
    cadena = f"{datos['id']}{datos['status']}{datos['amount_in_cents']}{marca}{secreto}"
    return {
        "event": "transaction.updated",
        "data": {"transaction": datos},
        "timestamp": marca,
        "signature": {
            "properties": propiedades,
            "checksum": hashlib.sha256(cadena.encode()).hexdigest(),
        },
    }


def avisar(client, cuerpo_evento):
    return client.post(
        "/api/webhooks/pagos/wompi/",
        data=json.dumps(cuerpo_evento),
        content_type="application/json",
    )


@pytest.fixture
def intento(con_wompi, api, presentacion):
    respuesta = crear(api, cuerpo(presentacion, total_de(presentacion), pago="en_linea"))
    assert respuesta.status_code == 201, respuesta.data
    return IntentoPago.objects.get()


# ==========================================================================
# CREAR
# ==========================================================================
def test_el_total_lo_calcula_el_servidor(tienda, api, presentacion, adicion):
    datos = cuerpo(presentacion, total_de(presentacion, extra=4000))
    datos["items"][0]["opciones"] = [adicion.pk]
    respuesta = crear(api, datos)
    assert respuesta.status_code == 201, respuesta.data
    assert respuesta.data["url_pago"] is None

    pedido = Pedido.objects.get()
    assert pedido.total_pedido == total_de(presentacion, extra=4000)
    linea = pedido.detalles.get(presentacion=presentacion)
    assert linea.precio_unitario == presentacion.precio_unitario + 4000
    assert linea.nota == "Sin cebolla"
    assert linea.opciones[0]["opcion"] == "Aguacate"
    assert "Paga al recibir" in pedido.notas_internas


def test_un_total_distinto_al_de_hoy_no_se_cobra(tienda, api, presentacion):
    respuesta = crear(api, cuerpo(presentacion, 1))
    assert respuesta.status_code == 409
    assert respuesta.data["codigo"] == "PRECIOS_CAMBIARON"
    assert respuesta.data["precios"] == {"a": float(presentacion.precio_unitario)}
    assert not Pedido.objects.exists()


@pytest.mark.parametrize(
    "cambio, campo",
    [
        ({"contacto": {"nombre": "Ana P", "telefono": "123", "correo": "ana@example.com"}}, "telefono"),
        ({"contacto": {"nombre": "Ana P", "telefono": "3001234567", "correo": "no"}}, "correo"),
        ({"entrega": {"modo": "domicilio", "zona": "", "direccion": "Calle 1 # 2", "barrio": "X"}}, "zona"),
        ({"entrega": {"modo": "domicilio", "zona": "centro", "direccion": "", "barrio": "X"}}, "direccion"),
        ({"autoriza_datos": False}, "autoriza_datos"),
    ],
)
def test_cada_error_dice_que_campo_corregir(tienda, api, presentacion, cambio, campo):
    respuesta = crear(api, cuerpo(presentacion, total_de(presentacion), **cambio))
    assert respuesta.status_code == 400
    assert campo in respuesta.data["campos"]
    assert not Pedido.objects.exists()


def test_recoger_no_cobra_domicilio(tienda, api, presentacion):
    datos = cuerpo(presentacion, total_de(presentacion, domicilio=0), entrega={"modo": "recoger"})
    respuesta = crear(api, datos)
    assert respuesta.status_code == 201, respuesta.data
    assert Pedido.objects.get().detalles.count() == 1


def test_una_opcion_de_otro_plato_no_entra(tienda, api, presentacion):
    grupo = GrupoOpciones.objects.create(nombre="Ajeno")
    ajena = Opcion.objects.create(grupo=grupo, nombre="Gratis", precio_extra=0)
    datos = cuerpo(presentacion, total_de(presentacion))
    datos["items"][0]["opciones"] = [ajena.pk]
    assert crear(api, datos).data["codigo"] == "OPCIONES"


def test_sin_la_capacidad_no_hay_compra(negocio, api, presentacion):
    assert crear(api, cuerpo(presentacion, 1)).status_code == 404
    assert api.post("/api/compra/opciones/").status_code == 404


def test_sin_llaves_no_se_ofrece_pagar_en_linea(tienda, api, presentacion):
    assert api.post("/api/compra/opciones/").data["pago"]["en_linea"] is None
    respuesta = crear(api, cuerpo(presentacion, total_de(presentacion), pago="en_linea"))
    assert respuesta.data["codigo"] == "PAGO_NO_DISPONIBLE"


def test_comprar_no_cambia_la_ficha_de_un_cliente_conocido(tienda, api, presentacion):
    crear(api, cuerpo(presentacion, total_de(presentacion)))
    otra = cuerpo(presentacion, total_de(presentacion))
    otra["entrega"]["direccion"] = "Carrera 9 # 9-9"
    crear(api, otra)
    primero, segundo = Pedido.objects.order_by("id")
    assert primero.cliente_id == segundo.cliente_id
    assert segundo.cliente.direccion_cliente.startswith("Calle 1")
    assert segundo.direccion_de_entrega.startswith("Carrera 9")


# ==========================================================================
# PAGAR
# ==========================================================================
def test_la_direccion_de_pago_va_firmada_y_sin_secretos(con_wompi, api, presentacion):
    respuesta = crear(api, cuerpo(presentacion, total_de(presentacion), pago="en_linea"))
    url = respuesta.data["url_pago"]
    datos = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
    centavos = int(total_de(presentacion) * 100)
    assert datos["amount-in-cents"] == str(centavos)
    firma = f"{datos['reference']}{centavos}COP{SECRETO_INTEGRIDAD}"
    assert datos["signature:integrity"] == hashlib.sha256(firma.encode()).hexdigest()
    assert datos["redirect-url"].endswith(f"/tienda/pedido/{respuesta.data['referencia']}")
    for secreto in ("prv_test", SECRETO_INTEGRIDAD, SECRETO_EVENTOS):
        assert secreto not in url
    assert "SIN CONFIRMAR" in Pedido.objects.get().notas_internas


def test_un_evento_firmado_aprueba(intento, client):
    assert avisar(client, evento(transaccion(intento))).status_code == 200
    intento.refresh_from_db()
    assert intento.estado == "APROBADO"
    assert intento.compra.estado_pago == "APROBADO"
    notas = Pedido.objects.get().notas_internas
    assert "PAGADO" in notas and "PRUEBA" in notas


def test_un_evento_con_otra_firma_no_aprueba(intento, client):
    assert avisar(client, evento(transaccion(intento), "otro-secreto")).status_code == 403
    sin_campos = evento(transaccion(intento))
    sin_campos["signature"] = {
        "properties": [],
        "checksum": hashlib.sha256(f"1765000000{SECRETO_EVENTOS}".encode()).hexdigest(),
    }
    assert avisar(client, sin_campos).status_code == 403
    intento.refresh_from_db()
    assert intento.estado == "PENDIENTE"


@pytest.mark.parametrize("cambio", [{"amount_in_cents": 100}, {"currency": "USD"}])
def test_un_pago_por_otro_monto_o_moneda_no_aprueba(intento, client, cambio):
    avisar(client, evento(transaccion(intento, **cambio)))
    assert Compra.objects.get().estado_pago == "PENDIENTE"


def test_un_evento_viejo_no_deshace_un_pago_aprobado(intento, client):
    avisar(client, evento(transaccion(intento)))
    avisar(client, evento(transaccion(intento, "PENDING")))
    avisar(client, evento(transaccion(intento, "DECLINED")))
    assert Compra.objects.get().estado_pago == "APROBADO"
    avisar(client, evento(transaccion(intento, "VOIDED")))
    assert Compra.objects.get().estado_pago == "ANULADO"


def test_volver_de_la_pasarela_no_prueba_nada(intento, api, monkeypatch):
    """El navegador trae un id de transacción; quien decide es la consulta."""
    consultas = []

    def consultar(llaves, transaccion_id):
        consultas.append(transaccion_id)
        return transaccion(intento, "DECLINED")

    monkeypatch.setattr(wompi, "consultar", consultar)
    datos = {"referencia": intento.compra.referencia, "transaccion": "tx-1"}
    respuesta = api.post("/api/compra/estado/", datos, format="json")
    assert consultas == ["tx-1"]
    assert respuesta.data["pago"]["estado"] == "RECHAZADO"
    assert respuesta.data["pago"]["puede_reintentar"] is True


def test_si_la_pasarela_no_responde_sigue_pendiente_y_no_se_le_insiste(intento, api, monkeypatch):
    veces = []

    def caida(*_):
        veces.append(1)
        raise wompi.ErrorPasarela("caída")

    monkeypatch.setattr(wompi, "consultar", caida)
    datos = {"referencia": intento.compra.referencia, "transaccion": "tx-1"}
    for _ in range(3):
        respuesta = api.post("/api/compra/estado/", datos, format="json")
        assert respuesta.data["pago"]["estado"] == "PENDIENTE"
    assert len(veces) == 1


def test_reintentar_abre_otro_intento_y_uno_pagado_no_se_reintenta(intento, api, client):
    avisar(client, evento(transaccion(intento, "DECLINED")))
    datos = {"referencia": intento.compra.referencia}
    respuesta = api.post("/api/compra/reintentar/", datos, format="json")
    assert respuesta.status_code == 200, respuesta.data
    nuevo = IntentoPago.objects.first()
    assert nuevo.referencia.endswith("-2")
    assert Compra.objects.get().estado_pago == "PENDIENTE"

    avisar(client, evento(transaccion(nuevo, id="tx-2")))
    assert Compra.objects.get().estado_pago == "APROBADO"
    assert api.post("/api/compra/reintentar/", datos, format="json").status_code == 409


def test_el_recibo_separa_el_domicilio(tienda, api, presentacion):
    referencia = crear(api, cuerpo(presentacion, total_de(presentacion))).data["referencia"]
    recibo = api.post("/api/compra/estado/", {"referencia": referencia}, format="json").data
    assert recibo["domicilio"] == 5000
    assert recibo["subtotal"] + 5000 == recibo["total"]
    assert len(recibo["lineas"]) == 1
    assert Decimal(str(recibo["total"])) == total_de(presentacion)


# ==========================================================================
# AISLAMIENTO
# ==========================================================================
def test_la_compra_de_un_negocio_no_se_ve_ni_se_paga_desde_otro(intento, client):
    from rest_framework.test import APIClient

    otro = Tenant.objects.create(slug="otro", nombre="Otro", estado="ACTIVO")
    Domain.objects.create(tenant=otro, hostname="otro.test", es_primario=True)
    with usar_tenant(otro):
        perfil, _ = PerfilNegocio.objects.get_or_create(tenant=otro)
        perfil.capacidades = {**perfil.capacidades, "compra_directa": True}
        perfil.save()
        ConfiguracionCompra.objects.create(
            wompi_llave_publica="pub_test_otro",
            wompi_llave_privada=cifrar("prv_test_otro"),
            wompi_secreto_integridad=cifrar("test_integrity_otro"),
            wompi_secreto_eventos=cifrar("test_events_otro"),
        )
    respuesta = APIClient().post(
        "/api/compra/estado/",
        {"referencia": intento.compra.referencia},
        format="json",
        HTTP_HOST="otro.test",
    )
    assert respuesta.status_code == 404
    # El secreto del vecino no aprueba pagos de este negocio.
    assert avisar(client, evento(transaccion(intento), "test_events_otro")).status_code == 403
