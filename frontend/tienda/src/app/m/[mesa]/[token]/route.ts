import { NextRequest, NextResponse } from "next/server";
import { pedirALaMesa } from "@/lib/mesaServidor";

/**
 * Lo que abre el QR pegado en la mesa: `/m/mesa-4/Xk9…`.
 *
 * Es un route handler y no una página porque su trabajo es guardar una cookie
 * —la clave del comensal— y eso solo se puede antes de empezar a enviar HTML.
 * Abre (o se une a) la sesión de la mesa y redirige a `/mesa`, que es donde
 * se pide. Así la URL con el token no se queda en la barra de direcciones ni
 * en el historial: si alguien comparte la pantalla, comparte `/mesa`, que sin
 * la cookie no sirve de nada.
 *
 * `mesa-4` va en la URL para que se lea, pero no decide nada: Django resuelve
 * la mesa SOLO por el token (ver `servicio_qr/views.py`).
 */
export async function GET(
  peticion: NextRequest,
  { params }: { params: Promise<{ mesa: string; token: string }> }
) {
  const { mesa, token } = await params;
  const destino = peticion.nextUrl.clone();
  destino.pathname = "/mesa";
  destino.search = "";

  const ruta = `${encodeURIComponent(mesa)}/${encodeURIComponent(token)}/entrar/`;
  try {
    const { estado, datos } = await pedirALaMesa(ruta, {
      metodo: "POST",
      cuerpo: "{}",
      cabecerasEntrantes: peticion.headers,
    });
    if (estado !== 200) {
      destino.searchParams.set("error", String(datos.codigo ?? "QR_INVALIDO"));
    }
  } catch {
    destino.searchParams.set("error", "SIN_CONEXION");
  }
  // 303: lo que sigue es un GET a otra página, no repetir esta petición.
  return NextResponse.redirect(destino, 303);
}
