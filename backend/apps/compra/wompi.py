"""
Wompi: lo justo para cobrar y para saber si de verdad se cobró.

Web Checkout: la persona paga en la página de Wompi (tarjeta, PSE, Nequi,
corresponsal). Aquí no entra nunca un número de tarjeta.

Las llaves dicen solas en qué ambiente están (`pub_test_` / `pub_prod_`), y de
ahí sale la dirección de la API: un ajuste aparte de «modo pruebas» se podría
contradecir con las llaves.

Documentación: https://docs.wompi.co/docs/colombia/
"""
import hashlib
import hmac
import json
import logging
from dataclasses import dataclass
from urllib import request as http
from urllib.parse import quote, urlencode

from apps.billing.secretos import descifrar

logger = logging.getLogger(__name__)

CHECKOUT = "https://checkout.wompi.co/p/"
API = {
    "test": "https://sandbox.wompi.co/v1",
    "prod": "https://production.wompi.co/v1",
}
MONEDA = "COP"

MEDIOS = {
    "CARD": "Tarjeta",
    "PSE": "PSE",
    "NEQUI": "Nequi",
    "BANCOLOMBIA_TRANSFER": "Bancolombia",
    "BANCOLOMBIA_QR": "QR Bancolombia",
    "BANCOLOMBIA_COLLECT": "Corresponsal Bancolombia",
    "DAVIPLATA": "DaviPlata",
}


class ErrorPasarela(Exception):
    """Wompi no respondió o respondió algo que no se entiende."""


@dataclass(frozen=True)
class Credenciales:
    publica: str
    privada: str
    integridad: str
    eventos: str

    @property
    def ambiente(self) -> str:
        return "prod" if self.publica.startswith("pub_prod_") else "test"

    @property
    def pruebas(self) -> bool:
        return self.ambiente == "test"


def credenciales(config) -> Credenciales | None:
    """
    Las llaves del negocio, o None si falta alguna.

    Las cuatro o ninguna: con la pública sola se puede abrir el cobro, pero
    nunca se podría confirmar, y eso es peor que no ofrecerlo.
    """
    if config is None or not config.wompi_llave_publica:
        return None
    secretos = [
        descifrar(v) if v else None
        for v in (
            config.wompi_llave_privada,
            config.wompi_secreto_integridad,
            config.wompi_secreto_eventos,
        )
    ]
    if not all(secretos):
        return None
    return Credenciales(config.wompi_llave_publica, *secretos)


def firma_de_integridad(referencia: str, monto_centavos: int, secreto: str) -> str:
    cadena = f"{referencia}{monto_centavos}{MONEDA}{secreto}"
    return hashlib.sha256(cadena.encode()).hexdigest()


def url_de_pago(llaves: Credenciales, *, referencia, monto_centavos, regreso, correo, nombre) -> str:
    """La dirección de Wompi a la que se manda a pagar, con el monto firmado."""
    datos = {
        "public-key": llaves.publica,
        "currency": MONEDA,
        "amount-in-cents": monto_centavos,
        "reference": referencia,
        "signature:integrity": firma_de_integridad(referencia, monto_centavos, llaves.integridad),
        "redirect-url": regreso,
        "customer-data:email": correo,
        "customer-data:full-name": nombre,
    }
    return f"{CHECKOUT}?{urlencode(datos, quote_via=quote)}"


def consultar(llaves: Credenciales, transaccion_id: str) -> dict:
    """La transacción, preguntada a Wompi con la llave privada."""
    peticion = http.Request(
        f"{API[llaves.ambiente]}/transactions/{quote(transaccion_id, safe='')}",
        headers={"Authorization": f"Bearer {llaves.privada}", "Accept": "application/json"},
    )
    try:
        with http.urlopen(peticion, timeout=10) as respuesta:  # noqa: S310 - URL fija de Wompi
            datos = json.load(respuesta)["data"]
    # URLError y TimeoutError son OSError.
    except (OSError, ValueError, KeyError, TypeError) as error:
        # Solo el tipo: el mensaje puede llevar datos de la petición.
        logger.warning("Wompi no respondió la consulta: %s", type(error).__name__)
        raise ErrorPasarela("La pasarela no respondió.") from error
    if not isinstance(datos, dict):
        raise ErrorPasarela("La pasarela respondió algo inesperado.")
    return datos


def evento_valido(evento: dict, secreto: str) -> bool:
    """
    Comprueba la firma de un evento.

    Qué campos se firman lo dice el propio evento (`signature.properties`), en
    ese orden, seguidos del `timestamp` y del secreto. La lista no se fija aquí
    porque Wompi avisa que puede cambiar.
    """
    try:
        propiedades = evento["signature"]["properties"]
        recibido = str(evento["signature"]["checksum"])
        # Sin propiedades la firma no cubriría nada de la transacción.
        if not isinstance(propiedades, list) or not propiedades:
            return False
        partes = []
        for ruta in propiedades:
            valor = evento["data"]
            for tramo in str(ruta).split("."):
                valor = valor[tramo]
            partes.append(str(valor))
        cadena = "".join(partes) + str(evento["timestamp"]) + secreto
    except (KeyError, TypeError):
        return False
    esperado = hashlib.sha256(cadena.encode()).hexdigest()
    return hmac.compare_digest(esperado.lower().encode(), recibido.lower().encode())
