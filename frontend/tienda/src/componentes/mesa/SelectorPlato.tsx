"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { BottomSheet } from "@/componentes/BottomSheet";
import { srcSetImagen, urlImagen } from "@/lib/imagen";
import { precioConOpciones } from "@/lib/mesa";
import { NOMBRE_ETIQUETA } from "@/lib/menus";
import type { GrupoOpciones, ItemMenu } from "@/lib/tipos";
import { formatoPrecio } from "@/lib/utiles";

interface Props {
  item: ItemMenu;
  onCerrar: () => void;
  onAgregar: (cantidad: number, opciones: number[], nota: string) => Promise<boolean>;
}

/** Lo que le falta a un grupo para estar completo, o null si ya lo está. */
function faltaEn(grupo: GrupoOpciones, elegidas: number[]): string | null {
  const n = grupo.opciones.filter((o) => elegidas.includes(o.id)).length;
  if (n < grupo.minimo) return grupo.minimo === 1 ? "Elige una" : `Elige ${grupo.minimo}`;
  return null;
}

/**
 * Elegir un plato: opciones, cantidad y nota, en una hoja que sube desde
 * abajo. El botón dice el precio total para que no haya sorpresas al revisar
 * el pedido; ese número es una vista previa —el que cuenta lo calcula el
 * servidor—, pero sale de los mismos datos.
 */
export function SelectorPlato({ item, onCerrar, onAgregar }: Props) {
  const [elegidas, setElegidas] = useState<number[]>(() =>
    // Un grupo obligatorio de una sola opción con una única respuesta posible
    // no es una pregunta: se marca solo.
    item.grupos_opciones
      .filter((g) => g.minimo === 1 && g.maximo === 1 && g.opciones.length === 1)
      .map((g) => g.opciones[0].id)
  );
  const [cantidad, setCantidad] = useState(1);
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [intento, setIntento] = useState(false);

  const maximoPorStock = item.disponibles ?? 50;
  const tope = Math.min(50, maximoPorStock);
  const incompletos = item.grupos_opciones.filter((g) => faltaEn(g, elegidas));
  const unitario = precioConOpciones(item.precio, item.grupos_opciones, elegidas);

  function alternar(grupo: GrupoOpciones, opcion: number) {
    setElegidas((actuales) => {
      const delGrupo = grupo.opciones.map((o) => o.id);
      if (grupo.maximo === 1) {
        // Radio: cambiar dentro del grupo. Si el grupo es opcional, volver a
        // tocar la marcada la desmarca.
        const sinGrupo = actuales.filter((id) => !delGrupo.includes(id));
        return actuales.includes(opcion) && grupo.minimo === 0 ? sinGrupo : [...sinGrupo, opcion];
      }
      if (actuales.includes(opcion)) return actuales.filter((id) => id !== opcion);
      const yaEnGrupo = actuales.filter((id) => delGrupo.includes(id)).length;
      return yaEnGrupo >= grupo.maximo ? actuales : [...actuales, opcion];
    });
  }

  async function agregar() {
    setIntento(true);
    if (incompletos.length) return;
    setEnviando(true);
    const ok = await onAgregar(cantidad, elegidas, nota.trim());
    setEnviando(false);
    if (ok) onCerrar();
  }

  return (
    <BottomSheet titulo={item.nombre} onCerrar={onCerrar}>
      <div className="selector-plato">
        {item.imagen_url && (
          <img
            className="selector-plato-foto"
            src={urlImagen(item.imagen_url, 640)}
            srcSet={srcSetImagen(item.imagen_url)}
            sizes="(max-width: 640px) 92vw, 480px"
            alt={item.imagen_alt}
          />
        )}
        {item.etiquetas.length > 0 && (
          <ul className="plato-etiquetas" aria-label="Etiquetas">
            {item.etiquetas.map((e) => (
              <li key={e} className={`plato-etiqueta plato-etiqueta--${e}`}>
                {NOMBRE_ETIQUETA[e] ?? e}
              </li>
            ))}
          </ul>
        )}
        {item.descripcion && <p className="selector-plato-descripcion">{item.descripcion}</p>}
        {item.ingredientes.length > 0 && (
          <p className="selector-plato-detalle">
            <span>Ingredientes:</span> {item.ingredientes.join(", ")}
          </p>
        )}
        {item.alergenos.length > 0 && (
          <p className="selector-plato-detalle selector-plato-alergenos">
            <span>Contiene:</span> {item.alergenos.join(", ")}
          </p>
        )}

        {item.grupos_opciones.map((grupo) => {
          const falta = faltaEn(grupo, elegidas);
          const tipo = grupo.maximo === 1 ? "radio" : "checkbox";
          return (
            <fieldset key={grupo.id} className={`selector-grupo ${intento && falta ? "selector-grupo--falta" : ""}`}>
              <legend>
                {grupo.nombre}
                <small>
                  {grupo.minimo > 0 ? (falta ?? "Listo") : grupo.maximo > 1 ? `Hasta ${grupo.maximo}` : "Opcional"}
                </small>
              </legend>
              {grupo.opciones.map((o) => (
                <label key={o.id} className="selector-opcion">
                  <input
                    type={tipo}
                    name={`grupo-${grupo.id}`}
                    checked={elegidas.includes(o.id)}
                    onChange={() => alternar(grupo, o.id)}
                  />
                  <span>{o.nombre}</span>
                  {Number(o.precio_extra) > 0 && <em>+ {formatoPrecio(o.precio_extra)}</em>}
                </label>
              ))}
            </fieldset>
          );
        })}

        <label className="selector-nota">
          <span>¿Algo que la cocina deba saber?</span>
          <input
            type="text"
            value={nota}
            maxLength={200}
            placeholder="Sin cebolla, término medio…"
            onChange={(e) => setNota(e.target.value)}
          />
        </label>

        <div className="selector-pie">
          <div className="cantidad" role="group" aria-label="Cantidad">
            <button type="button" onClick={() => setCantidad((c) => Math.max(1, c - 1))} disabled={cantidad <= 1} aria-label="Uno menos">
              <Minus size={16} />
            </button>
            <output aria-live="polite">{cantidad}</output>
            <button type="button" onClick={() => setCantidad((c) => Math.min(tope, c + 1))} disabled={cantidad >= tope} aria-label="Uno más">
              <Plus size={16} />
            </button>
          </div>
          <button type="button" className="btn btn-verde selector-agregar" onClick={agregar} disabled={enviando}>
            {enviando ? "Agregando…" : `Agregar · ${formatoPrecio(unitario * cantidad)}`}
          </button>
        </div>
        {intento && incompletos.length > 0 && (
          <p className="selector-aviso" role="alert">
            Falta elegir: {incompletos.map((g) => g.nombre.toLowerCase()).join(", ")}.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
