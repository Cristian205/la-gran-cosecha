"use client";

import { Check, Clock, Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { useCart } from "@/estado/carrito";
import { ErrorDeCompra, compraApi, type ResumenCompra } from "@/lib/compra";
import { formatoPrecio, whatsappHref } from "@/lib/utiles";

const FECHA = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeStyle: "short" });
/** Cada cuánto se pregunta mientras el banco no responde, y hasta cuándo. */
const CADA_MS = 4000;
const INTENTOS = 45;

/** Lo que se dice en cada estado. Nunca «aprobado» sin que lo diga el servidor. */
function mensajeDe(r: ResumenCompra): { titulo: string; texto: string; tono: "bien" | "espera" | "mal" } {
  const entrega =
    r.entrega === "recoger"
      ? "Te avisamos cuando puedas pasar a recogerlo."
      : r.minutos > 0
        ? `Llega en ${r.minutos} minutos, aproximadamente.`
        : "Te avisamos cuando salga hacia ti.";
  switch (r.pago.estado) {
    case "APROBADO":
      return { titulo: "Pago aprobado", texto: `Ya estamos con tu pedido. ${entrega}`, tono: "bien" };
    case "AL_RECIBIR":
      return {
        titulo: "Recibimos tu pedido",
        texto: `${entrega} Pagas ${formatoPrecio(r.total)} al ${r.entrega === "recoger" ? "recoger" : "recibir"}.`,
        tono: "bien",
      };
    case "PENDIENTE":
      return {
        titulo: "Estamos confirmando tu pago",
        texto: "El banco todavía no responde. Puede tardar unos minutos; empezamos a cocinar apenas se apruebe.",
        tono: "espera",
      };
    default:
      return {
        titulo: "El pago no se completó",
        texto: r.pago.mensaje || "No se hizo ningún cobro. Puedes intentarlo otra vez o usar otro medio.",
        tono: "mal",
      };
  }
}

/**
 * El cierre de la compra: en qué quedó el pago, el número y el resumen.
 *
 * La pasarela devuelve aquí a la persona con `?id=…`, que NO prueba nada: se
 * le pasa al servidor para que él consulte la transacción. Mientras esté
 * pendiente se vuelve a preguntar sola.
 */
export function ConfirmacionCarta({ referencia }: { referencia: string }) {
  const transaccion = useSearchParams().get("id") ?? "";
  const { config } = useSiteConfig();
  const vaciar = useCart((s) => s.vaciar);
  const [r, setR] = useState<ResumenCompra | null>(null);
  const [error, setError] = useState<ErrorDeCompra | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [reintentando, setReintentando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const estado = r?.pago.estado;

  const consultar = useCallback(async () => {
    try {
      setR(await compraApi.estado(referencia, transaccion));
      setError(null);
    } catch (e) {
      setError(e instanceof ErrorDeCompra ? e : new ErrorDeCompra("No pudimos consultar tu pedido.", "ERROR"));
    }
  }, [referencia, transaccion]);

  useEffect(() => void consultar(), [consultar]);

  useEffect(() => {
    if (estado !== "PENDIENTE" || vuelta >= INTENTOS) return;
    const t = window.setTimeout(() => {
      if (document.visibilityState === "visible") void consultar();
      setVuelta((n) => n + 1);
    }, CADA_MS);
    return () => window.clearTimeout(t);
  }, [estado, vuelta, consultar]);

  // El carrito se vacía cuando el pedido quedó en firme, no al salir a pagar.
  useEffect(() => {
    if (estado === "APROBADO" || estado === "AL_RECIBIR") vaciar();
    if (estado) titulo.current?.focus({ preventScroll: true });
  }, [estado, vaciar]);

  async function reintentar() {
    setReintentando(true);
    try {
      const { url_pago } = await compraApi.reintentar(referencia);
      if (url_pago) return window.location.assign(url_pago);
      await consultar();
    } catch (e) {
      if (e instanceof ErrorDeCompra) setError(e);
    }
    setReintentando(false);
  }

  if (!r) {
    return (
      <div className="contenedor lz-confirmacion" aria-busy={!error}>
        {error ? (
          <div className="lz-vacio lz-vacio--pagina">
            <TriangleAlert size={32} strokeWidth={1.5} aria-hidden="true" />
            <h1>{error.codigo === "NO_EXISTE" ? "No encontramos este pedido" : "No pudimos cargar tu pedido"}</h1>
            <p>{error.message}</p>
            <button type="button" className="lz-boton" onClick={() => void consultar()}>
              Intentar de nuevo
            </button>
          </div>
        ) : (
          <p className="lz-cargando" role="status">
            <Loader2 size={20} className="lz-gira" aria-hidden="true" /> Consultando tu pedido…
          </p>
        )}
      </div>
    );
  }

  const m = mensajeDe(r);
  const Icono = m.tono === "bien" ? Check : m.tono === "espera" ? Clock : TriangleAlert;

  return (
    <div className="contenedor lz-confirmacion">
      <section className={`lz-resultado lz-resultado--${m.tono}`} aria-live="polite">
        <span className="lz-resultado-sello" aria-hidden="true">
          <Icono size={38} strokeWidth={2} />
        </span>
        <h1 ref={titulo} tabIndex={-1}>
          {m.titulo}
        </h1>
        <p>{m.texto}</p>
        {r.pago.pruebas && <p className="lz-pruebas">Pago de prueba: no se movió dinero real.</p>}
        {error && <p className="lz-mensaje" role="alert">{error.message}</p>}
        <div className="lz-acciones">
          {r.pago.puede_reintentar && (
            <button type="button" className="lz-boton" onClick={() => void reintentar()} disabled={reintentando}>
              {reintentando ? (
                <Loader2 size={18} className="lz-gira" aria-hidden="true" />
              ) : (
                <RotateCcw size={18} aria-hidden="true" />
              )}
              Intentar el pago de nuevo
            </button>
          )}
          {config.whatsapp_numero && (
            <a
              className="lz-boton lz-boton--linea"
              href={whatsappHref(config.whatsapp_numero, `Hola, quiero consultar por mi pedido #${r.pedido_id}.`)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Consultar por WhatsApp
            </a>
          )}
        </div>
      </section>

      <section className="lz-recibo" aria-labelledby="lz-recibo-titulo">
        <header>
          <h2 id="lz-recibo-titulo">Pedido #{r.pedido_id}</h2>
          <p>{FECHA.format(new Date(r.fecha))}</p>
        </header>
        <ul>
          {r.lineas.map((l, i) => (
            <li key={i}>
              <span>{l.cantidad} ×</span>
              <div>
                {l.nombre}
                {l.opciones.length > 0 && <small>{l.opciones.join(", ")}</small>}
                {l.nota && <small>“{l.nota}”</small>}
              </div>
              <b>{formatoPrecio(l.subtotal)}</b>
            </li>
          ))}
        </ul>
        <dl className="lz-totales">
          <div>
            <dt>Subtotal</dt>
            <dd>{formatoPrecio(r.subtotal)}</dd>
          </div>
          {r.entrega === "domicilio" && (
            <div>
              <dt>Domicilio</dt>
              <dd>{r.domicilio > 0 ? formatoPrecio(r.domicilio) : "Gratis"}</dd>
            </div>
          )}
          <div className="lz-totales-total">
            <dt>Total</dt>
            <dd>{formatoPrecio(r.total)}</dd>
          </div>
        </dl>
        <dl className="lz-recibo-datos">
          <div>
            <dt>A nombre de</dt>
            <dd>{r.nombre}</dd>
          </div>
          <div>
            <dt>{r.entrega === "recoger" ? "Recoges en" : "Se entrega en"}</dt>
            <dd>{r.entrega === "recoger" ? config.direccion || "El restaurante" : r.direccion}</dd>
          </div>
          <div>
            <dt>Referencia</dt>
            <dd>{r.referencia}</dd>
          </div>
          {r.pago.medio && (
            <div>
              <dt>Medio de pago</dt>
              <dd>{r.pago.medio}</dd>
            </div>
          )}
          {r.pago.transaccion && (
            <div>
              <dt>Transacción</dt>
              <dd>{r.pago.transaccion}</dd>
            </div>
          )}
        </dl>
        <Link href="/tienda" className="lz-enlace">
          Volver al menú
        </Link>
      </section>
    </div>
  );
}
