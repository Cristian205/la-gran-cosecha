import { Filter, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { normalizarTexto } from "../../utils";
import { AccionRedonda } from "./BarraTabla";
import { fechaISO } from "../../utils/fechas";

/**
 * Filtros por columna: un botón «Filtros» junto a «Columnas» que despliega,
 * bajo cada encabezado, el filtro de esa columna. Reemplaza los filtros
 * rápidos sueltos de la barra: cada filtro vive debajo de lo que filtra.
 *
 * Cada vista declara, por clave de columna, qué tipo de filtro lleva:
 *
 * - `texto`: contiene (sin tildes ni mayúsculas).
 * - `opciones`: un combobox con valores cerrados (WhatsApp, rol, estado…).
 * - `numero`: «al menos» este valor.
 * - `fecha`: empieza por lo escrito, en el mismo formato ISO de la tabla:
 *   «2026» filtra el año, «2026-09» el mes y «2026-09-01» el día.
 *
 * El filtrado es en el navegador, sobre la lista que la vista ya tiene.
 */
export type DefFiltro<T> =
  | { tipo: "texto"; valor: (fila: T) => string; placeholder?: string }
  | { tipo: "opciones"; valor: (fila: T) => string; opciones: { valor: string; etiqueta: string }[] }
  | { tipo: "numero"; valor: (fila: T) => number }
  | { tipo: "fecha"; valor: (fila: T) => string | null | undefined };

export type DefsFiltros<T> = Partial<Record<string, DefFiltro<T>>>;

function coincide<T>(def: DefFiltro<T>, fila: T, buscado: string): boolean {
  switch (def.tipo) {
    case "texto":
      return normalizarTexto(def.valor(fila) ?? "").includes(normalizarTexto(buscado));
    case "opciones":
      return def.valor(fila) === buscado;
    case "numero": {
      const minimo = Number(buscado.replace(",", "."));
      return Number.isNaN(minimo) || def.valor(fila) >= minimo;
    }
    case "fecha": {
      const iso = def.valor(fila);
      return Boolean(iso) && fechaISO(iso).startsWith(buscado.trim());
    }
  }
}

export function useFiltrosColumna<T>(defs: DefsFiltros<T>) {
  const [abiertos, setAbiertos] = useState(false);
  const [valores, setValores] = useState<Record<string, string>>({});

  const activos = useMemo(
    () => Object.entries(valores).filter(([clave, v]) => v.trim() && defs[clave]).length,
    [valores, defs]
  );

  const cambiar = useCallback((clave: string, valor: string) => {
    setValores((prev) => ({ ...prev, [clave]: valor }));
  }, []);

  const limpiar = useCallback(() => setValores({}), []);

  const aplicar = useCallback(
    (lista: T[]) => {
      const vigentes = Object.entries(valores).filter(([clave, v]) => v.trim() && defs[clave]);
      if (vigentes.length === 0) return lista;
      return lista.filter((fila) => vigentes.every(([clave, v]) => coincide(defs[clave]!, fila, v)));
    },
    [valores, defs]
  );

  return {
    abiertos,
    alternar: () => setAbiertos((a) => !a),
    abrir: () => setAbiertos(true),
    valores,
    cambiar,
    limpiar,
    activos,
    aplicar,
  };
}

export function BotonFiltros({
  abiertos,
  activos,
  onAlternar,
}: {
  abiertos: boolean;
  activos: number;
  onAlternar: () => void;
}) {
  return (
    <button
      type="button"
      className={`btn-filtros ${abiertos ? "abierto" : ""} ${activos ? "con-valor" : ""}`}
      aria-pressed={abiertos}
      onClick={onAlternar}
    >
      <Filter size={15} aria-hidden="true" /> Filtros
      {activos > 0 && (
        <span className="btn-filtros-num" aria-label={`${activos} activos`}>
          {activos}
        </span>
      )}
    </button>
  );
}

/**
 * La fila de filtros, dentro del `<thead>` y alineada columna por columna.
 * `antes` y `despues` son las celdas que no se filtran (casillas, acciones).
 */
export function FilaFiltros<T>({
  columnas,
  defs,
  etiquetas,
  valores,
  onCambiar,
  antes = 0,
  despues = 1,
}: {
  columnas: string[];
  defs: DefsFiltros<T>;
  etiquetas: Record<string, string>;
  valores: Record<string, string>;
  onCambiar: (clave: string, valor: string) => void;
  antes?: number;
  despues?: number;
}) {
  return (
    <tr className="fila-filtros">
      {Array.from({ length: antes }).map((_, i) => (
        <th key={`antes-${i}`} aria-hidden="true" />
      ))}
      {columnas.map((clave) => {
        const def = defs[clave];
        const valor = valores[clave] ?? "";
        const etiqueta = `Filtrar ${etiquetas[clave]?.toLowerCase() ?? clave}`;
        if (!def) return <th key={clave} aria-hidden="true" />;
        return (
          <th key={clave}>
            <CampoFiltro def={def} valor={valor} etiqueta={etiqueta} nombre={etiquetas[clave] ?? clave} onCambiar={(v) => onCambiar(clave, v)} />
          </th>
        );
      })}
      {Array.from({ length: despues }).map((_, i) => (
        <th key={`despues-${i}`} aria-hidden="true" />
      ))}
    </tr>
  );
}

/** El control de un filtro (texto, opciones, número o fecha). Lo usan la fila bajo los encabezados y el menú. */
function CampoFiltro<T>({
  def,
  valor,
  etiqueta,
  nombre,
  onCambiar,
}: {
  def: DefFiltro<T>;
  valor: string;
  etiqueta: string;
  nombre: string;
  onCambiar: (valor: string) => void;
}) {
  return (
    <div className={`filtro-col ${valor ? "con-valor" : ""}`}>
      {def.tipo === "opciones" ? (
        <select value={valor} onChange={(e) => onCambiar(e.target.value)} aria-label={etiqueta}>
          <option value="">Todos</option>
          {def.opciones.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.etiqueta}
            </option>
          ))}
        </select>
      ) : (
        <input
          type="search"
          inputMode={def.tipo === "numero" ? "decimal" : def.tipo === "fecha" ? "numeric" : undefined}
          value={valor}
          placeholder={
            def.tipo === "numero"
              ? "Mín."
              : def.tipo === "fecha"
                ? "AAAA-MM-DD"
                : def.placeholder ?? "Contiene…"
          }
          onChange={(e) => onCambiar(e.target.value)}
          aria-label={etiqueta}
        />
      )}
      {valor && def.tipo !== "opciones" && (
        <button type="button" className="filtro-col-limpiar" onClick={() => onCambiar("")} aria-label={`Quitar el filtro de ${nombre}`}>
          <X size={12} />
        </button>
      )}
    </div>
  );
}

/**
 * Todos los filtros de una tabla en UN botón: despliega un panel con los
 * filtros por columna (y, si la vista los tiene, otros como el segmento en
 * `antes`). La barra queda en una sola línea.
 */
export function MenuFiltros<T>({
  columnas,
  defs,
  etiquetas,
  valores,
  onCambiar,
  activos,
  onLimpiar,
  antes,
}: {
  /** Orden de los campos; solo se muestran los que tienen filtro definido. */
  columnas: string[];
  defs: DefsFiltros<T>;
  etiquetas: Record<string, string>;
  valores: Record<string, string>;
  onCambiar: (clave: string, valor: string) => void;
  /** Cuántos filtros hay aplicados, contando los de `antes`. */
  activos: number;
  onLimpiar: () => void;
  antes?: ReactNode;
}) {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    function alClicFuera(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false);
    }
    function alTeclear(e: KeyboardEvent) {
      if (e.key === "Escape") setAbierto(false);
    }
    document.addEventListener("mousedown", alClicFuera);
    document.addEventListener("keydown", alTeclear);
    return () => {
      document.removeEventListener("mousedown", alClicFuera);
      document.removeEventListener("keydown", alTeclear);
    };
  }, [abierto]);

  const conFiltro = columnas.filter((c) => defs[c]);

  return (
    <div className="menu-filtros" ref={ref}>
      <AccionRedonda
        icono={Filter}
        etiqueta="Filtros"
        onClick={() => setAbierto((a) => !a)}
        activa={abierto}
        contador={activos}
        ariaLabel={activos > 0 ? `Filtros (${activos} aplicados)` : "Filtros"}
        extra={{ "aria-expanded": abierto, "aria-haspopup": "dialog" }}
      />
      {abierto && (
        <div className="menu-filtros-panel" role="dialog" aria-label="Filtros">
          {antes}
          {conFiltro.length > 0 && (
          <div className="menu-filtros-campos">
            {conFiltro.map((clave) => {
              const nombre = etiquetas[clave] ?? clave;
              const valor = valores[clave] ?? "";
              return (
                <div key={clave} className="menu-filtros-campo">
                  <span aria-hidden="true">{nombre}</span>
                  <CampoFiltro
                    def={defs[clave]!}
                    valor={valor}
                    etiqueta={`Filtrar ${nombre.toLowerCase()}`}
                    nombre={nombre}
                    onCambiar={(v) => onCambiar(clave, v)}
                  />
                </div>
              );
            })}
          </div>
          )}
          <div className="menu-filtros-pie">
            <button type="button" className="btn-limpiar" onClick={onLimpiar} disabled={activos === 0}>
              <X size={14} /> Limpiar filtros
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
