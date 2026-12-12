"use client";

import { ArrowLeft, Banknote, Check, CreditCard, Loader2, Lock, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCarritoHidratado } from "@/componentes/CartDrawer";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { claveDeLinea, useCart } from "@/estado/carrito";
import { useEntrega } from "@/estado/entrega";
import { ErrorDeCompra, compraApi, minutosDeEntrega, type MetodoPago } from "@/lib/compra";
import { formatoPrecio } from "@/lib/utiles";
import { Campo } from "./Campo";
import { detalleDeLinea } from "./CarritoCarta";
import { SelectorEntrega } from "./SelectorEntrega";
import { Totales, useTotales } from "./Totales";

const PASOS = ["Tus datos", "Entrega", "Pago"] as const;

interface Formulario {
  nombre: string;
  telefono: string;
  correo: string;
  direccion: string;
  barrio: string;
  indicaciones: string;
}
type Errores = Partial<Record<keyof Formulario | "zona" | "pago" | "autoriza_datos", string>>;

const VACIO: Formulario = { nombre: "", telefono: "", correo: "", direccion: "", barrio: "", indicaciones: "" };

/** En qué paso vive cada campo: el servidor puede rechazar uno de los primeros. */
const PASO_DE: Record<string, number> = {
  nombre: 0, telefono: 0, correo: 0,
  zona: 1, direccion: 1, barrio: 1, indicaciones: 1,
  pago: 2, autoriza_datos: 2,
};

/** Un celular colombiano: diez dígitos que empiezan por 3, con o sin +57. */
function celularValido(t: string): boolean {
  return /^(57)?3\d{9}$/.test(t.replace(/\D/g, ""));
}

/**
 * Pagar en tres pasos y una confirmación (que vive en su propia URL, para
 * poder volver a ella desde la pasarela o recargarla sin perder el pedido).
 *
 * Los pasos hechos quedan resumidos y se pueden reabrir. Nada se envía hasta
 * el último, y ahí el servidor vuelve a validar todo y calcula el total.
 */
export function CheckoutCarta() {
  const router = useRouter();
  const { config } = useSiteConfig();
  const { items, vaciar, actualizarPrecios } = useCart();
  const hidratado = useCarritoHidratado();
  const { opciones, modo, zona, fallo, cargar } = useEntrega();
  const { total, domicilio } = useTotales();

  const [paso, setPaso] = useState(0);
  const [f, setF] = useState<Formulario>(VACIO);
  const [errores, setErrores] = useState<Errores>({});
  const [metodo, setMetodo] = useState<MetodoPago | null>(null);
  const [autoriza, setAutoriza] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState("");
  const enviado = useRef(false);
  const encabezado = useRef<HTMLHeadingElement>(null);
  const primera = useRef(true);

  useEffect(() => void cargar(), [cargar]);

  // Con una sola forma de pago no hay nada que preguntar.
  const enLinea = opciones?.pago.en_linea ?? null;
  const alRecibir = opciones?.pago.al_recibir ?? false;
  useEffect(() => {
    if (metodo || !opciones) return;
    if (enLinea) setMetodo("en_linea");
    else if (alRecibir) setMetodo("al_recibir");
  }, [metodo, opciones, enLinea, alRecibir]);

  // Al cambiar de paso el foco va a su título: con teclado o lector de
  // pantalla se sabe dónde se quedó uno.
  useEffect(() => {
    if (primera.current) {
      primera.current = false;
      return;
    }
    encabezado.current?.focus({ preventScroll: true });
    encabezado.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [paso]);

  const escribir = (campo: keyof Formulario) => (v: string) => {
    setF((a) => ({ ...a, [campo]: v }));
    setErrores((e) => ({ ...e, [campo]: undefined }));
  };

  function revisar(n: number): Errores {
    const e: Errores = {};
    if (n === 0) {
      if (f.nombre.trim().length < 3) e.nombre = "Escribe tu nombre completo.";
      if (!celularValido(f.telefono)) e.telefono = "Escribe un celular de 10 dígitos, por ejemplo 300 123 4567.";
      if (!/^\S+@\S+\.\S{2,}$/.test(f.correo.trim())) e.correo = "Escribe un correo válido, por ejemplo ana@correo.com.";
    }
    if (n === 1 && modo === "domicilio") {
      if (domicilio === null && !fallo) e.zona = "Elige tu zona para calcular el domicilio.";
      if (f.direccion.trim().length < 5) e.direccion = "Escribe la dirección, por ejemplo Calle 45 # 12-30.";
      if (!f.barrio.trim()) e.barrio = "Escribe el barrio.";
    }
    if (n === 2) {
      if (!metodo) e.pago = "Elige cómo quieres pagar.";
      if (!autoriza) e.autoriza_datos = "Necesitamos tu autorización para procesar el pedido.";
    }
    return e;
  }

  function enfocarError(e: Errores) {
    setErrores(e);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.lz-checkout [aria-invalid="true"]')?.focus()
    );
  }

  async function continuar() {
    setAviso("");
    const e = revisar(paso);
    if (Object.keys(e).length > 0) return enfocarError(e);
    if (paso < 2) return setPaso(paso + 1);
    if (enviando || !metodo) return;

    setEnviando(true);
    try {
      const r = await compraApi.crear(
        {
          contacto: { nombre: f.nombre.trim(), telefono: f.telefono.trim(), correo: f.correo.trim() },
          entrega: {
            modo,
            zona: modo === "domicilio" ? zona : "",
            direccion: modo === "domicilio" ? f.direccion.trim() : "",
            barrio: modo === "domicilio" ? f.barrio.trim() : "",
            indicaciones: f.indicaciones.trim(),
          },
          pago: metodo,
          autoriza_datos: autoriza,
        },
        items,
        total
      );
      // Hasta que se abra la otra página el botón sigue ocupado: un segundo
      // toque crearía otro pedido.
      enviado.current = true;
      if (r.url_pago) {
        // El carrito se conserva: si la persona vuelve atrás desde la
        // pasarela, lo que eligió sigue ahí. Se vacía al confirmarse el pago.
        window.location.assign(r.url_pago);
      } else {
        vaciar();
        router.replace(`/tienda/pedido/${r.referencia}`);
      }
    } catch (error) {
      setEnviando(false);
      if (!(error instanceof ErrorDeCompra)) {
        setAviso("No pudimos enviar el pedido. Inténtalo de nuevo.");
        return;
      }
      if (error.codigo === "PRECIOS_CAMBIARON") actualizarPrecios(error.precios);
      setAviso(error.message);
      const campos = error.campos as Errores;
      const primero = Object.keys(campos).map((c) => PASO_DE[c] ?? 2).sort()[0];
      if (primero !== undefined) {
        setPaso(primero);
        enfocarError(campos);
      }
    }
  }

  if (!hidratado) {
    return (
      <div className="contenedor lz-checkout" aria-busy="true">
        <p className="lz-cargando">
          <Loader2 size={20} className="lz-gira" aria-hidden="true" /> Cargando tu pedido…
        </p>
      </div>
    );
  }

  if (items.length === 0 && !enviado.current) {
    return (
      <div className="contenedor lz-checkout">
        <div className="lz-vacio lz-vacio--pagina">
          <ShoppingBag size={34} strokeWidth={1.5} aria-hidden="true" />
          <h1>Tu pedido está vacío</h1>
          <p>Elige algo del menú y vuelve aquí para pagar.</p>
          <Link href="/tienda#catalogo" className="lz-boton">
            Ver el menú
          </Link>
        </div>
      </div>
    );
  }

  const minutos = minutosDeEntrega(opciones, zona);
  const resumen = [
    [f.nombre, f.telefono, f.correo].filter(Boolean).join(" · "),
    modo === "recoger" ? "Recoges en el restaurante" : [f.direccion, f.barrio].filter(Boolean).join(", "),
  ];

  return (
    <div className="contenedor lz-checkout">
      <Link href="/tienda" className="lz-enlace lz-checkout-volver">
        <ArrowLeft size={16} aria-hidden="true" /> Volver al menú
      </Link>
      <h1>Finaliza tu pedido</h1>

      <div className="lz-checkout-cuerpo">
        <form
          noValidate
          className="lz-pasos"
          onSubmit={(e) => {
            e.preventDefault();
            void continuar();
          }}
        >
          {PASOS.map((titulo, n) => {
            const hecho = n < paso;
            const actual = n === paso;
            return (
              <section
                key={titulo}
                className={`lz-paso ${actual ? "is-actual" : ""} ${hecho ? "is-hecho" : ""}`}
                aria-current={actual ? "step" : undefined}
              >
                <header>
                  <span className="lz-paso-numero" aria-hidden="true">
                    {hecho ? <Check size={16} strokeWidth={3} /> : n + 1}
                  </span>
                  <h2 ref={actual ? encabezado : undefined} tabIndex={-1}>
                    {titulo}
                    <span className="lz-oculto">
                      {hecho ? " (completo)" : actual ? ` (paso ${n + 1} de 3)` : ""}
                    </span>
                  </h2>
                  {hecho && (
                    <button type="button" className="lz-enlace" onClick={() => setPaso(n)} disabled={enviando}>
                      Cambiar<span className="lz-oculto"> {titulo.toLowerCase()}</span>
                    </button>
                  )}
                </header>
                {hecho && <p className="lz-paso-resumen">{resumen[n]}</p>}

                {actual && n === 0 && (
                  <div className="lz-campos">
                    <Campo etiqueta="Nombre completo" name="name" autoComplete="name" maxLength={120}
                      valor={f.nombre} onValor={escribir("nombre")} error={errores.nombre} />
                    <Campo etiqueta="Celular" name="tel" type="tel" inputMode="tel" autoComplete="tel" maxLength={20}
                      valor={f.telefono} onValor={escribir("telefono")} error={errores.telefono}
                      ayuda="Te llamamos solo si hace falta para la entrega." />
                    <Campo etiqueta="Correo electrónico" name="email" type="email" inputMode="email" autoComplete="email"
                      maxLength={254} valor={f.correo} onValor={escribir("correo")} error={errores.correo} />
                  </div>
                )}

                {actual && n === 1 && (
                  <div className="lz-campos">
                    <SelectorEntrega errorZona={errores.zona} />
                    {modo === "domicilio" ? (
                      <>
                        <Campo etiqueta="Dirección" name="street-address" autoComplete="street-address" maxLength={200}
                          placeholder="Calle 45 # 12-30, apto 301" valor={f.direccion}
                          onValor={escribir("direccion")} error={errores.direccion} />
                        <Campo etiqueta="Barrio" name="address-level3" autoComplete="address-level3" maxLength={80}
                          valor={f.barrio} onValor={escribir("barrio")} error={errores.barrio} />
                        <Campo etiqueta="Indicaciones para la entrega" opcional multilinea maxLength={300}
                          placeholder="Torre 2, portería de la esquina…" valor={f.indicaciones}
                          onValor={escribir("indicaciones")} />
                        {minutos > 0 && <p className="lz-nota">Tiempo estimado de entrega: {minutos} minutos.</p>}
                      </>
                    ) : (
                      <p className="lz-nota">
                        Recoges en {config.direccion || "el restaurante"}
                        {config.ciudad ? `, ${config.ciudad}` : ""}. Te avisamos cuando esté listo.
                      </p>
                    )}
                  </div>
                )}

                {actual && n === 2 && (
                  <div className="lz-campos">
                    {!opciones && !fallo && (
                      <p className="lz-cargando">
                        <Loader2 size={18} className="lz-gira" aria-hidden="true" /> Cargando formas de pago…
                      </p>
                    )}
                    {fallo && (
                      <p className="lz-mensaje" role="alert">
                        No pudimos cargar las formas de pago.{" "}
                        <button type="button" className="lz-enlace" onClick={() => void cargar()}>
                          Intentar de nuevo
                        </button>
                      </p>
                    )}
                    {opciones && !enLinea && !alRecibir && (
                      <p className="lz-mensaje" role="alert">
                        Por ahora no estamos recibiendo pagos en la página. Escríbenos por WhatsApp y te ayudamos.
                      </p>
                    )}
                    <div className="lz-medios" role="radiogroup" aria-label="Forma de pago">
                      {enLinea && (
                        <label className={metodo === "en_linea" ? "is-activo" : ""}>
                          <input type="radio" name="lz-pago" checked={metodo === "en_linea"}
                            onChange={() => setMetodo("en_linea")} />
                          <CreditCard size={22} strokeWidth={1.6} aria-hidden="true" />
                          <span>
                            <strong>Pagar en línea</strong>
                            <small>{enLinea.medios.join(", ")}. Terminas el pago en {enLinea.nombre}.</small>
                            {enLinea.pruebas && <small className="lz-pruebas">Modo de pruebas: no se cobra dinero real.</small>}
                          </span>
                        </label>
                      )}
                      {alRecibir && (
                        <label className={metodo === "al_recibir" ? "is-activo" : ""}>
                          <input type="radio" name="lz-pago" checked={metodo === "al_recibir"}
                            onChange={() => setMetodo("al_recibir")} />
                          <Banknote size={22} strokeWidth={1.6} aria-hidden="true" />
                          <span>
                            <strong>{modo === "recoger" ? "Pagar al recoger" : "Pagar al recibir"}</strong>
                            <small>Pagas cuando tengas el pedido en tus manos.</small>
                          </span>
                        </label>
                      )}
                    </div>
                    {errores.pago && <p className="lz-mensaje" role="alert">{errores.pago}</p>}

                    <label className={`lz-casilla ${errores.autoriza_datos ? "is-error" : ""}`}>
                      <input
                        type="checkbox"
                        checked={autoriza}
                        aria-invalid={Boolean(errores.autoriza_datos)}
                        onChange={(e) => {
                          setAutoriza(e.target.checked);
                          setErrores((x) => ({ ...x, autoriza_datos: undefined }));
                        }}
                      />
                      <span>
                        Autorizo el tratamiento de mis datos para gestionar este pedido, según la{" "}
                        <Link href="/politica-tratamiento-datos" target="_blank">
                          política de datos
                        </Link>
                        .{errores.autoriza_datos && <em role="alert">{errores.autoriza_datos}</em>}
                      </span>
                    </label>
                  </div>
                )}

                {actual && (
                  <>
                    {aviso && <p className="lz-mensaje" role="alert">{aviso}</p>}
                    <button
                      type="submit"
                      className="lz-boton lz-boton--ancho"
                      disabled={enviando || (n === 2 && !enLinea && !alRecibir)}
                    >
                      {enviando ? (
                        <>
                          <Loader2 size={18} className="lz-gira" aria-hidden="true" />
                          {metodo === "en_linea" ? "Abriendo el pago…" : "Enviando tu pedido…"}
                        </>
                      ) : n < 2 ? (
                        "Continuar"
                      ) : metodo === "al_recibir" ? (
                        `Confirmar pedido de ${formatoPrecio(total)}`
                      ) : (
                        <>
                          <Lock size={17} aria-hidden="true" /> Pagar {formatoPrecio(total)}
                        </>
                      )}
                    </button>
                  </>
                )}
              </section>
            );
          })}
        </form>

        <aside className="lz-resumen" aria-label="Resumen del pedido">
          <h2>Tu pedido</h2>
          <ul>
            {items.map((i) => (
              <li key={claveDeLinea(i)}>
                <span>{i.cantidad} ×</span>
                <div>
                  {i.productoNombre}
                  {detalleDeLinea(i) && <small>{detalleDeLinea(i)}</small>}
                  {i.nota && <small>“{i.nota}”</small>}
                </div>
                <b>{formatoPrecio(i.precioUnitario * i.cantidad)}</b>
              </li>
            ))}
          </ul>
          <Totales />
        </aside>
      </div>
    </div>
  );
}
