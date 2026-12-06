import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  History,
  Layers,
  Loader2,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  SearchX,
  SquarePen,
  Trash2,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import {
  contarLotes,
  contarPedidos,
  descargarPdfPedido,
  descargarPdfPedidosLote,
  eliminarLote,
  eliminarLotes,
  eliminarPedido,
  eliminarPedidos,
  entregarPedidos,
  obtenerLotes,
  obtenerPedidos,
} from "../../api/resources";
import type { DireccionOrden } from "../../hooks/useOrdenTabla";
import type { EstadoLogistico, Lote, Pedido, Usuario } from "../../types";
import { extraerMensajeError, formatoPrecio, tienePermiso } from "../../utils";
import { alertaError, alertaExito, confirmarEliminar } from "../../utils/alertas";
import { ColumnPickerButton } from "../../components/ColumnPickerButton";
import { ThOrdenable } from "../../components/ThOrdenable";
import { useColumnas } from "../../hooks/useColumnas";
import { useOrdenTabla, type ExtractoresOrden } from "../../hooks/useOrdenTabla";
import { useAuth } from "../../auth/AuthContext";
import { OrderDetailModal } from "./OrderDetailModal";
import { LoteDetailModal } from "./LoteDetailModal";
import { CrearLoteModal } from "./CrearLoteModal";
import { RegistrarPedidoModal } from "./RegistrarPedidoModal";
import {
  AccionesFila,
  EstadoVacio,
  Pastilla,
  TarjetaKpi,
  type AccionFila,
  type Tono,
} from "../../components/gestion/Gestion";
import {
  BarraActualizando,
  BarraSeleccion,
  CabeceraTabla,
  CasillaSeleccion,
  CeldaFecha,
  CeldaId,
  ErrorTabla,
  FilaMensaje,
  FilasEsqueleto,
  PestanasTabla,
} from "../../components/gestion/Tabla";
import { fechaISO, hoyISO } from "../../utils/fechas";
import {
  ETIQUETAS_COMERCIAL,
  ETIQUETAS_ESTADO,
  EstadoComercialPedido,
  EstadoPedido,
  OPCIONES_PERIODO,
  etiquetaPeriodo,
  rangoDelPeriodo,
  type Periodo,
} from "./pedidosUi";
import { Paginacion, usePaginacion } from "../../components/gestion/Paginacion";
import { MenuFiltros, useFiltrosColumna, type DefsFiltros } from "../../components/gestion/FiltrosColumna";
import { AccionRedonda, BarraTabla, BotonExportarExcel, type ColumnaExportable } from "../../components/gestion/BarraTabla";
import "./pedidos.css";
import HeroVista from "../../components/HeroVista";
import { Cargador } from "../../components/cargador/Cargador";

/** Lo que devuelve `obtenerPedidos` como máximo (su `page_size`). */
/** Lo que trae cada consulta como máximo; la tabla lo pagina. */
const TOPE_LISTA = 500;

/** Tono de cada punto del despacho (columna «Despacho»). Solo color: el texto
 *  lo manda el servidor. */
const TONO_LOGISTICO: Record<EstadoLogistico, Tono> = {
  RECIBIDO: "neutro",
  PENDIENTE_PLANIFICACION: "ambar",
  EN_LOTE: "azul",
  PREPARADO: "azul",
  CONFIRMADO: "violeta",
  EN_RUTA: "cian",
  ENTREGADO: "verde",
};

/** Columnas configurables. Las claves no cambian: `useColumnas` guarda en el
 *  navegador cuáles están visibles y en qué orden. */
const DEFINICIONES_PEDIDOS: Record<
  string,
  { etiqueta: string; clase?: string; render: (p: Pedido) => ReactNode }
> = {
  id: { etiqueta: "Pedido", render: (p) => <CeldaId id={p.id} /> },
  cliente: {
    etiqueta: "Cliente",
    render: (p) =>
      p.cliente_nombre ? (
        <span className="celda-nombre" title={p.cliente_nombre}>
          {p.cliente_nombre}
        </span>
      ) : (
        <span className="celda-tenue">Sin cliente</span>
      ),
  },
  fecha: {
    etiqueta: "Fecha",
    render: (p) => <CeldaFecha iso={p.fecha_pedido} />,
  },
  // `num_items` cuenta LÍNEAS del pedido (productos distintos), no unidades.
  items: {
    etiqueta: "Productos",
    render: (p) => (
      <span className="celda-tenue">
        {p.num_items} producto{p.num_items === 1 ? "" : "s"}
      </span>
    ),
  },
  total: {
    etiqueta: "Total",
    clase: "num",
    render: (p) => <span className="celda-cifra">{formatoPrecio(p.total_pedido)}</span>,
  },
  // «Estado» es lo que pasó con el PEDIDO (por revisar, recibido, impreso);
  // dónde va la carga es la columna «Despacho». Si el servidor no manda el
  // estado deducido (una versión anterior), se cae al valor guardado.
  estado: {
    etiqueta: "Estado",
    render: (p) =>
      p.comercial ? <EstadoComercialPedido comercial={p.comercial} /> : <EstadoPedido estado={p.estado} />,
  },
  // Solo tiene valor con el plano de carga activo: sin él el servidor no
  // manda `logistica` y la celda lo dice en vez de quedarse en blanco.
  logistica: {
    etiqueta: "Despacho",
    // Segundo estado de la fila: variante «punto» (sin fondo) para que no
    // compita con la pastilla de «Estado».
    render: (p) =>
      p.logistica ? (
        <span className="celda-logistica">
          <Pastilla tono={TONO_LOGISTICO[p.logistica.estado] ?? "neutro"} variante="punto" title={p.logistica.etiqueta}>
            {p.logistica.etiqueta}
          </Pastilla>
          {p.logistica.lote_numero ? <span className="celda-sub">Lote #{p.logistica.lote_numero}</span> : null}
        </span>
      ) : (
        <span className="celda-tenue">—</span>
      ),
  },
};
const CLAVES_PEDIDOS = Object.keys(DEFINICIONES_PEDIDOS);
const ETIQUETAS_PEDIDOS = Object.fromEntries(
  Object.entries(DEFINICIONES_PEDIDOS).map(([clave, def]) => [clave, def.etiqueta])
);

/**
 * El filtro bajo cada columna (botón «Filtros»). Todos filtran en el
 * navegador sobre lo que ya se bajó. El estado que viaja al servidor es otro
 * —`estadoServidor`, el valor guardado de `Pedido.estado`— y lo manejan los
 * indicadores y los enlaces del dashboard, no esta fila de filtros: son dos
 * cosas distintas desde que la columna muestra el estado DEDUCIDO.
 */
const FILTROS_PEDIDOS: DefsFiltros<Pedido> = {
  id: { tipo: "texto", valor: (p) => String(p.id), placeholder: "N.º…" },
  cliente: { tipo: "texto", valor: (p) => p.cliente_nombre ?? "" },
  fecha: { tipo: "fecha", valor: (p) => p.fecha_pedido },
  items: { tipo: "numero", valor: (p) => p.num_items },
  total: { tipo: "numero", valor: (p) => parseFloat(p.total_pedido) },
  estado: {
    tipo: "opciones",
    valor: (p) => p.comercial?.estado ?? p.estado,
    opciones: Object.entries(ETIQUETAS_COMERCIAL).map(([valor, etiqueta]) => ({ valor, etiqueta })),
  },
  logistica: { tipo: "texto", valor: (p) => p.logistica?.etiqueta ?? "" },
};

/** Valor de cada columna en el Excel: el dato en sí, sin el formato visual de la celda. */
const EXPORTAR_PEDIDOS: Record<string, Omit<ColumnaExportable<Pedido>, "clave" | "etiqueta">> = {
  id: { tipo: "numero", valor: (p) => p.id },
  cliente: { valor: (p) => p.cliente_nombre ?? "Sin cliente" },
  fecha: { valor: (p) => fechaISO(p.fecha_pedido, true) },
  items: { tipo: "numero", valor: (p) => p.num_items },
  total: { tipo: "moneda", valor: (p) => parseFloat(p.total_pedido) || 0 },
  estado: {
    valor: (p) =>
      p.comercial
        ? p.comercial.etiqueta || ETIQUETAS_COMERCIAL[p.comercial.estado] || p.comercial.estado
        : ETIQUETAS_ESTADO[p.estado] ?? p.estado,
  },
  logistica: {
    valor: (p) =>
      p.logistica ? p.logistica.etiqueta + (p.logistica.lote_numero ? ` · lote #${p.logistica.lote_numero}` : "") : "",
  },
};

const EXTRACTORES_PEDIDOS: ExtractoresOrden<Pedido> = {
  id: (p) => p.id,
  cliente: (p) => p.cliente_nombre,
  fecha: (p) => p.fecha_pedido,
  items: (p) => p.num_items,
  total: (p) => parseFloat(p.total_pedido),
  estado: (p) => p.comercial?.etiqueta ?? p.estado,
  logistica: (p) => p.logistica?.etiqueta ?? "",
};

/** Las tres pestañas: los pedidos del día, los lotes y el historial. */
type Vista = "hoy" | "lotes" | "historial";
type ClaveKpi = "total" | "pendientes" | "entregados" | "facturado" | "lotes";

interface Kpis {
  total: number;
  pendientes: number;
  entregadosHoy: number;
  facturadoHoy: number;
  lotes: number;
}

// ---------- Tabla ----------

interface TablaPedidosProps {
  lista: Pedido[];
  cargando: boolean;
  error: string | null;
  onReintentar: () => void;
  vacio: ReactNode;
  columnasVisibles: string[];
  columnaOrden: string | null;
  direccionOrden: DireccionOrden;
  ordenarPorColumna: (clave: string) => void;
  moverColumna: (claveOrigen: string, claveDestino: string) => void;
  seleccion: Set<number>;
  toggle: (id: number) => void;
  onToggleTodos: (ids: number[]) => void;
  actual: Usuario | null;
  imprimiendoId: number | null;
  entregandoId: number | null;
  onVerEditar: (id: number) => void;
  onImprimir: (id: number) => void;
  onEntregar: (id: number) => void;
  onEliminar: (id: number) => void;
}

function TablaPedidos({
  lista,
  cargando,
  error,
  onReintentar,
  vacio,
  columnasVisibles,
  columnaOrden,
  direccionOrden,
  ordenarPorColumna,
  moverColumna,
  seleccion,
  toggle,
  onToggleTodos,
  actual,
  imprimiendoId,
  entregandoId,
  onVerEditar,
  onImprimir,
  onEntregar,
  onEliminar,
}: TablaPedidosProps) {
  const idsVisibles = lista.map((p) => p.id);
  const todosSeleccionados = idsVisibles.length > 0 && idsVisibles.every((id) => seleccion.has(id));
  const algunoSeleccionado = idsVisibles.some((id) => seleccion.has(id));
  const columnas = 2 + columnasVisibles.length;
  const hayFilas = lista.length > 0;
  // Sin filas, la tabla no impone su ancho mínimo: el aviso queda centrado
  // en pantalla y no en un carril de 760px que en móvil se sale de la vista.
  const sinFilas = !cargando && (Boolean(error) || lista.length === 0);
  const puedeEntregar = tienePermiso(actual, "orders.change_pedido");
  const puedeEliminar = tienePermiso(actual, "orders.delete_pedido");

  /**
   * Todas las acciones de un pedido, de la más usada a la menos. Las tres
   * primeras se pintan como botones y el resto cae en el "⋯"; esa decisión
   * la toma {@link AccionesFila}, aquí solo se ordenan.
   */
  function accionesDe(p: Pedido): AccionFila[] {
    const acciones: AccionFila[] = [
      {
        clave: "abrir",
        tono: "editar",
        etiqueta: "Ver / editar pedido",
        aria: `Ver o editar el pedido #${p.id}`,
        icono: <SquarePen size={16} />,
        onSeleccionar: () => onVerEditar(p.id),
      },
      {
        clave: "imprimir",
        tono: "info",
        etiqueta: "Imprimir factura",
        aria: `Imprimir la factura del pedido #${p.id}`,
        icono: imprimiendoId === p.id ? <Loader2 size={16} className="girando" /> : <Printer size={16} />,
        deshabilitada: imprimiendoId === p.id,
        onSeleccionar: () => onImprimir(p.id),
      },
    ];
    if (puedeEntregar && p.estado !== "ENTREGADO") {
      acciones.push({
        clave: "entregar",
        tono: "exito",
        etiqueta: "Marcar como entregado",
        icono: <PackageCheck size={15} />,
        deshabilitada: entregandoId === p.id,
        onSeleccionar: () => onEntregar(p.id),
      });
    }
    if (puedeEliminar) {
      acciones.push({
        clave: "eliminar",
        etiqueta: "Eliminar pedido",
        icono: <Trash2 size={15} />,
        peligro: true,
        onSeleccionar: () => onEliminar(p.id),
      });
    }
    return acciones;
  }

  return (
    <>
    <BarraActualizando activa={cargando && hayFilas} />
    <div
      className={`tabla-scroll gestion-tabla-scroll ${cargando && hayFilas ? "actualizando" : ""}`}
      aria-busy={cargando}
    >
      <table className={`gestion-tabla ${sinFilas ? "sin-filas" : ""}`}>
        <thead>
          <tr>
            <th className="col-check">
              <CasillaSeleccion
                marcada={todosSeleccionados}
                indeterminada={algunoSeleccionado}
                disabled={cargando || !hayFilas}
                onCambiar={() => onToggleTodos(idsVisibles)}
                etiqueta="Seleccionar todos los pedidos listados"
              />
            </th>
            {columnasVisibles.map((clave) => (
              <ThOrdenable
                key={clave}
                clave={clave}
                etiqueta={ETIQUETAS_PEDIDOS[clave]}
                className={DEFINICIONES_PEDIDOS[clave].clase}
                columnaActiva={columnaOrden}
                direccion={direccionOrden}
                onClick={ordenarPorColumna}
                onMover={moverColumna}
              />
            ))}
            <th className="col-acciones">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {cargando && !hayFilas ? (
            <FilasEsqueleto columnas={columnasVisibles.length} casilla acciones />
          ) : error ? (
            <FilaMensaje colSpan={columnas}>
              <ErrorTabla titulo="No se pudieron cargar los pedidos" mensaje={error} onReintentar={onReintentar} />
            </FilaMensaje>
          ) : !hayFilas ? (
            <FilaMensaje colSpan={columnas}>{vacio}</FilaMensaje>
          ) : (
            lista.map((p) => {
              const marcado = seleccion.has(p.id);
              const acciones = accionesDe(p);
              return (
                <tr key={p.id} className={marcado ? "seleccionada" : ""}>
                  <td className="col-check">
                    <CasillaSeleccion
                      marcada={marcado}
                      onCambiar={() => toggle(p.id)}
                      etiqueta={`Seleccionar pedido #${p.id}`}
                    />
                  </td>
                  {columnasVisibles.map((clave) => (
                    <td key={clave} className={DEFINICIONES_PEDIDOS[clave].clase}>
                      {DEFINICIONES_PEDIDOS[clave].render(p)}
                    </td>
                  ))}
                  <td className="col-acciones">
                    <AccionesFila etiqueta={`Más acciones del pedido #${p.id}`} acciones={acciones} />
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
    </>
  );
}

// ---------- Página ----------

export function OrdersPage() {
  const { usuario: actual } = useAuth();
  const [searchParams] = useSearchParams();
  const qInicial = searchParams.get("q") ?? "";

  // Filtros. Si se llega buscando (desde la paleta de comandos), se busca en
  // todas las fechas: el pedido que se busca rara vez es de hoy.
  const [busqueda, setBusqueda] = useState(qInicial);
  const filtros = useFiltrosColumna(FILTROS_PEDIDOS);
  // El valor GUARDADO de `Pedido.estado` que se le pide al servidor. No es
  // el filtro de la columna: ese filtra el estado deducido en el navegador.
  // Lo fijan los indicadores de arriba y los enlaces del dashboard.
  const [estado, setEstado] = useState("");
  // Desde el dashboard se llega con `?desde=…&hasta=…&estado=…` para ver el
  // detalle de lo que se estaba mirando (p. ej. las ventas de un período).
  const fechaParam = (clave: string) => {
    const v = searchParams.get(clave);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  };
  const desdeParam = fechaParam("desde");
  const hastaParam = fechaParam("hasta");
  // El filtro de fecha es del Historial; «Pedidos de hoy» siempre es hoy.
  const [periodo, setPeriodo] = useState<Periodo>(desdeParam && hastaParam ? "rango" : qInicial ? "todas" : "anteriores");
  const [rangoDesde, setRangoDesde] = useState(() => desdeParam ?? hoyISO());
  const [rangoHasta, setRangoHasta] = useState(() => hastaParam ?? hoyISO());
  useEffect(() => {
    const estadoParam = searchParams.get("estado");
    if (estadoParam && ["PENDIENTE", "EDITADO", "CERRADO", "IMPRESO", "ENTREGADO"].includes(estadoParam)) {
      setEstado(estadoParam);
    }
    // Solo al llegar: después manda lo que la persona elija en la página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  /** Si ya llegó alguna respuesta de la lista: antes de eso, la carga es la inicial. */
  const [listaRecibida, setListaRecibida] = useState(false);


  const [lotes, setLotes] = useState<Lote[] | null>(null);
  const [errorLotes, setErrorLotes] = useState<string | null>(null);
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [kpiPulsado, setKpiPulsado] = useState<ClaveKpi | null>(null);

  const {
    estado: columnasEstado,
    visibles: columnasVisibles,
    alternar: alternarColumna,
    mover: moverColumna,
    restablecer: restablecerColumnas,
  } = useColumnas("pedidos", CLAVES_PEDIDOS);
  const { columna: columnaOrden, direccion: direccionOrden, alternarColumna: ordenarPorColumna, ordenar } =
    useOrdenTabla<Pedido>();
  // Llegar buscando o con fechas (paleta de comandos, dashboard) abre el Historial.
  const [vista, setVista] = useState<Vista>(qInicial || desdeParam ? "historial" : "hoy");
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());
  /** El modal de «Crear lote de despacho» (la preparación del día siguiente). */
  const [creandoLote, setCreandoLote] = useState(false);
  const navegar = useNavigate();
  const [detalleId, setDetalleId] = useState<number | null>(null);
  const [loteAbiertoId, setLoteAbiertoId] = useState<number | null>(null);
  const [imprimiendoId, setImprimiendoId] = useState<number | null>(null);
  const [imprimiendoLote, setImprimiendoLote] = useState(false);
  const [entregandoId, setEntregandoId] = useState<number | null>(null);
  const [entregandoLote, setEntregandoLote] = useState(false);
  const [eliminandoLote, setEliminandoLote] = useState(false);
  // La vista de lotes tiene su propia selección: son otras filas y otra acción.
  const [seleccionLotes, setSeleccionLotes] = useState<Set<number>>(new Set());
  const [eliminandoLotes, setEliminandoLotes] = useState(false);
  const [registrando, setRegistrando] = useState(false);

  // Cada pedido que se ha visto, para saber el estado de los seleccionados
  // aunque un filtro los haya sacado de la lista.
  const conocidos = useRef(new Map<number, Pedido>());
  function recordar(lista: Pedido[]) {
    lista.forEach((p) => conocidos.current.set(p.id, p));
  }

  // Respuestas fuera de orden: solo cuenta la última petición de cada lista.
  const turnoLista = useRef(0);

  const rango = rangoDelPeriodo(vista === "hoy" ? "hoy" : periodo, rangoDesde, rangoHasta);

  // La lista de la pestaña activa (Hoy o Historial; Lotes tiene la suya).
  useEffect(() => {
    if (vista === "lotes") return;
    const turno = ++turnoLista.current;
    setCargando(true);
    const t = setTimeout(() => {
      obtenerPedidos({ search: busqueda || undefined, estado: estado || undefined, ...rango, page_size: TOPE_LISTA })
        .then((lista) => {
          if (turno !== turnoLista.current) return;
          recordar(lista);
          setPedidos(lista);
          setError(null);
        })
        .catch((err) => {
          if (turno !== turnoLista.current) return;
          setError(extraerMensajeError(err, "Revisa tu conexión e inténtalo de nuevo."));
        })
        .finally(() => {
          if (turno === turnoLista.current) {
            setCargando(false);
            setListaRecibida(true);
          }
        });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista, busqueda, estado, rango.desde, rango.hasta, recarga]);

  // Cambiar de pestaña suelta la selección: imprimir o entregar pedidos que
  // ya no están a la vista sería una sorpresa.
  useEffect(() => {
    setSeleccion(new Set());
  }, [vista]);

  // Indicadores: conteos exactos del servidor, no de una lista recortada.
  function cargarKpis() {
    const hoy = hoyISO();
    Promise.all([
      contarPedidos(),
      contarPedidos({ estado: "PENDIENTE" }),
      // Hasta 500: con el tope de 100, «Facturado hoy» se quedaba corto en días de mucho movimiento.
      obtenerPedidos({ estado: "ENTREGADO", desde: hoy, hasta: hoy, page_size: TOPE_LISTA }),
      contarLotes(),
    ])
      .then(([total, pendientes, entregadosHoy, numLotes]) =>
        setKpis({
          total,
          pendientes,
          entregadosHoy: entregadosHoy.length,
          facturadoHoy: entregadosHoy.reduce((acc, p) => acc + (parseFloat(p.total_pedido) || 0), 0),
          lotes: numLotes,
        })
      )
      .catch(() => undefined);
  }

  function cargarLotes() {
    obtenerLotes()
      .then((l) => {
        setLotes(l);
        setErrorLotes(null);
      })
      .catch((err) => setErrorLotes(extraerMensajeError(err, "Revisa tu conexión e inténtalo de nuevo.")));
  }

  useEffect(() => {
    cargarKpis();
  }, []);

  // Los lotes se piden la primera vez que se abre su pestaña.
  useEffect(() => {
    if (vista === "lotes" && lotes === null) cargarLotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista]);

  function recargarListados() {
    setRecarga((n) => n + 1);
    cargarKpis();
    if (lotes !== null) cargarLotes();
  }

  // ---------- Filtros ----------

  const hayFiltros = Boolean(
    busqueda || estado || filtros.activos || (vista === "historial" && periodo !== "anteriores")
  );

  function limpiarFiltros() {
    setBusqueda("");
    setEstado("");
    filtros.limpiar();
    setPeriodo("anteriores");
    setKpiPulsado(null);
  }

  const coincideKpi: Record<ClaveKpi, boolean> = {
    total: vista === "historial" && !busqueda && !estado && periodo === "todas",
    pendientes: vista === "historial" && !busqueda && estado === "PENDIENTE" && periodo === "todas",
    entregados: vista === "hoy" && !busqueda && estado === "ENTREGADO",
    facturado: vista === "hoy" && !busqueda && estado === "ENTREGADO",
    lotes: vista === "lotes",
  };
  // "Entregados hoy" y "Facturado hoy" muestran los mismos pedidos: se marca
  // la que se pulsó, no las dos.
  const kpiActivo: ClaveKpi | null =
    vista === "lotes" ? "lotes" : kpiPulsado && coincideKpi[kpiPulsado] ? kpiPulsado : null;

  function aplicarKpi(clave: ClaveKpi) {
    if (kpiActivo === clave) {
      // Pulsar la tarjeta activa la suelta: vuelve a la vista del día.
      setVista("hoy");
      limpiarFiltros();
      return;
    }
    setKpiPulsado(clave);
    if (clave === "lotes") {
      setVista("lotes");
      return;
    }
    setBusqueda("");
    if (clave === "total") {
      setVista("historial");
      setEstado("");
      setPeriodo("todas");
    } else if (clave === "pendientes") {
      setVista("historial");
      setEstado("PENDIENTE");
      setPeriodo("todas");
    } else {
      setVista("hoy");
      setEstado("ENTREGADO");
    }
  }

  // ---------- Selección ----------

  function toggle(id: number) {
    setSeleccion((prev) => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });
  }

  function toggleTodos(ids: number[]) {
    setSeleccion((prev) => {
      const todosSeleccionados = ids.length > 0 && ids.every((id) => prev.has(id));
      const s = new Set(prev);
      ids.forEach((id) => (todosSeleccionados ? s.delete(id) : s.add(id)));
      return s;
    });
  }

  // Entregar un pedido ya entregado no es una acción válida: se envían solo
  // los que faltan, y si no falta ninguno el botón no se ofrece.
  const entregables = [...seleccion].filter((id) => conocidos.current.get(id)?.estado !== "ENTREGADO");

  // ---------- Acciones ----------

  async function entregar(ids: number[]) {
    await entregarPedidos(ids);
    setSeleccion((prev) => {
      const s = new Set(prev);
      ids.forEach((id) => s.delete(id));
      return s;
    });
    recargarListados();
  }

  async function entregarSeleccionados() {
    if (entregables.length === 0) return;
    setEntregandoLote(true);
    try {
      await entregar(entregables);
      setSeleccion(new Set());
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudieron entregar los pedidos seleccionados."));
    } finally {
      setEntregandoLote(false);
    }
  }

  async function entregarUno(id: number) {
    setEntregandoId(id);
    try {
      await entregar([id]);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo marcar el pedido como entregado."));
    } finally {
      setEntregandoId(null);
    }
  }

  async function eliminar(id: number) {
    if (!(await confirmarEliminar(`¿Eliminar el pedido #${id}?`, "Esta acción no se puede deshacer.")))
      return;
    try {
      await eliminarPedido(id);
      setSeleccion((prev) => {
        const s = new Set(prev);
        s.delete(id);
        return s;
      });
      recargarListados();
      alertaExito(`Pedido #${id} eliminado`);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo eliminar el pedido."));
    }
  }

  /**
   * Borra el registro de un lote. No toca sus pedidos: lo que desaparece es la
   * constancia de que se procesaron juntos, y eso se dice en la confirmación
   * para que nadie crea que está borrando pedidos.
   */
  async function eliminarUnLote(id: number, cantidad: number) {
    const confirmado = await confirmarEliminar(
      `¿Eliminar el lote #${id}?`,
      `Se borra el registro del lote. Sus ${cantidad} pedido${cantidad === 1 ? "" : "s"} no se eliminan.`
    );
    if (!confirmado) return;
    try {
      await eliminarLote(id);
      setSeleccionLotes((prev) => {
        const s = new Set(prev);
        s.delete(id);
        return s;
      });
      cargarLotes();
      alertaExito(`Lote #${id} eliminado`);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo eliminar el lote."));
    }
  }

  /** Lo mismo con los lotes marcados en la lista. */
  async function eliminarLotesSeleccionados() {
    const ids = [...seleccionLotes];
    if (ids.length === 0) return;
    const confirmado = await confirmarEliminar(
      ids.length === 1 ? `¿Eliminar el lote #${ids[0]}?` : `¿Eliminar ${ids.length} lotes?`,
      "Se borra el registro de los lotes. Los pedidos que agrupan no se eliminan."
    );
    if (!confirmado) return;
    setEliminandoLotes(true);
    try {
      const { eliminados } = await eliminarLotes(ids);
      setSeleccionLotes(new Set());
      cargarLotes();
      alertaExito(eliminados === 1 ? "Se eliminó 1 lote" : `Se eliminaron ${eliminados} lotes`);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudieron eliminar los lotes seleccionados."));
    } finally {
      setEliminandoLotes(false);
    }
  }

  /**
   * Borra de una vez los pedidos seleccionados. El servidor lo hace en una
   * transacción, así que la cuenta que se avisa es la que de verdad se borró:
   * nunca «se eliminaron 12» cuando se quedaron 3 por el camino.
   */
  async function eliminarSeleccionados() {
    const ids = [...seleccion];
    if (ids.length === 0) return;
    const confirmado = await confirmarEliminar(
      ids.length === 1 ? `¿Eliminar el pedido #${ids[0]}?` : `¿Eliminar ${ids.length} pedidos?`,
      "Esta acción no se puede deshacer."
    );
    if (!confirmado) return;
    setEliminandoLote(true);
    try {
      const { eliminados } = await eliminarPedidos(ids);
      setSeleccion(new Set());
      recargarListados();
      alertaExito(eliminados === 1 ? "Se eliminó 1 pedido" : `Se eliminaron ${eliminados} pedidos`);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudieron eliminar los pedidos seleccionados."));
    } finally {
      setEliminandoLote(false);
    }
  }

  async function imprimir(id: number) {
    setImprimiendoId(id);
    try {
      await descargarPdfPedido(id);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo generar la factura del pedido."));
    } finally {
      setImprimiendoId(null);
    }
  }

  async function imprimirSeleccionados() {
    if (seleccion.size === 0) return;
    setImprimiendoLote(true);
    try {
      await descargarPdfPedidosLote([...seleccion]);
      // Imprimir varios genera un lote de impresión.
      cargarKpis();
      if (lotes !== null) cargarLotes();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudieron generar las facturas seleccionadas."));
    } finally {
      setImprimiendoLote(false);
    }
  }

  function verHistorial() {
    setVista("historial");
  }

  // ---------- Render ----------

  const listaOrdenada = useMemo(
    () => ordenar(filtros.aplicar(pedidos), EXTRACTORES_PEDIDOS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pedidos, filtros.aplicar, columnaOrden, direccionOrden]
  );
  // Paginación (en el navegador, después de filtrar y ordenar).
  const pagPedidos = usePaginacion(listaOrdenada, "pedidos", [vista, busqueda, estado, periodo, rangoDesde, rangoHasta, filtros.valores]);
  const pagLotes = usePaginacion(lotes ?? [], "lotes");
  const idsLotesVisibles = pagLotes.visibles.map((l) => l.id);
  const todosLotesMarcados =
    idsLotesVisibles.length > 0 && idsLotesVisibles.every((id) => seleccionLotes.has(id));
  const algunLoteMarcado = idsLotesVisibles.some((id) => seleccionLotes.has(id));

  function alternarLote(id: number) {
    setSeleccionLotes((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });
  }

  /** La marca de la cabecera trabaja sobre la página a la vista, no sobre todo. */
  function alternarTodosLosLotes() {
    setSeleccionLotes((prev) => {
      const s = new Set(prev);
      if (todosLotesMarcados) idsLotesVisibles.forEach((id) => s.delete(id));
      else idsLotesVisibles.forEach((id) => s.add(id));
      return s;
    });
  }

  function accionesDeLote(l: Lote): AccionFila[] {
    const acciones: AccionFila[] = [
      {
        clave: "ver",
        tono: "ver",
        etiqueta: "Ver pedidos del lote",
        aria: `Ver los pedidos del lote #${l.id}`,
        icono: <Eye size={16} />,
        onSeleccionar: () => setLoteAbiertoId(l.id),
      },
    ];
    if (puedeEliminar) {
      acciones.push({
        clave: "eliminar",
        peligro: true,
        etiqueta: "Eliminar lote",
        aria: `Eliminar el lote #${l.id}`,
        icono: <Trash2 size={15} />,
        onSeleccionar: () => void eliminarUnLote(l.id, l.cantidad_pedidos),
      });
    }
    return acciones;
  }

  const nombrePeriodo = vista === "hoy" ? "Hoy" : etiquetaPeriodo(periodo, rangoDesde, rangoHasta);
  const puedeEntregar = tienePermiso(actual, "orders.change_pedido");
  // El lote de despacho es del plano de carga: sin ese módulo contratado el
  // permiso no existe y la acción no se ofrece.
  const puedeDespachar = tienePermiso(actual, "logistica.add_planocarga");
  const puedeEliminar = tienePermiso(actual, "orders.delete_pedido");
  const puedeRegistrar = tienePermiso(actual, "orders.add_pedido");
  const actualizando = cargando;

  const vacioPrincipal =
    busqueda || estado ? (
      <EstadoVacio
        icono={<SearchX size={20} />}
        titulo="Ningún pedido coincide con los filtros"
        texto={`No hay resultados para ${nombrePeriodo.toLowerCase()} con esta búsqueda o estado.`}
        accion={
          <button type="button" className="btn secundario sm" onClick={limpiarFiltros}>
            Limpiar filtros
          </button>
        }
      />
    ) : vista === "hoy" ? (
      <EstadoVacio
        icono={<ClipboardList size={20} />}
        titulo="No hay pedidos hoy"
        texto="Los pedidos registrados durante el día aparecerán aquí."
        accion={
          <button type="button" className="btn secundario sm" onClick={verHistorial}>
            <History size={14} /> Ver historial
          </button>
        }
      />
    ) : (
      <EstadoVacio
        icono={<ClipboardList size={20} />}
        titulo="No hay pedidos en este periodo"
        texto={`No se registraron pedidos: ${nombrePeriodo.toLowerCase()}.`}
        accion={
          periodo !== "todas" ? (
            <button type="button" className="btn secundario sm" onClick={() => setPeriodo("todas")}>
              Ver todas las fechas
            </button>
          ) : undefined
        }
      />
    );

  const propsTabla = {
    columnasVisibles,
    columnaOrden,
    direccionOrden,
    ordenarPorColumna,
    moverColumna,
    seleccion,
    toggle,
    onToggleTodos: toggleTodos,
    actual,
    imprimiendoId,
    entregandoId,
    onVerEditar: setDetalleId,
    onImprimir: imprimir,
    onEntregar: entregarUno,
    onEliminar: eliminar,
  };

  // Carga inicial: solo el cargador, centrado, hasta la primera respuesta de
  // la lista. Es una sola consulta sin avance medible: indeterminado.
  if (cargando && !listaRecibida && vista !== "lotes") {
    return (
      <Cargador
        variante="modulo"
        icono={ClipboardList}
        titulo="Cargando pedidos"
        descripcion="Consultamos los pedidos del periodo seleccionado."
        etapa="Sincronizando información"
      />
    );
  }

  return (
    <>
      <HeroVista
        titulo="Pedidos"
        kpis={
          <div className="kpis-gestion">
            <TarjetaKpi
              tono="neutro"
              icono={<ClipboardList size={18} />}
              etiqueta="Total pedidos"
              valor={kpis ? kpis.total.toLocaleString("es-CO") : null}
              activa={kpiActivo === "total"}
              descripcion="Ver todos los pedidos"
              onClick={() => aplicarKpi("total")}
            />
            <TarjetaKpi
              tono="ambar"
              icono={<Clock size={18} />}
              etiqueta="Pendientes"
              valor={kpis ? kpis.pendientes.toLocaleString("es-CO") : null}
              activa={kpiActivo === "pendientes"}
              descripcion="Ver los pedidos pendientes"
              onClick={() => aplicarKpi("pendientes")}
            />
            <TarjetaKpi
              tono="verde"
              icono={<CheckCircle2 size={18} />}
              etiqueta="Entregados hoy"
              valor={kpis ? kpis.entregadosHoy.toLocaleString("es-CO") : null}
              activa={kpiActivo === "entregados"}
              descripcion="Ver los pedidos de hoy ya entregados"
              onClick={() => aplicarKpi("entregados")}
            />
            <TarjetaKpi
              tono="azul"
              icono={<Wallet size={18} />}
              etiqueta="Facturado hoy"
              valor={kpis ? formatoPrecio(kpis.facturadoHoy) : null}
              activa={kpiActivo === "facturado"}
              descripcion="Ver los pedidos entregados hoy que suman este valor"
              onClick={() => aplicarKpi("facturado")}
            />
            <TarjetaKpi
              tono="violeta"
              icono={<Layers size={18} />}
              etiqueta="Lotes generados"
              valor={kpis ? kpis.lotes.toLocaleString("es-CO") : null}
              activa={kpiActivo === "lotes"}
              descripcion="Ver los lotes de impresión y entrega"
              onClick={() => aplicarKpi("lotes")}
            />
          </div>
        }
        descripcion="Gestiona pedidos, entregas y facturación desde un solo lugar"
      />

      <div className="contenido gestion-vista">

        <section className="panel gestion-modulo" aria-label="Pedidos, lotes e historial">
          {/* Zona A (pestañas) y zona C (acciones principales). Las herramientas
              van debajo, en la barra del buscador. */}
          <CabeceraTabla
            navegacion={
              <PestanasTabla<Vista>
                etiqueta="Vista"
                activa={vista}
                onCambiar={setVista}
                pestanas={[
                  { clave: "hoy", etiqueta: "Pedidos de hoy", icono: ClipboardList },
                  { clave: "lotes", etiqueta: "Lotes", icono: Layers, contador: kpis?.lotes },
                  { clave: "historial", etiqueta: "Historial", icono: History },
                ]}
              />
            }
            acciones={
              (puedeDespachar || puedeRegistrar) && (
                <>
                  {puedeDespachar && (
                    <AccionRedonda
                      icono={Truck}
                      etiqueta="Crear lote"
                      ariaLabel="Crear lote de despacho"
                      onClick={() => setCreandoLote(true)}
                      primaria={!puedeRegistrar}
                    />
                  )}
                  {puedeRegistrar && (
                    <AccionRedonda icono={Plus} etiqueta="Registrar pedido" onClick={() => setRegistrando(true)} primaria />
                  )}
                </>
              )
            }
          />

          {/* Zona B: el buscador y, a la derecha, las herramientas. Actualizar
              se ve en todas las pestañas. */}
          <BarraTabla
            busqueda={
              vista !== "lotes"
                ? {
                    valor: busqueda,
                    onCambiar: setBusqueda,
                    placeholder: "Buscar por número de pedido o cliente…",
                    etiqueta: "Buscar pedidos",
                    buscando: cargando && Boolean(busqueda),
                  }
                : undefined
            }
            izquierda={
              vista !== "lotes" &&
              hayFiltros && (
                <button type="button" className="btn-limpiar" onClick={limpiarFiltros}>
                  <X size={14} /> Limpiar filtros
                </button>
              )
            }
          >
            {vista !== "lotes" && (
              <>
                <MenuFiltros
                  columnas={columnasVisibles}
                  defs={FILTROS_PEDIDOS}
                  etiquetas={ETIQUETAS_PEDIDOS}
                  valores={filtros.valores}
                  onCambiar={(clave, valor) => {
                    filtros.cambiar(clave, valor);
                    setKpiPulsado(null);
                  }}
                  activos={
                    filtros.activos + (estado ? 1 : 0) + (vista === "historial" && periodo !== "anteriores" ? 1 : 0)
                  }
                  onLimpiar={() => {
                    setEstado("");
                    if (vista === "historial") setPeriodo("anteriores");
                    filtros.limpiar();
                    setKpiPulsado(null);
                  }}
                  antes={
                    <>
                      {vista === "historial" && (
                        <div className="menu-filtros-grupo">
                          <span className="menu-filtros-titulo">Fecha del historial</span>
                          <select
                            className={`select-filtro ${periodo !== "anteriores" ? "con-valor" : ""}`}
                            value={periodo}
                            onChange={(e) => setPeriodo(e.target.value as Periodo)}
                            aria-label="Filtrar el historial por fecha"
                          >
                            {OPCIONES_PERIODO.map((o) => (
                              <option key={o.valor} value={o.valor}>
                                {o.etiqueta}
                              </option>
                            ))}
                          </select>
                          {periodo === "rango" && (
                            <div className="gestion-rango">
                              <input
                                type="date"
                                value={rangoDesde}
                                max={rangoHasta || undefined}
                                onChange={(e) => setRangoDesde(e.target.value)}
                                aria-label="Desde"
                              />
                              <span aria-hidden="true">–</span>
                              <input
                                type="date"
                                value={rangoHasta}
                                min={rangoDesde || undefined}
                                onChange={(e) => setRangoHasta(e.target.value)}
                                aria-label="Hasta"
                              />
                            </div>
                          )}
                        </div>
                      )}
                      {/* El estado guardado lo fijan los indicadores; aquí se nombra y se puede quitar. */}
                      {estado && (
                        <div className="menu-filtros-grupo">
                          <span className="menu-filtros-titulo">Indicador aplicado</span>
                          <div className="menu-filtros-opciones">
                            <button
                              type="button"
                              className="activo"
                              onClick={() => {
                                setEstado("");
                                setKpiPulsado(null);
                              }}
                              aria-label={`Quitar: solo ${(ETIQUETAS_ESTADO[estado] ?? estado).toLowerCase()}`}
                            >
                              Solo {(ETIQUETAS_ESTADO[estado] ?? estado).toLowerCase()} <X size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  }
                />
                <ColumnPickerButton
                  estado={columnasEstado}
                  etiquetas={ETIQUETAS_PEDIDOS}
                  onAlternar={alternarColumna}
                  onRestablecer={restablecerColumnas}
                  redondo
                />
                <BotonExportarExcel
                  titulo={vista === "hoy" ? "Pedidos de hoy" : `Pedidos · ${nombrePeriodo}`}
                  archivo="pedidos"
                  columnas={columnasVisibles
                    .filter((c) => EXPORTAR_PEDIDOS[c])
                    .map((c) => ({ clave: c, etiqueta: ETIQUETAS_PEDIDOS[c], ...EXPORTAR_PEDIDOS[c] }))}
                  filas={listaOrdenada}
                  notas={hayFiltros ? "Lista filtrada, tal como se ve en el panel." : ""}
                  disabled={cargando}
                />
              </>
            )}
            <AccionRedonda
              icono={RefreshCw}
              etiqueta="Actualizar"
              ariaLabel="Actualizar pedidos"
              onClick={recargarListados}
              disabled={actualizando}
              girando={actualizando}
            />
          </BarraTabla>

          {vista !== "lotes" && (
            <>

              <BarraSeleccion
                cantidad={seleccion.size}
                singular="pedido seleccionado"
                plural="pedidos seleccionados"
                onQuitar={() => setSeleccion(new Set())}
              >
                      {puedeDespachar && (
                        <button type="button" className="btn secundario sm" onClick={() => setCreandoLote(true)}>
                          <Truck size={14} /> Crear lote de despacho
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn secundario sm"
                        disabled={imprimiendoLote}
                        onClick={imprimirSeleccionados}
                      >
                        {imprimiendoLote ? <Loader2 size={14} className="girando" /> : <Printer size={14} />}
                        {imprimiendoLote ? "Generando…" : "Imprimir"}
                      </button>
                      {puedeEntregar && (
                        <button
                          type="button"
                          className="btn primario sm"
                          disabled={entregandoLote || entregables.length === 0}
                          title={entregables.length === 0 ? "Los pedidos seleccionados ya están entregados" : undefined}
                          onClick={entregarSeleccionados}
                        >
                          {entregandoLote ? <Loader2 size={14} className="girando" /> : <PackageCheck size={14} />}
                          {entregandoLote
                            ? "Entregando…"
                            : entregables.length > 0 && entregables.length < seleccion.size
                              ? `Entregar ${entregables.length}`
                              : "Entregar"}
                        </button>
                      )}
                      {puedeEliminar && (
                        <button
                          type="button"
                          className="btn peligro sm"
                          disabled={eliminandoLote}
                          onClick={eliminarSeleccionados}
                        >
                          {eliminandoLote ? <Loader2 size={14} className="girando" /> : <Trash2 size={14} />}
                          {eliminandoLote ? "Eliminando…" : "Eliminar"}
                        </button>
                      )}
              </BarraSeleccion>

              <TablaPedidos
                {...propsTabla}
                lista={pagPedidos.visibles}
                cargando={cargando}
                error={error}
                onReintentar={() => setRecarga((n) => n + 1)}
                vacio={vacioPrincipal}
              />
              {!cargando && !error && <Paginacion {...pagPedidos} etiqueta="pedidos" />}
              {!cargando && pedidos.length >= TOPE_LISTA && (
                <p className="gestion-nota">
                  Se muestran los {TOPE_LISTA} pedidos más recientes.{" "}
                  {vista === "historial" ? "Acota la búsqueda o la fecha para ver otros." : "Acota la búsqueda para ver otros."}
                </p>
              )}
            </>
          )}

          {vista === "lotes" && puedeEliminar && (
            <BarraSeleccion
              cantidad={seleccionLotes.size}
              singular="lote seleccionado"
              plural="lotes seleccionados"
              onQuitar={() => setSeleccionLotes(new Set())}
            >
                    <button
                      type="button"
                      className="btn peligro sm"
                      disabled={eliminandoLotes}
                      onClick={eliminarLotesSeleccionados}
                    >
                      {eliminandoLotes ? <Loader2 size={14} className="girando" /> : <Trash2 size={14} />}
                      {eliminandoLotes ? "Eliminando…" : "Eliminar"}
                    </button>
            </BarraSeleccion>
          )}
          {vista === "lotes" && (
            <div className="tabla-scroll gestion-tabla-scroll">
              <table className={`gestion-tabla ${errorLotes || lotes?.length === 0 ? "sin-filas" : ""}`}>
                <thead>
                  <tr>
                    {puedeEliminar && (
                      <th className="col-check">
                        <CasillaSeleccion
                          marcada={todosLotesMarcados}
                          indeterminada={algunLoteMarcado}
                          disabled={!lotes || lotes.length === 0}
                          onCambiar={alternarTodosLosLotes}
                          etiqueta="Seleccionar todos los lotes de esta página"
                        />
                      </th>
                    )}
                    <th>Lote</th>
                    <th>Tipo</th>
                    <th className="num">Pedidos</th>
                    <th className="num">Total</th>
                    <th>Generado por</th>
                    <th>Fecha</th>
                    <th className="col-acciones">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lotes === null && !errorLotes ? (
                    <FilasEsqueleto columnas={6} filas={3} casilla={puedeEliminar} acciones />
                  ) : errorLotes ? (
                    <FilaMensaje colSpan={puedeEliminar ? 8 : 7}>
                      <ErrorTabla titulo="No se pudieron cargar los lotes" mensaje={errorLotes} onReintentar={cargarLotes} />
                    </FilaMensaje>
                  ) : lotes && lotes.length === 0 ? (
                    <FilaMensaje colSpan={puedeEliminar ? 8 : 7}>
                      <EstadoVacio
                        icono={<Layers size={20} />}
                        titulo="Aún no hay lotes"
                        texto="Se crea un lote al imprimir o entregar varios pedidos a la vez."
                      />
                    </FilaMensaje>
                  ) : (
                    pagLotes.visibles.map((l) => (
                      <tr key={l.id} className={seleccionLotes.has(l.id) ? "seleccionada" : ""}>
                        {puedeEliminar && (
                          <td className="col-check">
                            <CasillaSeleccion
                              marcada={seleccionLotes.has(l.id)}
                              onCambiar={() => alternarLote(l.id)}
                              etiqueta={`Seleccionar lote #${l.id}`}
                            />
                          </td>
                        )}
                        <td>
                          <CeldaId id={l.id} />
                        </td>
                        <td>
                          <Pastilla tono={l.tipo === "ENTREGA" ? "verde" : "azul"}>{l.tipo_display}</Pastilla>
                        </td>
                        <td className="num">
                          <span className="celda-cifra-suave">{l.cantidad_pedidos.toLocaleString("es-CO")}</span>
                        </td>
                        <td className="num">
                          <span className="celda-cifra">{formatoPrecio(l.total_lote)}</span>
                        </td>
                        <td>
                          <span className="celda-nombre" title={l.usuario_nombre}>
                            {l.usuario_nombre}
                          </span>
                        </td>
                        <td>
                          <CeldaFecha iso={l.fecha_creacion} />
                        </td>
                        <td className="col-acciones">
                          <AccionesFila etiqueta={`Más acciones del lote #${l.id}`} acciones={accionesDeLote(l)} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
          {vista === "lotes" && lotes && !errorLotes && <Paginacion {...pagLotes} etiqueta="lotes" />}
        </section>

      </div>

      {detalleId !== null && (
        <OrderDetailModal
          pedidoId={detalleId}
          soloLectura={!tienePermiso(actual, "orders.change_pedido")}
          onCerrar={() => setDetalleId(null)}
          // El modal sigue abierto tras guardar (se puede imprimir o seguir
          // editando); la tabla de fondo se refresca con el total nuevo.
          onGuardado={recargarListados}
        />
      )}

      {registrando && (
        <RegistrarPedidoModal
          onCerrar={() => setRegistrando(false)}
          onRegistrado={(id, cliente) => {
            setRegistrando(false);
            recargarListados();
            alertaExito(cliente ? `Pedido #${id} registrado para ${cliente}` : `Pedido #${id} registrado`);
            // Se abre para ajustar precios o cantidades, que es lo siguiente
            // que se hace con un pedido apuntado al teléfono.
            setDetalleId(id);
          }}
        />
      )}

      {creandoLote && (
        <CrearLoteModal
          seleccion={[...seleccion]}
          onCerrar={() => setCreandoLote(false)}
          onCreado={(id) => {
            setCreandoLote(false);
            setSeleccion(new Set());
            // El lote ya está creado y repartido: se sigue en su tablero.
            navegar(`/plano?pestana=lotes&lote=${id}`);
          }}
        />
      )}

      {loteAbiertoId !== null && (
        <LoteDetailModal
          loteId={loteAbiertoId}
          onCerrar={() => setLoteAbiertoId(null)}
          onVerPedido={(id) => {
            setLoteAbiertoId(null);
            setDetalleId(id);
          }}
        />
      )}
    </>
  );
}
