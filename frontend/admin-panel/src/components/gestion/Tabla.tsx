import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check, RefreshCw, TriangleAlert, type LucideIcon } from "lucide-react";
import { fechaISO } from "../../utils/fechas";
import { formatoFecha } from "../../utils";
import { EstadoVacio } from "./Gestion";
import "./gestion.css";

/**
 * Sistema de tablas administrativas del panel.
 *
 * Una tabla de gestión se arma así (Pedidos es la referencia):
 *
 *   <section className="panel gestion-modulo">
 *     <CabeceraTabla navegacion={<PestanasTabla …/>} acciones={…principales…} />
 *     <BarraTabla busqueda={…}>…herramientas…</BarraTabla>      ← BarraTabla.tsx
 *     <BarraSeleccion …>…acciones de la selección…</BarraSeleccion>
 *     <BarraActualizando activa={cargando && hayFilas} />
 *     <div className="tabla-scroll gestion-tabla-scroll">
 *       <table className="gestion-tabla">
 *         <thead>… <CasillaSeleccion/> · <ThOrdenable/> · col-acciones …</thead>
 *         <tbody>
 *           FilasEsqueleto | FilaMensaje(ErrorTabla | EstadoVacio) | filas
 *         </tbody>
 *       </table>
 *     </div>
 *     <Paginacion …/>                                             ← Paginacion.tsx
 *   </section>
 *
 * Cada módulo pone sus columnas, filtros, estados (`Pastilla` con su tono) y
 * acciones (`AccionesFila`); el aspecto sale de aquí y de `gestion.css`.
 */

// ---------- Zona A + C: navegación y acciones principales ----------

/**
 * La primera línea del módulo: las pestañas a la izquierda y las acciones
 * principales (Registrar, Crear…) a la derecha. Las herramientas secundarias
 * (filtros, columnas, exportar, actualizar) van debajo, en `BarraTabla`.
 */
export function CabeceraTabla({ navegacion, acciones }: { navegacion?: ReactNode; acciones?: ReactNode }) {
  if (!navegacion && !acciones) return null;
  return (
    <div className="tabla-cab">
      {navegacion && <div className="tabla-cab-nav">{navegacion}</div>}
      {acciones && <div className="tabla-principales">{acciones}</div>}
    </div>
  );
}

export interface Pestana<C extends string> {
  clave: C;
  etiqueta: string;
  icono?: LucideIcon;
  /** Cuántos registros tiene. Se omite si no se conoce sin una consulta más. */
  contador?: number | null;
}

/**
 * Pestañas segmentadas. Teclado como en cualquier `tablist`: flechas para
 * moverse, Inicio/Fin para ir a los extremos; solo la activa es tabulable.
 */
export function PestanasTabla<C extends string>({
  pestanas,
  activa,
  onCambiar,
  etiqueta,
}: {
  pestanas: Pestana<C>[];
  activa: C;
  onCambiar: (clave: C) => void;
  etiqueta: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  function alTeclear(e: KeyboardEvent<HTMLDivElement>) {
    const i = pestanas.findIndex((p) => p.clave === activa);
    let siguiente = -1;
    if (e.key === "ArrowRight") siguiente = (i + 1) % pestanas.length;
    else if (e.key === "ArrowLeft") siguiente = (i - 1 + pestanas.length) % pestanas.length;
    else if (e.key === "Home") siguiente = 0;
    else if (e.key === "End") siguiente = pestanas.length - 1;
    if (siguiente < 0) return;
    e.preventDefault();
    onCambiar(pestanas[siguiente].clave);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[siguiente]?.focus();
  }

  return (
    <div ref={ref} className="tabla-pestanas" role="tablist" aria-label={etiqueta} onKeyDown={alTeclear}>
      {pestanas.map(({ clave, etiqueta: texto, icono: Icono, contador }) => {
        const esActiva = clave === activa;
        return (
          <button
            key={clave}
            type="button"
            role="tab"
            aria-selected={esActiva}
            tabIndex={esActiva ? 0 : -1}
            className={esActiva ? "activa" : ""}
            onClick={() => onCambiar(clave)}
          >
            {Icono && <Icono size={15} aria-hidden="true" />}
            <span>{texto}</span>
            {contador !== undefined && contador !== null && (
              <span className="tabla-pestana-num">{contador.toLocaleString("es-CO")}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Selección ----------

/** La casilla de una celda (`th`/`td.col-check`), con un área táctil de 40px. */
export function CasillaSeleccion({
  marcada,
  indeterminada = false,
  onCambiar,
  etiqueta,
  disabled = false,
}: {
  marcada: boolean;
  indeterminada?: boolean;
  onCambiar: () => void;
  etiqueta: string;
  disabled?: boolean;
}) {
  return (
    <label className="check-area">
      <input
        type="checkbox"
        checked={marcada}
        disabled={disabled}
        ref={(el) => {
          if (el) el.indeterminate = indeterminada && !marcada;
        }}
        onChange={onCambiar}
        aria-label={etiqueta}
      />
    </label>
  );
}

/**
 * La franja de acciones de la selección múltiple. Aparece y se va con una
 * transición; mientras se va conserva la última cifra (no pasa a «0
 * pedidos») y queda `inert` para que el teclado no caiga en botones ocultos.
 */
export function BarraSeleccion({
  cantidad,
  singular,
  plural,
  onQuitar,
  children,
}: {
  cantidad: number;
  /** «pedido seleccionado» */
  singular: string;
  /** «pedidos seleccionados» */
  plural: string;
  onQuitar: () => void;
  /** Los botones de la selección (`btn sm`). */
  children: ReactNode;
}) {
  const visible = cantidad > 0;
  const ultima = useRef(0);
  if (visible) ultima.current = cantidad;
  const mostrada = cantidad || ultima.current;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.inert = !visible;
  }, [visible]);

  return (
    <div ref={ref} className={`gestion-seleccion-wrap ${visible ? "visible" : ""}`} aria-hidden={!visible}>
      <div>
        <div className="gestion-seleccion" role="region" aria-label="Acciones de la selección">
          <div className="gestion-seleccion-info">
            <span className="gestion-seleccion-check" aria-hidden="true">
              <Check size={13} strokeWidth={3} />
            </span>
            <span aria-live="polite">
              <strong>{mostrada.toLocaleString("es-CO")}</strong> {mostrada === 1 ? singular : plural}
            </span>
            <button type="button" className="gestion-seleccion-quitar" onClick={onQuitar}>
              Quitar selección
            </button>
          </div>
          <div className="gestion-seleccion-acciones">{children}</div>
        </div>
      </div>
    </div>
  );
}

// ---------- Estados especiales ----------

/**
 * Línea fina en movimiento sobre la tabla mientras se actualizan registros
 * que ya están a la vista. La carga inicial usa el `Cargador` global y las
 * filas esqueleto; esta línea es para refrescos y búsquedas.
 */
export function BarraActualizando({ activa }: { activa: boolean }) {
  return (
    <div className={`tabla-actualizando ${activa ? "activa" : ""}`} role="progressbar" aria-hidden={!activa} aria-label="Actualizando registros">
      <span />
    </div>
  );
}

const ANCHOS_ESQUELETO = [62, 84, 48, 72, 56, 90, 40];

/**
 * Filas de carga con la forma de la tabla: una barra por columna, de anchos
 * distintos para que no parezca una rejilla vacía.
 */
export function FilasEsqueleto({
  columnas,
  filas = 5,
  casilla = false,
  acciones = false,
}: {
  /** Columnas de datos (sin casilla ni acciones). */
  columnas: number;
  filas?: number;
  casilla?: boolean;
  acciones?: boolean;
}) {
  return (
    <>
      {Array.from({ length: filas }).map((_, f) => (
        <tr key={f} className="fila-esqueleto" aria-hidden="true">
          {casilla && (
            <td className="col-check">
              <span className="esqueleto-casilla skeleton-shimmer" />
            </td>
          )}
          {Array.from({ length: columnas }).map((_, c) => (
            <td key={c}>
              <span
                className="esqueleto-barra skeleton-shimmer"
                style={{ width: `${ANCHOS_ESQUELETO[(c + f * 2) % ANCHOS_ESQUELETO.length]}%` }}
              />
            </td>
          ))}
          {acciones && (
            <td className="col-acciones">
              <span className="esqueleto-acciones">
                <span className="skeleton-shimmer" />
                <span className="skeleton-shimmer" />
              </span>
            </td>
          )}
        </tr>
      ))}
    </>
  );
}

/** Una fila que ocupa todo el ancho: estado vacío, sin resultados o error. */
export function FilaMensaje({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr className="fila-vacia">
      <td colSpan={colSpan}>{children}</td>
    </tr>
  );
}

/** El error de consulta, igual en todas las tablas: qué falló y «Reintentar». */
export function ErrorTabla({ titulo, mensaje, onReintentar }: { titulo: string; mensaje: string; onReintentar?: () => void }) {
  return (
    <EstadoVacio
      tono="error"
      icono={<TriangleAlert size={20} />}
      titulo={titulo}
      texto={mensaje}
      accion={
        onReintentar && (
          <button type="button" className="btn secundario sm" onClick={onReintentar}>
            <RefreshCw size={14} /> Reintentar
          </button>
        )
      }
    />
  );
}

// ---------- Celdas ----------

/** Identificador: «#» tenue y el número destacado, en cifras tabulares. */
export function CeldaId({ id }: { id: number | string }) {
  return (
    <span className="celda-id">
      <span className="celda-id-marca" aria-hidden="true">
        #
      </span>
      {id}
    </span>
  );
}

/** Fecha y hora: el día como dato principal y la hora como secundario. */
export function CeldaFecha({ iso, conHora = true }: { iso: string | null | undefined; conHora?: boolean }) {
  const texto = fechaISO(iso, conHora);
  if (!iso || texto === "—") return <span className="celda-tenue">—</span>;
  const [dia, hora] = texto.split(" ");
  return (
    <time className="celda-fecha" dateTime={iso} title={formatoFecha(iso)}>
      {dia}
      {hora && <span className="celda-fecha-hora">{hora}</span>}
    </time>
  );
}
