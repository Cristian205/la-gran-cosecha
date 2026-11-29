/**
 * Lo que la tienda necesita saber para enseñar un menú: cómo se escribe una
 * hora, qué se le dice al comensal en cada estado y cómo se llama cada
 * etiqueta. Es texto para personas; las reglas (qué se puede pedir) son del
 * servidor y llegan ya resueltas en `estado_publico` y `se_puede_pedir`.
 */
import type { EstadoMenu, EtiquetaProducto, MenuPublico } from "./tipos";

export const NOMBRE_ETIQUETA: Record<EtiquetaProducto, string> = {
  recomendado: "Recomendado",
  nuevo: "Nuevo",
  picante: "Picante",
  vegetariano: "Vegetariano",
  vegano: "Vegano",
  sin_gluten: "Sin gluten",
};

/** "12:00:00" → "12:00 p. m.", como se escribe la hora en Colombia. */
export function horaCorta(hora: string): string {
  const [h, m] = hora.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hora;
  const sufijo = h < 12 ? "a. m." : "p. m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${sufijo}`;
}

export function franja(menu: Pick<MenuPublico, "hora_inicio" | "hora_fin">): string {
  return `${horaCorta(menu.hora_inicio)} – ${horaCorta(menu.hora_fin)}`;
}

/** La frase corta del estado, para la pastilla junto al nombre del menú. */
export function textoDeEstado(menu: Pick<MenuPublico, "estado_publico" | "hora_inicio" | "hora_fin">): string {
  const textos: Record<EstadoMenu, string> = {
    ABIERTO: `Disponible hasta las ${horaCorta(menu.hora_fin)}`,
    PAUSADO: "En pausa por unos minutos",
    PROXIMO: `Desde las ${horaCorta(menu.hora_inicio)}`,
    CERRADO: "Terminó por hoy",
  };
  return textos[menu.estado_publico];
}

/** Un aviso de pocas porciones solo cuando de verdad son pocas. */
export const UMBRAL_QUEDAN_POCAS = 5;
