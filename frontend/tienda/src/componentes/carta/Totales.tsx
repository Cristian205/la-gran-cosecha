"use client";

import { costoDomicilio } from "@/lib/compra";
import { useCart } from "@/estado/carrito";
import { useEntrega } from "@/estado/entrega";
import { formatoPrecio } from "@/lib/utiles";

/** Subtotal, domicilio y total de lo que hay en el carrito ahora mismo. */
export function useTotales() {
  const subtotal = useCart((s) => s.totalPrecio());
  const { opciones, modo, zona, fallo } = useEntrega();
  const domicilio = costoDomicilio(opciones, modo, zona);
  return { subtotal, domicilio, total: subtotal + (domicilio ?? 0), modo, fallo, cargando: !opciones && !fallo };
}

export function Totales() {
  const { subtotal, domicilio, total, modo, fallo, cargando } = useTotales();
  return (
    <dl className="lz-totales">
      <div>
        <dt>Subtotal</dt>
        <dd>{formatoPrecio(subtotal)}</dd>
      </div>
      {modo === "domicilio" && (
        <div>
          <dt>Domicilio</dt>
          <dd>
            {domicilio !== null
              ? domicilio > 0
                ? formatoPrecio(domicilio)
                : "Gratis"
              : cargando
                ? "Calculando…"
                : fallo
                  ? "Se confirma al pagar"
                  : "Elige tu zona"}
          </dd>
        </div>
      )}
      <div className="lz-totales-total">
        <dt>Total</dt>
        <dd aria-live="polite">{formatoPrecio(total)}</dd>
      </div>
    </dl>
  );
}
