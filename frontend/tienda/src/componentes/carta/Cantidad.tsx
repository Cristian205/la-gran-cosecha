"use client";

import { Minus, Plus } from "lucide-react";

interface Props {
  valor: number;
  onCambiar: (n: number) => void;
  minimo?: number;
  maximo?: number;
  /** De qué es la cantidad, para el lector de pantalla. */
  de: string;
  chica?: boolean;
}

export function Cantidad({ valor, onCambiar, minimo = 1, maximo = 30, de, chica = false }: Props) {
  return (
    <div className={`lz-cantidad ${chica ? "lz-cantidad--chica" : ""}`} role="group" aria-label={`Cantidad de ${de}`}>
      <button type="button" onClick={() => onCambiar(valor - 1)} disabled={valor <= minimo} aria-label="Uno menos">
        <Minus size={16} aria-hidden="true" />
      </button>
      <output aria-live="polite">{valor}</output>
      <button type="button" onClick={() => onCambiar(valor + 1)} disabled={valor >= maximo} aria-label="Uno más">
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
