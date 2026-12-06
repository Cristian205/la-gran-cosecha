import { useEffect, useMemo, useState } from "react";
import { comprobacionesSeo, nivelSeo } from "./SeoProducto";
import { useSearchParams } from "react-router-dom";
import HeroVista from "../../components/HeroVista";
import { Cargador } from "../../components/cargador/Cargador";
import { MenuFiltros } from "../../components/gestion/FiltrosColumna";
import { AccionRedonda, BarraTabla, BotonExportarExcel } from "../../components/gestion/BarraTabla";
import { useProgresoTareas, type TareaDeCarga } from "../../components/cargador/useProgresoTareas";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Boxes,
  FolderCog,
  History,
  ImageOff,
  Layers,
  Package,
  PackageX,
  Pencil,
  Plus,
  PowerOff,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  actualizarProductoParcial,
  desactivarProducto,
  eliminarProductoDefinitivo,
  obtenerConsecuenciasEliminar,
  type ConsecuenciasEliminar,
  obtenerCategorias,
  obtenerPaginaProductos,
  obtenerUnidades,
} from "../../api/resources";
import type { Categoria, Presentacion, Producto, UnidadMedida } from "../../types";
import { extraerMensajeError, formatoPrecio, tienePermiso } from "../../utils";
import { describirRegla } from "../../utils/cantidades";
import { alertaConLista, alertaError, alertaExito, confirmarAccion, confirmarConConsecuencias } from "../../utils/alertas";
import { Tooltip } from "../../components/Tooltip";
import { useAuth } from "../../auth/AuthContext";
import { CategoriesManagerModal } from "./CategoriesManagerModal";
import { ProductFormModal } from "./ProductFormModal";
import { PriceHistoryModal } from "./PriceHistoryModal";
import { obtenerHistorialPrecios } from "../../api/resources";


const TAMANOS_PAGINA = [50, 100, 150, 200];

// Paleta con más tonos que categorías esperadas, para que nunca se repita un color
// entre dos categorías (antes usaba id % 6 con solo 6 colores, y con más de 6
// categorías dos terminaban con el mismo — p.ej. Tubérculos y Jabones).
const PALETA_CATEGORIA = [
  "linear-gradient(135deg, #059669, #047857)",
  "linear-gradient(135deg, #2563eb, #1d4ed8)",
  "linear-gradient(135deg, #d97706, #b45309)",
  "linear-gradient(135deg, #db2777, #be185d)",
  "linear-gradient(135deg, #7c3aed, #6d28d9)",
  "linear-gradient(135deg, #0891b2, #0e7490)",
  "linear-gradient(135deg, #dc2626, #b91c1c)",
  "linear-gradient(135deg, #0d9488, #0f766e)",
  "linear-gradient(135deg, #65a30d, #4d7c0f)",
  "linear-gradient(135deg, #e11d48, #be123c)",
  "linear-gradient(135deg, #0284c7, #0369a1)",
  "linear-gradient(135deg, #a855f7, #9333ea)",
];

/**
 * Asigna un color único por categoría según su posición ordenada (no el id
 * crudo): así, aunque haya huecos en los ids por categorías borradas, dos
 * categorías nunca terminan compartiendo color por una coincidencia de módulo.
 */
function coloresPorCategoria(categorias: { id: number }[]): Map<number, string> {
  const ordenadas = [...categorias].sort((a, b) => a.id - b.id);
  return new Map(ordenadas.map((c, i) => [c.id, PALETA_CATEGORIA[i % PALETA_CATEGORIA.length]]));
}

/** Las consultas de la carga inicial del catálogo; el avance es cuántas terminaron. */
const CARGA_CATALOGO: readonly TareaDeCarga<"categorias" | "unidades" | "productos">[] = [
  { clave: "categorias", etapa: "Preparando catálogo" },
  { clave: "unidades", etapa: "Consultando unidades de medida" },
  { clave: "productos", etapa: "Cargando productos y presentaciones" },
];

export function ProductsPage() {
  const { usuario: actual } = useAuth();
  const [searchParams] = useSearchParams();
  const [productos, setProductos] = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [unidades, setUnidades] = useState<UnidadMedida[]>([]);
  const [busqueda, setBusqueda] = useState(() => searchParams.get("q") ?? "");
  const [categoriaFiltro, setCategoriaFiltro] = useState<number | "">("");
  /**
   * Papelera: los productos inactivos viven aparte del catálogo. El catálogo
   * muestra solo los activos; desactivar uno lo manda aquí, y desde aquí se
   * restaura o se elimina del sistema.
   */
  const [papelera, setPapelera] = useState(false);
  const [enPapelera, setEnPapelera] = useState(0);
  const [cargando, setCargando] = useState(true);
  const cargaInicial = useProgresoTareas(CARGA_CATALOGO);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(TAMANOS_PAGINA[0]);
  const [total, setTotal] = useState(0);
  /** Activos sin filtros: se toma de la carga normal del catálogo, sin consulta extra. */
  const [totalActivos, setTotalActivos] = useState<number | null>(null);

  const [modalAbierto, setModalAbierto] = useState(false);
  const [editando, setEditando] = useState<Producto | null>(null);
  const [historialDe, setHistorialDe] = useState<Producto | null>(null);
  const [modalCategorias, setModalCategorias] = useState(false);
  /** Tarjetas con todas sus presentaciones desplegadas. */
  const [expandidas, setExpandidas] = useState<Set<number>>(new Set());

  function alternarExpandida(id: number) {
    setExpandidas((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });
  }

  const coloresCategoria = useMemo(() => coloresPorCategoria(categorias), [categorias]);

  const hayFiltrosActivos = busqueda !== "" || categoriaFiltro !== "";

  function cargar() {
    setCargando(true);
    obtenerPaginaProductos({
      search: busqueda || undefined,
      categoria: categoriaFiltro === "" ? undefined : categoriaFiltro,
      estado: papelera ? "inactivos" : "activos",
      page: pagina,
      page_size: porPagina,
    })
      .then(({ resultados, total }) => {
        setProductos(resultados);
        setTotal(total);
        if (!papelera && !hayFiltrosActivos) setTotalActivos(total);
        if (!papelera && !hayFiltrosActivos) setTotalActivos(total);
        cargaInicial.completar("productos");
      })
      .catch(() => cargaInicial.fallar("No se pudieron cargar los productos."))
      .finally(() => setCargando(false));
    contarPapelera();
  }

  /** Cuántos hay en la papelera, para el botón (aunque no se esté en ella). */
  function contarPapelera() {
    obtenerPaginaProductos({ estado: "inactivos", page: 1, page_size: 1 })
      .then(({ total }) => setEnPapelera(total))
      .catch(() => {});
  }

  function cargarCategorias() {
    obtenerCategorias()
      .then((c) => {
        setCategorias(c);
        cargaInicial.completar("categorias");
      })
      .catch(() => cargaInicial.fallar("No se pudieron cargar las categorías."));
  }

  function cargarUnidades() {
    obtenerUnidades()
      .then((u) => {
        setUnidades(u);
        cargaInicial.completar("unidades");
      })
      .catch(() => cargaInicial.fallar("No se pudieron cargar las unidades de medida."));
  }

  /** Reintento de la carga inicial: repite las mismas consultas. */
  function reintentarCargaInicial() {
    cargaInicial.reiniciar();
    cargarCategorias();
    cargarUnidades();
    cargar();
  }

  useEffect(() => {
    cargarCategorias();
    cargarUnidades();
  }, []);

  useEffect(() => {
    const t = setTimeout(cargar, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda, categoriaFiltro, papelera, pagina, porPagina]);

  // Al cambiar un filtro hay que volver al principio: quedarse en la página 7
  // de un resultado que ahora tiene dos páginas mostraría una lista vacía.
  useEffect(() => {
    setPagina(1);
  }, [busqueda, categoriaFiltro, papelera, porPagina]);

  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const desde = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const hasta = Math.min(pagina * porPagina, total);

  function limpiarFiltros() {
    setBusqueda("");
    setCategoriaFiltro("");
  }

  function abrirNuevo() {
    setEditando(null);
    setModalAbierto(true);
  }
  function abrirEdicion(p: Producto) {
    setEditando(p);
    setModalAbierto(true);
  }

  async function alternarEstado(p: Producto) {
    if (p.estado_producto) {
      if (
        !(await confirmarAccion(
          `¿Desactivar "${p.nombre_producto}"?`,
          "Sale del catálogo y de la tienda y pasa a la papelera, desde donde puedes restaurarlo o eliminarlo.",
          "Desactivar"
        ))
      )
        return;
    }
    try {
      if (p.estado_producto) {
        await desactivarProducto(p.id);
      } else {
        // PATCH de un solo campo: reenviar el producto entero (como hacía el
        // PUT de antes) desactivaba de paso las presentaciones inactivas que
        // no venían en la lista y podía pisar cambios de otra persona.
        await actualizarProductoParcial(p.id, { estado_producto: true });
      }
      cargar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo actualizar el estado del producto."));
    }
  }

  /**
   * Antes de borrar, el backend dice qué se llevaría consigo y si algo lo
   * impide; la alerta lo muestra tal cual, con las cifras de ESTE producto.
   */
  async function eliminarDefinitivo(p: Producto) {
    let c: ConsecuenciasEliminar;
    try {
      c = await obtenerConsecuenciasEliminar(p.id);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo comprobar qué implica eliminar el producto."));
      return;
    }

    if (!c.puede_eliminar) {
      await alertaConLista(
        `"${p.nombre_producto}" no se puede eliminar`,
        c.activo
          ? "Está activo. Desactívalo primero para enviarlo a la papelera."
          : "Ya forma parte del historial de tu negocio. Figura en:",
        c.bloqueos,
        c.activo
          ? undefined
          : "Borrarlo dejaría esos registros sin producto. Se queda en la papelera: no aparece en el catálogo ni en la tienda."
      );
      return;
    }

    const consecuencias = [
      "El producto desaparece del sistema: no se podrá restaurar ni volver a consultar.",
      ...c.se_borra.map((x) => `Se borran ${x}.`),
      ...(c.fotos > 0
        ? [c.fotos === 1 ? "Se borra su foto del almacenamiento." : `Se borran sus ${c.fotos} fotos del almacenamiento.`]
        : []),
    ];
    if (
      !(await confirmarConConsecuencias({
        titulo: `¿Eliminar "${p.nombre_producto}" definitivamente?`,
        intro: "Esto es lo que va a pasar:",
        consecuencias,
        seConserva: ["Los pedidos, ventas e informes: este producto no figura en ninguno.", "Los archivos de la Biblioteca."],
        textoConfirmar: "Eliminar definitivamente",
      }))
    )
      return;
    try {
      await eliminarProductoDefinitivo(p.id);
      cargar();
      alertaExito(`"${p.nombre_producto}" se eliminó del sistema.`);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo eliminar el producto."));
    }
  }

  /**
   * La presentación ACTIVA más barata, para el "Desde": el precio va con su
   * unidad ("$2.000 / kg") porque un mínimo que mezcla kilos y bultos sin
   * decir cuál es no significa nada. Sin activas no hay precio que mostrar.
   */
  function masBarata(p: Producto): Presentacion | null {
    const activas = p.presentaciones.filter((x) => x.estado_presentacion);
    if (activas.length === 0) return null;
    return activas.reduce((min, x) => (Number(x.precio_unitario) < Number(min.precio_unitario) ? x : min));
  }

  // Carga inicial: solo el cargador, con el avance real de sus tres consultas.
  if (!cargaInicial.terminado) {
    return (
      <Cargador
        variante="modulo"
        icono={Boxes}
        titulo="Preparando catálogo"
        descripcion="Reunimos categorías, unidades de medida y productos con sus presentaciones."
        porcentaje={cargaInicial.porcentaje}
        etapa={cargaInicial.etapa}
        detalle={cargaInicial.detalle}
        estado={cargaInicial.error ? "error" : "cargando"}
        error={cargaInicial.error}
        onReintentar={reintentarCargaInicial}
      />
    );
  }

  return (
    <>
      <div className="contenido contenido--catalogo">
        {/* Hero: título, indicadores reales y herramientas de gestión del catálogo. */}
        <HeroVista
          incrustado
          icono={papelera ? PackageX : Boxes}
          seccion="Panel administrativo"
          titulo={papelera ? "Papelera" : "Catálogo"}
          descripcion={
            papelera
              ? "Productos desactivados: restáuralos al catálogo o elimínalos definitivamente."
              : "Gestiona los productos, presentaciones y categorías de tu tienda."
          }
          // Datos que la vista ya carga: no se hace ninguna consulta extra.
          indicadores={[
            {
              icono: Package,
              valor: totalActivos === null ? "—" : (totalActivos + enPapelera).toLocaleString("es-CO"),
              etiqueta: "Productos registrados",
              ayuda: "Productos activos más los que están en la papelera",
            },
            { icono: FolderCog, valor: categorias.length.toLocaleString("es-CO"), etiqueta: "Categorías" },
            {
              icono: Trash2,
              valor: enPapelera.toLocaleString("es-CO"),
              etiqueta: "En papelera",
              tono: enPapelera > 0 ? "rojo" : "neutro",
            },
          ]}
        />

        <div className="panel">
          {/* Una sola línea: el buscador y, a la derecha, las acciones. */}
          <BarraTabla
            busqueda={{
              valor: busqueda,
              onCambiar: setBusqueda,
              placeholder: "Buscar por nombre o categoría",
              etiqueta: "Buscar por nombre o categoría",
            }}
            izquierda={
              hayFiltrosActivos && (
                <button type="button" className="btn-limpiar" onClick={limpiarFiltros}>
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
              activos={categoriaFiltro !== "" ? 1 : 0}
              onLimpiar={() => setCategoriaFiltro("")}
              antes={
                <div className="menu-filtros-grupo">
                  <span className="menu-filtros-titulo">Categoría</span>
                  <select
                    className={`select-filtro ${categoriaFiltro !== "" ? "con-valor" : ""}`}
                    aria-label="Filtrar por categoría"
                    value={categoriaFiltro}
                    onChange={(e) => setCategoriaFiltro(e.target.value === "" ? "" : Number(e.target.value))}
                  >
                    <option value="">Todas las categorías</option>
                    {categorias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre_categoria}
                      </option>
                    ))}
                  </select>
                </div>
              }
            />
            {papelera ? (
              <AccionRedonda icono={ChevronLeft} etiqueta="Volver" onClick={() => setPapelera(false)} />
            ) : (
              <>
                <AccionRedonda
                  icono={Trash2}
                  etiqueta="Papelera"
                  ariaLabel={enPapelera > 0 ? `Papelera (${enPapelera})` : "Papelera"}
                  onClick={() => setPapelera(true)}
                  contador={enPapelera}
                  tonoContador="rojo"
                />
                <AccionRedonda icono={FolderCog} etiqueta="Categorías" onClick={() => setModalCategorias(true)} />
              </>
            )}
            <BotonExportarExcel
              titulo={papelera ? "Productos inactivos" : "Catálogo de productos"}
              archivo={papelera ? "productos_inactivos" : "catalogo"}
              columnas={[
                { clave: "codigo", etiqueta: "Código", valor: (p) => p.codigo_producto },
                { clave: "nombre", etiqueta: "Producto", valor: (p) => p.nombre_producto },
                { clave: "categoria", etiqueta: "Categoría", valor: (p) => p.categoria_nombre },
                {
                  clave: "presentaciones",
                  etiqueta: "Presentaciones",
                  tipo: "numero",
                  valor: (p) => p.num_presentaciones ?? p.presentaciones.length,
                },
                {
                  clave: "precio",
                  etiqueta: "Precio desde",
                  tipo: "moneda",
                  valor: (p) => (p.precio_desde ? Number(p.precio_desde) : null),
                },
                { clave: "estado", etiqueta: "Estado", valor: (p) => (p.estado_producto ? "Activo" : "Inactivo") },
              ]}
              // El catálogo llega por páginas: el Excel trae TODAS las del filtro actual, no solo la visible.
              filas={async () => {
                const todos: Producto[] = [];
                for (let page = 1; ; page++) {
                  const { resultados, total: totalFiltro } = await obtenerPaginaProductos({
                    search: busqueda || undefined,
                    categoria: categoriaFiltro === "" ? undefined : categoriaFiltro,
                    estado: papelera ? "inactivos" : "activos",
                    page,
                    page_size: 200,
                  });
                  todos.push(...resultados);
                  if (resultados.length === 0 || todos.length >= totalFiltro) return todos;
                }
              }}
              notas={hayFiltrosActivos ? "Lista filtrada, tal como se ve en el panel." : ""}
              disabled={cargando || total === 0}
            />
            {!papelera && <AccionRedonda icono={Plus} etiqueta="Registrar producto" onClick={abrirNuevo} primaria />}
          </BarraTabla>

          {cargando ? (
            <div className="catalogo-grid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div className="skeleton-card" key={i}>
                  <div className="skeleton-img skeleton-shimmer" />
                  <div className="skeleton-line skeleton-shimmer" />
                  <div
                    className="skeleton-line skeleton-shimmer corta"
                    style={{ marginBottom: "1rem" }}
                  />
                </div>
              ))}
            </div>
          ) : productos.length === 0 ? (
            <div className="vacio">
              <PackageX size={34} style={{ opacity: 0.5, marginBottom: ".5rem" }} />
              <div>
                {papelera && !hayFiltrosActivos
                  ? "La papelera está vacía: aquí llegan los productos que desactives."
                  : "Sin productos que coincidan con los filtros"}
              </div>
            </div>
          ) : (
            <div className="catalogo-grid carga-revela">
              {productos.map((p, i) => {
                const activas = p.presentaciones.filter((x) => x.estado_presentacion);
                const inactivas = p.num_presentaciones_inactivas ?? 0;
                const barata = masBarata(p);
                const expandida = expandidas.has(p.id);
                return (
                  <div
                    className={`producto-card ${
                      !p.estado_producto ? "card-inactiva" : ""
                    }`}
                    style={{ animationDelay: `${Math.min(i, 10) * 0.04}s` }}
                    key={p.id}
                  >
                    <div className="producto-img">
                      {p.imagen_url ? (
                        <img src={p.imagen_url} alt={p.nombre_producto} loading="lazy" decoding="async" />
                      ) : (
                        <ImageOff size={26} />
                      )}
                      {/* Categoría y estado, pequeños y en las esquinas de abajo: no tapan la foto. */}
                      <span className="categoria-pill" title={`Categoría: ${p.categoria_nombre}`}>
                        <i style={{ background: coloresCategoria.get(p.categoria) ?? PALETA_CATEGORIA[0] }} aria-hidden />
                        {p.categoria_nombre}
                      </span>
                      <span
                        className={`estado-dot ${p.estado_producto ? "" : "inactivo"}`}
                        title={p.estado_producto ? "Activo: visible en la tienda" : "Inactivo: oculto en la tienda"}
                        aria-hidden
                      />
                    </div>

                    <div className="producto-body">
                      <div className="producto-id">
                        <span className="codigo" title="Código del producto">
                          {p.codigo_producto}
                        </span>
                        <ChipSeo producto={p} />
                      </div>
                      <span className="nombre" title={p.nombre_producto}>
                        {p.nombre_producto}
                      </span>

                      {barata ? (
                        <div className="precio-desde">
                          <span className="precio-label">{activas.length > 1 ? "Precio desde" : "Precio"}</span>
                          <span className="precio-linea">
                            <span className="precio-valor">{formatoPrecio(barata.precio_unitario)}</span>
                            <span className="precio-unidad">
                              / {barata.unidad_venta_abreviatura || barata.unidad_venta_nombre}
                            </span>
                          </span>
                        </div>
                      ) : (
                        <div className="precio-desde sin-precio">Sin precio: no hay presentaciones activas</div>
                      )}

                      <div className="producto-presentaciones">
                        <div className="pres-header">
                          <Layers size={12} aria-hidden />
                          <span>
                            {activas.length} {activas.length === 1 ? "presentación activa" : "presentaciones activas"}
                          </span>
                          {inactivas > 0 && (
                            <span
                              className="pres-inactivas"
                              title={`${inactivas} ${inactivas === 1 ? "presentación inactiva" : "presentaciones inactivas"}: no se venden en la tienda`}
                            >
                              {inactivas} {inactivas === 1 ? "inactiva" : "inactivas"}
                            </span>
                          )}
                        </div>
                        {activas.length > 0 && (
                          <ul className={expandida ? "pres-lista expandida" : "pres-lista"} id={"pres-" + p.id}>
                            {(expandida ? activas : activas.slice(0, 2)).map((pr) => (
                              <li className="pres-chip" key={pr.id}>
                                <span className="pres-nombre" title={pr.nombre_presentacion}>
                                  {pr.nombre_presentacion}
                                </span>
                                <span className="pres-precio">{formatoPrecio(pr.precio_unitario)}</span>
                                <small className="pres-detalle">
                                  {pr.unidad_venta_nombre} · {describirRegla(pr.cantidad_minima, pr.incremento_cantidad)}
                                </small>
                              </li>
                            ))}
                          </ul>
                        )}
                        {activas.length > 2 && (
                          <button
                            type="button"
                            className="pres-mas"
                            aria-expanded={expandida}
                            aria-controls={"pres-" + p.id}
                            onClick={() => alternarExpandida(p.id)}
                          >
                            {expandida ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
                            {expandida ? "Ver menos" : `Ver ${activas.length - 2} más`}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="producto-footer">
                      <span
                        className={`producto-estado ${p.estado_producto ? "activo" : "inactivo"}`}
                        title={p.estado_producto ? "Visible en la tienda" : "Oculto en la tienda"}
                      >
                        <i aria-hidden />
                        {p.estado_producto ? "Activo" : "Inactivo"}
                      </span>
                      <div className="acciones">
                        <Tooltip label="Ver historial de precios">
                          <button
                            type="button"
                            className="btn-icon info"
                            onClick={() => setHistorialDe(p)}
                            aria-label="Historial de precios"
                          >
                            <History size={16} />
                          </button>
                        </Tooltip>
                        {tienePermiso(actual, "catalog.change_producto") && (
                          <Tooltip label="Editar producto">
                            <button
                              type="button"
                              className="btn-icon editar"
                              onClick={() => abrirEdicion(p)}
                              aria-label="Editar producto"
                            >
                              <Pencil size={16} />
                            </button>
                          </Tooltip>
                        )}
                        {tienePermiso(
                          actual,
                          p.estado_producto ? "catalog.delete_producto" : "catalog.change_producto"
                        ) && (
                          <Tooltip label={p.estado_producto ? "Desactivar: ocultar de la tienda" : "Restaurar al catálogo"}>
                            <button
                              type="button"
                              className={`btn-icon ${
                                p.estado_producto ? "peligro" : "exito"
                              }`}
                              onClick={() => alternarEstado(p)}
                              aria-label={p.estado_producto ? "Desactivar producto" : "Restaurar al catálogo"}
                            >
                              {p.estado_producto ? (
                                <PowerOff size={16} />
                              ) : (
                                <Undo2 size={16} />
                              )}
                            </button>
                          </Tooltip>
                        )}
                        {papelera && !p.estado_producto && tienePermiso(actual, "catalog.delete_producto") && (
                          <Tooltip label="Eliminar definitivamente">
                            <button
                              type="button"
                              className="btn-icon peligro"
                              onClick={() => eliminarDefinitivo(p)}
                              aria-label="Eliminar definitivamente"
                            >
                              <Trash2 size={16} />
                            </button>
                          </Tooltip>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!cargando && total > 0 && (
            <div className="paginacion-bar">
              <span className="paginacion-info">
                Mostrando <strong>{desde}–{hasta}</strong> de <strong>{total}</strong>{" "}
                {total === 1 ? "producto" : "productos"}
              </span>

              <div className="paginacion-controles">
                <label className="paginacion-tamano">
                  Por página
                  <select
                    value={porPagina}
                    onChange={(e) => setPorPagina(Number(e.target.value))}
                  >
                    {TAMANOS_PAGINA.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="paginacion-botones">
                  <button
                    type="button"
                    onClick={() => setPagina((p) => Math.max(1, p - 1))}
                    disabled={pagina <= 1}
                    aria-label="Página anterior"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="paginacion-actual">
                    {pagina} / {totalPaginas}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                    disabled={pagina >= totalPaginas}
                    aria-label="Página siguiente"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {modalCategorias && (
        <CategoriesManagerModal
          onCerrar={() => setModalCategorias(false)}
          onCambio={cargarCategorias}
        />
      )}

      {modalAbierto && (
        <ProductFormModal
          producto={editando}
          categorias={categorias}
          unidades={unidades}
          onCerrar={() => setModalAbierto(false)}
          onGuardado={() => {
            setModalAbierto(false);
            cargar();
          }}
          onPresentacionesCambiadas={cargar}
          onUnidadCreada={(u) => setUnidades((prev) => [...prev, u])}
        />
      )}

      {historialDe && (
        <PriceHistoryModal
          titulo={`Historial de precios · ${historialDe.nombre_producto}`}
          cargar={() => obtenerHistorialPrecios(historialDe.id)}
          onCerrar={() => setHistorialDe(null)}
        />
      )}
    </>
  );
}

/**
 * El estado SEO de la ficha, de un vistazo: el mismo cálculo que la sección
 * «Posicionamiento en Google» del formulario (descripción, foto, palabra clave).
 */
function ChipSeo({ producto }: { producto: Producto }) {
  const comprobaciones = comprobacionesSeo({
    nombre: producto.nombre_producto,
    descripcion: producto.descripcion ?? "",
    tieneFoto: Boolean(producto.imagen_url),
    palabraClave: producto.palabra_clave ?? "",
  });
  const nivel = nivelSeo(comprobaciones, producto.descripcion ?? "");
  const pendientes = comprobaciones.filter((c) => !c.ok).map((c) => c.texto);
  const texto = { completo: "SEO completo", mejorable: "SEO mejorable", incompleto: "SEO incompleto" }[nivel];
  return (
    <span
      className={`seo-chip seo-chip--${nivel}`}
      title={pendientes.length ? `${texto}. Falta: ${pendientes.join("; ")}` : "SEO completo: ficha lista para Google"}
      aria-label={texto}
    >
      <i aria-hidden />
      {texto}
    </span>
  );
}
