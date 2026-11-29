import { api } from "../api/client";

/**
 * El WebSocket del panel: UNA conexión por pestaña, compartida por todas las
 * pantallas que escuchan algo.
 *
 * Lo que llega son AVISOS («la comanda 41 cambió»), no datos. Cada pantalla
 * vuelve a pedir lo suyo por la API normal. Así un aviso perdido —el socket
 * se cayó tres segundos— no deja datos viejos: al reconectar se avisa
 * «reconectado» y cada pantalla recarga entera. Es la recuperación más simple
 * que no puede fallar: no hay cursor que llevar ni eventos que reordenar.
 *
 * Para abrir el socket se pide un ticket de 60 s con el JWT (el navegador no
 * deja poner cabeceras en un WebSocket, y el JWT no debe ir en la URL).
 */

export type Canal = "cocina" | "mesas" | "menus";

export interface Aviso {
  canal: Canal;
  /** «comanda.creada», «mesa.estado»… o «reconectado», que genera este cliente. */
  evento: string;
  datos: Record<string, unknown>;
}

type Oyente = (aviso: Aviso) => void;
type OyenteEstado = (conectado: boolean) => void;

const ESPERAS_MS = [1000, 2000, 5000, 10000, 30000];
const LATIDO_MS = 25000;

/** `https://api.x.com/api` → `wss://api.x.com/ws/panel/`; `/api` → el host actual. */
function urlDelSocket(ticket: string): string {
  const explicita = import.meta.env.VITE_WS_URL;
  const base = new URL(explicita || (import.meta.env.VITE_API_URL ?? "/api"), window.location.href);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  if (!explicita) base.pathname = base.pathname.replace(/\/api\/?$/, "") + "/ws/panel/";
  base.search = `ticket=${encodeURIComponent(ticket)}`;
  return base.toString();
}

class ClienteTiempoReal {
  private socket: WebSocket | null = null;
  private oyentes = new Map<Canal, Set<Oyente>>();
  private oyentesEstado = new Set<OyenteEstado>();
  private intentos = 0;
  private reintento: number | null = null;
  private latido: number | null = null;
  private conectadoAntes = false;
  conectado = false;

  suscribir(canal: Canal, oyente: Oyente): () => void {
    const lista = this.oyentes.get(canal) ?? new Set();
    const nuevo = lista.size === 0;
    lista.add(oyente);
    this.oyentes.set(canal, lista);
    if (nuevo && this.socket?.readyState === WebSocket.OPEN) this.enviar({ suscribir: canal });
    this.asegurarConexion();
    return () => {
      lista.delete(oyente);
      if (lista.size === 0) {
        this.oyentes.delete(canal);
        if (this.socket?.readyState === WebSocket.OPEN) this.enviar({ desuscribir: canal });
      }
      if (this.oyentes.size === 0) this.cerrar();
    };
  }

  alCambiarEstado(oyente: OyenteEstado): () => void {
    this.oyentesEstado.add(oyente);
    oyente(this.conectado);
    return () => this.oyentesEstado.delete(oyente);
  }

  private enviar(mensaje: unknown) {
    this.socket?.send(JSON.stringify(mensaje));
  }

  private marcar(conectado: boolean) {
    if (this.conectado === conectado) return;
    this.conectado = conectado;
    this.oyentesEstado.forEach((o) => o(conectado));
  }

  private asegurarConexion() {
    if (this.socket || this.reintento !== null || this.oyentes.size === 0) return;
    void this.conectar();
  }

  private async conectar() {
    let ticket: string;
    try {
      ({ ticket } = (await api.post<{ ticket: string }>("/tiempo-real/ticket/")).data);
    } catch {
      this.programarReintento();
      return;
    }
    if (this.oyentes.size === 0) return;

    const socket = new WebSocket(urlDelSocket(ticket));
    this.socket = socket;

    socket.onopen = () => {
      this.intentos = 0;
      this.marcar(true);
      this.oyentes.forEach((_, canal) => this.enviar({ suscribir: canal }));
      this.latido = window.setInterval(() => this.enviar({ ping: Date.now() }), LATIDO_MS);
      if (this.conectadoAntes) {
        // Lo que pasó mientras estábamos fuera no llegó: que cada pantalla recargue.
        this.oyentes.forEach((lista, canal) =>
          lista.forEach((o) => o({ canal, evento: "reconectado", datos: {} }))
        );
      }
      this.conectadoAntes = true;
    };

    socket.onmessage = (mensaje) => {
      let datos: Partial<Aviso> & { error?: string };
      try {
        datos = JSON.parse(String(mensaje.data));
      } catch {
        return;
      }
      if (!datos.canal || !datos.evento) return;
      this.oyentes.get(datos.canal)?.forEach((o) => o(datos as Aviso));
    };

    socket.onclose = () => {
      if (this.latido !== null) window.clearInterval(this.latido);
      this.latido = null;
      if (this.socket === socket) this.socket = null;
      this.marcar(false);
      if (this.oyentes.size > 0) this.programarReintento();
    };
  }

  private programarReintento() {
    if (this.reintento !== null) return;
    const espera = ESPERAS_MS[Math.min(this.intentos, ESPERAS_MS.length - 1)];
    this.intentos += 1;
    this.reintento = window.setTimeout(() => {
      this.reintento = null;
      this.asegurarConexion();
    }, espera);
  }

  private cerrar() {
    if (this.reintento !== null) window.clearTimeout(this.reintento);
    this.reintento = null;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.conectadoAntes = false;
  }
}

export const tiempoReal = new ClienteTiempoReal();
