/**
 * La compra directa: opciones de entrega, creación del pedido y estado del
 * pago. Todo pasa por el puente `/api/...` como el resto de la tienda.
 *
 * Aquí no se decide ningún precio ni se da por bueno ningún pago. El servidor
 * recalcula el total con el catálogo de hoy y es el único que habla con la
 * pasarela: lo que el navegador trae de vuelta de la pasarela (`?id=…`) solo
 * sirve para pedirle que pregunte.
 */
import type { ItemCarrito } from "./tipos";
import { claveDeLinea } from "@/estado/carrito";
import { conNombresLegibles } from "@/lib/nombres";

export interface ZonaEntrega {
  codigo: string;
  nombre: string;
  tarifa: number;
  minutos: number;
}

export interface OpcionesCompra {
  domicilio: {
    disponible: boolean;
    /** Solo se reparte en las zonas de la lista: hay que elegir una. */
    exige_zona: boolean;
    tarifa_base: number;
    minutos: number;
    zonas: ZonaEntrega[];
  };
  recoger: { disponible: boolean };
  pago: {
    /** La pasarela conectada, o null si el negocio aún no la conectó. */
    en_linea: null | { pasarela: "wompi"; nombre: string; pruebas: boolean; medios: string[] };
    al_recibir: boolean;
  };
}

export type ModoEntrega = "domicilio" | "recoger";
export type MetodoPago = "en_linea" | "al_recibir";

export type EstadoPago = "PENDIENTE" | "APROBADO" | "RECHAZADO" | "ANULADO" | "ERROR" | "AL_RECIBIR";

export interface ResumenCompra {
  referencia: string;
  pedido_id: number;
  fecha: string;
  nombre: string;
  entrega: ModoEntrega;
  direccion: string;
  minutos: number;
  lineas: { nombre: string; cantidad: number; opciones: string[]; nota: string; subtotal: number }[];
  subtotal: number;
  domicilio: number;
  total: number;
  pago: {
    estado: EstadoPago;
    /** «PSE», «Nequi», «Tarjeta»… lo dice la pasarela al terminar. */
    medio: string;
    mensaje: string;
    transaccion: string;
    pruebas: boolean;
    puede_reintentar: boolean;
  };
}

export interface DatosCompra {
  contacto: { nombre: string; telefono: string; correo: string };
  entrega: { modo: ModoEntrega; zona: string; direccion: string; barrio: string; indicaciones: string };
  pago: MetodoPago;
  autoriza_datos: boolean;
}

export interface RespuestaCompra {
  referencia: string;
  /** A dónde ir a pagar. Sin ella, el pedido queda listo (pago al recibir). */
  url_pago: string | null;
}

/** Un fallo de la API con lo que dijo el servidor, para poder explicarlo. */
export class ErrorDeCompra extends Error {
  constructor(
    mensaje: string,
    readonly codigo: string,
    readonly campos: Record<string, string> = {},
    readonly precios: Record<string, number> = {}
  ) {
    super(mensaje);
  }
}

async function llamar<T>(ruta: string, cuerpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/compra/${ruta}`.replace(/\/$/, ""), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(cuerpo ?? {}),
    });
  } catch {
    throw new ErrorDeCompra("No hay conexión. Revisa tu internet e inténtalo de nuevo.", "SIN_CONEXION");
  }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new ErrorDeCompra(
      datos.detail || "No pudimos completar la operación. Inténtalo de nuevo en un momento.",
      datos.codigo || `HTTP_${r.status}`,
      datos.campos ?? {},
      datos.precios ?? {}
    );
  }
  return conNombresLegibles(datos as T);
}

// POST también para leer: las GET del puente se guardan 60 s en la CDN, y ni
// las tarifas de hoy ni el estado de un pago pueden llegar con un minuto de
// retraso.
export const compraApi = {
  opciones: () => llamar<OpcionesCompra>("opciones"),
  crear: (datos: DatosCompra, items: ItemCarrito[], totalVisto: number) =>
    llamar<RespuestaCompra>("", {
      ...datos,
      items: items.map((i) => ({
        clave: claveDeLinea(i),
        presentacion_id: i.presentacionId,
        cantidad: i.cantidad,
        opciones: (i.opciones ?? []).map((o) => o.id),
        nota: i.nota ?? "",
      })),
      total_visto: totalVisto,
    }),
  estado: (referencia: string, transaccion = "") =>
    llamar<ResumenCompra>("estado", { referencia, transaccion }),
  reintentar: (referencia: string) => llamar<RespuestaCompra>("reintentar", { referencia }),
};

/** Lo que cuesta llevarlo, o null mientras falte elegir el barrio. */
export function costoDomicilio(o: OpcionesCompra | null, modo: ModoEntrega, zona: string): number | null {
  if (modo === "recoger") return 0;
  if (!o) return null;
  const elegida = o.domicilio.zonas.find((z) => z.codigo === zona);
  if (elegida) return elegida.tarifa;
  if (o.domicilio.exige_zona || o.domicilio.zonas.length > 0) return null;
  return o.domicilio.tarifa_base;
}

export function minutosDeEntrega(o: OpcionesCompra | null, zona: string): number {
  if (!o) return 0;
  return o.domicilio.zonas.find((z) => z.codigo === zona)?.minutos || o.domicilio.minutos;
}
