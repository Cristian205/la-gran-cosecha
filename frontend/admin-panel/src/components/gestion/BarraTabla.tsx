import { useState, type ReactNode } from "react";
import { FileSpreadsheet, Loader2, Search, X, type LucideIcon } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { extraerMensajeError, formatoFecha } from "../../utils";
import { alertaError, alertaExito } from "../../utils/alertas";
import { hoyISO } from "../../utils/fechas";
import type { TipoColumnaInforme } from "../../reportes/tipos";

/**
 * La barra del contenedor de una tabla, en UNA línea: el buscador a la
 * izquierda y las herramientas (Filtros, Columnas, Exportar, Actualizar) a la
 * derecha, como botones de ícono con su nombre debajo. Una acción
 * `primaria` (Nuevo…) se pinta como botón con texto, separada de las
 * herramientas. Si la vista tiene pestañas, las principales van arriba, en
 * `CabeceraTabla` (Tabla.tsx). La misma barra en todas las vistas del panel.
 */
export function BarraTabla({
  busqueda,
  izquierda,
  children,
}: {
  busqueda?: {
    valor: string;
    onCambiar: (valor: string) => void;
    placeholder: string;
    etiqueta: string;
    /** Muestra el indicador de búsqueda en curso en vez del botón de borrar. */
    buscando?: boolean;
  };
  /** Controles junto al buscador: un selector de fechas, «Limpiar filtros»… */
  izquierda?: ReactNode;
  /** Las acciones redondas. */
  children?: ReactNode;
}) {
  return (
    <div className="gestion-toolbar gestion-toolbar--linea">
      {busqueda && (
        <div className="buscador gestion-buscador">
          <Search size={16} />
          <input
            type="search"
            placeholder={busqueda.placeholder}
            value={busqueda.valor}
            onChange={(e) => busqueda.onCambiar(e.target.value)}
            aria-label={busqueda.etiqueta}
          />
          {busqueda.buscando ? (
            <Loader2 size={15} className="gestion-buscador-fin girando" aria-hidden="true" />
          ) : (
            busqueda.valor && (
              <button
                type="button"
                className="gestion-buscador-fin gestion-buscador-limpiar"
                onClick={() => busqueda.onCambiar("")}
                aria-label="Borrar búsqueda"
              >
                <X size={14} />
              </button>
            )
          )}
        </div>
      )}
      {izquierda}
      {children && (
        <div className="tabla-herramientas" role="group" aria-label="Herramientas de la tabla">
          {children}
        </div>
      )}
    </div>
  );
}

/** Botón redondo con su nombre debajo. */
export function AccionRedonda({
  icono: Icono,
  etiqueta,
  onClick,
  primaria = false,
  disabled = false,
  girando = false,
  activa = false,
  contador,
  tonoContador = "verde",
  ariaLabel,
  extra,
}: {
  icono: LucideIcon;
  etiqueta: string;
  onClick: () => void;
  /** La acción principal de la vista (Nuevo…): círculo verde. */
  primaria?: boolean;
  disabled?: boolean;
  /** El ícono gira (actualizando, exportando…). */
  girando?: boolean;
  /** Resaltada: su menú está abierto. */
  activa?: boolean;
  /** Número sobre el círculo (filtros aplicados). */
  contador?: number;
  /** Verde: filtros aplicados. Rojo: algo que atender (la papelera). */
  tonoContador?: "verde" | "rojo";
  ariaLabel?: string;
  /** Atributos ARIA del menú que abre, si abre uno. */
  extra?: { "aria-expanded"?: boolean; "aria-haspopup"?: "dialog" | "menu" | "true" };
}) {
  return (
    <button
      type="button"
      className={`accion-redonda${primaria ? " accion-redonda--primaria" : ""}${activa ? " abierta" : ""}`}
      onClick={onClick}
      disabled={disabled}
      aria-busy={girando || undefined}
      aria-label={ariaLabel}
      {...extra}
    >
      <span className="accion-redonda-circulo" aria-hidden="true">
        <Icono size={primaria ? 19 : 17} className={girando ? "girando" : undefined} />
        {contador !== undefined && contador > 0 && (
          <span className={`accion-redonda-contador${tonoContador === "verde" ? " accion-redonda-contador--verde" : ""}`}>
            {contador}
          </span>
        )}
      </span>
      <span className="accion-redonda-texto">{etiqueta}</span>
    </button>
  );
}

export interface ColumnaExportable<T> {
  clave: string;
  etiqueta: string;
  tipo?: TipoColumnaInforme;
  /** El dato en sí, sin el formato visual de la celda. */
  valor: (fila: T) => string | number | null | undefined;
}

/**
 * «Exportar Excel»: descarga lo que la vista muestra (filas ya filtradas y
 * ordenadas) con el formato de informe del panel (logo, nombre y color del
 * negocio). exceljs se carga solo al pulsarlo.
 */
export function BotonExportarExcel<T>({
  titulo,
  archivo,
  columnas,
  filas,
  notas = "",
  disabled = false,
}: {
  titulo: string;
  /** Nombre base del archivo; se le agrega la fecha. */
  archivo: string;
  columnas: ColumnaExportable<T>[];
  /** Las filas, o cómo traerlas al exportar (listas paginadas en el servidor). */
  filas: T[] | (() => Promise<T[]>);
  notas?: string;
  disabled?: boolean;
}) {
  const { usuario, marca } = useAuth();
  const [exportando, setExportando] = useState(false);

  async function exportar() {
    if (exportando || (Array.isArray(filas) && filas.length === 0)) return;
    setExportando(true);
    try {
      const datos = Array.isArray(filas) ? filas : await filas();
      const [{ descargarExcel }, { cargarLogo, VERDE_PANEL }] = await Promise.all([
        import("../../reportes/excel"),
        import("../../reportes/estilo"),
      ]);
      const logo = marca?.logoUrl ? await cargarLogo(marca.logoUrl) : null;
      const periodo = `Corte al ${formatoFecha(new Date().toISOString())}`;
      await descargarExcel(
        {
          titulo,
          periodo,
          columnas: columnas.map(({ clave, etiqueta, tipo }) => ({ clave, etiqueta, tipo: tipo ?? "texto" })),
          filas: datos.map((fila) => Object.fromEntries(columnas.map((c) => [c.clave, c.valor(fila) ?? ""]))),
          nombreArchivo: `${archivo}_${hoyISO()}`,
        },
        {
          formato: "excel",
          empresa: marca?.nombreEmpresa ?? "",
          titulo,
          notas,
          incluirLogo: Boolean(logo),
          color: marca?.color ?? VERDE_PANEL,
          incluirTotales: false,
          incluirPie: true,
          orientacion: "horizontal",
        },
        { logoUrl: marca?.logoUrl ?? null, generadoPor: usuario?.nombre_usuario ?? "", periodo },
        logo
      );
      alertaExito("Excel descargado");
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo generar el Excel. Inténtalo de nuevo."));
    } finally {
      setExportando(false);
    }
  }

  return (
    <AccionRedonda
      icono={exportando ? Loader2 : FileSpreadsheet}
      etiqueta={exportando ? "Exportando…" : "Exportar"}
      ariaLabel={exportando ? "Exportando a Excel…" : `Exportar ${filas.length.toLocaleString("es-CO")} registros a Excel`}
      onClick={exportar}
      girando={exportando}
      disabled={disabled || exportando || (Array.isArray(filas) && filas.length === 0)}
    />
  );
}
