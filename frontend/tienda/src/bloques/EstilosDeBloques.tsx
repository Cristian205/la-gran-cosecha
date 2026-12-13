"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { HojaDeBloque } from "./hojasDeBloques";

/**
 * Carga las hojas de estilo que solo usan algunos bloques.
 *
 * Importadas en el layout frenaban el primer pintado de TODAS las páginas: el
 * catálogo bajaba los estilos de las campañas del inicio, de /nosotros y de
 * /contacto sin usar ni uno. Con `dynamic`, Next pone en el HTML del servidor
 * el `<link>` de las que esta página pinta —y solo esas—, así que tampoco hay
 * un instante sin estilos.
 *
 * Es de cliente porque solo ahí `dynamic` separa el CSS: desde un componente de
 * servidor queda pegado a la página entera.
 *
 * El orden importa: `campanas` va antes que `nosotros` y `contacto`, que
 * ajustan sus piezas `.cmp-*`.
 */
const HOJAS: readonly [HojaDeBloque, ComponentType][] = [
  ["campanas", dynamic(() => import("./estilos/campanas"))],
  ["nosotros", dynamic(() => import("./estilos/nosotros"))],
  ["contacto", dynamic(() => import("./estilos/contacto"))],
];

export function EstilosDeBloques({ hojas }: { hojas: readonly HojaDeBloque[] }) {
  return HOJAS.map(([nombre, Estilos]) => (hojas.includes(nombre) ? <Estilos key={nombre} /> : null));
}
