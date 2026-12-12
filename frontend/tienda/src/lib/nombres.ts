/**
 * Cómo se escriben en la tienda los nombres de productos, presentaciones y
 * unidades.
 *
 * En la base de datos quedan como los haya escrito el negocio («MANGO TOMMY»,
 * «mango tommy»); aquí se muestran todos igual: «Mango Tommy». Se hace al
 * RECIBIR los datos y no en cada componente, para que tarjeta, carrito y ficha
 * digan lo mismo y una pantalla nueva no tenga que acordarse.
 */

/** Palabras que van en minúscula salvo al comienzo: enlaces y medidas abreviadas. */
const EN_MINUSCULA = new Set(
  (
    "a al con de del e el en la las los o para por sin u un una x y " +
    "cc cm g gr grs kg kgs l lb lbs lt lts ml mm oz und unds"
  ).split(" ")
);

/**
 * Cada palabra con mayúscula inicial: "MANGO TOMMY" → "Mango Tommy",
 * "coca-cola" → "Coca-Cola", "CAJA X 20 KG" → "Caja x 20 kg".
 */
export function comoNombre(texto: string): string {
  let primera = true;
  return texto
    .trim()
    .toLocaleLowerCase("es")
    .replace(/[\p{L}\p{M}\p{N}'’]+/gu, (palabra) => {
      const suelta = !primera && EN_MINUSCULA.has(palabra);
      primera = false;
      return suelta ? palabra : palabra.charAt(0).toLocaleUpperCase("es") + palabra.slice(1);
    });
}

/** Campos de la API que siempre son el nombre de un producto, variedad o unidad. */
const CAMPOS = new Set([
  "nombre_producto",
  "producto_nombre",
  "nombre_presentacion",
  "presentacion_nombre",
  "unidad_venta_nombre",
  "unidad_base_nombre",
  "nombre_unidad",
]);

/**
 * `nombre` a secas también lo usan clientes, mesas o zonas, que no se tocan.
 * Es de un plato, un grupo de opciones o una opción solo si lo acompaña
 * alguno de estos campos.
 */
const ACOMPANANTES = ["producto_id", "opciones", "precio_extra"];

/**
 * Arregla los nombres dentro de una respuesta de la API, a cualquier
 * profundidad. Modifica el objeto recibido: es JSON recién leído, de nadie más.
 */
export function conNombresLegibles<T>(datos: T): T {
  if (Array.isArray(datos)) {
    datos.forEach(conNombresLegibles);
  } else if (datos && typeof datos === "object") {
    const objeto = datos as Record<string, unknown>;
    const esPlato = ACOMPANANTES.some((c) => c in objeto);
    for (const [campo, valor] of Object.entries(objeto)) {
      if (typeof valor === "string") {
        if (CAMPOS.has(campo) || (esPlato && (campo === "nombre" || campo === "presentacion"))) {
          objeto[campo] = comoNombre(valor);
        }
      } else if (campo === "opciones" && Array.isArray(valor) && valor.every((v) => typeof v === "string")) {
        // Las opciones de un pedido ya hecho llegan como textos sueltos.
        objeto[campo] = valor.map(comoNombre);
      } else if (campo !== "props") {
        // `props` son los textos de los bloques: los redacta el negocio.
        conNombresLegibles(valor);
      }
    }
  }
  return datos;
}
