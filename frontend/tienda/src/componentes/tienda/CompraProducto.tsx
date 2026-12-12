"use client";

import { ArrowRight, Check, ShoppingBasket } from "lucide-react";
import { useRef } from "react";
import { useEnvoltorio } from "@/componentes/CapaCliente";
import type { SeleccionProducto } from "@/hooks/useSeleccionProducto";
import { cantidadConUnidad } from "@/lib/cantidadHumana";
import type { Producto } from "@/lib/tipos";
import { formatoPrecio } from "@/lib/utiles";
import { Cantidad } from "./QuickAdd";
import { SelectorPresentacion } from "./SelectorPresentacion";

/** Cuánto se ignora un segundo toque sobre el botón que acaba de cambiar. */
const GRACIA_MS = 600;

interface Props {
  producto: Producto;
  /** La comparte la cabecera de la vista rápida, que pinta foto, precio y variedad. */
  seleccion: SeleccionProducto;
}

/**
 * La decisión en la vista rápida: variedad, presentación, cantidad y agregar,
 * todo a la vez y siempre en el mismo sitio.
 *
 * A diferencia de la tarjeta (`QuickAdd`), aquí la cantidad se ve ANTES de
 * agregar: hay espacio, y quien abrió el detalle viene a decidir cuánto. El
 * número sigue siendo uno solo (`useSeleccionProducto`): un borrador hasta
 * agregar y, desde ahí, la línea del pedido.
 */
export function CompraProducto({ producto, seleccion }: Props) {
  const { abrirCarrito } = useEnvoltorio();
  const agregadoEn = useRef(0);
  const {
    presentacion,
    precioUnitario,
    cantidad,
    enCarrito,
    sinPresentaciones,
    agotado,
    recibePedidos,
    puedePedir,
    otrasEnPedido,
    agregarAlPedido,
  } = seleccion;

  if (sinPresentaciones) {
    return <p className="compra-vacio">Este producto todavía no tiene presentaciones a la venta.</p>;
  }

  const dentro = Boolean(enCarrito);

  function alPulsar() {
    if (!dentro) {
      agregadoEn.current = Date.now();
      agregarAlPedido();
      return;
    }
    // El botón es el mismo y acaba de cambiar de función: un doble toque
    // sobre «Agregar» no debe abrir el pedido.
    if (Date.now() - agregadoEn.current > GRACIA_MS) abrirCarrito();
  }

  return (
    <div className="compra">
      <SelectorPresentacion
        seleccion={seleccion}
        productoNombre={producto.nombre_producto}
        modo="amplio"
        variedadAparte
      />

      {recibePedidos &&
        (agotado && !dentro ? (
          <button type="button" className="qadd-btn compra-boton" disabled>
            Agotado
          </button>
        ) : (
          <div className="compra-accion">
            <p className="compra-rotulo">
              {dentro ? (
                <span className="compra-dentro">
                  <Check size={14} strokeWidth={3} aria-hidden="true" /> En tu pedido
                </span>
              ) : (
                <span>Cantidad</span>
              )}
              <span className="compra-subtotal" aria-live="polite">
                {cantidadConUnidad(cantidad, presentacion?.unidad_venta_nombre ?? "")} ≈{" "}
                <b>{formatoPrecio(precioUnitario * cantidad)}</b>
              </span>
            </p>
            <div className="compra-fila">
              <div className="qadd qadd--grande">
                <Cantidad
                  seleccion={seleccion}
                  productoNombre={producto.nombre_producto}
                  tamano="grande"
                />
              </div>
              <button
                type="button"
                className={`qadd-btn compra-boton ${dentro ? "compra-boton--ver" : ""}`}
                onClick={alPulsar}
                disabled={!dentro && !puedePedir}
              >
                {dentro ? (
                  <>
                    <span className="qadd-btn-texto">Ver mi pedido</span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <ShoppingBasket size={18} aria-hidden="true" />
                    <span className="qadd-btn-texto">Agregar al pedido</span>
                  </>
                )}
              </button>
            </div>
            {/* Elegir otra unidad vuelve a mostrar «Agregar»: sin esto
                parecería que lo que ya se había pedido se perdió. */}
            {otrasEnPedido && <p className="qadd-otras">Ya llevas {otrasEnPedido}</p>}
          </div>
        ))}
    </div>
  );
}
