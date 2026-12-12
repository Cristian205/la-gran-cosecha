"use client";

import { Minus, Plus, Scale, ShoppingBasket, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { SelectorUnidad } from "@/componentes/tienda/SelectorPresentacion";
import type { SeleccionProducto } from "@/hooks/useSeleccionProducto";
import { formatoPrecio } from "@/lib/utiles";
import { CampoCantidad } from "./CampoCantidad";

interface CantidadProps {
  seleccion: SeleccionProducto;
  productoNombre: string;
  tamano?: "normal" | "grande";
}

/**
 * El − cantidad + de un producto.
 *
 * El número se puede ESCRIBIR, no solo empujar con los botones: un pedido de
 * abastecimiento es de "30 libras" o "12 bultos", y llegar ahí a clics es
 * justo la fricción que esta pantalla tiene que quitar (ver `CampoCantidad`).
 */
export function Cantidad({ seleccion, productoNombre, tamano = "normal" }: CantidadProps) {
  const { cantidad, enCarrito, enElMinimo, presentacion, paso, minimo, subir, bajar, fijarCantidad } = seleccion;
  const quitaDelPedido = Boolean(enCarrito) && enElMinimo;

  return (
    <div className={`qty qty--${tamano}`} role="group" aria-label={`Cantidad de ${productoNombre}`}>
      <button
        type="button"
        onClick={bajar}
        disabled={!enCarrito && enElMinimo}
        aria-label={quitaDelPedido ? `Quitar ${productoNombre} del pedido` : "Disminuir cantidad"}
      >
        {quitaDelPedido ? <Trash2 size={17} /> : <Minus size={18} />}
      </button>
      <CampoCantidad
        cantidad={cantidad}
        unidad={presentacion?.unidad_venta_nombre ?? ""}
        paso={paso}
        minimo={minimo}
        etiqueta={enCarrito ? "Cantidad en tu pedido" : "Cantidad a agregar"}
        onFijar={fijarCantidad}
      />
      <button type="button" onClick={subir} aria-label="Aumentar cantidad">
        <Plus size={18} />
      </button>
    </div>
  );
}

/**
 * La unidad de venta ("Libra", "Bulto"), que se elige ANTES de agregar: cada
 * una es una presentación distinta, con su precio. Si la variedad tiene varias
 * es un desplegable con el precio de cada una; si tiene una, es un dato con la
 * misma forma y sin flecha.
 */
export function UnidadDeVenta({ seleccion, productoNombre }: { seleccion: SeleccionProducto; productoNombre: string }) {
  const { grupo, presentacion } = seleccion;
  if (!grupo || !presentacion) return null;

  const icono = <Scale size={11} strokeWidth={2.5} />;
  if (grupo.opciones.length < 2) {
    return (
      <span className="pcard-campo pcard-campo--fijo">
        <span className="selp-icono" aria-hidden="true">
          {icono}
        </span>
        <span className="selp-prefijo">Por:</span>
        <span className="selp-valor">{presentacion.unidad_venta_nombre}</span>
      </span>
    );
  }
  return (
    <SelectorUnidad
      seleccion={seleccion}
      productoNombre={productoNombre}
      className="pcard-campo"
      prefijo="Por:"
      icono={icono}
    />
  );
}

interface QuickAddProps {
  seleccion: SeleccionProducto;
  productoNombre: string;
  tamano?: "normal" | "grande";
  /** Texto largo en el botón ("Agregar al pedido") donde hay espacio. */
  textoLargo?: boolean;
}

/**
 * Comprar sin entrar a la ficha, en dos momentos y en el mismo sitio:
 *
 *   [ 🧺 Agregar ]  →  [ −  1  + ]
 *
 * Antes de agregar hay UNA sola cosa que hacer. Al pulsarla entra una unidad
 * al pedido y el botón se convierte en el control de cantidad, que edita esa
 * línea; bajar desde el mínimo la quita y vuelve el botón. El control mide lo
 * mismo que el botón que reemplaza: nada se mueve bajo el dedo.
 *
 * El estado sale del carrito, no de aquí: si la línea se quita desde el
 * carrito, la tarjeta vuelve sola a «Agregar».
 */
export function QuickAdd({ seleccion, productoNombre, tamano = "normal", textoLargo = false }: QuickAddProps) {
  const { puedePedir, agotado, recibePedidos, enCarrito, agregarAlPedido, precioUnitario, sinPresentaciones, otrasEnPedido } =
    seleccion;
  const zona = useRef<HTMLDivElement>(null);
  // El botón que se acaba de pulsar desaparece al cambiar de estado y con él
  // se iría el foco: quien usa teclado o lector de pantalla volvería al
  // comienzo de la página. Solo se mueve si el cambio salió de aquí.
  const moverFoco = useRef(false);
  const dentro = Boolean(enCarrito);

  useEffect(() => {
    if (!moverFoco.current) return;
    moverFoco.current = false;
    zona.current
      ?.querySelector<HTMLElement>(dentro ? ".qty button:last-of-type" : ".qadd-btn")
      ?.focus({ preventScroll: true });
  }, [dentro]);

  if (sinPresentaciones || !recibePedidos) return null;

  if (agotado && !dentro) {
    return (
      <div className={`qadd qadd--${tamano}`}>
        <button type="button" className="qadd-btn qadd-btn--agotado" disabled>
          Agotado
        </button>
      </div>
    );
  }

  return (
    <div
      className={`qadd qadd--${tamano}`}
      ref={zona}
      onClickCapture={() => {
        // El cambio de estado llega en este mismo clic: pasado, se olvida,
        // para no robar el foco si la línea se quita luego desde el carrito.
        moverFoco.current = true;
        window.setTimeout(() => {
          moverFoco.current = false;
        }, 250);
      }}
    >
      {dentro ? (
        <Cantidad seleccion={seleccion} productoNombre={productoNombre} tamano={tamano} />
      ) : (
        <button
          type="button"
          className="qadd-btn"
          onClick={agregarAlPedido}
          disabled={!puedePedir}
          aria-label={`Agregar ${productoNombre} al pedido · ${formatoPrecio(precioUnitario)} aprox.`}
        >
          <ShoppingBasket size={17} aria-hidden="true" />
          <span className="qadd-btn-texto">{textoLargo ? "Agregar al pedido" : "Agregar"}</span>
        </button>
      )}
      {/* Elegir otra unidad vuelve a mostrar «Agregar»: sin esto parecería
          que lo que ya se había pedido se perdió. */}
      {otrasEnPedido && <p className="qadd-otras">Ya llevas {otrasEnPedido}</p>}
    </div>
  );
}
