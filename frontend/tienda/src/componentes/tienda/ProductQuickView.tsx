"use client";

import { ArrowUpRight, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { AvisoPrecios } from "@/componentes/AvisoPrecios";
import { useTienda } from "@/estado/tienda";
import { useSeleccionProducto } from "@/hooks/useSeleccionProducto";
import type { Producto } from "@/lib/tipos";
import { normalizarTexto } from "@/lib/utiles";
import { CompraProducto } from "./CompraProducto";
import { ImagenProducto } from "./ImagenProducto";
import { PrecioProducto } from "./PrecioProducto";

/**
 * La vista rápida: el producto en grande sin salir del catálogo.
 *
 * Ir a la ficha completa obligaba a perder el sitio en una rejilla de 190
 * productos —con sus filtros y lo ya cargado— para ver algo que cabe en un
 * panel. Aquí se decide y se agrega, y al cerrar el cliente sigue exactamente
 * donde estaba. La ficha /productos/<slug> sigue existiendo (es la página que
 * se comparte y la que posiciona), y se enlaza desde aquí.
 *
 * Un `<dialog>` nativo con `showModal()`: trae gratis el foco atrapado, Esc
 * para cerrar, el fondo inerte para el lector de pantalla y la capa superior
 * — cosas que a mano siempre acaban con algún hueco.
 *
 * # Todo a la vista, sin desplazar
 *
 * En el teléfono la foto va al lado de los datos y no encima, y sus medidas
 * salen del alto disponible (`dvh`): desde 360 × 640 caben a la vez la
 * información, la presentación, la cantidad y «Agregar». Ver `.qv` en
 * `global.css`.
 */
export function ProductQuickView() {
  const producto = useTienda((s) => s.vistaRapida);
  const cerrar = useTienda((s) => s.cerrarVistaRapida);
  const dialogo = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (producto && !d.open) {
      d.showModal();
      document.body.classList.add("sin-scroll");
    }
    if (!producto && d.open) d.close();
  }, [producto]);

  // Navegar (p. ej. "Ver ficha completa") cierra la vista.
  useEffect(() => {
    cerrar();
  }, [pathname, cerrar]);

  return (
    <dialog
      ref={dialogo}
      className="qv"
      aria-labelledby="qv-titulo"
      onClose={() => {
        document.body.classList.remove("sin-scroll");
        cerrar();
      }}
      // Clic en el fondo (fuera del panel) cierra: el evento llega con el
      // propio <dialog> como destino solo cuando se pulsa su ::backdrop.
      onClick={(e) => {
        if (e.target === e.currentTarget) cerrar();
      }}
    >
      {producto && <PanelProducto key={producto.id} producto={producto} onCerrar={cerrar} />}
    </dialog>
  );
}

function PanelProducto({ producto, onCerrar }: { producto: Producto; onCerrar: () => void }) {
  // Una sola selección para todo el panel: la foto, el precio y la variedad
  // de la cabecera responden a lo que se elige debajo.
  const seleccion = useSeleccionProducto(producto);
  const { grupo, presentacion, precioUnitario, imagenUrl, sinPresentaciones } = seleccion;
  // Igual que en la tarjeta: si repite el nombre del producto, no dice nada.
  const variedad = grupo?.nombre?.trim() ?? "";
  const variedadDiceAlgo = variedad && normalizarTexto(variedad) !== normalizarTexto(producto.nombre_producto);

  return (
    <div className="qv-panel">
      <button type="button" className="qv-cerrar" onClick={onCerrar} aria-label="Cerrar">
        <X size={20} />
      </button>

      <div className="qv-media">
        <ImagenProducto
          key={imagenUrl ?? "sin-foto"}
          producto={{ ...producto, imagen_url: imagenUrl }}
          tamanoIcono={150}
          prioridad
        />
      </div>

      <div className="qv-cabeza">
        <span className="qv-cat">{producto.categoria_nombre}</span>
        <h2 id="qv-titulo">{producto.nombre_producto}</h2>
        {!sinPresentaciones && (
          <PrecioProducto valor={precioUnitario} unidad={presentacion?.unidad_venta_nombre} tamano="grande" />
        )}
        {variedadDiceAlgo && (
          <p className="qv-variedad">
            Variedad: <b>{variedad}</b>
          </p>
        )}
      </div>

      <div className="qv-resto">
        <CompraProducto producto={producto} seleccion={seleccion} />

        <AvisoPrecios compacto />

        <Link href={`/productos/${producto.slug}`} className="qv-ficha">
          Ver ficha completa <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
