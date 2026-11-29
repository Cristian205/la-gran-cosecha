import { NextRequest, NextResponse } from "next/server";
import { pedirALaMesa } from "@/lib/mesaServidor";

/**
 * El puente de la mesa: `/api/mesa/...` → `/api/publico/mesa/...` de Django.
 *
 * Va aparte del puente general (`api/[...ruta]`) por dos razones: aquí viaja
 * la cookie del comensal, que el general no debe tocar, y aquí hacen falta
 * PATCH y DELETE (cambiar la cantidad, quitar un plato), que el general no
 * deja pasar. Nada de esto se cachea.
 *
 * La entrada por QR NO pasa por aquí: la hace `app/m/[mesa]/[token]`, que
 * guarda la cookie y redirige. Desde el navegador no se puede «entrar» a una
 * mesa sin su token.
 */
const PERMITIDAS: Record<string, RegExp[]> = {
  GET: [/^$/, /^pedidos\/$/],
  POST: [/^lineas\/$/, /^confirmar\/$/],
  PATCH: [/^lineas\/\d+\/$/, /^borrador\/$/],
  DELETE: [/^lineas\/\d+\/$/],
};

async function reenviar(peticion: NextRequest, partes: string[] | undefined) {
  const ruta = partes && partes.length ? partes.join("/") + "/" : "";
  const metodo = peticion.method;
  if (!(PERMITIDAS[metodo] ?? []).some((p) => p.test(ruta))) {
    return NextResponse.json({ detail: "No disponible." }, { status: 404 });
  }
  const cuerpo = metodo === "POST" || metodo === "PATCH" ? await peticion.text() : undefined;
  const { estado, datos } = await pedirALaMesa(ruta, {
    metodo,
    cuerpo: cuerpo || (cuerpo === "" ? "{}" : undefined),
    cabecerasEntrantes: peticion.headers,
  });
  return NextResponse.json(datos, { status: estado, headers: { "Cache-Control": "no-store" } });
}

type Contexto = { params: Promise<{ ruta?: string[] }> };

export async function GET(peticion: NextRequest, { params }: Contexto) {
  return reenviar(peticion, (await params).ruta);
}
export async function POST(peticion: NextRequest, { params }: Contexto) {
  return reenviar(peticion, (await params).ruta);
}
export async function PATCH(peticion: NextRequest, { params }: Contexto) {
  return reenviar(peticion, (await params).ruta);
}
export async function DELETE(peticion: NextRequest, { params }: Contexto) {
  return reenviar(peticion, (await params).ruta);
}
