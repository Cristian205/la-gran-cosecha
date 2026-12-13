/**
 * Lleva el alto real de un elemento a una variable CSS de `<html>` y la
 * mantiene al día.
 *
 * Varias piezas del catálogo lo necesitan a la vez (la cabecera, la fila de
 * categorías, la barra), y leer un alto después de que otra escribió obliga al
 * navegador a recalcular la página entera en ese momento. Por eso:
 *   · el alto llega ya medido en el aviso del `ResizeObserver`;
 *   · las escrituras esperan al siguiente fotograma y salen todas juntas;
 *   · un valor que no cambió no se vuelve a escribir.
 */
const pendientes = new Map<string, string>();
const escritos = new Map<string, string>();
let cuadro = 0;

function escribir() {
  cuadro = 0;
  const { style } = document.documentElement;
  for (const [variable, valor] of pendientes) {
    if (escritos.get(variable) === valor) continue;
    style.setProperty(variable, valor);
    escritos.set(variable, valor);
  }
  pendientes.clear();
}

/** `soloFija`: cero mientras el elemento no vaya pegado (`sticky`): no tapa nada. */
export function medirAlto(el: HTMLElement, variable: string, { soloFija = false } = {}): () => void {
  if (typeof ResizeObserver === "undefined") return () => undefined;
  const obs = new ResizeObserver(([aviso]) => {
    const fija = !soloFija || getComputedStyle(el).position === "sticky";
    // `offsetHeight` solo para los navegadores que no traen `borderBoxSize`.
    const alto = aviso.borderBoxSize?.[0]?.blockSize ?? el.offsetHeight;
    pendientes.set(variable, `${fija ? Math.round(alto) : 0}px`);
    if (!cuadro) cuadro = requestAnimationFrame(escribir);
  });
  obs.observe(el);
  return () => {
    obs.disconnect();
    pendientes.delete(variable);
    escritos.delete(variable);
    document.documentElement.style.removeProperty(variable);
  };
}
