import { useEffect, useRef, useState } from "react";
import { AlertTriangle, LoaderCircle, RotateCw, type LucideIcon } from "lucide-react";
import "./cargador.css";

export interface CargadorProps {
  /** Qué se está preparando: «Cargando productos». */
  titulo: string;
  /** Qué está haciendo el sistema, en una línea. */
  descripcion?: string;
  /** Ícono del módulo (lucide). Sin él, un indicador circular genérico. */
  icono?: LucideIcon;
  /**
   * Avance real, de 0 a 100. Si se omite (o es null) el cargador es
   * INDETERMINADO: barra en movimiento y sin cifra. Nunca se debe pasar un
   * número que no salga de algo medido (tareas terminadas, páginas recibidas…).
   */
  porcentaje?: number | null;
  /** La operación en curso: «Consultando categorías». Debe nombrar algo que de verdad esté pasando. */
  etapa?: string | null;
  /** Detalle verificable del avance: «2 de 3 consultas», «500 de 1.240 clientes». */
  detalle?: string | null;
  /** `error` reemplaza la barra por el mensaje y, si hay `onReintentar`, un botón. */
  estado?: "cargando" | "error";
  error?: string | null;
  onReintentar?: () => void;
  /**
   * - `pantalla`: centrado en toda la ventana (la carga inicial del panel).
   * - `modulo`: ocupa el área de contenido de un módulo, centrado en ella
   *   (la carga inicial de Clientes, Pedidos, Catálogo…).
   * - `bloque`: centrado dentro de una sección o panel.
   * - `compacto`: una línea con barra delgada, para secciones pequeñas.
   */
  variante?: "pantalla" | "modulo" | "bloque" | "compacto";
  /** Tras cuánto tiempo (ms) aparece el aviso de que la carga va lenta. */
  avisoDemoraMs?: number;
}

/** El cargador del panel: uno solo para todos los módulos. */
export function Cargador({
  titulo,
  descripcion,
  icono: IconoModulo,
  porcentaje = null,
  etapa,
  detalle,
  estado = "cargando",
  error,
  onReintentar,
  variante = "bloque",
  avisoDemoraMs = 8000,
}: CargadorProps) {
  const determinado = typeof porcentaje === "number" && Number.isFinite(porcentaje);
  const objetivo = determinado ? Math.min(100, Math.max(0, porcentaje)) : 0;
  const mostrado = useCifraSuave(objetivo, determinado);
  const tarda = useTardanza(estado === "cargando", avisoDemoraMs);
  const conError = estado === "error";

  if (variante === "compacto") {
    return (
      <div className={`cargador cargador--compacto${conError ? " cargador--error" : ""}`} aria-busy={!conError}>
        <div className="cargador-compacto-fila">
          {conError ? <AlertTriangle size={15} aria-hidden /> : <LoaderCircle size={15} className="cargador-giro" aria-hidden />}
          <span role={conError ? "alert" : "status"}>{conError ? error || titulo : titulo}</span>
          {determinado && !conError && <strong className="cargador-compacto-cifra">{mostrado}%</strong>}
        </div>
        {!conError && <Barra determinado={determinado} valor={objetivo} etiqueta={titulo} />}
      </div>
    );
  }

  return (
    <div
      className={`cargador cargador--${variante}${conError ? " cargador--error" : ""}`}
      aria-busy={!conError}
    >
      <div className="cargador-tarjeta">
        <div className="cargador-icono" aria-hidden>
          {conError ? (
            <AlertTriangle size={26} />
          ) : IconoModulo ? (
            <IconoModulo size={26} className="cargador-icono-latido" aria-hidden />
          ) : (
            <LoaderCircle size={26} className="cargador-giro" aria-hidden />
          )}
        </div>

        <h2 className="cargador-titulo">{conError ? "No se pudo completar la carga" : titulo}</h2>
        {conError ? (
          <p className="cargador-descripcion" role="alert">
            {error || "Revisa tu conexión e inténtalo de nuevo."}
          </p>
        ) : (
          descripcion && <p className="cargador-descripcion">{descripcion}</p>
        )}

        {conError ? (
          onReintentar && (
            <button type="button" className="btn primario cargador-reintentar" onClick={onReintentar}>
              <RotateCw size={15} aria-hidden /> Reintentar
            </button>
          )
        ) : (
          <div className="cargador-progreso">
            {determinado && (
              <div className="cargador-cifra" aria-hidden>
                {mostrado}
                <span>%</span>
              </div>
            )}
            <Barra determinado={determinado} valor={objetivo} etiqueta={titulo} />
            <div className="cargador-pie" role="status" aria-live="polite">
              {etapa && <span className="cargador-etapa">{etapa}</span>}
              {detalle && <span className="cargador-detalle">{detalle}</span>}
            </div>
            {tarda && (
              <p className="cargador-demora">
                Está tardando más de lo habitual. La carga sigue en curso; puede deberse a la conexión.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Barra({ determinado, valor, etiqueta }: { determinado: boolean; valor: number; etiqueta: string }) {
  return (
    <div
      className={`cargador-barra${determinado ? "" : " cargador-barra--indeterminada"}`}
      role="progressbar"
      aria-label={etiqueta}
      aria-valuemin={determinado ? 0 : undefined}
      aria-valuemax={determinado ? 100 : undefined}
      aria-valuenow={determinado ? Math.round(valor) : undefined}
    >
      <div
        className="cargador-barra-relleno"
        style={determinado ? { transform: `scaleX(${valor / 100})` } : undefined}
      />
    </div>
  );
}

/**
 * La cifra sube hasta el valor real en ~400 ms en vez de saltar. Nunca baja
 * mientras el cargador esté montado, y nunca pasa del valor que llegó.
 */
function useCifraSuave(objetivo: number, activo: boolean): number {
  const [valor, setValor] = useState(Math.round(objetivo));
  const actual = useRef(valor);

  useEffect(() => {
    if (!activo) return;
    const desde = actual.current;
    const hasta = Math.max(desde, Math.round(objetivo));
    if (hasta === desde) return;
    const sinMovimiento = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (sinMovimiento) {
      actual.current = hasta;
      setValor(hasta);
      return;
    }
    const inicio = performance.now();
    let cuadro = 0;
    const paso = (ahora: number) => {
      const t = Math.min(1, (ahora - inicio) / 400);
      const v = Math.round(desde + (hasta - desde) * (1 - (1 - t) ** 3));
      actual.current = v;
      setValor(v);
      if (t < 1) cuadro = requestAnimationFrame(paso);
    };
    cuadro = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(cuadro);
  }, [objetivo, activo]);

  return valor;
}

/** true cuando la carga lleva más de `ms` en curso. Solo informa: no cambia nada de la carga. */
function useTardanza(enCurso: boolean, ms: number): boolean {
  const [tarda, setTarda] = useState(false);
  useEffect(() => {
    setTarda(false);
    if (!enCurso) return;
    const t = window.setTimeout(() => setTarda(true), ms);
    return () => window.clearTimeout(t);
  }, [enCurso, ms]);
  return tarda;
}
