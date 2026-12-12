import { NextRequest, NextResponse } from "next/server";
import { negocioDeLaPeticion } from "@/lib/negocio";

/**
 * El puente entre el navegador y Django.
 *
 * El navegador llama a `/api/...` del propio dominio de la tienda y esta ruta
 * lo reenvía al backend añadiendo la cabecera del negocio y la clave del
 * servidor. Existe por una razón concreta: la clave NO puede salir al
 * navegador —cualquiera podría entonces pedir el catálogo de cualquier
 * negocio— y sin ella Django no sabría de qué tienda se trata, porque la
 * llamada sale del servidor de Next y no del dominio del visitante.
 *
 * De paso evita el CORS: para el navegador todo es el mismo origen.
 */
const API = process.env.API_URL ?? "http://localhost:8000/api";
const CLAVE = process.env.TENANCY_CLAVE_SERVIDOR ?? "";

// Lo que el visitante puede alcanzar. Es una lista blanca a propósito: sin
// ella, este puente expondría toda la API de administración a través del
// dominio público de la tienda.
const PERMITIDAS = [
  /^\/catalog\/(products|categories|units)\/$/,
  /^\/content\/(site-config|legal|banners|anuncios|testimonials|trust-badges|beneficios|ofertas)\/$/,
  /^\/orders\/productos-mas-vendidos\/$/,
];
const ESCRITURAS = [
  /^\/orders\/$/,
  /^\/contact\/messages\/$/,
  /^\/orders-cliente\/(consultar|historial)\/$/,
  // La compra directa. Incluso sus lecturas van por POST: ver `lib/compra.ts`.
  /^\/compra\/((opciones|estado|reintentar)\/)?$/,
];

/**
 * La IP de quien visita la tienda. Django ve siempre la de este servidor, así
 * que sin reenviarla no podría limitar las consultas de cédulas por persona
 * (las frenaría para todos a la vez). Django solo la cree si llega con la
 * clave del servidor: desde fuera no se puede inventar.
 */
function ipDelVisitante(peticion: NextRequest): string {
  const reenviada = peticion.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return reenviada || peticion.headers.get("x-real-ip") || "";
}

function permitida(ruta: string, metodo: string): boolean {
  const lista = metodo === "POST" ? ESCRITURAS : PERMITIDAS;
  return lista.some((patron) => patron.test(ruta));
}

async function reenviar(peticion: NextRequest, partes: string[]) {
  const ruta = "/" + partes.join("/") + "/";

  if (!permitida(ruta, peticion.method)) {
    return NextResponse.json({ detail: "No disponible." }, { status: 404 });
  }

  const { slug, host } = await negocioDeLaPeticion();
  const destino = new URL(API.replace(/\/$/, "") + ruta);
  // `_` pide el dato del momento (ver `productosAlMomento`): al ser distinto en
  // cada petición la CDN no lo encuentra guardado. Es cosa de este puente.
  const alMomento = peticion.nextUrl.searchParams.has("_");
  peticion.nextUrl.searchParams.forEach((v, k) => {
    if (k !== "_") destino.searchParams.set(k, v);
  });

  const cabeceras: Record<string, string> = { Accept: "application/json" };
  if (CLAVE) {
    cabeceras["X-Tenant-Key"] = CLAVE;
    if (slug) cabeceras["X-Tenant"] = slug;
    else cabeceras["X-Tenant-Host"] = host;
    const ip = ipDelVisitante(peticion);
    if (ip) cabeceras["X-Visitante-IP"] = ip;
  }
  if (peticion.method === "POST") cabeceras["Content-Type"] = "application/json";

  const respuesta = await fetch(destino, {
    method: peticion.method,
    headers: cabeceras,
    body: peticion.method === "POST" ? await peticion.text() : undefined,
    cache: "no-store",
  });

  const cuerpo = await respuesta.text();
  const salida: Record<string, string> = {
    "Content-Type": respuesta.headers.get("content-type") ?? "application/json",
  };
  // Las lecturas de la lista blanca son públicas e iguales para todos los
  // visitantes del mismo negocio (el negocio sale del dominio, que forma parte
  // de la clave de caché junto con la query). La CDN las guarda 60 s —lo mismo
  // que `REVALIDAR_SEGUNDOS` para las páginas—: las tandas del catálogo ya no
  // tienen que viajar hasta Django en cada scroll. Los errores no se guardan.
  if (peticion.method === "GET" && respuesta.ok) {
    salida["Cache-Control"] = alMomento ? "no-store" : "public, s-maxage=60, stale-while-revalidate=60";
  }
  return new NextResponse(cuerpo, { status: respuesta.status, headers: salida });
}

export async function GET(
  peticion: NextRequest,
  { params }: { params: Promise<{ ruta: string[] }> }
) {
  return reenviar(peticion, (await params).ruta);
}

export async function POST(
  peticion: NextRequest,
  { params }: { params: Promise<{ ruta: string[] }> }
) {
  return reenviar(peticion, (await params).ruta);
}
