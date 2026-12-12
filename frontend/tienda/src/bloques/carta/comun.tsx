import type { ReactNode } from "react";

/** El encabezado de las secciones de la carta: título y, si hace falta, una acción. */
export function Encabezado({
  titulo,
  texto,
  accion,
  principal = false,
}: {
  titulo?: string;
  texto?: string;
  accion?: ReactNode;
  /** Abre la página: su título es el h1. */
  principal?: boolean;
}) {
  if (!titulo && !texto) return null;
  const H = principal ? "h1" : "h2";
  return (
    <div className="lz-encabezado">
      <div>
        {titulo && <H>{titulo}</H>}
        {texto && <p>{texto}</p>}
      </div>
      {accion}
    </div>
  );
}

/** Solo http(s): un `javascript:` pegado en el constructor no se vuelve un enlace. */
export function enlaceSeguro(url?: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Un texto del panel con líneas en blanco, en párrafos. */
export function parrafos(texto?: string): string[] {
  return (texto ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}
