import { cookies } from "next/headers";
import { baseDeLaApi, cabecerasDelNegocio } from "./api";
import { negocioDeLaPeticion } from "./negocio";
import { conNombresLegibles } from "./nombres";

/**
 * El pedido en la mesa, del lado del SERVIDOR de la tienda.
 *
 * El comensal se reconoce por una clave secreta que Django entrega una sola
 * vez, al escanear. Esa clave vive en una cookie httpOnly de ESTE dominio: el
 * JavaScript de la página no la puede leer, así que un script inyectado no se
 * la puede llevar. Aquí se lee la cookie y se reenvía a Django en la cabecera
 * `X-Mesa-Clave`; el navegador nunca la ve.
 */
export const COOKIE_MESA = "kx_mesa";

/** Lo que dura la cookie. La mesa caduca antes en el servidor si nadie la usa. */
const DOCE_HORAS = 60 * 60 * 12;

export async function claveDeLaMesa(): Promise<string> {
  return (await cookies()).get(COOKIE_MESA)?.value ?? "";
}

export async function guardarClave(clave: string) {
  (await cookies()).set(COOKIE_MESA, clave, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DOCE_HORAS,
  });
}

function ipDelVisitante(cabeceras: Headers): string {
  return cabeceras.get("x-forwarded-for")?.split(",")[0]?.trim() || cabeceras.get("x-real-ip") || "";
}

/**
 * Llama a `/api/publico/mesa/<ruta>` de Django con el negocio, la clave del
 * servidor y la del comensal. Nunca se cachea: es el pedido de una persona.
 *
 * Si la respuesta trae `clave` (la primera vez), se guarda en la cookie y se
 * QUITA del cuerpo antes de devolverlo.
 */
export async function pedirALaMesa(
  ruta: string,
  { metodo = "GET", cuerpo, cabecerasEntrantes }: { metodo?: string; cuerpo?: string; cabecerasEntrantes?: Headers } = {}
): Promise<{ estado: number; datos: Record<string, unknown> }> {
  const { slug, host } = await negocioDeLaPeticion();
  const cabeceras: Record<string, string> = {
    Accept: "application/json",
    ...cabecerasDelNegocio(slug, host),
  };
  const clave = await claveDeLaMesa();
  if (clave) cabeceras["X-Mesa-Clave"] = clave;
  if (cabecerasEntrantes && cabeceras["X-Tenant-Key"]) {
    const ip = ipDelVisitante(cabecerasEntrantes);
    if (ip) cabeceras["X-Visitante-IP"] = ip;
  }
  if (cuerpo !== undefined) cabeceras["Content-Type"] = "application/json";

  const respuesta = await fetch(`${baseDeLaApi()}/publico/mesa/${ruta}`, {
    method: metodo,
    headers: cabeceras,
    body: cuerpo,
    cache: "no-store",
  });

  let datos: Record<string, unknown> = {};
  try {
    datos = (await respuesta.json()) as Record<string, unknown>;
  } catch {
    datos = { detail: "No pudimos conectar con el restaurante." };
  }
  if (typeof datos.clave === "string") {
    await guardarClave(datos.clave);
    delete datos.clave;
  }
  return { estado: respuesta.status, datos: conNombresLegibles(datos) };
}
