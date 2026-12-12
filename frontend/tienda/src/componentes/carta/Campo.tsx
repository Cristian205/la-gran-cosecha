"use client";

import { useId, type ComponentProps } from "react";

type Props = Omit<ComponentProps<"input">, "onChange" | "value"> & {
  etiqueta: string;
  valor: string;
  onValor: (v: string) => void;
  error?: string;
  ayuda?: string;
  opcional?: boolean;
  multilinea?: boolean;
};

/** Un campo con su etiqueta, su ayuda y su error atados para el lector de pantalla. */
export function Campo({ etiqueta, valor, onValor, error, ayuda, opcional, multilinea, ...resto }: Props) {
  const id = useId();
  const nota = error || ayuda;
  const comunes = {
    id,
    value: valor,
    "aria-invalid": Boolean(error),
    "aria-describedby": nota ? `${id}-nota` : undefined,
  };
  return (
    <div className={`lz-campo ${error ? "is-error" : ""}`}>
      <label htmlFor={id}>
        {etiqueta} {opcional && <small>Opcional</small>}
      </label>
      {multilinea ? (
        <textarea
          {...comunes}
          rows={3}
          name={resto.name}
          maxLength={resto.maxLength}
          placeholder={resto.placeholder}
          onChange={(e) => onValor(e.target.value)}
        />
      ) : (
        <input {...resto} {...comunes} onChange={(e) => onValor(e.target.value)} />
      )}
      {nota && <em id={`${id}-nota`}>{nota}</em>}
    </div>
  );
}
