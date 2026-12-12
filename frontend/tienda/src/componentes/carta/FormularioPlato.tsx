"use client";

import { Check, CircleAlert } from "lucide-react";
import { useId, useRef } from "react";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { NOMBRE_ETIQUETA } from "@/lib/menus";
import type { GrupoOpciones, Producto } from "@/lib/tipos";
import { formatoPrecio } from "@/lib/utiles";
import { Cantidad } from "./Cantidad";
import { faltaEn, type SeleccionPlato } from "./usePlato";

const MAXIMO_NOTA = 200;

/** «Elige una», «Hasta 3», «Opcional»: la regla del grupo en dos palabras. */
function reglaDe(g: GrupoOpciones): string {
  if (g.minimo > 0) return g.maximo > g.minimo ? `Elige de ${g.minimo} a ${g.maximo}` : g.minimo === 1 ? "Elige una" : `Elige ${g.minimo}`;
  return g.maximo > 1 ? `Opcional, hasta ${g.maximo}` : "Opcional";
}

/** «Arroz», «Huevo» → «Arroz, huevo»: se guardan como etiquetas y aquí se leen seguidos. */
function enFrase(lista: string[]): string {
  return lista.map((x, i) => (i === 0 ? x : x.charAt(0).toLowerCase() + x.slice(1))).join(", ");
}

interface Props {
  producto: Producto;
  plato: SeleccionPlato;
  /** Al quedar en el carrito. La ventana se cierra; la ficha no hace nada. */
  onAgregado?: () => void;
  /** Nivel del título: h1 en la ficha con URL propia, h2 en la ventana. */
  principal?: boolean;
  idTitulo?: string;
}

/**
 * Qué es el plato, qué lleva y cómo lo quieres. El botón dice siempre el
 * precio de lo que se va a agregar, con extras y cantidad.
 */
export function FormularioPlato({ producto, plato, onAgregado, principal = false, idTitulo }: Props) {
  const uid = useId();
  const recibe = useSiteConfig().config.acepta_pedidos_online !== false;
  const cuerpo = useRef<HTMLDivElement>(null);
  const Titulo = principal ? "h1" : "h2";
  const etiquetas = producto.etiquetas ?? [];

  function alEnviar() {
    if (plato.agregar()) {
      onAgregado?.();
      return;
    }
    // Lleva la vista a lo primero que falta: puede estar fuera de pantalla.
    requestAnimationFrame(() => {
      const falta = cuerpo.current?.querySelector<HTMLElement>(".lz-grupo.is-falta");
      falta?.scrollIntoView({ block: "center", behavior: "smooth" });
      falta?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    });
  }

  return (
    <form
      className="lz-plato"
      onSubmit={(e) => {
        e.preventDefault();
        alEnviar();
      }}
    >
      <div className="lz-plato-cuerpo" ref={cuerpo}>
        <p className="lz-plato-categoria">{producto.categoria_nombre}</p>
        <Titulo id={idTitulo}>{producto.nombre_producto}</Titulo>
        {producto.descripcion && <p className="lz-plato-descripcion">{producto.descripcion}</p>}
        <p className="lz-precio lz-precio--grande">
          {plato.tamanos.length > 1 && !plato.tamano ? <small>Desde </small> : null}
          {formatoPrecio(Number(plato.tamano?.precio_unitario ?? 0))}
        </p>

        {etiquetas.length > 0 && (
          <ul className="lz-etiquetas" aria-label="Características">
            {etiquetas.map((e) => (
              <li key={e}>{NOMBRE_ETIQUETA[e] ?? e}</li>
            ))}
          </ul>
        )}

        {(producto.ingredientes?.length ?? 0) > 0 && (
          <div className="lz-ingredientes">
            <h3>Lleva</h3>
            <p>{enFrase(producto.ingredientes!)}.</p>
            {(producto.alergenos?.length ?? 0) > 0 && (
              <p className="lz-alergenos">
                <CircleAlert size={15} aria-hidden="true" /> Contiene {producto.alergenos!.join(", ").toLowerCase()}.
              </p>
            )}
          </div>
        )}

        {plato.tamanos.length > 1 && (
          <fieldset className="lz-grupo">
            <legend>
              Tamaño <small>Elige una</small>
            </legend>
            {plato.tamanos.map((t) => (
              <label key={t.id} className="lz-opcion">
                <input
                  type="radio"
                  name={`${uid}-tamano`}
                  checked={plato.tamano?.id === t.id}
                  onChange={() => plato.elegirTamano(t.id)}
                />
                <span>{plato.nombreDeTamano(t)}</span>
                <em>{formatoPrecio(Number(t.precio_unitario))}</em>
              </label>
            ))}
          </fieldset>
        )}

        {plato.grupos.map((g) => {
          const falta = plato.intento ? faltaEn(g, plato.elegidas) : null;
          const llenas = g.opciones.filter((o) => plato.elegidas.includes(o.id)).length;
          return (
            <fieldset key={g.id} className={`lz-grupo ${falta ? "is-falta" : ""}`}>
              <legend>
                {g.nombre}
                <small>{falta ? `Falta: ${falta.toLowerCase()}` : reglaDe(g)}</small>
              </legend>
              {g.opciones.map((o) => {
                const marcada = plato.elegidas.includes(o.id);
                return (
                  <label key={o.id} className="lz-opcion">
                    <input
                      // Un grupo opcional de una sola respuesta se puede
                      // desmarcar: eso es una casilla, no un radio.
                      type={g.maximo === 1 && g.minimo === 1 ? "radio" : "checkbox"}
                      name={`${uid}-g${g.id}`}
                      checked={marcada}
                      disabled={!marcada && g.maximo > 1 && llenas >= g.maximo}
                      onChange={() => plato.alternar(g, o.id)}
                    />
                    <span>{o.nombre}</span>
                    {Number(o.precio_extra) > 0 && <em>+ {formatoPrecio(Number(o.precio_extra))}</em>}
                  </label>
                );
              })}
            </fieldset>
          );
        })}

        <label className="lz-campo lz-plato-nota">
          <span>
            Observaciones <small>Opcional</small>
          </span>
          <textarea
            rows={2}
            maxLength={MAXIMO_NOTA}
            value={plato.nota}
            placeholder="Sin cebolla, salsa aparte…"
            onChange={(e) => plato.setNota(e.target.value)}
          />
        </label>
      </div>

      <div className="lz-plato-pie">
        {!recibe ? (
          <p className="lz-plato-agotado">Pídelo en el restaurante o por WhatsApp.</p>
        ) : plato.agotado ? (
          <p className="lz-plato-agotado">Se agotó por hoy. Vuelve mañana o mira otro plato.</p>
        ) : (
          <>
            <Cantidad
              valor={plato.cantidad}
              onCambiar={plato.setCantidad}
              maximo={plato.tope}
              de={producto.nombre_producto}
            />
            <button type="submit" className="lz-boton lz-boton--ancho">
              {plato.agregado ? (
                <>
                  <Check size={18} aria-hidden="true" /> Agregado
                </>
              ) : (
                <>
                  Agregar al carrito <b>{formatoPrecio(plato.total)}</b>
                </>
              )}
            </button>
          </>
        )}
        <p className="lz-plato-aviso" role="alert">
          {plato.intento && plato.incompletos.length > 0
            ? `Falta elegir: ${plato.incompletos.map((g) => g.nombre.toLowerCase()).join(", ")}.`
            : ""}
        </p>
      </div>
    </form>
  );
}
