"use client";

import { ArrowRight, ShoppingBag } from "lucide-react";
import { useEffect } from "react";
import { useCart } from "@/estado/carrito";
import { useRebote } from "@/hooks/useRebote";
import { formatoPrecio } from "@/lib/utiles";

interface Props {
  onAbrir: () => void;
}

/**
 * "Mi pedido", fijo sobre la navegación inferior, solo en móvil y solo con
 * productos: cuántos llevo, cuánto suman y un botón con nombre para verlo.
 *
 * Va a todo el ancho y con todo dicho en palabras porque es la única señal de
 * que existe un pedido en curso para quien nunca ha comprado en línea; la
 * página reserva su alto (`--alto-barra-carrito`) para que no tape la última
 * fila de tarjetas. Es baja a propósito —acompaña, no compite con los
 * productos— pero toda ella es el botón: no hay que acertarle a nada. Salta al
 * cambiar líneas O cantidades.
 */
export function MobileCartBar({ onAbrir }: Props) {
  const totalLineas = useCart((s) => s.totalLineas());
  const totalPrecio = useCart((s) => s.totalPrecio());
  const rebote = useRebote(`${totalLineas}|${totalPrecio}`, 320);

  useEffect(() => {
    document.body.classList.toggle("con-barra-carrito", totalLineas > 0);
    return () => document.body.classList.remove("con-barra-carrito");
  }, [totalLineas]);

  if (totalLineas === 0) return null;

  const lineas = totalLineas;

  return (
    <button
      type="button"
      className={`barra-carrito-movil ${rebote ? "rebote" : ""}`}
      onClick={onAbrir}
      aria-label={`Ver tu pedido: ${lineas} ${
        lineas === 1 ? "producto" : "productos"
      }, ${formatoPrecio(totalPrecio)} aproximado`}
    >
      <span className="barra-carrito-icono" aria-hidden="true">
        <ShoppingBag size={18} />
      </span>
      <span className="barra-carrito-texto">
        <span className="barra-carrito-titulo">
          <b>Mi pedido</b> · {lineas} {lineas === 1 ? "producto" : "productos"}
        </span>
        <span className="barra-carrito-total">
          {formatoPrecio(totalPrecio)} <small>aprox.</small>
        </span>
      </span>
      <span className="barra-carrito-cta">
        Ver mi pedido <ArrowRight size={15} aria-hidden="true" />
      </span>
    </button>
  );
}
