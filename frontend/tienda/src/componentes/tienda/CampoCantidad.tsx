"use client";

import { useState } from "react";
import { cantidadDelControl } from "@/lib/cantidadHumana";
import { parsearCantidad } from "@/lib/utiles";

interface Props {
  cantidad: number;
  /** Para decir "media libra" o "medio kilo". */
  unidad: string;
  paso: number;
  minimo: number;
  etiqueta: string;
  onFijar: (cantidad: number) => void;
}

/**
 * El número entre el − y el +. Se lee como se dice en la plaza: un «3» grande
 * y, debajo, «y media». Antes ponía «3 1/2», que muchos clientes no entendían.
 *
 * También se puede escribir: al tocarlo muestra la cifra ("3,5") y acepta
 * "12", "12,5" o "12 1/2".
 *
 * Los dos renglones van encima del campo, que conserva el texto completo para
 * los lectores de pantalla: un <input> no sabe partir línea, y en una tarjeta
 * a dos columnas «12 y media» salía cortado.
 */
export function CampoCantidad({ cantidad, unidad, paso, minimo, etiqueta, onFijar }: Props) {
  const [texto, setTexto] = useState<string | null>(null);
  const lectura = cantidadDelControl(cantidad, unidad);
  const enPalabras = texto === null && /[a-z]/i.test(lectura);
  const [numero, fraccion] = lectura.split(/ (?=y )/);

  function confirmar() {
    if (texto === null) return;
    const valor = parsearCantidad(texto, paso, minimo);
    if (valor !== null) onFijar(valor);
    setTexto(null);
  }

  return (
    <span className={`qty-campo ${enPalabras ? "qty-campo--palabras" : ""}`}>
      <input
        // El `key` reinicia la animación del número en cada cambio: es la
        // señal de que el pedido respondió al clic.
        key={cantidad}
        className="qty-valor"
        inputMode="decimal"
        aria-label={etiqueta}
        value={texto ?? lectura}
        onFocus={(e) => {
          const campo = e.target;
          setTexto(String(cantidad).replace(".", ","));
          requestAnimationFrame(() => campo.select());
        }}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            // Cancela la edición sin cerrar el carrito que la contiene.
            e.stopPropagation();
            setTexto(null);
            e.currentTarget.blur();
          }
        }}
      />
      {enPalabras && (
        <span className="qty-lectura" key={`l-${cantidad}`} aria-hidden="true">
          <b>{numero}</b>
          {fraccion && <small>{fraccion}</small>}
        </span>
      )}
    </span>
  );
}
