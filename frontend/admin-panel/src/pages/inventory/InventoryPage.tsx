import { useEffect, useMemo, useState } from "react";
import { AccionesFila, type AccionFila } from "../../components/gestion/Gestion";
import { Paginacion, usePaginacion } from "../../components/gestion/Paginacion";
import {
  ArrowLeftRight,
  Boxes,
  ClipboardCheck,
  History,
  PackagePlus,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  obtenerExistencias,
  obtenerUbicaciones,
  type Existencia,
  type Ubicacion,
} from "../../api/inventario";
import { useAuth } from "../../auth/AuthContext";
import { extraerMensajeError, tienePermiso } from "../../utils";
import { alertaError } from "../../utils/alertas";
import { KardexModal } from "./KardexModal";
import { MovimientoModal, type Operacion } from "./MovimientoModal";
import HeroVista from "../../components/HeroVista";
import { MenuFiltros } from "../../components/gestion/FiltrosColumna";
import { AccionRedonda, BarraTabla, BotonExportarExcel } from "../../components/gestion/BarraTabla";

const PUEDE_MOVER = "inventory.change_existencia";

/**
 * La pantalla de existencias.
 *
 * Muestra tres números por fila y no uno, porque los tres son distintos y
 * confundirlos es lo que hace que un negocio prometa lo que no puede entregar:
 *
 *   hay          lo que está físicamente en la estantería
 *   reservado    lo comprometido en pedidos que aún no han salido
 *   disponible   lo único que se puede prometer a un cliente nuevo
 *
 * El que manda es `disponible`, así que va destacado y es por el que se ordena
 * al buscar problemas.
 */
type Filtro = "todos" | "sin_stock" | "reservado";

const OPCIONES_FILTRO: { valor: Filtro; etiqueta: string }[] = [
  { valor: "todos", etiqueta: "Todos" },
  { valor: "sin_stock", etiqueta: "Sin disponible" },
  { valor: "reservado", etiqueta: "Con reservas" },
];

export function InventoryPage() {
  const { usuario } = useAuth();
  const puedeMover = tienePermiso(usuario, PUEDE_MOVER);

  const [existencias, setExistencias] = useState<Existencia[]>([]);
  const [ubicaciones, setUbicaciones] = useState<Ubicacion[]>([]);
  const [ubicacionActiva, setUbicacionActiva] = useState<number | "">("");
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [cargando, setCargando] = useState(true);

  const [operando, setOperando] = useState<{ op: Operacion; fila: Existencia } | null>(null);
  const [viendoKardex, setViendoKardex] = useState<Existencia | null>(null);

  async function cargar() {
    setCargando(true);
    try {
      const [filas, sitios] = await Promise.all([
        obtenerExistencias(
          ubicacionActiva === "" ? undefined : { ubicacion: ubicacionActiva }
        ),
        obtenerUbicaciones(),
      ]);
      setExistencias(filas);
      setUbicaciones(sitios);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo cargar el inventario."));
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ubicacionActiva]);

  const vista = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return existencias.filter((e) => {
      if (
        texto &&
        !e.producto_nombre.toLowerCase().includes(texto) &&
        !e.producto_codigo.toLowerCase().includes(texto)
      ) {
        return false;
      }
      if (filtro === "sin_stock") return Number(e.disponible) <= 0;
      if (filtro === "reservado") return Number(e.reservada) > 0;
      return true;
    });
  }, [existencias, busqueda, filtro]);
  const pag = usePaginacion(vista, "inventario", [busqueda, filtro]);

  const kpis = useMemo(() => {
    const agotados = existencias.filter((e) => Number(e.disponible) <= 0).length;
    const reservadas = existencias.reduce((suma, e) => suma + Number(e.reservada), 0);
    return { referencias: existencias.length, agotados, reservadas };
  }, [existencias]);

  const hayFiltros = busqueda.trim() !== "" || filtro !== "todos" || ubicacionActiva !== "";

  // Las tres de todos los días van como botón; el traslado, que solo existe
  // si el negocio tiene más de una bodega, al menú: así la columna mide lo
  // mismo tenga una ubicación o diez.
  const variasUbicaciones = ubicaciones.filter((u) => u.activa).length > 1;

  function accionesDe(e: Existencia): AccionFila[] {
    const lista: AccionFila[] = [];
    if (puedeMover) {
      lista.push({
        clave: "entrada",
        tono: "exito",
        etiqueta: "Registrar entrada",
        aria: `Registrar una entrada de ${e.producto_nombre}`,
        icono: <PackagePlus size={15} />,
        onSeleccionar: () => setOperando({ op: "entrada", fila: e }),
      });
      lista.push({
        clave: "ajuste",
        tono: "editar",
        etiqueta: "Ajustar por conteo",
        aria: `Ajustar por conteo ${e.producto_nombre}`,
        icono: <ClipboardCheck size={15} />,
        onSeleccionar: () => setOperando({ op: "ajuste", fila: e }),
      });
    }
    lista.push({
      clave: "historial",
      tono: "info",
      etiqueta: "Ver historial",
      aria: `Ver el historial de ${e.producto_nombre}`,
      icono: <History size={15} />,
      onSeleccionar: () => setViendoKardex(e),
    });
    if (puedeMover && variasUbicaciones) {
      lista.push({
        clave: "traslado",
        tono: "copiar",
        etiqueta: "Trasladar a otra ubicación",
        aria: `Trasladar ${e.producto_nombre} a otra ubicación`,
        icono: <ArrowLeftRight size={15} />,
        onSeleccionar: () => setOperando({ op: "traslado", fila: e }),
      });
    }
    return lista;
  }

  function limpiar() {
    setBusqueda("");
    setFiltro("todos");
    setUbicacionActiva("");
  }

  function alTerminar() {
    setOperando(null);
    void cargar();
  }

  return (
    <>
      <HeroVista
        titulo="Inventario"
        kpis={
          <div className="stats-grid">
            <div className="stat dark">
              <div
                className="stat-icono"
                style={{ background: "var(--gris-claro)", color: "var(--dark)" }}
              >
                <Boxes size={18} />
              </div>
              <div className="label">Referencias con existencias</div>
              <div className="valor">{kpis.referencias}</div>
            </div>
            <div className="stat amber">
              <div
                className="stat-icono"
                style={{ background: "var(--ambar-claro)", color: "var(--ambar-texto)" }}
              >
                <TriangleAlert size={18} />
              </div>
              <div className="label">Sin disponible</div>
              <div className="valor">{kpis.agotados}</div>
              <div className="pie">No se pueden prometer a un cliente nuevo</div>
            </div>
            <div className="stat azul">
              <div
                className="stat-icono"
                style={{ background: "var(--azul-claro)", color: "var(--azul-texto)" }}
              >
                <ClipboardCheck size={18} />
              </div>
              <div className="label">Unidades reservadas</div>
              <div className="valor">{kpis.reservadas.toLocaleString("es-CO")}</div>
              <div className="pie">Apartadas en pedidos sin entregar</div>
            </div>
          </div>
        }
        descripcion="Existencias por producto y ubicación, entradas, salidas y alertas de stock."
      />

      <div className="contenido">

        <div className="panel">
          {/* Una sola línea: el buscador y, a la derecha, las acciones. */}
          <BarraTabla
            busqueda={{
              valor: busqueda,
              onCambiar: setBusqueda,
              placeholder: "Buscar por nombre o código…",
              etiqueta: "Buscar existencias",
            }}
            izquierda={
              hayFiltros && (
                <button type="button" className="btn-limpiar" onClick={limpiar}>
                  <X size={14} /> Limpiar filtros
                </button>
              )
            }
          >
            <MenuFiltros
              columnas={[]}
              defs={{}}
              etiquetas={{}}
              valores={{}}
              onCambiar={() => undefined}
              activos={(filtro !== "todos" ? 1 : 0) + (ubicacionActiva !== "" ? 1 : 0)}
              onLimpiar={() => {
                setFiltro("todos");
                setUbicacionActiva("");
              }}
              antes={
                <>
                  <div className="menu-filtros-grupo">
                    <span className="menu-filtros-titulo" id="inventario-existencias">Existencias</span>
                    <div className="menu-filtros-opciones" role="radiogroup" aria-labelledby="inventario-existencias">
                      {OPCIONES_FILTRO.map((o) => (
                        <button
                          key={o.valor}
                          type="button"
                          role="radio"
                          aria-checked={filtro === o.valor}
                          className={filtro === o.valor ? "activo" : ""}
                          onClick={() => setFiltro(o.valor)}
                        >
                          {o.etiqueta}
                        </button>
                      ))}
                    </div>
                  </div>
                  {ubicaciones.length > 1 && (
                    <div className="menu-filtros-grupo">
                      <span className="menu-filtros-titulo">Ubicación</span>
                      <select
                        className={`select-filtro ${ubicacionActiva !== "" ? "con-valor" : ""}`}
                        value={ubicacionActiva}
                        onChange={(e) => setUbicacionActiva(e.target.value ? Number(e.target.value) : "")}
                        aria-label="Filtrar por ubicación"
                      >
                        <option value="">Todas las ubicaciones</option>
                        {ubicaciones.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              }
            />
            <BotonExportarExcel
              titulo="Inventario"
              archivo="inventario"
              columnas={[
                { clave: "producto", etiqueta: "Producto", valor: (e) => e.producto_nombre },
                { clave: "codigo", etiqueta: "Código", valor: (e) => e.producto_codigo },
                { clave: "ubicacion", etiqueta: "Ubicación", valor: (e) => e.ubicacion_nombre },
                { clave: "hay", etiqueta: "Hay", tipo: "numero", valor: (e) => Number(e.cantidad) },
                { clave: "reservado", etiqueta: "Reservado", tipo: "numero", valor: (e) => Number(e.reservada) },
                { clave: "disponible", etiqueta: "Disponible", tipo: "numero", valor: (e) => Number(e.disponible) },
              ]}
              filas={vista}
              notas={hayFiltros ? "Lista filtrada, tal como se ve en el panel." : ""}
              disabled={cargando}
            />
            <AccionRedonda
              icono={RefreshCw}
              etiqueta="Actualizar"
              ariaLabel="Actualizar inventario"
              onClick={() => void cargar()}
              disabled={cargando}
              girando={cargando}
            />
          </BarraTabla>

          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Ubicación</th>
                  <th style={{ textAlign: "right" }}>Hay</th>
                  <th style={{ textAlign: "right" }}>Reservado</th>
                  <th style={{ textAlign: "right" }}>Disponible</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {cargando ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={6}>
                        <div
                          className="skeleton-line skeleton-shimmer en-celda"
                          style={{ width: `${72 - i * 6}%` }}
                        />
                      </td>
                    </tr>
                  ))
                ) : vista.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="vacio">
                      {existencias.length === 0
                        ? "Todavía no hay existencias. Activa «controla stock» en un producto y registra su entrada."
                        : "Sin existencias que coincidan con los filtros"}
                    </td>
                  </tr>
                ) : (
                  pag.visibles.map((e) => {
                    const disponible = Number(e.disponible);
                    return (
                      <tr key={e.id}>
                        <td>
                          <strong>{e.producto_nombre}</strong>
                          <br />
                          <span className="pres-mas">{e.producto_codigo}</span>
                        </td>
                        <td>{e.ubicacion_nombre}</td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {e.cantidad}
                        </td>
                        <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {Number(e.reservada) > 0 ? e.reservada : "—"}
                        </td>
                        <td
                          style={{
                            textAlign: "right",
                            fontVariantNumeric: "tabular-nums",
                            fontWeight: 600,
                            color: disponible <= 0 ? "var(--rojo-texto)" : undefined,
                          }}
                        >
                          {e.disponible}
                        </td>
                        <td className="col-acciones">
                          <AccionesFila
                            etiqueta={`Más acciones de ${e.producto_nombre}`}
                            acciones={accionesDe(e)}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <Paginacion {...pag} etiqueta="referencias" />
        </div>
      </div>

      {operando && (
        <MovimientoModal
          operacion={operando.op}
          existencia={operando.fila}
          ubicaciones={ubicaciones}
          onCerrar={() => setOperando(null)}
          onHecho={alTerminar}
        />
      )}

      {viendoKardex && (
        <KardexModal existencia={viendoKardex} onCerrar={() => setViendoKardex(null)} />
      )}
    </>
  );
}
