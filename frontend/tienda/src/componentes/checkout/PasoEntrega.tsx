"use client";

import { MapPin } from "lucide-react";
import { useState } from "react";
import type { Actualizacion, DatosNuevos } from "@/estado/checkout";
import type { ClienteConsultado } from "@/lib/tipos";

interface Props {
  /** Cliente con dirección guardada: puede usarla o dar otra para este pedido. */
  conocido: boolean;
  consulta: ClienteConsultado | null;
  datos: DatosNuevos;
  onDatos: (datos: DatosNuevos) => void;
  actualizacion: Actualizacion;
  onActualizacion: (a: Actualizacion) => void;
  observaciones: string;
  onObservaciones: (texto: string) => void;
  error?: string;
}

/**
 * Paso 2: a dónde va el pedido y qué hay que saber para entregarlo.
 *
 * La dirección guardada de un cliente conocido se muestra como la devuelve el
 * servidor ("Cra 12…"): basta para reconocerla y no se la enseña entera a quien
 * solo sabe su cédula. Otra dirección vale para ESTE pedido y no reescribe la
 * guardada.
 */
export function PasoEntrega({
  conocido,
  consulta,
  datos,
  onDatos,
  actualizacion,
  onActualizacion,
  observaciones,
  onObservaciones,
  error,
}: Props) {
  const guardada = conocido ? consulta?.direccion ?? "" : "";
  const [otra, setOtra] = useState(!guardada || Boolean(actualizacion.direccionEntrega));
  const valor = conocido ? actualizacion.direccionEntrega : datos.direccion;
  const cambiar = (direccion: string) =>
    conocido ? onActualizacion({ ...actualizacion, direccionEntrega: direccion }) : onDatos({ ...datos, direccion });

  return (
    <section className="chk-seccion" aria-labelledby="chk-entrega-titulo">
      <h2 className="chk-titulo" id="chk-entrega-titulo" tabIndex={-1}>
        <MapPin size={20} aria-hidden="true" /> ¿Dónde entregamos?
      </h2>

      {guardada && (
        <fieldset className="chk-opciones">
          <legend className="sr-only">Dirección de entrega</legend>
          <label className="chk-opcion">
            <input
              type="radio"
              name="chk-entrega"
              checked={!otra}
              onChange={() => {
                setOtra(false);
                onActualizacion({ ...actualizacion, direccionEntrega: "" });
              }}
            />
            <span>
              <b>En mi dirección de siempre</b>
              <small>{guardada}</small>
            </span>
          </label>
          <label className="chk-opcion">
            <input type="radio" name="chk-entrega" checked={otra} onChange={() => setOtra(true)} />
            <span>
              <b>En otra dirección</b>
              <small>Solo para este pedido</small>
            </span>
          </label>
        </fieldset>
      )}

      {otra && (
        <div className="campo">
          <label htmlFor="chk-direccion">Dirección de entrega *</label>
          <input
            id="chk-direccion"
            value={valor}
            onChange={(e) => cambiar(e.target.value)}
            placeholder="Ej: Calle 10 # 5-20, barrio Centro"
            autoComplete="street-address"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "chk-direccion-error" : "chk-direccion-ayuda"}
          />
          {error ? (
            <p className="ident-error" id="chk-direccion-error" role="alert">
              {error}
            </p>
          ) : (
            <p className="chk-ayuda" id="chk-direccion-ayuda">
              Incluye el barrio, el local o apartamento y una referencia para encontrarte.
            </p>
          )}
        </div>
      )}

      <div className="campo">
        <label htmlFor="chk-observaciones">Observaciones (opcional)</label>
        <textarea
          id="chk-observaciones"
          rows={3}
          value={observaciones}
          onChange={(e) => onObservaciones(e.target.value)}
          placeholder="Ej: entregar antes de las 9 a. m., preguntar por Ana"
        />
      </div>
    </section>
  );
}
