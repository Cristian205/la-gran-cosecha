import { CheckCircle2, PackagePlus, RefreshCw, X, XCircle } from "lucide-react";
import { Paginacion, usePaginacion } from "../components/gestion/Paginacion";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  obtenerCategorias,
  obtenerProductosPendientes,
  obtenerUnidades,
  rechazarProductoPendiente,
} from "../api/resources";
import { PendingProductApprovalModal } from "./products/PendingProductApprovalModal";
import { Tooltip } from "../components/Tooltip";
import { ColumnPickerButton } from "../components/ColumnPickerButton";
import { MenuFiltros, useFiltrosColumna, type DefsFiltros } from "../components/gestion/FiltrosColumna";
import { AccionRedonda, BarraTabla, BotonExportarExcel, type ColumnaExportable } from "../components/gestion/BarraTabla";
import { ThOrdenable } from "../components/ThOrdenable";
import { useColumnas } from "../hooks/useColumnas";
import { useOrdenTabla, type ExtractoresOrden } from "../hooks/useOrdenTabla";
import type { Categoria, ProductoPendiente, UnidadMedida } from "../types";
import { extraerMensajeError, normalizarTexto } from "../utils";
import { fechaISO } from "../utils/fechas";
import { alertaError, confirmarRechazo } from "../utils/alertas";
import HeroVista from "../components/HeroVista";

const DEFINICIONES_PENDIENTES: Record<string, { etiqueta: string; render: (p: ProductoPendiente) => ReactNode }> = {
  producto: { etiqueta: "Producto", render: (p) => p.nombre_personalizado },
  cantidad: { etiqueta: "Cantidad", render: (p) => `${p.cantidad} ${p.unidad_nombre || "unid."}` },
  categoria: { etiqueta: "Categoría", render: (p) => p.categoria_nombre || "—" },
  pedido: { etiqueta: "Pedido", render: (p) => `#${p.pedido}` },
  cliente: { etiqueta: "Cliente", render: (p) => p.cliente_nombre || "—" },
  fecha: { etiqueta: "Fecha", render: (p) => fechaISO(p.fecha_modificacion, true) },
};
const CLAVES_PENDIENTES = Object.keys(DEFINICIONES_PENDIENTES);
const ETIQUETAS_PENDIENTES = Object.fromEntries(
  Object.entries(DEFINICIONES_PENDIENTES).map(([clave, def]) => [clave, def.etiqueta])
);

const EXTRACTORES_PENDIENTES: ExtractoresOrden<ProductoPendiente> = {
  producto: (p) => p.nombre_personalizado,
  cantidad: (p) => parseFloat(p.cantidad),
  categoria: (p) => p.categoria_nombre,
  pedido: (p) => p.pedido,
  cliente: (p) => p.cliente_nombre,
  fecha: (p) => p.fecha_modificacion,
};

/** Valor de cada columna en el Excel. */
const EXPORTAR_PENDIENTES: Record<string, Omit<ColumnaExportable<ProductoPendiente>, "clave" | "etiqueta">> = {
  producto: { valor: (p) => p.nombre_personalizado },
  cantidad: { valor: (p) => `${p.cantidad} ${p.unidad_nombre || "unid."}` },
  categoria: { valor: (p) => p.categoria_nombre || "" },
  pedido: { tipo: "numero", valor: (p) => p.pedido },
  cliente: { valor: (p) => p.cliente_nombre || "" },
  fecha: { valor: (p) => fechaISO(p.fecha_modificacion, true) },
};

/** El filtro de cada columna (botón «Filtros»). */
const FILTROS_PENDIENTES: DefsFiltros<ProductoPendiente> = {
  producto: { tipo: "texto", valor: (p) => p.nombre_personalizado ?? "" },
  categoria: { tipo: "texto", valor: (p) => p.categoria_nombre ?? "" },
  pedido: { tipo: "texto", valor: (p) => String(p.pedido), placeholder: "N.º…" },
  cliente: { tipo: "texto", valor: (p) => p.cliente_nombre ?? "" },
  fecha: { tipo: "fecha", valor: (p) => p.fecha_modificacion },
};

export function PendingProductsPage() {
  const filtros = useFiltrosColumna(FILTROS_PENDIENTES);
  const [pendientes, setPendientes] = useState<ProductoPendiente[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [unidades, setUnidades] = useState<UnidadMedida[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [aprobando, setAprobando] = useState<ProductoPendiente | null>(null);
  const [rechazandoId, setRechazandoId] = useState<number | null>(null);
  const {
    estado: columnasEstado,
    visibles: columnasVisibles,
    alternar: alternarColumna,
    mover: moverColumna,
    restablecer: restablecerColumnas,
  } = useColumnas("productos-pendientes", CLAVES_PENDIENTES);
  const { columna: columnaOrden, direccion: direccionOrden, alternarColumna: ordenarPorColumna, ordenar } =
    useOrdenTabla<ProductoPendiente>();

  function cargar() {
    setCargando(true);
    obtenerProductosPendientes()
      .then(setPendientes)
      .finally(() => setCargando(false));
  }

  useEffect(() => {
    cargar();
    obtenerCategorias().then(setCategorias);
    obtenerUnidades().then(setUnidades);
  }, []);

  async function rechazar(p: ProductoPendiente) {
    const confirmado = await confirmarRechazo(
      `¿Rechazar "${p.nombre_personalizado}"?`,
      `Seguirá apareciendo en el pedido #${p.pedido}, pero no se agregará al catálogo.`
    );
    if (!confirmado) return;
    setRechazandoId(p.id);
    try {
      await rechazarProductoPendiente(p.id);
      cargar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo rechazar el producto."));
    } finally {
      setRechazandoId(null);
    }
  }

  // La búsqueda filtra en el navegador, sobre lo que ya se bajó.
  const lista = useMemo(() => {
    const termino = normalizarTexto(busqueda.trim());
    const base = termino
      ? pendientes.filter((p) =>
          normalizarTexto(`${p.nombre_personalizado} ${p.cliente_nombre ?? ""} ${p.pedido}`).includes(termino)
        )
      : pendientes;
    return ordenar(filtros.aplicar(base), EXTRACTORES_PENDIENTES);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendientes, busqueda, filtros.aplicar, columnaOrden, direccionOrden]);
  const pag = usePaginacion(lista, "pendientes", [busqueda, filtros.valores]);
  const hayFiltros = Boolean(busqueda.trim() || filtros.activos);

  return (
    <>
      <HeroVista
        titulo="Productos pendientes"
        descripcion="Productos que los clientes escribieron en sus pedidos: apruébalos para el catálogo o recházalos."
      />

      <div className="contenido">
        <div className="panel">
          {/* Una sola línea: el buscador y, a la derecha, las acciones. */}
          <BarraTabla
            busqueda={{
              valor: busqueda,
              onCambiar: setBusqueda,
              placeholder: "Buscar por producto, cliente o pedido…",
              etiqueta: "Buscar productos pendientes",
            }}
            izquierda={
              hayFiltros && (
                <button
                  type="button"
                  className="btn-limpiar"
                  onClick={() => {
                    setBusqueda("");
                    filtros.limpiar();
                  }}
                >
                  <X size={14} /> Limpiar filtros
                </button>
              )
            }
          >
            <MenuFiltros
              columnas={columnasVisibles}
              defs={FILTROS_PENDIENTES}
              etiquetas={ETIQUETAS_PENDIENTES}
              valores={filtros.valores}
              onCambiar={filtros.cambiar}
              activos={filtros.activos}
              onLimpiar={filtros.limpiar}
            />
            <ColumnPickerButton
              estado={columnasEstado}
              etiquetas={ETIQUETAS_PENDIENTES}
              onAlternar={alternarColumna}
              onRestablecer={restablecerColumnas}
              redondo
            />
            <BotonExportarExcel
              titulo="Productos pendientes"
              archivo="productos_pendientes"
              columnas={columnasVisibles
                .filter((c) => EXPORTAR_PENDIENTES[c])
                .map((c) => ({ clave: c, etiqueta: ETIQUETAS_PENDIENTES[c], ...EXPORTAR_PENDIENTES[c] }))}
              filas={lista}
              notas={hayFiltros ? "Lista filtrada, tal como se ve en el panel." : ""}
              disabled={cargando}
            />
            <AccionRedonda
              icono={RefreshCw}
              etiqueta="Actualizar"
              ariaLabel="Actualizar productos pendientes"
              onClick={cargar}
              disabled={cargando}
              girando={cargando}
            />
          </BarraTabla>

          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  {columnasVisibles.map((clave) => (
                    <ThOrdenable
                      key={clave}
                      clave={clave}
                      etiqueta={ETIQUETAS_PENDIENTES[clave]}
                      columnaActiva={columnaOrden}
                      direccion={direccionOrden}
                      onClick={ordenarPorColumna}
                      onMover={moverColumna}
                    />
                  ))}
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {cargando ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={1 + columnasVisibles.length}>
                        <div
                          className="skeleton-line skeleton-shimmer en-celda"
                          style={{ width: `${72 - i * 6}%` }}
                        />
                      </td>
                    </tr>
                  ))
                ) : lista.length === 0 && pendientes.length > 0 ? (
                  <tr>
                    <td colSpan={1 + columnasVisibles.length} className="vacio">
                      Ningún producto coincide con la búsqueda o los filtros.
                    </td>
                  </tr>
                ) : pendientes.length === 0 ? (
                  <tr>
                    <td colSpan={1 + columnasVisibles.length} className="vacio">
                      <PackagePlus size={20} style={{ opacity: 0.5, marginRight: ".4rem" }} />
                      No hay productos personalizados esperando revisión.
                    </td>
                  </tr>
                ) : (
                  pag.visibles.map((p) => (
                    <tr key={p.id}>
                      {columnasVisibles.map((clave) => (
                        <td key={clave}>{DEFINICIONES_PENDIENTES[clave].render(p)}</td>
                      ))}
                      <td>
                        <div className="acciones">
                          <Tooltip label="Revisar: crear en el catálogo o vincular a uno existente">
                            <button
                              type="button"
                              className="btn-icon exito"
                              onClick={() => setAprobando(p)}
                              aria-label={`Revisar «${p.nombre_personalizado}»`}
                            >
                              <CheckCircle2 size={16} />
                            </button>
                          </Tooltip>
                          <Tooltip label="Rechazar (queda solo en el pedido)">
                            <button
                              type="button"
                              className="btn-icon peligro"
                              disabled={rechazandoId === p.id}
                              onClick={() => rechazar(p)}
                              aria-label="Rechazar"
                            >
                              <XCircle size={16} />
                            </button>
                          </Tooltip>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Paginacion {...pag} etiqueta="productos" />
        </div>
      </div>

      {aprobando && (
        <PendingProductApprovalModal
          pendiente={aprobando}
          categorias={categorias}
          unidades={unidades}
          onCerrar={() => setAprobando(null)}
          onAprobado={() => {
            setAprobando(null);
            cargar();
          }}
        />
      )}
    </>
  );
}
