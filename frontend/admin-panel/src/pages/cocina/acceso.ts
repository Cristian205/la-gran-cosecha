import type { Usuario } from "../../types";
import { tienePermiso } from "../../utils";

/** Lo que un cocinero puede tener y seguir siendo «solo cocina». */
const DE_COCINA = (codename: string) => codename.startsWith("preparacion.") || codename === "menus.agotar_item";

/**
 * ¿Esta persona solo trabaja en la cocina?
 *
 * Entonces el panel la lleva directo a `/cocina`, a pantalla completa y sin
 * barra lateral: es una tablet en la pared, no un escritorio. Los dueños y
 * administradores nunca lo son, aunque también puedan ver la cocina.
 */
export function esSoloCocina(usuario: Usuario | null): boolean {
  if (!usuario || usuario.es_administrador || usuario.is_superuser) return false;
  const propios = usuario.permisos ?? [];
  // `tienePermiso` mira también el PLAN: si el negocio no tiene la cocina, no
  // se redirige allí (la ruta lo devolvería a `/` y daría vueltas sin fin).
  return tienePermiso(usuario, "preparacion.view_comanda") && propios.every(DE_COCINA);
}
