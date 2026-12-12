"use client";

import { Loader2, MapPin } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { Campo } from "@/componentes/carta/Campo";
import { enviarMensajeContacto } from "@/lib/datos";
import { telHref, whatsappHref } from "@/lib/utiles";
import { Encabezado, enlaceSeguro } from "./comun";

interface Props {
  titulo?: string;
  texto?: string;
  horarios?: { dias?: string; horas?: string }[];
  direccion?: string;
  referencia?: string;
  mapa_url?: string;
  mapa_embebido?: string;
  whatsapp_texto?: string;
  mostrar_formulario?: boolean;
  principal?: boolean;
}

/** Solo el mapa embebido de Google: otro iframe sería una puerta abierta. */
function mapaPermitido(url?: string): string | null {
  const seguro = enlaceSeguro(url);
  if (!seguro) return null;
  const u = new URL(seguro);
  const deGoogle = u.protocol === "https:" && ["www.google.com", "maps.google.com"].includes(u.hostname);
  return deGoogle && u.pathname.startsWith("/maps/embed") ? seguro : null;
}

/** Cuándo abren, dónde quedan y cómo escribirles. */
export function CartaVisita({
  titulo = "Ven a comer",
  texto,
  horarios = [],
  direccion,
  referencia,
  mapa_url,
  mapa_embebido,
  whatsapp_texto = "Escribir por WhatsApp",
  mostrar_formulario = false,
  principal = false,
}: Props) {
  const { config } = useSiteConfig();
  const donde = direccion || [config.direccion, config.ciudad].filter(Boolean).join(", ");
  const filas = horarios.filter((h) => h.dias || h.horas);
  const mapa = mapaPermitido(mapa_embebido);
  const comoLlegar =
    enlaceSeguro(mapa_url) ??
    (donde ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(donde)}` : null);

  const ubicacion = mapa ? (
    <iframe
      className="lz-mapa"
      src={mapa}
      title={`Mapa: ${donde || titulo}`}
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      allowFullScreen
    />
  ) : donde ? (
    <div className="lz-mapa lz-mapa--vacio">
      <MapPin size={34} strokeWidth={1.5} aria-hidden="true" />
      <p>{donde}</p>
    </div>
  ) : null;

  return (
    <section className="lz-seccion lz-visita" id={principal ? "contenido" : "visitanos"}>
      <div className="lz-visita-datos">
        <Encabezado titulo={titulo} texto={texto} principal={principal} />
        {filas.length > 0 ? (
          <dl className="lz-horario">
            {filas.map((h, i) => (
              <div key={i}>
                <dt>{h.dias}</dt>
                <dd>{h.horas}</dd>
              </div>
            ))}
          </dl>
        ) : (
          config.horario && <p className="lz-visita-horario">{config.horario}</p>
        )}
        {donde && (
          <address>
            {donde}
            {referencia && <span>{referencia}</span>}
          </address>
        )}
        {(config.telefono || config.email) && (
          <p className="lz-visita-contacto">
            {config.telefono && <a href={telHref(config.telefono)}>{config.telefono}</a>}
            {config.email && <a href={`mailto:${config.email}`}>{config.email}</a>}
          </p>
        )}
        <div className="lz-acciones">
          {config.whatsapp_numero && (
            <a
              className="lz-boton"
              href={whatsappHref(config.whatsapp_numero, "Hola, tengo una pregunta sobre el menú.")}
              target="_blank"
              rel="noopener noreferrer"
            >
              {whatsapp_texto}
            </a>
          )}
          {comoLlegar && (
            <a className="lz-boton lz-boton--linea" href={comoLlegar} target="_blank" rel="noopener noreferrer">
              Cómo llegar
            </a>
          )}
        </div>
      </div>
      {mostrar_formulario ? <FormularioContacto /> : ubicacion}
      {mostrar_formulario && ubicacion && <div className="lz-visita-mapa">{ubicacion}</div>}
    </section>
  );
}

const VACIO = { nombre: "", telefono: "", mensaje: "" };

function FormularioContacto() {
  const [f, setF] = useState(VACIO);
  const [errores, setErrores] = useState<Partial<typeof VACIO>>({});
  const [estado, setEstado] = useState<"listo" | "enviando" | "enviado" | "fallo">("listo");
  const campo = (k: keyof typeof VACIO) => ({
    valor: f[k],
    error: errores[k],
    onValor: (v: string) => {
      setF((a) => ({ ...a, [k]: v }));
      setErrores((e) => ({ ...e, [k]: undefined }));
    },
  });

  async function enviar() {
    const faltan: Partial<typeof VACIO> = {};
    if (!f.nombre.trim()) faltan.nombre = "Escribe tu nombre.";
    if (f.telefono.replace(/\D/g, "").length < 7) faltan.telefono = "Escribe un teléfono para responderte.";
    if (f.mensaje.trim().length < 5) faltan.mensaje = "Cuéntanos en qué te ayudamos.";
    setErrores(faltan);
    if (Object.keys(faltan).length > 0) return;
    setEstado("enviando");
    try {
      await enviarMensajeContacto({ ...f, motivo: "CONSULTA" });
      setEstado("enviado");
    } catch {
      setEstado("fallo");
    }
  }

  if (estado === "enviado") {
    return (
      <div className="lz-formulario" role="status">
        <h2>Mensaje enviado</h2>
        <p>Te respondemos al número que dejaste.</p>
        <Link href="/tienda" className="lz-boton lz-boton--linea">
          Ver el menú
        </Link>
      </div>
    );
  }

  return (
    <form
      className="lz-formulario"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
    >
      <h2>Escríbenos</h2>
      <Campo etiqueta="Nombre" name="name" autoComplete="name" maxLength={120} {...campo("nombre")} />
      <Campo etiqueta="Teléfono" name="tel" type="tel" autoComplete="tel" maxLength={25} {...campo("telefono")} />
      <Campo etiqueta="Mensaje" name="mensaje" multilinea maxLength={1000} {...campo("mensaje")} />
      {estado === "fallo" && (
        <p className="lz-mensaje" role="alert">
          No pudimos enviar el mensaje. Inténtalo de nuevo o escríbenos por WhatsApp.
        </p>
      )}
      <button type="submit" className="lz-boton lz-boton--ancho" disabled={estado === "enviando"}>
        {estado === "enviando" && <Loader2 size={18} className="lz-gira" aria-hidden="true" />}
        {estado === "enviando" ? "Enviando…" : "Enviar mensaje"}
      </button>
    </form>
  );
}
