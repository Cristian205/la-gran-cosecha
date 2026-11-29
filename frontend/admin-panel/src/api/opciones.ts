import type { GrupoOpciones, OpcionDeGrupo } from "../types";
import { api } from "./client";

/** Lo que se manda al guardar un grupo. Las opciones sin `id` se crean; las
 *  que dejan de venir se desactivan en el servidor (no se borran). */
export interface GrupoOpcionesPayload {
  nombre: string;
  minimo: number;
  maximo: number;
  activo?: boolean;
  opciones: Pick<OpcionDeGrupo, "id" | "nombre" | "precio_extra">[];
}

const URL = "/catalog/option-groups/";

export async function obtenerGruposOpciones(): Promise<GrupoOpciones[]> {
  const { data } = await api.get<GrupoOpciones[]>(URL);
  return data;
}

export async function crearGrupoOpciones(payload: GrupoOpcionesPayload): Promise<GrupoOpciones> {
  const { data } = await api.post<GrupoOpciones>(URL, payload);
  return data;
}

export async function actualizarGrupoOpciones(
  id: number,
  payload: Partial<GrupoOpcionesPayload>
): Promise<GrupoOpciones> {
  const { data } = await api.patch<GrupoOpciones>(`${URL}${id}/`, payload);
  return data;
}

export async function eliminarGrupoOpciones(id: number): Promise<void> {
  await api.delete(`${URL}${id}/`);
}
