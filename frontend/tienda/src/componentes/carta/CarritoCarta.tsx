"use client";

import { ArrowRight, ShoppingBag, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useCarritoHidratado } from "@/componentes/CartDrawer";
import { claveDeLinea, useCart } from "@/estado/carrito";
import type { ItemCarrito } from "@/lib/tipos";
import { formatoPrecio } from "@/lib/utiles";
import { Cantidad } from "./Cantidad";
import { FotoPlato } from "./FotoPlato";
import { SelectorEntrega } from "./SelectorEntrega";
import { Totales } from "./Totales";
import { TOPE_POR_LINEA } from "./usePlato";
import { detenerPagina } from "./sinScroll";

/** Lo elegido en una línea: tamaño y opciones, en el orden en que se eligió. */
export function detalleDeLinea(i: ItemCarrito): string {
  return [i.presentacionNombre, ...(i.opciones ?? []).map((o) => o.nombre)].filter(Boolean).join(", ");
}

/**
 * El carrito, en un panel lateral. `<dialog>` por lo mismo que el detalle:
 * foco atrapado, Escape y fondo inerte, gratis.
 */
export function CarritoCarta({ onCerrar }: { onCerrar: () => void }) {
  const { items, cambiarCantidad, quitar } = useCart();
  const hidratado = useCarritoHidratado();
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    const soltar = detenerPagina();
    return () => {
      d?.close();
      soltar();
    };
  }, []);

  const vacio = hidratado && items.length === 0;

  return (
    <dialog
      ref={ref}
      className="lz-carrito"
      aria-labelledby="lz-carrito-titulo"
      onCancel={(e) => {
        e.preventDefault();
        onCerrar();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCerrar();
      }}
    >
      <div className="lz-carrito-panel">
        <header>
          <h2 id="lz-carrito-titulo">Tu pedido</h2>
          <button type="button" className="lz-icono" onClick={onCerrar} aria-label="Cerrar el carrito">
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {vacio ? (
          <div className="lz-vacio">
            <ShoppingBag size={30} strokeWidth={1.5} aria-hidden="true" />
            <h3>Todavía no has elegido nada</h3>
            <p>Agrega un plato y aquí verás el total con domicilio.</p>
            <Link href="/tienda#catalogo" className="lz-boton" onClick={onCerrar}>
              Ver el menú
            </Link>
          </div>
        ) : (
          <>
            <ul className="lz-carrito-lista">
              {items.map((i) => {
                const clave = claveDeLinea(i);
                const detalle = detalleDeLinea(i);
                return (
                  <li key={clave}>
                    <FotoPlato src={i.imagenUrl} alt="" sizes="76px" />
                    <div className="lz-linea-texto">
                      <h3>{i.productoNombre}</h3>
                      {detalle && <p>{detalle}</p>}
                      {i.nota && <p className="lz-linea-nota">“{i.nota}”</p>}
                      <p className="lz-linea-unitario">{formatoPrecio(i.precioUnitario)} c/u</p>
                    </div>
                    <button
                      type="button"
                      className="lz-icono lz-linea-quitar"
                      onClick={() => quitar(clave)}
                      aria-label={`Quitar ${i.productoNombre}`}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                    <Cantidad
                      chica
                      valor={i.cantidad}
                      maximo={TOPE_POR_LINEA}
                      onCambiar={(n) => cambiarCantidad(clave, n)}
                      de={i.productoNombre}
                    />
                    <strong className="lz-linea-total">{formatoPrecio(i.precioUnitario * i.cantidad)}</strong>
                  </li>
                );
              })}
            </ul>
            <footer>
              <SelectorEntrega />
              <Totales />
              <button
                type="button"
                className="lz-boton lz-boton--ancho"
                onClick={() => {
                  onCerrar();
                  router.push("/tienda/pedido");
                }}
              >
                Ir a pagar <ArrowRight size={18} aria-hidden="true" />
              </button>
              <button type="button" className="lz-enlace" onClick={onCerrar}>
                Seguir pidiendo
              </button>
            </footer>
          </>
        )}
      </div>
    </dialog>
  );
}

/** En el teléfono, el total siempre a mano mientras se recorre la carta. */
export function BarraCarritoCarta({ onAbrir }: { onAbrir: () => void }) {
  const unidades = useCart((s) => s.totalItems());
  const total = useCart((s) => s.totalPrecio());

  useEffect(() => {
    document.body.classList.toggle("lz-con-barra", unidades > 0);
    return () => document.body.classList.remove("lz-con-barra");
  }, [unidades]);

  if (unidades === 0) return null;
  return (
    <button type="button" className="lz-barra" onClick={onAbrir}>
      <span className="lz-barra-cuenta">{unidades}</span>
      Ver tu pedido
      <b>{formatoPrecio(total)}</b>
    </button>
  );
}
