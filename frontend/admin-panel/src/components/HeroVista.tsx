import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ShieldCheck, type LucideIcon } from "lucide-react";
import { LAYOUT_POR_DEFECTO, SECCIONES_DISPONIBLES } from "../sidebarConfig";

/** Un indicador compacto del hero: siempre con datos que la vista ya tiene. */
export interface IndicadorHero {
  icono: LucideIcon;
  valor: ReactNode;
  etiqueta: string;
  /** Texto del tooltip, si la cifra necesita explicación. */
  ayuda?: string;
  /** Resalta el icono (p. ej. algo pendiente de atender). */
  tono?: "neutro" | "verde" | "ambar" | "rojo";
}

interface Props {
  titulo: ReactNode;
  descripcion?: ReactNode;
  /** Icono de la vista. Por defecto, el mismo del menú lateral para esta ruta. */
  icono?: LucideIcon;
  /** Etiqueta de sección sobre el título. Por defecto, el grupo del menú ("Operación", "Catálogo"…). */
  seccion?: string;
  indicadores?: IndicadorHero[];
  /** Tarjetas KPI de la vista (p. ej. `.kpis-gestion` con `TarjetaKpi`), en pequeño junto al título. */
  kpis?: ReactNode;
  /** Botones a la derecha del título. */
  acciones?: ReactNode;
  /** Fila inferior: buscador, filtros, pestañas… */
  children?: ReactNode;
  /** Dentro de `.contenido` (sin margen propio) en vez de en lugar de la barra superior. */
  incrustado?: boolean;
  className?: string;
}

/** La sección del menú que corresponde a la ruta actual (la más específica). */
function seccionDeRuta(ruta: string) {
  const candidatas = SECCIONES_DISPONIBLES.filter((s) =>
    s.to === "/" ? ruta === "/" : ruta === s.to || ruta.startsWith(s.to + "/")
  );
  const s = candidatas.sort((a, b) => b.to.length - a.to.length)[0];
  if (!s) return null;
  const grupo = LAYOUT_POR_DEFECTO.find((n) => n.tipo === "grupo" && n.items.includes(s.clave));
  return { icono: s.icon, grupo: grupo && grupo.tipo === "grupo" ? grupo.titulo : undefined };
}

/**
 * Encabezado de cada vista del panel: icono, sección, título, descripción,
 * indicadores compactos y acciones; debajo, opcionalmente, las herramientas
 * (buscador, filtros). El mismo diseño en todas las vistas.
 */
export default function HeroVista({
  titulo,
  descripcion,
  icono,
  seccion,
  indicadores,
  kpis,
  acciones,
  children,
  incrustado = false,
  className = "",
}: Props) {
  const { pathname } = useLocation();
  const deRuta = seccionDeRuta(pathname);
  const Icono = icono ?? deRuta?.icono;
  const etiqueta = seccion ?? deRuta?.grupo ?? "Panel administrativo";

  return (
    <section className={`hero-vista ${incrustado ? "hero-vista--incrustado" : ""} ${className}`.trim()}>
      <div className="hero-vista-top">
        <div className="hero-vista-titulo">
          {Icono && (
            <span className="hero-vista-icono" aria-hidden>
              <Icono size={22} />
            </span>
          )}
          <div className="hero-vista-textos">
            <span className="hero-vista-seccion">
              <ShieldCheck size={12} aria-hidden /> {etiqueta}
            </span>
            <h1>{titulo}</h1>
            {descripcion && <div className="hero-vista-desc">{descripcion}</div>}
          </div>
        </div>

        {indicadores && indicadores.length > 0 && (
          <ul className="hero-vista-kpis" aria-label="Resumen">
            {indicadores.map(({ icono: I, valor, etiqueta: e, ayuda, tono = "neutro" }) => (
              <li key={e} className={`tono-${tono}`} title={ayuda}>
                <I size={15} aria-hidden />
                <span>
                  <strong>{valor}</strong>
                  <small>{e}</small>
                </span>
              </li>
            ))}
          </ul>
        )}

        {kpis && <div className="hero-vista-tarjetas">{kpis}</div>}

        {/* Sin fila de herramientas, las acciones van junto al título. */}
        {acciones && !children && <div className="hero-vista-acciones">{acciones}</div>}
      </div>

      {/* Con buscador/filtros, las acciones cierran esa fila, como en Catálogo. */}
      {children && (
        <div className="hero-vista-herramientas">
          {children}
          {acciones && <div className="hero-vista-acciones">{acciones}</div>}
        </div>
      )}
    </section>
  );
}
