"""
El QR de una mesa como imagen: SVG para imprimir, PNG para compartir.

Se genera en el servidor y no en el navegador porque el QR tiene que llevar la
dirección PÚBLICA de la tienda (la-gran-cosecha.crafteech.com), que el panel
no conoce: el panel vive en otro dominio y sirve a todos los negocios.

`segno` es puro Python, sin dependencias: no añade nada que compilar a la
imagen de Railway.
"""
import io

import segno

#: «Q» (25 % de corrección): un QR pegado en una mesa se moja, se raya y se
#: dobla. Más alto agranda el código sin ganar nada que se note.
CORRECCION = "q"


def dominio_publico(tenant) -> str | None:
    """El dominio de la tienda (sin esquema), o None si no tiene ninguno verificado."""
    url = tenant.url_publica()
    return url.split("://", 1)[1] if url else None


def url_publica(punto) -> str | None:
    """La URL completa que lleva el QR. None si el negocio no tiene dominio."""
    base = punto.tenant.url_publica()
    return f"{base}{punto.ruta()}" if base else None


def _qr(url: str):
    return segno.make(url, error=CORRECCION, boost_error=False)


def svg(url: str) -> bytes:
    """Vectorial, sin tamaño fijo: se imprime nítido en una hoja o en un adhesivo."""
    salida = io.BytesIO()
    _qr(url).save(salida, kind="svg", scale=10, border=2, xmldecl=False, svgns=True, svgclass=None, lineclass=None, omitsize=True)
    return salida.getvalue()


def png(url: str, tamano: int = 600) -> bytes:
    """Cuadrado de unos `tamano` píxeles de lado (no exacto: cada módulo es entero)."""
    qr = _qr(url)
    modulos = qr.symbol_size(scale=1, border=2)[0]
    escala = max(1, round(max(120, min(tamano, 2000)) / modulos))
    salida = io.BytesIO()
    qr.save(salida, kind="png", scale=escala, border=2)
    return salida.getvalue()
