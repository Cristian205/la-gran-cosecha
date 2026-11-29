import { api } from "./client";

/**
 * Las mesas y sus QR. Una mesa es la misma tabla que usan las reservas
 * (`reservations.Recurso`); este módulo le añade el QR y el estado de ahora.
 */

export type EstadoMesa = "LIBRE" | "ABIERTA" | "CON_PEDIDOS";

export interface Mesa {
  id: number;
  codigo: string;
  nombre: string;
  zona: string;
  capacidad: number;
  ubicacion: number | null;
  ubicacion_nombre: string | null;
  activo: boolean;
  orden: number;
  qr: {
    id: number;
    activo: boolean;
    ruta: string;
    /** Null si el negocio no tiene dominio: el QR no tendría a dónde llevar. */
    url: string | null;
    rotado_en: string | null;
  } | null;
  estado: {
    estado: EstadoMesa;
    sesion: number | null;
    pedidos: number;
    total: string;
    desde: string | null;
  };
}

export interface HistorialMesa {
  eventos: { id: number; tipo: string; tipo_display: string; usuario: string | null; fecha: string }[];
  sesiones: {
    id: number;
    estado: "ABIERTA" | "CERRADA";
    abierta_en: string;
    cerrada_en: string | null;
    pedidos: number;
    total: string;
  }[];
}

export type MesaPayload = Partial<Pick<Mesa, "codigo" | "nombre" | "zona" | "capacidad" | "ubicacion" | "activo" | "orden">>;

const RAIZ = "/servicio/mesas/";

export async function obtenerMesas(): Promise<Mesa[]> {
  const { data } = await api.get<Mesa[]>(RAIZ);
  return data;
}

export async function crearMesa(datos: MesaPayload): Promise<Mesa> {
  const { data } = await api.post<Mesa>(RAIZ, datos);
  return data;
}

export async function actualizarMesa(id: number, datos: MesaPayload): Promise<Mesa> {
  const { data } = await api.patch<Mesa>(`${RAIZ}${id}/`, datos);
  return data;
}

export async function rotarQr(id: number): Promise<Mesa> {
  const { data } = await api.post<Mesa>(`${RAIZ}${id}/rotar/`);
  return data;
}

export async function activarQr(id: number, activo: boolean): Promise<Mesa> {
  const { data } = await api.post<Mesa>(`${RAIZ}${id}/qr-activo/`, { activo });
  return data;
}

export async function cerrarMesa(id: number): Promise<Mesa> {
  const { data } = await api.post<Mesa>(`${RAIZ}${id}/cerrar/`);
  return data;
}

export async function historialMesa(id: number): Promise<HistorialMesa> {
  const { data } = await api.get<HistorialMesa>(`${RAIZ}${id}/historial/`);
  return data;
}

/**
 * La imagen del QR. Va con la sesión del panel (el token de la mesa es un
 * secreto), así que no sirve un `<img src>` directo: se baja como blob.
 */
export async function imagenQr(id: number, formato: "svg" | "png" = "svg", tamano = 1000): Promise<Blob> {
  const { data } = await api.get(`${RAIZ}${id}/qr/`, {
    params: { formato, tamano },
    responseType: "blob",
  });
  return data as Blob;
}
