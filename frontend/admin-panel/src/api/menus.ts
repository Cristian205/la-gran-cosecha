import { api } from "./client";

/**
 * Los menús del negocio.
 *
 * Misma asimetría que la agenda: los datos del menú y sus platos se editan con
 * PATCH, pero el ESTADO solo cambia con operaciones con nombre (publicar,
 * pausar, reanudar, finalizar), que el servidor valida y deja en el historial.
 */

export type TipoMenu = "DIARIO" | "RECURRENTE";
export type EstadoMenu = "BORRADOR" | "PUBLICADO" | "PAUSADO" | "FINALIZADO";
/** Solo para los que rigen hoy. */
export type EstadoPublicoMenu = "ABIERTO" | "PAUSADO" | "PROXIMO" | "CERRADO";
export type AccionMenu = "publicar" | "pausar" | "reanudar" | "finalizar";

export interface ItemMenu {
  id: number;
  menu: number;
  presentacion: number;
  producto_id: number;
  producto_nombre: string;
  presentacion_nombre: string;
  categoria_nombre: string;
  imagen_url: string | null;
  /** Null = el precio del catálogo. */
  precio: string | null;
  precio_catalogo: string;
  precio_vigente: string;
  /** Null = sin límite. */
  cupo: number | null;
  vendidos: number;
  disponibles: number | null;
  agotado: boolean;
  descripcion: string;
  orden: number;
}

export interface Menu {
  id: number;
  nombre: string;
  descripcion: string;
  imagen_url: string | null;
  tipo: TipoMenu;
  fecha: string | null;
  /** 0 = lunes … 6 = domingo. */
  dias_semana: number[];
  /** "12:00:00" */
  hora_inicio: string;
  hora_fin: string;
  prioridad: number;
  ubicacion: number | null;
  ubicacion_nombre: string | null;
  estado: EstadoMenu;
  estado_publico: EstadoPublicoMenu | null;
  programado: boolean;
  publicado_por_nombre: string | null;
  fecha_publicacion: string | null;
  duplicado_de: number | null;
  duplicado_de_nombre: string | null;
  items: ItemMenu[];
}

export interface EventoMenu {
  id: number;
  tipo: string;
  tipo_nombre: string;
  descripcion: string;
  usuario_nombre: string | null;
  fecha: string;
}

export type MenuPayload = Pick<
  Menu,
  "nombre" | "descripcion" | "tipo" | "fecha" | "dias_semana" | "hora_inicio" | "hora_fin" | "prioridad"
>;

export async function obtenerMenus(params: { desde: string; hasta: string }): Promise<Menu[]> {
  const { data } = await api.get<Menu[]>("/menus/", { params });
  return data;
}

export async function obtenerMenu(id: number): Promise<Menu> {
  const { data } = await api.get<Menu>(`/menus/${id}/`);
  return data;
}

export async function crearMenu(payload: MenuPayload): Promise<Menu> {
  const { data } = await api.post<Menu>("/menus/", payload);
  return data;
}

export async function actualizarMenu(id: number, cambios: Partial<MenuPayload>): Promise<Menu> {
  const { data } = await api.patch<Menu>(`/menus/${id}/`, cambios);
  return data;
}

export async function eliminarMenu(id: number): Promise<void> {
  await api.delete(`/menus/${id}/`);
}

export async function accionMenu(id: number, accion: AccionMenu): Promise<Menu> {
  const { data } = await api.post<Menu>(`/menus/${id}/${accion}/`);
  return data;
}

export async function duplicarMenu(id: number, fecha: string | null, nombre?: string): Promise<Menu> {
  const { data } = await api.post<Menu>(`/menus/${id}/duplicar/`, { fecha, nombre });
  return data;
}

export async function historialMenu(id: number): Promise<EventoMenu[]> {
  const { data } = await api.get<EventoMenu[]>(`/menus/${id}/historial/`);
  return data;
}

export async function agregarPlato(menu: number, presentacion: number): Promise<ItemMenu> {
  const { data } = await api.post<ItemMenu>("/menus/items/", { menu, presentacion });
  return data;
}

export async function actualizarPlato(
  id: number,
  cambios: Partial<Pick<ItemMenu, "precio" | "cupo" | "descripcion" | "orden">>
): Promise<ItemMenu> {
  const { data } = await api.patch<ItemMenu>(`/menus/items/${id}/`, cambios);
  return data;
}

export async function quitarPlato(id: number): Promise<void> {
  await api.delete(`/menus/items/${id}/`);
}

export async function marcarAgotado(id: number, agotado: boolean): Promise<ItemMenu> {
  const { data } = await api.post<ItemMenu>(`/menus/items/${id}/${agotado ? "agotar" : "reponer"}/`);
  return data;
}
