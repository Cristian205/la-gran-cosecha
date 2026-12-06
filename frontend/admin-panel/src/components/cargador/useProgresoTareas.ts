import { useCallback, useMemo, useState } from "react";

export interface TareaDeCarga<K extends string> {
  clave: K;
  /** Lo que se muestra mientras esta tarea es la siguiente pendiente: «Consultando categorías». */
  etapa: string;
}

/**
 * Progreso REAL de una carga hecha de varias consultas: el porcentaje es
 * tareas terminadas ÷ tareas totales, y la etapa es la primera que sigue
 * pendiente. Llega a 100 solo cuando todas terminaron bien; si una falla,
 * queda el error y el porcentaje no avanza más.
 *
 * `tareas` debe ser estable (una constante de módulo).
 */
export function useProgresoTareas<K extends string>(tareas: readonly TareaDeCarga<K>[]) {
  const [hechas, setHechas] = useState<ReadonlySet<K>>(() => new Set());
  const [error, setError] = useState<string | null>(null);

  const completar = useCallback((clave: K) => {
    setHechas((prev) => (prev.has(clave) ? prev : new Set(prev).add(clave)));
  }, []);
  const fallar = useCallback((mensaje: string) => setError((prev) => prev ?? mensaje), []);
  const reiniciar = useCallback(() => {
    setHechas(new Set());
    setError(null);
  }, []);

  return useMemo(() => {
    const total = tareas.length;
    const completadas = tareas.filter((t) => hechas.has(t.clave)).length;
    const pendiente = tareas.find((t) => !hechas.has(t.clave));
    return {
      porcentaje: total === 0 ? 100 : (completadas / total) * 100,
      etapa: pendiente?.etapa ?? null,
      completadas,
      total,
      detalle: `${completadas} de ${total} consulta${total === 1 ? "" : "s"}`,
      terminado: completadas === total,
      error,
      completar,
      fallar,
      reiniciar,
    };
  }, [tareas, hechas, error, completar, fallar, reiniciar]);
}
