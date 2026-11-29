import { AlertTriangle, ArrowLeft, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  actualizarGrupoOpciones,
  crearGrupoOpciones,
  eliminarGrupoOpciones,
  obtenerGruposOpciones,
} from "../../api/opciones";
import { Modal } from "../../components/Modal";
import type { GrupoOpciones } from "../../types";
import { extraerMensajeError, formatoPrecio } from "../../utils";
import { alertaError, confirmarEliminar } from "../../utils/alertas";

interface Props {
  onCerrar: () => void;
  /** Algo cambió: quien abrió el modal recarga su lista de grupos. */
  onCambio: (grupos: GrupoOpciones[]) => void;
}

interface FilaOpcion {
  id?: number;
  nombre: string;
  precio_extra: string;
}

interface Borrador {
  id?: number;
  nombre: string;
  minimo: number;
  maximo: number;
  opciones: FilaOpcion[];
}

const NUEVO: Borrador = { nombre: "", minimo: 0, maximo: 1, opciones: [{ nombre: "", precio_extra: "0" }] };

/** Cómo se le explica al comensal lo que puede elegir. */
export function reglaDeGrupo(minimo: number, maximo: number): string {
  if (minimo === 0 && maximo === 1) return "Opcional · elige una";
  if (minimo === 0) return `Opcional · hasta ${maximo}`;
  if (minimo === maximo) return minimo === 1 ? "Obligatorio · elige una" : `Obligatorio · elige ${minimo}`;
  return `Obligatorio · de ${minimo} a ${maximo}`;
}

/**
 * Los grupos de opciones del negocio: «Acompañamiento», «Término», «Adicionales».
 *
 * Un grupo se define una vez y lo ofrecen varios productos. Por eso se
 * administra aquí y no dentro de cada producto: cambiar el precio del
 * aguacate adicional lo cambia en todos los platos que lo ofrecen.
 */
export function GruposOpcionesModal({ onCerrar, onCambio }: Props) {
  const [grupos, setGrupos] = useState<GrupoOpciones[]>([]);
  const [cargando, setCargando] = useState(true);
  const [editando, setEditando] = useState<Borrador | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function cargar() {
    setCargando(true);
    obtenerGruposOpciones()
      .then((lista) => {
        setGrupos(lista);
        onCambio(lista);
      })
      .catch((err) => setError(extraerMensajeError(err, "No se pudieron cargar los grupos.")))
      .finally(() => setCargando(false));
  }
  useEffect(cargar, []); // eslint-disable-line react-hooks/exhaustive-deps

  function editar(g: GrupoOpciones) {
    setError(null);
    setEditando({
      id: g.id,
      nombre: g.nombre,
      minimo: g.minimo,
      maximo: g.maximo,
      opciones: g.opciones.map((o) => ({ id: o.id, nombre: o.nombre, precio_extra: o.precio_extra })),
    });
  }

  async function eliminar(g: GrupoOpciones) {
    if (!(await confirmarEliminar(`¿Eliminar el grupo «${g.nombre}»?`))) return;
    try {
      await eliminarGrupoOpciones(g.id);
      cargar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo eliminar el grupo."));
    }
  }

  function cambiarOpcion(i: number, cambios: Partial<FilaOpcion>) {
    setEditando((b) => b && { ...b, opciones: b.opciones.map((o, j) => (j === i ? { ...o, ...cambios } : o)) });
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando || guardando) return;
    const opciones = editando.opciones
      .map((o) => ({ ...o, nombre: o.nombre.trim(), precio_extra: o.precio_extra.trim() || "0" }))
      .filter((o) => o.nombre);
    if (!editando.nombre.trim()) return setError("Escribe el nombre del grupo.");
    if (editando.maximo < 1) return setError("El grupo debe dejar elegir al menos una opción.");
    if (editando.minimo > editando.maximo) return setError("No puede exigir más opciones de las que deja elegir.");
    if (opciones.length < Math.max(editando.minimo, 1)) return setError("Agrega las opciones que se pueden elegir.");

    const payload = { nombre: editando.nombre.trim(), minimo: editando.minimo, maximo: editando.maximo, opciones };
    setGuardando(true);
    setError(null);
    try {
      if (editando.id) await actualizarGrupoOpciones(editando.id, payload);
      else await crearGrupoOpciones(payload);
      setEditando(null);
      cargar();
    } catch (err) {
      setError(extraerMensajeError(err, "No se pudo guardar el grupo."));
    } finally {
      setGuardando(false);
    }
  }

  const footer = editando ? (
    <>
      <button type="button" className="btn secundario btn-con-icono" onClick={() => setEditando(null)} disabled={guardando}>
        <ArrowLeft size={15} aria-hidden /> Volver
      </button>
      <button type="submit" form="form-grupo" className="btn primario" disabled={guardando} aria-busy={guardando}>
        {guardando ? "Guardando…" : "Guardar grupo"}
      </button>
    </>
  ) : (
    <button className="btn secundario" onClick={onCerrar}>
      Cerrar
    </button>
  );

  return (
    <Modal
      amplio
      medio
      titulo={editando ? (editando.id ? "Editar grupo" : "Nuevo grupo de opciones") : "Grupos de opciones"}
      subtitulo={
        editando
          ? "Lo que el cliente elige al pedir: acompañamientos, términos, adicionales."
          : "Se definen una vez y se ofrecen en los productos que quieras."
      }
      onCerrar={onCerrar}
      footer={footer}
    >
      {error && (
        <div className="error-box" role="alert">
          <AlertTriangle size={15} style={{ marginRight: ".4rem", verticalAlign: "-2px" }} />
          {error}
        </div>
      )}

      {editando ? (
        <form id="form-grupo" className="grupo-editor" onSubmit={guardar} noValidate>
          <div className="campo prd-campo">
            <label htmlFor="go-nombre">Nombre del grupo</label>
            <input
              id="go-nombre"
              autoFocus
              maxLength={80}
              value={editando.nombre}
              placeholder="Ej: Acompañamiento, Término de la carne, Adicionales"
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })}
            />
          </div>

          <div className="prd-dos">
            <div className="campo prd-campo">
              <label htmlFor="go-minimo">Mínimo que debe elegir</label>
              <input
                id="go-minimo"
                type="number"
                min={0}
                max={20}
                value={editando.minimo}
                onChange={(e) => setEditando({ ...editando, minimo: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
            <div className="campo prd-campo">
              <label htmlFor="go-maximo">Máximo que puede elegir</label>
              <input
                id="go-maximo"
                type="number"
                min={1}
                max={20}
                value={editando.maximo}
                onChange={(e) => setEditando({ ...editando, maximo: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
          </div>
          <p className="campo-ayuda">Así lo verá el cliente: <strong>{reglaDeGrupo(editando.minimo, editando.maximo)}</strong></p>

          <fieldset className="grupo-opciones">
            <legend>Opciones</legend>
            {editando.opciones.map((o, i) => (
              <div className="grupo-opcion" key={o.id ?? `n${i}`}>
                <input
                  aria-label={`Nombre de la opción ${i + 1}`}
                  maxLength={80}
                  value={o.nombre}
                  placeholder="Ej: Papa criolla"
                  onChange={(e) => cambiarOpcion(i, { nombre: e.target.value })}
                />
                <div className="grupo-opcion-precio">
                  <span aria-hidden>+$</span>
                  <input
                    aria-label={`Precio extra de la opción ${i + 1}`}
                    inputMode="decimal"
                    value={o.precio_extra}
                    onChange={(e) => cambiarOpcion(i, { precio_extra: e.target.value.replace(/[^\d.]/g, "") })}
                  />
                </div>
                <button
                  type="button"
                  className="btn-icon peligro"
                  aria-label={`Quitar la opción ${o.nombre || i + 1}`}
                  onClick={() => setEditando({ ...editando, opciones: editando.opciones.filter((_, j) => j !== i) })}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn secundario sm"
              onClick={() => setEditando({ ...editando, opciones: [...editando.opciones, { nombre: "", precio_extra: "0" }] })}
            >
              <Plus size={14} /> Agregar opción
            </button>
            <p className="campo-ayuda">
              Quitar una opción no la borra de los pedidos que ya la llevaron: deja de ofrecerse.
            </p>
          </fieldset>
        </form>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "1rem" }}>
            <button className="btn primario sm" onClick={() => (setError(null), setEditando({ ...NUEVO }))}>
              <Plus size={14} /> Nuevo grupo
            </button>
          </div>
          {cargando ? (
            <div className="vacio">Cargando…</div>
          ) : grupos.length === 0 ? (
            <div className="vacio">Todavía no hay grupos. Crea el primero: por ejemplo, «Acompañamiento».</div>
          ) : (
            <div className="mini-lista">
              {grupos.map((g) => (
                <div className="categoria-fila" key={g.id}>
                  <div className="categoria-fila-info">
                    <span className="nombre">{g.nombre}</span>
                    <span className="meta">
                      {reglaDeGrupo(g.minimo, g.maximo)} ·{" "}
                      {g.opciones
                        .map((o) => (Number(o.precio_extra) > 0 ? `${o.nombre} (+${formatoPrecio(o.precio_extra)})` : o.nombre))
                        .join(", ")}
                      {g.num_productos > 0 && ` · en ${g.num_productos} ${g.num_productos === 1 ? "producto" : "productos"}`}
                    </span>
                  </div>
                  <div className="acciones">
                    <button className="btn-icon editar" onClick={() => editar(g)} aria-label={`Editar ${g.nombre}`}>
                      <Pencil size={15} />
                    </button>
                    <button className="btn-icon peligro" onClick={() => eliminar(g)} aria-label={`Eliminar ${g.nombre}`}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
