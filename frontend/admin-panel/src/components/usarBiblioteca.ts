import { useCallback, useEffect, useRef, useState } from "react";
import { obtenerArchivos } from "../api/media";
import type { Archivo } from "../types";

/**
 * La biblioteca de medios, por partes: la primera página al abrir o al cambiar
 * el filtro y las siguientes con `cargarMas`. El total y el peso los dice el
 * backend, así que son los de toda la biblioteca aunque no esté cargada entera.
 */
export function usarBiblioteca({ tipo, busqueda }: { tipo?: Archivo["tipo"]; busqueda: string }) {
  const [archivos, setArchivos] = useState<Archivo[]>([]);
  const [total, setTotal] = useState(0);
  const [peso, setPeso] = useState(0);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pagina = useRef(1);
  // Solo cuenta la última consulta: una respuesta lenta de un filtro anterior
  // no puede pisar la del actual.
  const turno = useRef(0);

  const pedir = useCallback(
    async (numero: number) => {
      const mio = ++turno.current;
      const desdeCero = numero === 1;
      setCargando(desdeCero);
      setCargandoMas(!desdeCero);
      setError(null);
      try {
        const r = await obtenerArchivos({ tipo, search: busqueda.trim() || undefined, page: numero });
        if (mio !== turno.current) return;
        pagina.current = numero;
        setArchivos((previos) => {
          if (desdeCero) return r.results;
          const vistos = new Set(previos.map((a) => a.id));
          return [...previos, ...r.results.filter((a) => !vistos.has(a.id))];
        });
        setTotal(r.count);
        setPeso(r.tamano_total);
        setHayMas(r.next !== null);
      } catch {
        if (mio === turno.current) setError("No se pudieron cargar los archivos.");
      } finally {
        if (mio === turno.current) {
          setCargando(false);
          setCargandoMas(false);
        }
      }
    },
    [tipo, busqueda]
  );

  useEffect(() => {
    setCargando(true);
    const t = setTimeout(() => void pedir(1), 250);
    return () => {
      clearTimeout(t);
      turno.current++;
    };
  }, [pedir]);

  /** Tras eliminar uno, sin perder el sitio en la lista. */
  function quitar(archivo: Archivo) {
    setArchivos((previos) => previos.filter((a) => a.id !== archivo.id));
    setTotal((n) => Math.max(0, n - 1));
    setPeso((n) => Math.max(0, n - archivo.tamano));
    // Los que siguen se corrieron un puesto: se relee la última página para no
    // saltarse el que pasó a ella.
    if (hayMas) void pedir(pagina.current);
  }

  function reemplazar(archivo: Archivo) {
    setArchivos((previos) => previos.map((a) => (a.id === archivo.id ? archivo : a)));
  }

  return {
    archivos,
    total,
    peso,
    hayMas,
    cargando,
    cargandoMas,
    error,
    recargar: () => pedir(1),
    cargarMas: () => pedir(pagina.current + 1),
    quitar,
    reemplazar,
  };
}
