import type { EstadoMenu, Menu } from "../../api/menus";

/** 0 = lunes … 6 = domingo, como `date.weekday()` en el servidor. */
export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const DIAS_CORTOS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** "12:00:00" → "12:00 p. m." */
export function horaCorta(hora: string): string {
  const [h, m] = hora.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hora;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}

export function franja(m: Pick<Menu, "hora_inicio" | "hora_fin">): string {
  return `${horaCorta(m.hora_inicio)} – ${horaCorta(m.hora_fin)}`;
}

/** "5" o "Lunes a viernes", "Sábados y domingos", "Lun, Mié, Vie". */
export function diasLegibles(dias: number[]): string {
  const orden = [...dias].sort((a, b) => a - b);
  if (orden.length === 7) return "Todos los días";
  if (orden.join() === "0,1,2,3,4") return "Lunes a viernes";
  if (orden.join() === "0,1,2,3,4,5") return "Lunes a sábado";
  if (orden.join() === "5,6") return "Fines de semana";
  return orden.map((d) => DIAS_CORTOS[d]).join(", ");
}

/**
 * La etiqueta que se ve en el panel. «Programado» y «En curso» no son estados
 * del servidor: son un publicado visto contra la hora de hoy.
 */
export function etiquetaDeEstado(m: Menu): { texto: string; clase: string } {
  if (m.estado === "PUBLICADO") {
    if (m.programado) return { texto: "Programado", clase: "programado" };
    if (m.estado_publico === "ABIERTO") return { texto: "En curso", clase: "en-curso" };
    if (m.estado_publico === "CERRADO") return { texto: "Terminó hoy", clase: "finalizado" };
    return { texto: "Publicado", clase: "publicado" };
  }
  const nombres: Record<EstadoMenu, string> = {
    BORRADOR: "Borrador",
    PUBLICADO: "Publicado",
    PAUSADO: "Pausado",
    FINALIZADO: "Finalizado",
  };
  return { texto: nombres[m.estado], clase: m.estado.toLowerCase() };
}
