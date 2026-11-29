"""
Los secretos de este módulo: el token del QR y la clave del borrador.

Viven aparte de los modelos para que la migración que crea `PuntoQR` apunte a
una función estable (`generar_token`) y no a un detalle de los modelos.
"""
import hashlib
import secrets

#: 16 bytes = 128 bits de azar. `token_urlsafe` los escribe en 22 caracteres
#: que caben en una URL sin escapar nada, y el QR sigue siendo pequeño.
BYTES_TOKEN = 16
BYTES_CLAVE_BORRADOR = 32


def generar_token() -> str:
    """El token de un QR de mesa. Opaco: no codifica la mesa ni el negocio."""
    return secrets.token_urlsafe(BYTES_TOKEN)


def generar_clave_borrador() -> tuple[str, str]:
    """
    El secreto que identifica el borrador de un dispositivo.

    Devuelve `(clave, hash)`. La clave viaja en la cookie y no se guarda; el
    hash se guarda y no sirve para nada fuera de la base de datos.
    """
    clave = secrets.token_urlsafe(BYTES_CLAVE_BORRADOR)
    return clave, hash_de_clave(clave)


def hash_de_clave(clave: str) -> str:
    return hashlib.sha256(clave.encode("utf-8")).hexdigest()
