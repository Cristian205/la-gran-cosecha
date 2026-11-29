/**
 * El pedido en la mesa, del lado del NAVEGADOR.
 *
 * Todo pasa por `/api/mesa/...` del propio dominio, que añade la cookie del
 * comensal (ver `mesaServidor.ts`). Aquí no hay ninguna clave ni ningún
 * precio que se mande: el navegador pide «agrega el plato 12 con estas
 * opciones» y el servidor responde con el borrador ya calculado.
 */
import type { GrupoOpciones, MenuPublico } from "./tipos";

export interface MesaInfo {
  codigo: string;
  nombre: string;
  zona: string;
}

export interface AlertaLinea {
  codigo: string;
  mensaje: string;
}

export interface LineaMesa {
  id: number;
  item: number;
  nombre: string;
  cantidad: number;
  opciones: { id: number; grupo: string; nombre: string; precio_extra: string }[];
  nota: string;
  precio_unitario: string;
  subtotal: string;
  alerta: AlertaLinea | null;
}

export interface BorradorMesa {
  version: number;
  estado: string;
  nombre_comensal: string;
  observaciones: string;
  lineas: LineaMesa[];
  unidades: number;
  total: string;
  se_puede_confirmar: boolean;
}

/** El estado del pedido contado a la mesa: el de su comanda más atrasada. */
export type EstadoPedidoMesa =
  | "RECIBIDO"
  | "PENDIENTE"
  | "ACEPTADA"
  | "EN_PREPARACION"
  | "LISTA"
  | "ENTREGADA"
  | "CANCELADA";

export interface PedidoMesa {
  numero: number;
  fecha: string;
  estado: EstadoPedidoMesa;
  total: string;
  lineas: { nombre: string; cantidad: number; opciones: string[]; nota: string }[];
}

export interface DatosMesa {
  mesa: MesaInfo;
  menus: MenuPublico[];
  borrador: BorradorMesa;
  pedidos: PedidoMesa[];
}

/** Un «no» del servidor con su código estable (AGOTADO, MENU_NO_VIGENTE…). */
export class ErrorDeMesa extends Error {
  constructor(
    mensaje: string,
    public codigo: string,
    public estado: number,
    public datos: Record<string, unknown> = {}
  ) {
    super(mensaje);
  }
}

async function llamar<T>(ruta: string, metodo = "GET", cuerpo?: unknown): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api/mesa/${ruta}`, {
      method: metodo,
      headers: cuerpo === undefined ? undefined : { "Content-Type": "application/json" },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      cache: "no-store",
    });
  } catch {
    throw new ErrorDeMesa("Sin conexión. Revisa tu internet e inténtalo de nuevo.", "SIN_CONEXION", 0);
  }
  const datos = (await respuesta.json().catch(() => ({}))) as Record<string, unknown>;
  if (!respuesta.ok) {
    const mensaje =
      typeof datos.detail === "string"
        ? datos.detail
        : respuesta.status === 429
          ? "Vas muy rápido. Espera unos segundos."
          : "Algo salió mal. Inténtalo de nuevo.";
    throw new ErrorDeMesa(mensaje, String(datos.codigo ?? respuesta.status), respuesta.status, datos);
  }
  return datos as T;
}

export const mesaApi = {
  cargar: () => llamar<DatosMesa>(""),
  pedidos: () => llamar<{ pedidos: PedidoMesa[] }>("pedidos/"),
  agregar: (item: number, cantidad: number, opciones: number[], nota: string) =>
    llamar<{ borrador: BorradorMesa }>("lineas/", "POST", { item, cantidad, opciones, nota }),
  cambiar: (linea: number, cambios: { cantidad?: number; nota?: string }) =>
    llamar<{ borrador: BorradorMesa }>(`lineas/${linea}/`, "PATCH", cambios),
  quitar: (linea: number) => llamar<{ borrador: BorradorMesa }>(`lineas/${linea}/`, "DELETE"),
  datos: (cambios: { nombre_comensal?: string; observaciones?: string }) =>
    llamar<{ borrador: BorradorMesa }>("borrador/", "PATCH", cambios),
  confirmar: (version: number) =>
    llamar<{ pedido: PedidoMesa; pedidos: PedidoMesa[] }>("confirmar/", "POST", { version }),
};

export const TEXTO_ESTADO: Record<EstadoPedidoMesa, string> = {
  RECIBIDO: "Recibido",
  PENDIENTE: "Recibido",
  ACEPTADA: "Aceptado",
  EN_PREPARACION: "En preparación",
  LISTA: "¡Listo!",
  ENTREGADA: "Entregado",
  CANCELADA: "Cancelado",
};

/** Los pasos que se pintan en la línea de progreso, en orden. */
export const PASOS_PEDIDO: EstadoPedidoMesa[] = ["PENDIENTE", "ACEPTADA", "EN_PREPARACION", "LISTA", "ENTREGADA"];

export function pedidoTerminado(p: PedidoMesa): boolean {
  return p.estado === "ENTREGADA" || p.estado === "CANCELADA";
}

/** Lo que dice la pantalla cuando no se puede entrar a la mesa. */
export const TEXTO_ERROR_ENTRADA: Record<string, string> = {
  QR_INVALIDO: "Este código no corresponde a ninguna mesa. Pide ayuda al personal.",
  MESA_INACTIVA: "Este código no está activo. Pide ayuda al personal.",
  SIN_CONEXION: "No pudimos conectar con el restaurante. Vuelve a escanear el código en un momento.",
  SIN_MESA: "Escanea el código QR de tu mesa para ver el menú y pedir.",
};

/**
 * El precio que se MUESTRA mientras se elige: el del plato más los
 * adicionales marcados. Es solo una vista previa; el que cuenta lo calcula
 * el servidor al agregar.
 */
export function precioConOpciones(precio: string, grupos: GrupoOpciones[], elegidas: number[]): number {
  const extras = grupos
    .flatMap((g) => g.opciones)
    .filter((o) => elegidas.includes(o.id))
    .reduce((suma, o) => suma + Number(o.precio_extra), 0);
  return Number(precio) + extras;
}
