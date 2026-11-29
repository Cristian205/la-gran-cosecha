"""
La máquina de estados de una comanda, en un solo sitio.

Todo lo que mueve una comanda —la pantalla de cocina, el panel de pedidos, una
cancelación— pregunta aquí si puede. Repartir la regla entre vistas es como se
acaba con una comanda que pasa de «Nuevo» a «Entregado» sin que nadie la haya
cocinado, porque una de las vistas no comprobaba.

Este módulo no toca la base de datos. Se prueba entero sin fixtures.
"""
PENDIENTE = "PENDIENTE"
ACEPTADA = "ACEPTADA"
EN_PREPARACION = "EN_PREPARACION"
LISTA = "LISTA"
ENTREGADA = "ENTREGADA"
CANCELADA = "CANCELADA"

TRANSICIONES = {
    PENDIENTE: frozenset({ACEPTADA, CANCELADA}),
    ACEPTADA: frozenset({EN_PREPARACION, CANCELADA}),
    EN_PREPARACION: frozenset({LISTA, CANCELADA}),
    # Lo que ya está listo no se cancela: la comida existe y alguien la paga
    # o la pierde, y eso se decide en la cuenta, no en la cocina.
    LISTA: frozenset({ENTREGADA}),
    ENTREGADA: frozenset(),
    CANCELADA: frozenset(),
}

FINALES = frozenset(e for e, destinos in TRANSICIONES.items() if not destinos)

#: Qué permiso hace falta para LLEVAR una comanda a cada estado. Es por
#: destino y no por origen porque la pregunta real es «¿quién puede decir que
#: esto está listo?», sea cual sea el estado anterior.
#:
#: El cocinero mueve la comanda dentro de la cocina, pero no la cancela: anular
#: lo que pidió un cliente es una decisión de quien atiende, no de quien cocina.
#: Entregar tampoco es suyo; lo hace quien lleva el plato a la mesa.
PERMISO_POR_DESTINO = {
    ACEPTADA: "preparacion.change_comanda",
    EN_PREPARACION: "preparacion.change_comanda",
    LISTA: "preparacion.change_comanda",
    ENTREGADA: "preparacion.entregar_comanda",
    CANCELADA: "preparacion.cancelar_comanda",
}

#: El campo de fecha que se sella al llegar a cada estado.
SELLO_POR_DESTINO = {
    ACEPTADA: "aceptada_en",
    EN_PREPARACION: "iniciada_en",
    LISTA: "lista_en",
    ENTREGADA: "entregada_en",
    CANCELADA: "cancelada_en",
}


class TransicionInvalida(Exception):
    """La comanda no puede ir de donde está a donde se pide."""

    codigo = "TRANSICION_INVALIDA"

    def __init__(self, origen: str, destino: str):
        self.origen = origen
        self.destino = destino
        super().__init__(f"Una comanda no puede pasar de {origen} a {destino}.")


def puede_pasar(origen: str, destino: str) -> bool:
    return destino in TRANSICIONES.get(origen, frozenset())


def comprobar(origen: str, destino: str) -> None:
    if not puede_pasar(origen, destino):
        raise TransicionInvalida(origen, destino)


def permiso_para(destino: str) -> str:
    try:
        return PERMISO_POR_DESTINO[destino]
    except KeyError:
        raise TransicionInvalida("?", destino) from None
