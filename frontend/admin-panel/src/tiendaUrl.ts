/**
 * La dirección pública de la tienda del negocio en el que se está trabajando.
 *
 * El panel atiende a todos los negocios, así que no puede tener UNA dirección
 * de tienda fija: la saca del negocio activo (`url_tienda`, que el backend
 * calcula de su dominio principal verificado). `AuthContext` la fija al
 * cargar la sesión y al cambiar de negocio.
 *
 * `VITE_TIENDA_URL` queda solo de respaldo: en desarrollo (localhost no es
 * un dominio registrado) o para un negocio que aún no tiene dominio.
 */
let delNegocio: string | null = null;

export function fijarUrlTienda(url: string | null | undefined) {
  delNegocio = url ? url.replace(/\/+$/, "") : null;
}

export function urlTienda(): string | null {
  if (delNegocio) return delNegocio;
  const respaldo = import.meta.env.VITE_TIENDA_URL;
  return respaldo ? String(respaldo).replace(/\/+$/, "") : null;
}
