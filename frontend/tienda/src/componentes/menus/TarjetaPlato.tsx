import Link from "next/link";
import { srcSetImagen, urlImagen } from "@/lib/imagen";
import { NOMBRE_ETIQUETA, UMBRAL_QUEDAN_POCAS } from "@/lib/menus";
import type { ItemMenu } from "@/lib/tipos";
import { formatoPrecio } from "@/lib/utiles";

interface Props {
  item: ItemMenu;
  /** La primera fila de la página: su foto se pide sin esperar al scroll. */
  prioritaria?: boolean;
}

/**
 * Un plato del menú. La foto manda: ocupa la mitad de la tarjeta y lo demás
 * se lee de un vistazo —nombre, etiquetas, precio— porque en el móvil de una
 * mesa nadie lee párrafos.
 *
 * El precio que se muestra es el del MENÚ. Si es menor que el del catálogo se
 * enseña el de catálogo tachado: es la única forma honesta de decir «hoy está
 * más barato», con dos números que el cliente puede comprobar.
 */
export function TarjetaPlato({ item, prioritaria = false }: Props) {
  const rebajado = Number(item.precio) < Number(item.precio_catalogo);
  const quedanPocas = item.disponible && item.disponibles !== null && item.disponibles <= UMBRAL_QUEDAN_POCAS;

  return (
    <article className={`plato ${item.disponible ? "" : "plato--agotado"}`}>
      <Link href={`/productos/${item.slug}`} className="plato-enlace" aria-label={`${item.nombre}, ${formatoPrecio(item.precio)}`}>
        <div className="plato-foto">
          {item.imagen_url ? (
            <img
              src={urlImagen(item.imagen_url, 640)}
              srcSet={srcSetImagen(item.imagen_url)}
              sizes="(max-width: 640px) 92vw, (max-width: 1024px) 45vw, 360px"
              alt={item.imagen_alt}
              loading={prioritaria ? "eager" : "lazy"}
              fetchPriority={prioritaria ? "high" : undefined}
            />
          ) : (
            <span className="plato-foto-vacia" aria-hidden>
              {item.nombre.slice(0, 1)}
            </span>
          )}
          {!item.disponible && <span className="plato-sello">Agotado</span>}
          {quedanPocas && (
            <span className="plato-sello plato-sello--pocas">
              {item.disponibles === 1 ? "Queda 1" : `Quedan ${item.disponibles}`}
            </span>
          )}
        </div>

        <div className="plato-cuerpo">
          {item.etiquetas.length > 0 && (
            <ul className="plato-etiquetas" aria-label="Etiquetas">
              {item.etiquetas.map((e) => (
                <li key={e} className={`plato-etiqueta plato-etiqueta--${e}`}>
                  {NOMBRE_ETIQUETA[e] ?? e}
                </li>
              ))}
            </ul>
          )}
          <h3 className="plato-nombre">{item.nombre}</h3>
          {item.descripcion && <p className="plato-descripcion">{item.descripcion}</p>}
          {item.alergenos.length > 0 && (
            <p className="plato-alergenos">
              <span>Contiene:</span> {item.alergenos.join(", ")}
            </p>
          )}
          <p className="plato-precio">
            <strong>{formatoPrecio(item.precio)}</strong>
            {rebajado && <s aria-label={`Antes ${formatoPrecio(item.precio_catalogo)}`}>{formatoPrecio(item.precio_catalogo)}</s>}
          </p>
        </div>
      </Link>
    </article>
  );
}
