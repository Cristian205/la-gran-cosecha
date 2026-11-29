import { useEffect, useRef, useState } from "react";
import { tiempoReal, type Aviso, type Canal } from "./cliente";

/**
 * Escucha un canal mientras el componente está montado.
 *
 * `alAvisar` puede cambiar en cada render sin reabrir nada: se guarda en una
 * referencia. Devuelve si el socket está conectado, para que la pantalla
 * pueda decir «sin conexión en vivo» y seguir refrescando sola mientras tanto.
 */
export function useCanal(canal: Canal, alAvisar: (aviso: Aviso) => void, activo = true): boolean {
  const ultimo = useRef(alAvisar);
  ultimo.current = alAvisar;
  const [conectado, setConectado] = useState(tiempoReal.conectado);

  useEffect(() => {
    if (!activo) return;
    const quitar = tiempoReal.suscribir(canal, (a) => ultimo.current(a));
    const quitarEstado = tiempoReal.alCambiarEstado(setConectado);
    return () => {
      quitar();
      quitarEstado();
    };
  }, [canal, activo]);

  return conectado;
}
