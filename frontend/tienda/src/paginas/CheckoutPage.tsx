"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ClipboardList, Loader2, Lock, Send, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { crearPedido, historialCliente, type DatosCliente } from "@/lib/datos";
import type { ClienteConsultado, RespuestaPedido } from "@/lib/tipos";
import {
  buscarPedidoEnviado,
  comoRespuesta,
  consultarCatalogo,
  cotejar,
  listarNombres,
  type Cotejo,
} from "@/lib/verificarPedido";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { useCarritoHidratado } from "@/componentes/CartDrawer";
import { PasosCheckout, type Paso } from "@/componentes/checkout/PasosCheckout";
import { PasoIdentificacion, cedulaOculta } from "@/componentes/checkout/PasoIdentificacion";
import { PasoDatos } from "@/componentes/checkout/PasoDatos";
import { PasoEntrega } from "@/componentes/checkout/PasoEntrega";
import { PasoRevision, textoReferencias } from "@/componentes/checkout/PasoRevision";
import { PasoConfirmacion, type Consentimiento, type ResumenCliente } from "@/componentes/checkout/PasoConfirmacion";
import { PedidoRegistrado } from "@/componentes/checkout/PedidoRegistrado";
import { useCart } from "@/estado/carrito";
import { useCheckout, type DatosNuevos } from "@/estado/checkout";
import { useClienteTienda } from "@/estado/clienteTienda";
import { useUltimoPedido } from "@/estado/ultimoPedido";
import { formatoPrecio } from "@/lib/utiles";

const NOTA_ACUERDO_PRECIOS =
  "El cliente confirma que los precios son estimados y acepta que se ajusten " +
  "según la cotización del día de la cosecha al procesarse en el sistema.";

const PASOS: Paso[] = ["datos", "entrega", "confirmar"];

/** El primer texto que haya dentro de una respuesta de error de Django. */
function primerTexto(valor: unknown): string | null {
  if (typeof valor === "string") return valor;
  if (valor && typeof valor === "object") {
    for (const v of Object.values(valor)) {
      const texto = primerTexto(v);
      if (texto) return texto;
    }
  }
  return null;
}

/** Lo que el servidor dijo del pedido: productos, existencias o datos del cliente. */
function mensajeDelServidor(error: unknown): string | null {
  const detalle = (error as { detalle?: Record<string, unknown> })?.detalle;
  return primerTexto(detalle?.items) ?? primerTexto(detalle?.stock) ?? primerTexto(detalle?.cliente);
}

/** Sin respuesta, o una de pasarela: el pedido pudo haber quedado guardado. */
function esAmbiguo(error: unknown): boolean {
  const estado = (error as { estado?: number })?.estado;
  return estado === undefined || estado === 408 || estado >= 500;
}

/**
 * El checkout guiado, en tres pasos: tus datos → entrega → confirmación.
 *
 * Este componente solo orquesta: qué paso se ve, a cuáles se puede volver,
 * qué hace falta para avanzar y el envío final. Cada paso vive en
 * `componentes/checkout/`. La lógica de negocio del envío es la de siempre
 * (los mismos campos a `crearPedido`): el servidor sigue siendo quien decide
 * qué datos y consentimientos exige, y vuelve a validar todo.
 *
 * En tiendas que identifican por cédula el primer paso empieza preguntándola;
 * en las demás va directo al formulario.
 *
 * # Que no se pida dos veces
 *
 *   - `enCurso` (un ref, no estado) cierra la puerta en el mismo clic: entre
 *     dos toques seguidos React todavía no ha deshabilitado el botón.
 *   - Si la conexión se cae sin respuesta, no se sabe si el pedido llegó. Antes
 *     de volver a enviarlo se busca en el historial del cliente.
 */
export function CheckoutPage() {
  const { items, personalizados, quitar, vaciar, totalPrecio } = useCart();
  const hidratado = useCarritoHidratado();
  const { config } = useSiteConfig();
  const porCedula = config.identificacion_clientes === "cedula";
  const recordarCliente = useClienteTienda((s) => s.recordar);
  const olvidarCliente = useClienteTienda((s) => s.olvidar);
  const { cedula, consulta, datos, actualizacion, observaciones, cambiar, limpiar } = useCheckout();

  const [paso, setPaso] = useState<Paso>(PASOS[0]);
  const indice = PASOS.indexOf(paso);
  const [alcanzado, setAlcanzado] = useState(0);
  /** El editor de cantidades, abierto dentro del paso 3. */
  const [modificando, setModificando] = useState(false);
  const tarjeta = useRef<HTMLDivElement>(null);
  const tituloExito = useRef<HTMLHeadingElement>(null);
  const vistaPintada = useRef("");
  const [errores, setErrores] = useState<Partial<Record<keyof DatosNuevos, string>>>({});

  // Confirmación.
  const [acepta, setAcepta] = useState(false);
  const [autorizaDatos, setAutorizaDatos] = useState(false);
  // Desmarcada de entrada a propósito: un consentimiento premarcado no vale
  // ni para Meta ni para la Ley 1581.
  const [aceptaWhatsapp, setAceptaWhatsapp] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const enCurso = useRef(false);
  /** Cuándo se intentó un envío del que no se supo el resultado. */
  const intentoDudoso = useRef<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [falta, setFalta] = useState<Consentimiento | null>(null);
  const [pedidoOk, setPedidoOk] = useState<{ respuesta: RespuestaPedido; nombre: string; cedula: string } | null>(null);

  // Cliente conocido: ya dio sus datos y aceptó el acuerdo en su primer pedido.
  const conocido = porCedula && consulta !== null && consulta.existe && !consulta.requiere_datos;
  // Datos de contacto y acuerdo de precios: siempre por nombre; por cédula,
  // solo mientras el cliente no los haya dado.
  const pideDatos = !conocido;
  const pideAutorizacion = porCedula ? pideDatos || consulta?.requiere_autorizacion === true : true;
  const preguntaWhatsapp = porCedula ? pideDatos || consulta?.pregunta_whatsapp === true : true;
  const referencias = items.length + personalizados.length;

  /**
   * El pedido, contra el catálogo de hoy: al entrar y otra vez antes de
   * confirmar. Si no se puede consultar, no se bloquea nada: el servidor valida
   * igual al recibirlo.
   */
  const [cotejo, setCotejo] = useState<Pick<Cotejo, "noDisponibles" | "preciosCambiados" | "cantidadesAjustadas">>({
    noDisponibles: [],
    preciosCambiados: [],
    cantidadesAjustadas: [],
  });
  const ponerAlDia = useCallback(async () => {
    const lineas = useCart.getState().items;
    if (lineas.length === 0) return;
    try {
      const catalogo = await consultarCatalogo(lineas.map((i) => i.productoId));
      // Las de AHORA: mientras se consultaba se pudo cambiar una cantidad.
      const r = cotejar(useCart.getState().items, catalogo);
      useCart.getState().ponerAlDia(r.items);
      setCotejo((previo) => ({
        noDisponibles: r.noDisponibles,
        // Los avisos de esta visita se acumulan: la segunda consulta ya no ve
        // diferencias, y el cliente quizá no alcanzó a leer la primera.
        preciosCambiados: [...new Set([...previo.preciosCambiados, ...r.preciosCambiados])],
        cantidadesAjustadas: [...new Set([...previo.cantidadesAjustadas, ...r.cantidadesAjustadas])],
      }));
    } catch {
      /* sin conexión con el catálogo */
    }
  }, []);
  useEffect(() => {
    if (hidratado) void ponerAlDia();
  }, [hidratado, ponerAlDia]);
  useEffect(() => {
    if (paso === "confirmar") void ponerAlDia();
  }, [paso, ponerAlDia]);

  const noDisponibles = useMemo(
    () => new Set(items.map((i) => i.presentacionId).filter((id) => cotejo.noDisponibles.includes(id))),
    [items, cotejo.noDisponibles]
  );

  // En el teléfono, el checkout se queda con toda la pantalla: sin la
  // navegación inferior ni el pie del sitio (ver «Checkout en el móvil» en
  // compra.css). Salir sigue a un toque: «Atrás» y el logo.
  useEffect(() => {
    document.body.classList.add("en-checkout");
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => document.body.classList.remove("en-checkout");
  }, []);

  // Al cambiar de pantalla: arriba de la tarjeta y el foco en su título, para
  // que el lector de pantalla anuncie dónde se está (no en la primera: ahí
  // nadie cambió nada).
  const vista = `${paso}${modificando ? "-modificar" : ""}${paso === "datos" && consulta ? "-ficha" : ""}`;
  useEffect(() => {
    const anterior = vistaPintada.current;
    vistaPintada.current = vista;
    if (!anterior || anterior === vista) return;
    tarjeta.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    tarjeta.current?.querySelector<HTMLElement>(".chk-titulo")?.focus({ preventScroll: true });
  }, [vista]);

  // Pedido enviado: la confirmación es corta y la página venía bajada (el
  // último paso es largo), así que se quedaba mirando el pie. Se
  // sube de golpe —sin animación: es un cambio de pantalla, no un recorrido—
  // y el foco va al "¡Pedido recibido!".
  useEffect(() => {
    if (!pedidoOk) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    tituloExito.current?.focus({ preventScroll: true });
  }, [pedidoOk]);

  function ir(destino: Paso) {
    setError(null);
    setModificando(false);
    setPaso(destino);
    setAlcanzado((a) => Math.max(a, PASOS.indexOf(destino)));
  }

  function identificado(respuesta: ClienteConsultado, digitos: string) {
    cambiar({ cedula: digitos, consulta: respuesta });
    setErrores({});
  }

  function cambiarCedula() {
    olvidarCliente();
    // Otra cédula es otra persona: nada de lo escrito es suyo.
    limpiar();
    setAlcanzado(0);
    setError(null);
    setPaso("datos");
  }

  function cambiarDatos(d: DatosNuevos) {
    cambiar({ datos: d });
    if (Object.keys(errores).length) setErrores({});
  }

  /** Marca lo que falta y lleva el foco al primero. `true` si no falta nada. */
  function completo(faltan: Partial<Record<keyof DatosNuevos, string>>): boolean {
    setErrores(faltan);
    const primero = Object.keys(faltan)[0];
    if (primero) document.getElementById(`chk-${primero}`)?.focus();
    return !primero;
  }

  function validarDatos(): boolean {
    if (conocido) return true;
    const faltan: Partial<Record<keyof DatosNuevos, string>> = {};
    if (!datos.nombre.trim()) faltan.nombre = "Escribe tu nombre.";
    if (!datos.negocio.trim()) faltan.negocio = "Escribe el nombre de tu negocio.";
    if (soloDigitosTel(datos.telefono).length < 7) faltan.telefono = "Escribe un teléfono de contacto válido.";
    return completo(faltan);
  }

  function validarEntrega(): boolean {
    // Con la dirección de siempre elegida no hay campo que llenar. Si el campo
    // está a la vista y vacío —nueva, u «otra dirección» sin escribir—, falta.
    const campo = document.getElementById("chk-direccion") as HTMLInputElement | null;
    return completo(campo && !campo.value.trim() ? { direccion: "Escribe la dirección de entrega." } : {});
  }

  function avanzar() {
    if (modificando) setModificando(false);
    else if (paso === "datos") {
      if (validarDatos()) ir("entrega");
    } else if (paso === "entrega") {
      if (validarEntrega()) ir("confirmar");
    } else void enviar();
  }

  function retroceder() {
    if (modificando) setModificando(false);
    else ir(PASOS[indice - 1]);
  }

  function registrado(respuesta: RespuestaPedido) {
    useUltimoPedido.getState().guardar(items);
    if (porCedula) recordarCliente(cedula, respuesta.cliente_nombre ?? null);
    setPedidoOk({ respuesta, nombre: respuesta.cliente_nombre || datos.nombre.trim(), cedula });
    vaciar();
    limpiar();
  }

  /** ¿Llegó el envío del que no hubo respuesta? `true` si se encontró y ya se mostró. */
  async function yaHabiaLlegado(desde: number): Promise<boolean> {
    const historial = await historialCliente(cedula);
    const pedido = buscarPedidoEnviado(historial.pedidos, items, personalizados.length, desde);
    if (!pedido) return false;
    registrado(comoRespuesta(pedido, historial.nombre));
    return true;
  }

  async function enviar() {
    if (enCurso.current) return;
    setError(null);
    if (referencias === 0) {
      setError("Tu pedido está vacío.");
      return;
    }
    if (noDisponibles.size > 0) {
      // El aviso de arriba dice cuáles y trae el botón para quitarlos.
      tarjeta.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    // El botón no se apaga por una casilla sin marcar: un botón apagado no
    // explica nada. Se señala la que falta, en su sitio.
    const sinMarcar: Consentimiento | null =
      pideDatos && !acepta ? "acuerdo" : pideAutorizacion && !autorizaDatos ? "autorizacion" : null;
    setFalta(sinMarcar);
    if (sinMarcar) {
      const casilla = document.getElementById(`chk-${sinMarcar}`);
      casilla?.focus({ preventScroll: true });
      casilla?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const consentimientos: DatosCliente = {
      ...(pideAutorizacion ? { autoriza_datos: true } : {}),
      ...(preguntaWhatsapp ? { acepta_whatsapp: aceptaWhatsapp } : {}),
    };
    const datosContacto: DatosCliente = {
      ...(pideDatos
        ? {
            nombre: datos.nombre.trim(),
            negocio: datos.negocio.trim(),
            telefono: `${datos.codigoPais} ${datos.telefono.trim()}`,
            direccion: datos.direccion.trim(),
          }
        : {}),
      ...consentimientos,
    };
    const direccionEntrega = conocido ? actualizacion.direccionEntrega.trim() : "";
    const cliente: DatosCliente = porCedula
      ? {
          ...datosContacto,
          cedula,
          acepta_precios: pideDatos ? acepta : undefined,
          direccion_entrega: direccionEntrega || undefined,
        }
      : datosContacto;

    // La solicitud de cambio de datos viaja al negocio en las observaciones:
    // el servidor no deja que la tienda reescriba la ficha de un cliente
    // conocido (ver `PasoDatos`). Por nombre, el acuerdo sobre el precio del
    // día queda escrito en cada pedido; por cédula se guarda una vez en el
    // cliente, con su fecha.
    const solicitud = conocido ? actualizacion.solicitud.trim() : "";
    const observacionesFinales = [
      observaciones.trim(),
      solicitud ? `Solicitud de actualización de datos del cliente (verificar con él antes de cambiarlos): ${solicitud}` : "",
      porCedula ? "" : NOTA_ACUERDO_PRECIOS,
    ]
      .filter(Boolean)
      .join("\n\n");

    enCurso.current = true;
    setEnviando(true);
    try {
      if (porCedula && intentoDudoso.current !== null) {
        if (await yaHabiaLlegado(intentoDudoso.current)) return;
        intentoDudoso.current = null;
      }
      const inicio = Date.now();
      try {
        registrado(await crearPedido(cliente, items, observacionesFinales, personalizados));
      } catch (e) {
        if (esAmbiguo(e)) {
          intentoDudoso.current = inicio;
          if (porCedula && (await yaHabiaLlegado(inicio))) return;
        }
        throw e;
      }
    } catch (e) {
      const delServidor = mensajeDelServidor(e);
      setError(
        delServidor ??
          (porCedula
            ? "No pudimos enviar tu pedido. Sigue guardado aquí: revisa tu conexión y vuelve a intentarlo. No se pedirá dos veces."
            : "No recibimos respuesta al enviar tu pedido. Sigue guardado aquí: revisa tu conexión y vuelve a intentarlo.")
      );
      // Algo cambió entre que se armó el pedido y se envió: que se vea qué.
      if (delServidor) void ponerAlDia();
      tarjeta.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } finally {
      enCurso.current = false;
      setEnviando(false);
    }
  }

  if (pedidoOk !== null) {
    return (
      <PedidoRegistrado
        ref={tituloExito}
        pedido={pedidoOk.respuesta}
        nombre={pedidoOk.nombre}
        cedula={porCedula ? pedidoOk.cedula : null}
      />
    );
  }

  // Sin nada que pedir (y ya leído el carrito guardado): directo a la tienda.
  // Si se vacía modificándolo, `PasoRevision` lo dice y ofrece deshacer.
  if (hidratado && referencias === 0 && !modificando) {
    return (
      <div className="contenedor" style={{ padding: "3rem 1.5rem" }}>
        <div className="checkout glass">
          <h1>
            <ClipboardList size={24} /> Tu pedido
          </h1>
          <div className="vacio">
            Tu pedido está vacío. <Link href="/tienda">Ir a la tienda</Link>
          </div>
        </div>
      </div>
    );
  }

  const resumenCliente: ResumenCliente = conocido
    ? {
        nombre: consulta?.nombre ?? "",
        documento: cedulaOculta(cedula),
        telefono: consulta?.telefono ?? "",
        direccion: consulta?.direccion ?? "",
        direccionEntrega: actualizacion.direccionEntrega.trim() || undefined,
        solicitud: actualizacion.solicitud.trim() || undefined,
      }
    : {
        nombre: datos.nombre.trim(),
        documento: porCedula ? cedulaOculta(cedula) : undefined,
        telefono: datos.telefono.trim() ? `${datos.codigoPais} ${datos.telefono.trim()}` : "",
        direccion: datos.direccion.trim(),
      };

  const identificando = paso === "datos" && porCedula && consulta === null;
  const enviaYa = paso === "confirmar" && !modificando;

  // El botón principal del pie: qué hace y si se puede pulsar en este paso.
  const principal = identificando
    ? null // la cédula tiene su propio "Continuar", junto al campo
    : modificando
      ? { texto: "Listo", listo: referencias > 0 }
      : !enviaYa
        ? { texto: "Continuar", listo: true }
        : enviando
          ? { texto: "Enviando tu pedido…", listo: false }
          : { texto: "Confirmar y enviar pedido", listo: referencias > 0 };

  return (
    <div className="contenedor chk-pagina">
      <div className="checkout glass chk" ref={tarjeta}>
        <PasosCheckout pasos={PASOS} actual={paso} alcanzado={alcanzado} onIr={ir} />

        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}

        {noDisponibles.size > 0 && (
          <div className="chk-aviso chk-aviso--alerta" role="alert">
            <TriangleAlert size={18} aria-hidden="true" />
            <div>
              <p>
                <b>
                  {listarNombres(items.filter((i) => noDisponibles.has(i.presentacionId)).map((i) => i.productoNombre))}
                </b>{" "}
                {noDisponibles.size === 1
                  ? "ya no está disponible. Quítalo para poder enviar el pedido."
                  : "ya no están disponibles. Quítalos para poder enviar el pedido."}
              </p>
              <button type="button" onClick={() => noDisponibles.forEach((id) => quitar(id))}>
                {noDisponibles.size === 1 ? "Quitarlo del pedido" : "Quitarlos del pedido"}
              </button>
            </div>
          </div>
        )}
        {(cotejo.preciosCambiados.length > 0 || cotejo.cantidadesAjustadas.length > 0) && (
          <div className="chk-aviso" role="status">
            <TriangleAlert size={18} aria-hidden="true" />
            <div>
              {cotejo.preciosCambiados.length > 0 && (
                <p>
                  Actualizamos al precio de hoy: <b>{listarNombres(cotejo.preciosCambiados)}</b>.
                </p>
              )}
              {cotejo.cantidadesAjustadas.length > 0 && (
                <p>
                  Ajustamos la cantidad de <b>{listarNombres(cotejo.cantidadesAjustadas)}</b> a como se vende hoy.
                </p>
              )}
            </div>
          </div>
        )}

        {!hidratado ? (
          <p className="chk-estado" role="status">
            <Loader2 size={16} className="girando" aria-hidden="true" /> Cargando tu pedido…
          </p>
        ) : (
          <>
            {identificando && (
              <PasoIdentificacion
                cedula={cedula}
                onCedula={(c) => cambiar({ cedula: c })}
                onIdentificado={identificado}
              />
            )}
            {paso === "datos" && !identificando && (
              <PasoDatos
                porCedula={porCedula}
                cedula={cedula}
                consulta={consulta}
                conocido={conocido}
                datos={datos}
                onDatos={cambiarDatos}
                errores={errores}
                actualizacion={actualizacion}
                onActualizacion={(a) => cambiar({ actualizacion: a })}
                onCambiarCedula={cambiarCedula}
              />
            )}
            {paso === "entrega" && (
              <PasoEntrega
                conocido={conocido}
                consulta={consulta}
                datos={datos}
                onDatos={cambiarDatos}
                actualizacion={actualizacion}
                onActualizacion={(a) => {
                  cambiar({ actualizacion: a });
                  setErrores({});
                }}
                observaciones={observaciones}
                onObservaciones={(o) => cambiar({ observaciones: o })}
                error={errores.direccion}
              />
            )}
            {paso === "confirmar" && modificando && <PasoRevision />}
            {enviaYa && (
              <PasoConfirmacion
                cliente={resumenCliente}
                observaciones={observaciones}
                noDisponibles={noDisponibles}
                pideAcuerdo={pideDatos}
                pideAutorizacion={pideAutorizacion}
                preguntaWhatsapp={preguntaWhatsapp}
                acepta={acepta}
                onAcepta={(v) => {
                  setAcepta(v);
                  setFalta(null);
                }}
                autorizaDatos={autorizaDatos}
                onAutorizaDatos={(v) => {
                  setAutorizaDatos(v);
                  setFalta(null);
                }}
                falta={falta}
                aceptaWhatsapp={aceptaWhatsapp}
                onAceptaWhatsapp={setAceptaWhatsapp}
                unaSolaVez={porCedula}
                onEditar={ir}
                onEditarPedido={() => setModificando(true)}
              />
            )}
          </>
        )}

        {/* El pie: el total siempre a la vista (también con 100 líneas en la
            revisión) y la navegación entre pasos. Fijo abajo mientras se
            recorre la tarjeta. */}
        <div className={`chk-pie ${enviaYa ? "chk-pie--enviar" : ""}`}>
          {indice > 0 ? (
            <button type="button" className="chk-atras" onClick={retroceder}>
              <ArrowLeft size={16} aria-hidden="true" /> <span>Atrás</span>
            </button>
          ) : (
            <Link href="/tienda" className="chk-atras">
              <ArrowLeft size={16} aria-hidden="true" /> <span>Tienda</span>
            </Link>
          )}
          <div className="chk-pie-total" aria-live="polite">
            <span>
              Total estimado<span className="chk-pie-refs"> · {textoReferencias(referencias)}</span>
            </span>
            <b>{formatoPrecio(totalPrecio())}</b>
          </div>
          {principal && (
            <button
              type="button"
              className="btn btn-verde chk-siguiente"
              onClick={avanzar}
              disabled={!principal.listo || enviando}
            >
              {enviando ? (
                <Loader2 size={17} className="girando" aria-hidden="true" />
              ) : enviaYa ? (
                <Send size={16} aria-hidden="true" />
              ) : modificando ? (
                <Check size={16} aria-hidden="true" />
              ) : null}
              {principal.texto}
              {!enviaYa && !modificando && <ArrowRight size={16} aria-hidden="true" />}
            </button>
          )}
        </div>
        {enviaYa && (
          <p className="checkout-seguridad">
            <Lock size={13} /> Orden encriptada y directa para procesamiento interno
          </p>
        )}
      </div>
    </div>
  );
}

function soloDigitosTel(texto: string): string {
  return texto.replace(/\D/g, "");
}
