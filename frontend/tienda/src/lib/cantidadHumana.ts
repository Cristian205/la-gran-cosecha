/**
 * Cantidades dichas como las diría una persona en el mercado.
 *
 *   0.25 caja   → "un cuarto de caja"
 *   0.5  caja   → "media caja"
 *   0.75 caja   → "tres cuartos de caja"
 *   1    libra  → "1 libra"
 *   1.5  bulto  → "1 bulto y medio"
 *   2    bulto  → "2 bultos"
 *   3.5  libra  → "3 libras y media"
 *
 * Con palabras y no con "3 1/2": los clientes lo leían como 31/2 o no sabían
 * qué era.
 *
 * Es lo que muestra el carrito como confirmación del pedido: quien lo abre
 * dos segundos tiene que saber qué pidió sin traducir "1,5" ni leer
 * "1 cajas". El control − 1 + sigue trabajando con el número; esto es solo
 * la lectura.
 *
 * Genérico a propósito: la unidad llega del catálogo de cada negocio
 * (libra, canastilla, racimo, "caja x 20"…), así que no hay listas de
 * palabras escritas aquí, sino las reglas del plural en español.
 */

const FRACCION: Record<number, string> = { 25: "un cuarto", 75: "tres cuartos" };

/** ¿"media" o "medio"? Por la terminación: libra, unidad, mano; kilo, bulto, galón. */
export function mediaDe(unidad: string): "media" | "medio" {
  const primera = unidad.trim().toLowerCase().split(/\s+/)[0] ?? "";
  return /(a|as|dad|tad|ción|sión|mano|lb|lbs|und?\.?|unid\.?)$/.test(primera) ? "media" : "medio";
}

/**
 * "caja" → "cajas", "unidad" → "unidades", "lápiz" → "lápices".
 * Las abreviaturas ("kg", "lb", "unid.") no se pluralizan. En unidades de
 * varias palabras ("caja x 20", "bolsa de 5 kg") se pluraliza la primera.
 */
export function pluralUnidad(unidad: string, cantidad: number): string {
  const limpia = unidad.trim();
  if (!limpia || Math.abs(cantidad - 1) < 1e-6 || cantidad < 1) return limpia;
  const [primera, ...resto] = limpia.split(/\s+/);
  if (primera.includes(".") || /^[^aeiouáéíóú]{1,3}$/i.test(primera) || /s$/i.test(primera)) return limpia;
  let plural: string;
  if (/[aeiouáéó]$/i.test(primera)) plural = `${primera}s`;
  else if (/z$/i.test(primera)) plural = `${primera.slice(0, -1)}ces`;
  else plural = `${sinTildeFinal(primera)}es`;
  return [plural, ...resto].join(" ");
}

/** "camión" → "camion" antes de "-es" (camiones): la tilde de la última sílaba cae al pluralizar. */
function sinTildeFinal(palabra: string): string {
  return palabra.replace(/([áéíóú])([nsl])$/i, (_, v: string, c: string) => v.normalize("NFD")[0] + c);
}

/**
 * El número del control − +, sin la unidad (ya se lee al lado): "3",
 * "3 y media", "Media", "2 y un cuarto".
 *
 * Antes decía "3 1/2", que muchos clientes no entendían. Se dice igual que en
 * la plaza y en el mismo sitio: nada más que tocar.
 */
export function cantidadDelControl(valor: number, unidad: string): string {
  const entero = Math.floor(valor + 1e-6);
  const resto = Math.round((valor - entero) * 100);
  if (resto === 0) return String(entero);
  const fraccion = resto === 50 ? mediaDe(unidad) : FRACCION[resto];
  if (!fraccion) return valor.toLocaleString("es-CO", { maximumFractionDigits: 2 });
  return entero > 0 ? `${entero} y ${fraccion}` : fraccion[0].toUpperCase() + fraccion.slice(1);
}

/**
 * La cantidad con su unidad, en palabras. `unidad` va tal cual la escribió
 * el negocio, pasada a minúscula: "1 libra", no "1 Libra" en medio de una
 * frase.
 */
export function cantidadConUnidad(valor: number, unidadOriginal: string): string {
  const unidad = unidadOriginal.trim().toLowerCase() || "unidad";
  if (!Number.isFinite(valor) || valor <= 0) return `0 ${pluralUnidad(unidad, 0)}`;

  const entero = Math.floor(valor + 1e-6);
  const resto = Math.round((valor - entero) * 100);
  const fraccion = resto === 50 ? mediaDe(unidad) : FRACCION[resto];

  if (resto === 0) return `${entero} ${pluralUnidad(unidad, entero)}`;
  if (fraccion && entero === 0) return resto === 50 ? `${fraccion} ${unidad}` : `${fraccion} de ${unidad}`;
  if (fraccion) {
    // "3 bolsas y media de 5 kg", no "3 bolsas de 5 kg y media".
    const [primera, ...detalle] = pluralUnidad(unidad, entero).split(/\s+/);
    return [entero, primera, "y", fraccion, ...detalle].join(" ");
  }

  // Un decimal que no es cuarto ni medio (llega escrito a mano en un
  // producto sin fracciones fijas): se dice con coma, nunca "1.3".
  const decimal = valor.toLocaleString("es-CO", { maximumFractionDigits: 2 });
  return `${decimal} ${pluralUnidad(unidad, valor)}`;
}

/** "Castillo · Libra" → { variante: "Castillo", unidad: "Libra" }. */
export function partesPresentacion(presentacionNombre: string): { variante: string; unidad: string } {
  const corte = presentacionNombre.lastIndexOf(" · ");
  if (corte === -1) return { variante: presentacionNombre.trim(), unidad: "" };
  return {
    variante: presentacionNombre.slice(0, corte).trim(),
    unidad: presentacionNombre.slice(corte + 3).trim(),
  };
}
