import { useEffect, useState } from "react";

/**
 * El panel como app instalable (teléfono y PC), igual que la tienda.
 *
 * Lo que instala el navegador sale del manifiesto `/manifest.webmanifest`, que
 * NO es un archivo fijo: lo arma el backend para el negocio de este dominio
 * (nombre «Panel <negocio>», su color y su logo con la franja «PANEL») y lo
 * sirve en el dominio del panel la función `api/manifiesto.js` de Vercel. Ver
 * `backend/apps/content/app_panel.py`.
 *
 * Hay dos caminos de instalación, porque los navegadores no se ponen de
 * acuerdo:
 *
 * - Chrome, Edge, Samsung Internet (Android y PC): avisan con el evento
 *   `beforeinstallprompt`. Se guarda y «Instalar» abre el diálogo nativo.
 * - Safari en iPhone/iPad: sin evento; la única vía es «Compartir → Agregar a
 *   inicio», y el aviso explica esos dos pasos.
 *
 * El evento puede llegar en cualquier momento —también en el login, antes de
 * que exista el menú que ofrece instalar—, así que se escucha desde el
 * arranque (`iniciarInstalacion`, en `main.tsx`) y se comparte con quien lo
 * pida mediante `useInstalacion`.
 */

interface EventoInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type ModoInstalacion = "nativo" | "ios" | null;

interface Estado {
  modo: ModoInstalacion;
  instalada: boolean;
}

let evento: EventoInstalacion | null = null;
let estado: Estado = { modo: null, instalada: false };
const suscriptores = new Set<(e: Estado) => void>();

function publicar(cambios: Partial<Estado>) {
  estado = { ...estado, ...cambios };
  suscriptores.forEach((fn) => fn(estado));
}

export function yaInstalada(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // Safari en iOS no entiende `display-mode`: usa esta propiedad propia.
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function esSafariIOS(): boolean {
  const ua = navigator.userAgent;
  // Los iPad recientes se presentan como Mac; los delata la pantalla táctil.
  const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  // Solo Safari: Chrome o Firefox en iPhone no ofrecen «Agregar a inicio» igual.
  return ios && /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
}

/**
 * La URL del ícono del negocio para iOS. Safari no lee los íconos del
 * manifiesto: usa `<link rel="apple-touch-icon">`, que en el HTML es el de
 * Crafteech. Se cambia en cuanto carga la página, mucho antes de que alguien
 * llegue a «Agregar a inicio».
 */
function iconoDeIOS() {
  const api = (import.meta.env.VITE_API_URL ?? "/api").replace(/\/+$/, "");
  const enlace = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (enlace) {
    enlace.href = `${api}/content/app-panel/icono/180/?panel=${encodeURIComponent(location.hostname)}`;
  }
}

/** Una sola vez, al arrancar la app (antes del primer render). */
export function iniciarInstalacion() {
  iconoDeIOS();

  // El service worker es requisito para que el navegador ofrezca instalar.
  // Solo en producción: en desarrollo interferiría con la recarga de Vite.
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    });
  }

  if (yaInstalada()) {
    publicar({ instalada: true });
    return;
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // Sin esto, Chrome pone su propia barra encima.
    evento = e as EventoInstalacion;
    publicar({ modo: "nativo" });
  });
  window.addEventListener("appinstalled", () => {
    evento = null;
    publicar({ modo: null, instalada: true });
  });

  if (esSafariIOS()) publicar({ modo: "ios" });
}

/** Abre el diálogo nativo. `true` si la persona aceptó instalar. */
export async function instalar(): Promise<boolean> {
  if (!evento) return false;
  await evento.prompt();
  const { outcome } = await evento.userChoice;
  // El evento solo sirve una vez: el navegador mandará otro si vuelve a poder.
  evento = null;
  publicar({ modo: null });
  return outcome === "accepted";
}

export function useInstalacion(): Estado {
  const [actual, setActual] = useState(estado);
  useEffect(() => {
    suscriptores.add(setActual);
    setActual(estado);
    return () => {
      suscriptores.delete(setActual);
    };
  }, []);
  return actual;
}
