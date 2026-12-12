"use client";

import { useEffect, useRef, useState } from "react";
import { srcSetImagen, urlImagen } from "@/lib/imagen";

interface Props {
  src?: string | null;
  alt: string;
  /** `plato`: redonda, servida sobre loza de borde azul. `marco`: rectangular. */
  forma?: "plato" | "marco";
  sizes: string;
  /** Solo para lo que se ve al abrir la página. */
  prioridad?: boolean;
  className?: string;
}

/**
 * Toda foto de la carta pasa por aquí.
 *
 * Sin foto —o si la foto falla— se ve la loza vacía: un plato de peltre
 * blanco con su filete azul. No es un aviso de error ni un gris: la carta
 * tiene que poder publicarse con la mitad de las fotos y seguir viéndose
 * terminada. La proporción la fija el CSS de cada sitio, así que cargar la
 * foto después no mueve nada.
 */
export function FotoPlato({ src, alt, forma = "marco", sizes, prioridad = false, className = "" }: Props) {
  const [estado, setEstado] = useState<"cargando" | "lista" | "fallo">("cargando");
  const img = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setEstado("cargando");
    // Pudo terminar de bajar antes de hidratar: ahí `onLoad` ya no llega.
    const el = img.current;
    if (el?.complete) setEstado(el.naturalWidth > 0 ? "lista" : "fallo");
  }, [src]);

  const conFoto = Boolean(src) && estado !== "fallo";

  return (
    <span className={`lz-foto lz-foto--${forma} ${conFoto ? `is-${estado}` : "is-vacia"} ${className}`.trim()}>
      {conFoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={img}
          src={urlImagen(src!, 828)}
          srcSet={srcSetImagen(src)}
          sizes={sizes}
          alt={alt}
          loading={prioridad ? "eager" : "lazy"}
          fetchPriority={prioridad ? "high" : "auto"}
          decoding="async"
          onLoad={() => setEstado("lista")}
          onError={() => setEstado("fallo")}
        />
      ) : (
        <Loza />
      )}
    </span>
  );
}

/** El plato de peltre: borde azul, ala blanca y el brillo del esmalte. */
function Loza() {
  return (
    <svg className="lz-loza" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <circle cx="100" cy="100" r="97" className="lz-loza-ala" />
      <circle cx="100" cy="100" r="64" className="lz-loza-fondo" />
      <circle cx="100" cy="100" r="97" className="lz-loza-filete" />
      <path d="M46 76A60 60 0 0 1 78 44" className="lz-loza-brillo" />
    </svg>
  );
}
