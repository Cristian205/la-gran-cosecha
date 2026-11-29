import { api } from "./client";

/**
 * La cocina: comandas, estaciones y los platos que se pueden agotar.
 * Nada de esto trae dinero: la cocina no lo ve.
 */

export type EstadoComanda = "PENDIENTE" | "ACEPTADA" | "EN_PREPARACION" | "LISTA" | "ENTREGADA" | "CANCELADA";

export interface Comanda {
  id: number;
  numero: number;
  pedido: number;
  etiqueta_origen: string;
  comensal: string;
  estacion: number;
  estacion_nombre: string;
  estado: EstadoComanda;
  estado_display: string;
  version: number;
  recibida_en: string;
  aceptada_en: string | null;
  iniciada_en: string | null;
  lista_en: string | null;
  entregada_en: string | null;
  observaciones: string;
  lineas: { id: number; nombre: string; cantidad: number; opciones: string[]; nota: string }[];
  /** Los estados a los que ESTA persona puede llevarla. Lo decide el servidor. */
  acciones: EstadoComanda[];
}

export interface Estacion {
  id: number;
  nombre: string;
  categorias: number[];
  activo: boolean;
  orden: number;
}

export interface PlatoDeHoy {
  id: number;
  nombre: string;
  menu: string;
  agotado: boolean;
  cupo: number | null;
  disponibles: number | null;
}

export async function obtenerComandas(estacion?: number): Promise<Comanda[]> {
  const { data } = await api.get<Comanda[]>("/preparacion/comandas/", {
    params: estacion ? { estacion } : undefined,
  });
  return data;
}

export async function moverComanda(c: Comanda, destino: EstadoComanda): Promise<Comanda> {
  const { data } = await api.post<Comanda>(`/preparacion/comandas/${c.id}/transicion/`, {
    destino,
    version: c.version,
  });
  return data;
}

export async function obtenerEstaciones(): Promise<Estacion[]> {
  const { data } = await api.get<Estacion[]>("/preparacion/estaciones/");
  return data;
}

export async function guardarEstacion(datos: Partial<Estacion>): Promise<Estacion> {
  const { data } = datos.id
    ? await api.patch<Estacion>(`/preparacion/estaciones/${datos.id}/`, datos)
    : await api.post<Estacion>("/preparacion/estaciones/", datos);
  return data;
}

export async function obtenerPlatosDeHoy(): Promise<PlatoDeHoy[]> {
  const { data } = await api.get<PlatoDeHoy[]>("/menus/items/de-hoy/");
  return data;
}

export async function cambiarAgotado(id: number, agotado: boolean): Promise<void> {
  await api.post(`/menus/items/${id}/${agotado ? "agotar" : "reponer"}/`);
}
