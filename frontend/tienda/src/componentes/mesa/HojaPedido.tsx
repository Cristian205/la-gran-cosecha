"use client";

import { AlertTriangle, Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { BottomSheet } from "@/componentes/BottomSheet";
import type { BorradorMesa } from "@/lib/mesa";
import { formatoPrecio } from "@/lib/utiles";

interface Props {
  borrador: BorradorMesa;
  mesa: string;
  onCerrar: () => void;
  onCantidad: (linea: number, cantidad: number) => void;
  onQuitar: (linea: number) => void;
  onDatos: (cambios: { nombre_comensal?: string; observaciones?: string }) => void;
  onConfirmar: () => Promise<void>;
  ocupado: boolean;
}

/**
 * Revisar y enviar. Lo que el servidor marcó (agotado, menú en pausa, opción
 * retirada) se ve en la propia línea, con la salida a mano: bajar la cantidad
 * o quitar el plato. Mientras haya una línea marcada no se puede enviar,
 * porque la cocina lo rechazaría igual.
 */
export function HojaPedido({ borrador, mesa, onCerrar, onCantidad, onQuitar, onDatos, onConfirmar, ocupado }: Props) {
  const [nombre, setNombre] = useState(borrador.nombre_comensal);
  const [observaciones, setObservaciones] = useState(borrador.observaciones);

  return (
    <BottomSheet titulo={`Tu pedido · ${mesa}`} onCerrar={onCerrar}>
      {borrador.lineas.length === 0 ? (
        <p className="hoja-parrafo">Todavía no has elegido nada. Toca un plato del menú para agregarlo.</p>
      ) : (
        <div className="hoja-pedido">
          <ul className="pedido-lineas">
            {borrador.lineas.map((l) => (
              <li key={l.id} className={`pedido-linea ${l.alerta ? "pedido-linea--alerta" : ""}`}>
                <div className="pedido-linea-info">
                  <strong>{l.nombre}</strong>
                  {l.opciones.length > 0 && <span>{l.opciones.map((o) => o.nombre).join(" · ")}</span>}
                  {l.nota && <span className="pedido-linea-nota">«{l.nota}»</span>}
                  {l.alerta && (
                    <span className="pedido-linea-aviso" role="alert">
                      <AlertTriangle size={14} aria-hidden /> {l.alerta.mensaje}
                    </span>
                  )}
                </div>
                <div className="pedido-linea-acciones">
                  <div className="cantidad cantidad--sm" role="group" aria-label={`Cantidad de ${l.nombre}`}>
                    {l.cantidad > 1 ? (
                      <button type="button" disabled={ocupado} onClick={() => onCantidad(l.id, l.cantidad - 1)} aria-label="Uno menos">
                        <Minus size={14} />
                      </button>
                    ) : (
                      <button type="button" disabled={ocupado} onClick={() => onQuitar(l.id)} aria-label={`Quitar ${l.nombre}`}>
                        <Trash2 size={14} />
                      </button>
                    )}
                    <output>{l.cantidad}</output>
                    <button
                      type="button"
                      disabled={ocupado || !!l.alerta || l.cantidad >= 50}
                      onClick={() => onCantidad(l.id, l.cantidad + 1)}
                      aria-label="Uno más"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  <span className="pedido-linea-precio">{formatoPrecio(l.subtotal)}</span>
                </div>
              </li>
            ))}
          </ul>

          <label className="selector-nota">
            <span>Tu nombre (opcional)</span>
            <input
              type="text"
              value={nombre}
              maxLength={60}
              placeholder="Para saber a quién llevarle cada plato"
              onChange={(e) => setNombre(e.target.value)}
              onBlur={() => nombre !== borrador.nombre_comensal && onDatos({ nombre_comensal: nombre })}
            />
          </label>
          <label className="selector-nota">
            <span>Observaciones para todo el pedido</span>
            <input
              type="text"
              value={observaciones}
              maxLength={300}
              placeholder="Traer todo junto, somos 3…"
              onChange={(e) => setObservaciones(e.target.value)}
              onBlur={() => observaciones !== borrador.observaciones && onDatos({ observaciones })}
            />
          </label>

          <div className="pedido-total">
            <span>Total</span>
            <strong>{formatoPrecio(borrador.total)}</strong>
          </div>
          <p className="pedido-pago">Pagas al final, en la caja o con el mesero.</p>
          <button
            type="button"
            className="btn btn-verde pedido-enviar"
            disabled={ocupado || !borrador.se_puede_confirmar}
            onClick={onConfirmar}
          >
            {ocupado ? "Enviando…" : "Enviar pedido a la cocina"}
          </button>
        </div>
      )}
    </BottomSheet>
  );
}
