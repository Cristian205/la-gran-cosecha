"use client";

import { useMemo, useState } from "react";
import { useAgregarAlCarrito } from "@/hooks/useAgregarAlCarrito";
import type { GrupoOpciones, ItemCarrito, OpcionElegida, Presentacion, Producto } from "@/lib/tipos";

export const TOPE_POR_LINEA = 30;

function vendibles(producto: Producto): Presentacion[] {
  return producto.presentaciones.filter((p) => Number(p.precio_unitario) > 0);
}

/** Cuántas porciones quedan; null si el plato no lleva cuenta. */
function existencias(producto: Producto): number | null {
  if (!producto.controla_stock) return null;
  return Math.max(0, Math.floor(Number(producto.disponible ?? 0)));
}

export function estaAgotado(producto: Producto): boolean {
  return vendibles(producto).length === 0 || existencias(producto) === 0;
}

/** Hay algo que el cliente tiene que decidir antes de agregarlo. */
export function necesitaElegir(producto: Producto): boolean {
  return vendibles(producto).length > 1 || (producto.grupos_opciones ?? []).some((g) => g.minimo > 0);
}

export function precioDesde(producto: Producto): number {
  const precios = vendibles(producto).map((p) => Number(p.precio_unitario));
  return precios.length ? Math.min(...precios) : Number(producto.precio_desde ?? 0);
}

/** Lo que le falta a un grupo, dicho para quien elige; null si está completo. */
export function faltaEn(grupo: GrupoOpciones, elegidas: number[]): string | null {
  const n = grupo.opciones.filter((o) => elegidas.includes(o.id)).length;
  if (n >= grupo.minimo) return null;
  return grupo.minimo === 1 ? "Elige una" : `Elige ${grupo.minimo}`;
}

/** Las líneas iguales se suman; las que cambian en algo, no. */
function claveDe(presentacion: number, opciones: OpcionElegida[], nota: string): string | undefined {
  if (opciones.length === 0 && !nota) return undefined;
  const ids = opciones.map((o) => o.id).sort((a, b) => a - b);
  return `${presentacion}|${ids.join(".")}|${nota.toLowerCase()}`;
}

function nombreDeTamano(p: Presentacion, producto: Producto): string {
  const nombre = p.nombre_presentacion?.trim() ?? "";
  return nombre && nombre.toLowerCase() !== producto.nombre_producto.trim().toLowerCase() ? nombre : "";
}

/**
 * Todo lo que se decide sobre un plato antes de llevarlo: tamaño, opciones,
 * nota y cantidad. Lo comparten la ventana de detalle y la ficha con URL
 * propia, para que pedir lo mismo por los dos caminos dé la misma línea.
 */
export function usePlato(producto: Producto) {
  const tamanos = useMemo(() => vendibles(producto), [producto]);
  const grupos = useMemo(
    () => (producto.grupos_opciones ?? []).filter((g) => g.opciones.length > 0),
    [producto]
  );

  const [tamanoId, setTamanoId] = useState<number | null>(tamanos[0]?.id ?? null);
  const [elegidas, setElegidas] = useState<number[]>(() =>
    // Una pregunta obligatoria con una sola respuesta no es una pregunta.
    grupos.filter((g) => g.minimo === 1 && g.opciones.length === 1).map((g) => g.opciones[0].id)
  );
  const [nota, setNota] = useState("");
  const [cantidad, setCantidad] = useState(1);
  const [intento, setIntento] = useState(false);
  const { agregar: alCarrito, agregado } = useAgregarAlCarrito();

  const tamano = tamanos.find((p) => p.id === tamanoId) ?? tamanos[0] ?? null;
  const opciones: OpcionElegida[] = grupos.flatMap((g) =>
    g.opciones
      .filter((o) => elegidas.includes(o.id))
      .map((o) => ({ id: o.id, grupo: g.nombre, nombre: o.nombre, precioExtra: Number(o.precio_extra) }))
  );
  const unitario = Number(tamano?.precio_unitario ?? 0) + opciones.reduce((s, o) => s + o.precioExtra, 0);
  const incompletos = grupos.filter((g) => faltaEn(g, elegidas));
  const tope = Math.min(TOPE_POR_LINEA, existencias(producto) ?? TOPE_POR_LINEA);

  function alternar(grupo: GrupoOpciones, opcion: number) {
    setElegidas((actuales) => {
      const delGrupo = grupo.opciones.map((o) => o.id);
      if (grupo.maximo === 1) {
        const resto = actuales.filter((id) => !delGrupo.includes(id));
        // Si el grupo es opcional, tocar la marcada la quita.
        return actuales.includes(opcion) && grupo.minimo === 0 ? resto : [...resto, opcion];
      }
      if (actuales.includes(opcion)) return actuales.filter((id) => id !== opcion);
      const llevadas = actuales.filter((id) => delGrupo.includes(id)).length;
      return llevadas >= grupo.maximo ? actuales : [...actuales, opcion];
    });
  }

  /** `false` si falta elegir algo: el formulario señala qué. */
  function agregar(): boolean {
    setIntento(true);
    if (!tamano || incompletos.length > 0 || tope < 1) return false;
    const limpia = nota.trim();
    const item: ItemCarrito = {
      productoId: producto.id,
      productoNombre: producto.nombre_producto,
      slug: producto.slug,
      imagenUrl: tamano.imagen_url || producto.imagen_url,
      presentacionId: tamano.id,
      presentacionNombre: nombreDeTamano(tamano, producto),
      precioUnitario: unitario,
      cantidad,
      permiteFraccion: false,
      tipoCantidad: producto.tipo_cantidad,
      minimo: 1,
      paso: 1,
      decimales: 0,
      clave: claveDe(tamano.id, opciones, limpia),
      opciones,
      nota: limpia,
    };
    alCarrito(item);
    return true;
  }

  return {
    tamanos,
    tamano,
    elegirTamano: setTamanoId,
    nombreDeTamano: (p: Presentacion) => nombreDeTamano(p, producto) || producto.nombre_producto,
    grupos,
    elegidas,
    alternar,
    nota,
    setNota,
    cantidad,
    setCantidad,
    tope,
    unitario,
    total: unitario * cantidad,
    intento,
    incompletos,
    agotado: estaAgotado(producto),
    agregar,
    agregado,
  };
}

export type SeleccionPlato = ReturnType<typeof usePlato>;
