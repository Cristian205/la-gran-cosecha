import { ArrowDown, ArrowUp, Settings2, Star, X } from "lucide-react";
import { useEffect, useState } from "react";
import { obtenerGruposOpciones } from "../../api/opciones";
import type { EtiquetaProducto, GrupoOpciones } from "../../types";
import { GruposOpcionesModal, reglaDeGrupo } from "./GruposOpcionesModal";

/** El mismo orden y los mismos códigos que `catalog.Producto.ETIQUETAS`. */
export const ETIQUETAS: { codigo: EtiquetaProducto; nombre: string }[] = [
  { codigo: "recomendado", nombre: "Recomendado" },
  { codigo: "nuevo", nombre: "Nuevo" },
  { codigo: "picante", nombre: "Picante" },
  { codigo: "vegetariano", nombre: "Vegetariano" },
  { codigo: "vegano", nombre: "Vegano" },
  { codigo: "sin_gluten", nombre: "Sin gluten" },
];

export interface ValoresFicha {
  etiquetas: EtiquetaProducto[];
  ingredientes: string[];
  alergenos: string[];
  destacado: boolean;
  /** Ids, en el orden en que se muestran al cliente. */
  grupos: number[];
}

interface Props {
  valores: ValoresFicha;
  onCambiar: (cambios: Partial<ValoresFicha>) => void;
  /** Puede crear y editar grupos (además de elegirlos). */
  puedeGestionarGrupos: boolean;
}

/** Un campo de chips: se escribe, Enter o coma agrega; la × quita. */
function ListaDeTextos({
  id,
  etiqueta,
  ayuda,
  valores,
  onCambiar,
  placeholder,
}: {
  id: string;
  etiqueta: string;
  ayuda: string;
  valores: string[];
  onCambiar: (v: string[]) => void;
  placeholder: string;
}) {
  const [texto, setTexto] = useState("");

  function agregar() {
    const limpio = texto.split(/\s+/).filter(Boolean).join(" ");
    setTexto("");
    if (!limpio) return;
    if (valores.some((v) => v.toLocaleLowerCase("es") === limpio.toLocaleLowerCase("es"))) return;
    onCambiar([...valores, limpio]);
  }

  return (
    <div className="campo prd-campo">
      <label htmlFor={id}>
        {etiqueta} <span className="prd-opc">Opcional</span>
      </label>
      <div className="ficha-chips">
        {valores.map((v) => (
          <span className="ficha-chip" key={v}>
            {v}
            <button type="button" aria-label={`Quitar ${v}`} onClick={() => onCambiar(valores.filter((x) => x !== v))}>
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={texto}
          maxLength={60}
          placeholder={valores.length === 0 ? placeholder : "Agregar otro…"}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              agregar();
            } else if (e.key === "Backspace" && !texto && valores.length > 0) {
              onCambiar(valores.slice(0, -1));
            }
          }}
          onBlur={agregar}
          aria-describedby={`${id}-ayuda`}
        />
      </div>
      <p className="campo-ayuda" id={`${id}-ayuda`}>
        {ayuda}
      </p>
    </div>
  );
}

/**
 * Lo que hace de un producto un plato: etiquetas, ingredientes, alérgenos,
 * si se destaca y qué se elige al pedirlo.
 *
 * Solo aparece cuando el negocio tiene Menús en su plan. Se decide por el
 * MÓDULO y no por el sector, igual que en el servidor: una pizzería que
 * contrate menús la ve; una ferretería, no.
 */
export function FichaPlato({ valores, onCambiar, puedeGestionarGrupos }: Props) {
  const [grupos, setGrupos] = useState<GrupoOpciones[]>([]);
  const [gestionando, setGestionando] = useState(false);

  useEffect(() => {
    obtenerGruposOpciones()
      .then(setGrupos)
      .catch(() => setGrupos([]));
  }, []);

  const porId = new Map(grupos.map((g) => [g.id, g]));
  const elegidos = valores.grupos.map((id) => porId.get(id)).filter((g): g is GrupoOpciones => Boolean(g));
  const disponibles = grupos.filter((g) => g.activo && !valores.grupos.includes(g.id));

  function mover(i: number, delta: number) {
    const lista = [...valores.grupos];
    const j = i + delta;
    if (j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    onCambiar({ grupos: lista });
  }

  return (
    <section className="prd-grupo" aria-labelledby="prd-grupo-ficha">
      <h3 id="prd-grupo-ficha" className="prd-grupo-titulo">Ficha del plato y opciones</h3>

      <label className="campo-switch">
        <span className="switch">
          <input type="checkbox" checked={valores.destacado} onChange={(e) => onCambiar({ destacado: e.target.checked })} />
          <span className="switch-riel" />
        </span>
        <span>
          <span className="campo-switch-titulo">
            <Star size={14} aria-hidden style={{ verticalAlign: "-2px" }} /> {valores.destacado ? "Plato destacado" : "Sin destacar"}
          </span>
          <span className="campo-switch-desc">
            Los destacados se presentan aparte en la tienda, con foto grande, y no como una tarjeta más.
          </span>
        </span>
      </label>

      <div className="campo prd-campo">
        <span className="prd-etiqueta-campo">Etiquetas</span>
        <div className="ficha-etiquetas" role="group" aria-label="Etiquetas del plato">
          {ETIQUETAS.map((e) => {
            const activa = valores.etiquetas.includes(e.codigo);
            return (
              <button
                type="button"
                key={e.codigo}
                className={`ficha-etiqueta ${activa ? "activa" : ""}`}
                aria-pressed={activa}
                onClick={() =>
                  onCambiar({
                    etiquetas: activa
                      ? valores.etiquetas.filter((x) => x !== e.codigo)
                      : ETIQUETAS.map((x) => x.codigo).filter((c) => c === e.codigo || valores.etiquetas.includes(c)),
                  })
                }
              >
                {e.nombre}
              </button>
            );
          })}
        </div>
        <p className="campo-ayuda">«Más vendido» no se marca: la tienda lo calcula con las ventas reales.</p>
      </div>

      <div className="prd-dos">
        <ListaDeTextos
          id="pr-ingredientes"
          etiqueta="Ingredientes"
          ayuda="Enter para agregar. Se muestran en la ficha del plato."
          placeholder="Ej: arroz, pollo, papa criolla"
          valores={valores.ingredientes}
          onCambiar={(v) => onCambiar({ ingredientes: v })}
        />
        <ListaDeTextos
          id="pr-alergenos"
          etiqueta="Alérgenos"
          ayuda="Se resaltan para el cliente y en la cocina."
          placeholder="Ej: maní, lácteos, gluten"
          valores={valores.alergenos}
          onCambiar={(v) => onCambiar({ alergenos: v })}
        />
      </div>

      <div className="campo prd-campo">
        <span className="prd-etiqueta-campo">Opciones al pedir</span>
        {elegidos.length > 0 && (
          <ol className="ficha-grupos">
            {elegidos.map((g, i) => (
              <li key={g.id} className="ficha-grupo">
                <span className="ficha-grupo-info">
                  <strong>{g.nombre}</strong>
                  <span>
                    {reglaDeGrupo(g.minimo, g.maximo)} · {g.opciones.map((o) => o.nombre).join(", ")}
                  </span>
                </span>
                <span className="ficha-grupo-acciones">
                  <button type="button" className="btn-icon" aria-label={`Subir ${g.nombre}`} disabled={i === 0} onClick={() => mover(i, -1)}>
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    aria-label={`Bajar ${g.nombre}`}
                    disabled={i === elegidos.length - 1}
                    onClick={() => mover(i, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn-icon peligro"
                    aria-label={`Quitar ${g.nombre}`}
                    onClick={() => onCambiar({ grupos: valores.grupos.filter((x) => x !== g.id) })}
                  >
                    <X size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
        <div className="ficha-grupos-pie">
          <select
            aria-label="Agregar un grupo de opciones"
            value=""
            disabled={disponibles.length === 0}
            onChange={(e) => e.target.value && onCambiar({ grupos: [...valores.grupos, Number(e.target.value)] })}
          >
            <option value="">
              {grupos.length === 0 ? "Todavía no hay grupos de opciones" : disponibles.length === 0 ? "Ya ofrece todos los grupos" : "Agregar un grupo…"}
            </option>
            {disponibles.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nombre} — {reglaDeGrupo(g.minimo, g.maximo)}
              </option>
            ))}
          </select>
          {puedeGestionarGrupos && (
            <button type="button" className="btn secundario sm btn-con-icono" onClick={() => setGestionando(true)}>
              <Settings2 size={14} aria-hidden /> Gestionar grupos
            </button>
          )}
        </div>
        <p className="campo-ayuda">Acompañamientos, términos de cocción, adicionales con precio. El cliente los elige al pedir.</p>
      </div>

      {gestionando && <GruposOpcionesModal onCerrar={() => setGestionando(false)} onCambio={setGrupos} />}
    </section>
  );
}
