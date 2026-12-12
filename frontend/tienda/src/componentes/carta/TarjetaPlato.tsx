"use client";

import { Check, Plus } from "lucide-react";
import Link from "next/link";
import { memo, type MouseEvent } from "react";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { useAgregarAlCarrito } from "@/hooks/useAgregarAlCarrito";
import { useTienda } from "@/estado/tienda";
import { NOMBRE_ETIQUETA } from "@/lib/menus";
import type { Producto } from "@/lib/tipos";
import { altDeProducto, formatoPrecio } from "@/lib/utiles";
import { FotoPlato } from "./FotoPlato";
import { estaAgotado, necesitaElegir, precioDesde } from "./usePlato";

/** Un solo sello por tarjeta: si todo destaca, nada destaca. */
function selloDe(p: Producto): string | null {
  if (p.por_ventas) return "Más pedido";
  if (p.etiquetas?.includes("recomendado")) return NOMBRE_ETIQUETA.recomendado;
  if (p.destacado) return "De la casa";
  if (p.etiquetas?.includes("nuevo")) return NOMBRE_ETIQUETA.nuevo;
  return null;
}

interface Props {
  producto: Producto;
  /** Las primeras de la página piden su foto sin esperar al scroll. */
  prioridad?: boolean;
}

/**
 * La tarjeta de un plato. Foto y nombre abren el detalle; siguen siendo un
 * enlace real a `/productos/<slug>` para abrir en otra pestaña y para los
 * buscadores. El botón agrega de una si no hay nada que decidir, y si lo hay
 * abre el detalle en vez de adivinar la respuesta.
 */
function Tarjeta({ producto, prioridad = false }: Props) {
  const abrir = useTienda((s) => s.abrirVistaRapida);
  const { agregar, agregado } = useAgregarAlCarrito();
  // Un negocio que no recibe pedidos por internet muestra su carta y ya.
  const recibe = useSiteConfig().config.acepta_pedidos_online !== false;
  const agotado = estaAgotado(producto);
  const elegir = necesitaElegir(producto);
  const variosTamanos = producto.presentaciones.length > 1;
  const sello = selloDe(producto);

  function alDetalle(e: MouseEvent) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    abrir(producto);
  }

  function alAgregar() {
    const p = producto.presentaciones.find((x) => Number(x.precio_unitario) > 0);
    if (elegir || !p) return abrir(producto);
    agregar({
      productoId: producto.id,
      productoNombre: producto.nombre_producto,
      slug: producto.slug,
      imagenUrl: p.imagen_url || producto.imagen_url,
      presentacionId: p.id,
      presentacionNombre: "",
      precioUnitario: Number(p.precio_unitario),
      cantidad: 1,
      permiteFraccion: false,
      tipoCantidad: producto.tipo_cantidad,
      minimo: 1,
      paso: 1,
      decimales: 0,
    });
  }

  return (
    <article className={`lz-tarjeta ${agotado ? "is-agotada" : ""}`} id={`producto-${producto.id}`}>
      <Link
        href={`/productos/${producto.slug}`}
        className="lz-tarjeta-foto"
        onClick={alDetalle}
        tabIndex={-1}
        aria-hidden="true"
      >
        <FotoPlato
          src={producto.imagen_url}
          alt={altDeProducto(producto)}
          sizes="(max-width: 640px) 45vw, (max-width: 1080px) 30vw, 300px"
          prioridad={prioridad}
        />
        {agotado ? <span className="lz-sello lz-sello--agotado">Agotado</span> : sello && <span className="lz-sello">{sello}</span>}
      </Link>
      <div className="lz-tarjeta-texto">
        <h3>
          <Link href={`/productos/${producto.slug}`} onClick={alDetalle}>
            {producto.nombre_producto}
          </Link>
        </h3>
        {producto.descripcion && <p className="lz-tarjeta-descripcion">{producto.descripcion}</p>}
        <div className="lz-tarjeta-pie">
          <p className="lz-precio">
            {variosTamanos && <small>Desde </small>}
            {formatoPrecio(precioDesde(producto))}
          </p>
          {recibe && (
            <button
              type="button"
              className={`lz-agregar ${agregado ? "is-agregado" : ""}`}
              onClick={alAgregar}
              disabled={agotado}
              aria-label={
                elegir
                  ? `Elegir opciones de ${producto.nombre_producto}`
                  : `Agregar ${producto.nombre_producto} al carrito`
              }
            >
              {agregado ? <Check size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
              <span>{agregado ? "Agregado" : elegir ? "Elegir" : "Agregar"}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export const TarjetaPlato = memo(Tarjeta);

/** El hueco de una tarjeta mientras llega: mismas medidas, nada salta. */
export function TarjetaPlatoEspera() {
  return (
    <div className="lz-tarjeta lz-tarjeta--espera" aria-hidden="true">
      <span className="lz-tarjeta-foto" />
      <div className="lz-tarjeta-texto">
        <i style={{ width: "72%" }} />
        <i style={{ width: "94%" }} />
        <i style={{ width: "40%" }} />
      </div>
    </div>
  );
}
