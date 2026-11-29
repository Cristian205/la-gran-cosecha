import Link from "next/link";
import { SIZES_FONDO, srcSetImagen, urlImagen } from "@/lib/imagen";
import { NOMBRE_ETIQUETA } from "@/lib/menus";
import type { Paginated, Producto } from "@/lib/tipos";
import { formatoPrecio } from "@/lib/utiles";
import { Seccion } from "./Seccion";

interface Props {
  kicker?: string;
  titulo?: string;
  subtitulo?: string;
  centrado?: boolean;
  limite?: number;
  /** `/catalog/products/?destacado=true`, resuelto en el servidor. */
  datos?: Paginated<Producto> | Producto[] | null;
}

/**
 * Los productos que el negocio marcó como destacados.
 *
 * Tienen que verse DISTINTOS al catálogo: si fueran otra rejilla de tarjetas,
 * destacar no destacaría nada. El primero ocupa el doble, y todos llevan la
 * foto a sangre con el texto encima sobre un degradado, como una carta
 * impresa y no como una tienda.
 *
 * Solo entran los que tienen foto: un destacado sin foto es una tarjeta gris
 * en el sitio más visible de la página.
 */
export function PlatosDestacados({
  kicker = "La casa recomienda",
  titulo = "Platos destacados",
  subtitulo,
  centrado = false,
  limite = 6,
  datos,
}: Props) {
  const lista = Array.isArray(datos) ? datos : (datos?.results ?? []);
  const platos = lista.filter((p) => p.destacado !== false && p.imagen_url).slice(0, limite);
  if (platos.length === 0) return null;

  return (
    <Seccion kicker={kicker} titulo={titulo} subtitulo={subtitulo} centrado={centrado} className="bloque-destacados">
      <div className={`destacados destacados--${Math.min(platos.length, 4)}`}>
        {platos.map((p, i) => (
          <Link key={p.id} href={`/productos/${p.slug}`} className={`destacado ${i === 0 ? "destacado--principal" : ""}`}>
            <img
              src={urlImagen(p.imagen_url!, i === 0 ? 1200 : 750)}
              srcSet={srcSetImagen(p.imagen_url)}
              sizes={i === 0 ? SIZES_FONDO : "(max-width: 780px) 85vw, 40vw"}
              alt={p.imagen_alt || p.nombre_producto}
              loading="lazy"
            />
            <span className="destacado-velo" aria-hidden />
            <span className="destacado-texto">
              {(p.etiquetas ?? []).length > 0 && (
                <span className="destacado-etiqueta">{NOMBRE_ETIQUETA[p.etiquetas![0]] ?? p.etiquetas![0]}</span>
              )}
              <span className="destacado-nombre">{p.nombre_producto}</span>
              {i === 0 && p.descripcion && <span className="destacado-descripcion">{p.descripcion}</span>}
              {p.precio_desde && <span className="destacado-precio">{formatoPrecio(p.precio_desde)}</span>}
            </span>
          </Link>
        ))}
      </div>
    </Seccion>
  );
}
