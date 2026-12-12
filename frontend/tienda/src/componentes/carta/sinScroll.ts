/**
 * Deja quieta la página mientras hay una ventana encima. Devuelve cómo soltarla.
 *
 * Guarda el ancho de la barra de desplazamiento: al quitarla, sin ese hueco
 * la página entera daría un salto hacia la derecha.
 */
export function detenerPagina(): () => void {
  const raiz = document.documentElement;
  raiz.style.setProperty("--lz-barra-navegador", `${window.innerWidth - raiz.clientWidth}px`);
  raiz.classList.add("lz-sin-scroll");
  return () => {
    raiz.classList.remove("lz-sin-scroll");
    raiz.style.removeProperty("--lz-barra-navegador");
  };
}
