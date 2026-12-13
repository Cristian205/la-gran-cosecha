/** Las hojas de estilo que solo usan algunos bloques (`app/<nombre>.css`). */
export type HojaDeBloque = "campanas" | "nosotros" | "contacto";

/** Los tipos que no se reconocen por su prefijo. */
const POR_TIPO: Record<string, readonly HojaDeBloque[]> = {
  "hero-campana": ["campanas"],
  "video-campana": ["campanas"],
  "campana-destacada": ["campanas"],
  "campana-editorial": ["campanas"],
  "producto-spotlight": ["campanas"],
  "campana-negocios": ["campanas"],
  "historia-marca": ["campanas"],
  "testimonios-editorial": ["campanas"],
  "cierre-cta": ["campanas"],
};

/** Las piezas `.cmp-*` (antetítulo, botón) de /nosotros y /contacto están en
 *  `campanas.css`, así que esas dos familias cargan las dos hojas. */
const POR_PREFIJO: readonly [string, readonly HojaDeBloque[]][] = [
  ["nosotros-", ["campanas", "nosotros"]],
  ["contacto-", ["campanas", "contacto"]],
];

/**
 * Qué hojas necesita una página con estos bloques. Un bloque nuevo con hoja
 * propia se declara aquí; sin eso sale sin estilos.
 */
export function hojasDeTipos(tipos: readonly string[]): HojaDeBloque[] {
  const hojas = new Set<HojaDeBloque>();
  for (const tipo of tipos) {
    const suyas = POR_TIPO[tipo] ?? POR_PREFIJO.find(([prefijo]) => tipo.startsWith(prefijo))?.[1] ?? [];
    for (const hoja of suyas) hojas.add(hoja);
  }
  return [...hojas];
}
