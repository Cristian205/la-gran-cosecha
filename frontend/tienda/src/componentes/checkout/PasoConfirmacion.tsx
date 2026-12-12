"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, ClipboardList, CreditCard, IdCard, MapPin, MessageSquareText, Phone, UserRound } from "lucide-react";
import { AvisoPrecios } from "@/componentes/AvisoPrecios";
import { useCart } from "@/estado/carrito";
import { cantidadConUnidad, partesPresentacion } from "@/lib/cantidadHumana";
import { formatoPrecio } from "@/lib/utiles";
import type { Paso } from "./PasosCheckout";
import { textoReferencias } from "./PasoRevision";

/** Hasta cuántas líneas se listan de entrada; con más, el resto a un toque. */
const LINEAS_EN_RESUMEN = 12;

export interface ResumenCliente {
  nombre: string;
  documento?: string;
  telefono: string;
  direccion: string;
  /** Otra dirección solo para este pedido (cliente conocido). */
  direccionEntrega?: string;
  /** Lo que pidió cambiar y el negocio verificará. */
  solicitud?: string;
}

/** Las casillas sin las que no se puede enviar. Su `id` es `chk-<nombre>`. */
export type Consentimiento = "acuerdo" | "autorizacion";

interface Props {
  cliente: ResumenCliente;
  observaciones: string;
  /** Presentaciones que ya no se pueden pedir: se marcan en la lista. */
  noDisponibles: Set<number>;
  /** Qué consentimientos faltan por dar, según quién es (ver CheckoutPage). */
  pideAcuerdo: boolean;
  pideAutorizacion: boolean;
  preguntaWhatsapp: boolean;
  acepta: boolean;
  onAcepta: (v: boolean) => void;
  autorizaDatos: boolean;
  onAutorizaDatos: (v: boolean) => void;
  aceptaWhatsapp: boolean;
  onAceptaWhatsapp: (v: boolean) => void;
  /** Recordatorio "solo te lo preguntamos esta vez" (modo cédula). */
  unaSolaVez: boolean;
  /** La casilla obligatoria que faltó al intentar enviar. */
  falta: Consentimiento | null;
  onEditar: (paso: Paso) => void;
  /** Abre el editor de cantidades (`PasoRevision`). */
  onEditarPedido: () => void;
}

/**
 * Paso 3: todo lo que se va a enviar —quién, dónde, qué, cuánto y cómo se
 * paga—, con un botón para corregir en cada bloque. Aquí se dan los
 * consentimientos: justo antes de enviar, que es cuando tienen sentido.
 */
export function PasoConfirmacion(props: Props) {
  const { cliente, observaciones, noDisponibles, onEditar, onEditarPedido } = props;
  const [todas, setTodas] = useState(false);
  const { items, personalizados, totalPrecio } = useCart();
  const referencias = items.length + personalizados.length;
  const visibles = todas ? items : items.slice(0, LINEAS_EN_RESUMEN);
  const ocultas = items.length - visibles.length;

  return (
    <section className="chk-seccion" aria-labelledby="chk-confirmar-titulo">
      <h2 className="chk-titulo" id="chk-confirmar-titulo" tabIndex={-1}>
        <CheckCircle2 size={20} aria-hidden="true" /> Confirma tu pedido
      </h2>
      <p className="chk-texto">Comprueba que todo esté bien antes de enviarlo.</p>

      <div className="chk-dupla">
        <div className="chk-bloque">
          <div className="chk-bloque-cab">
            <h3>Quién pide</h3>
            <button type="button" className="ident-cambiar" onClick={() => onEditar("datos")} aria-label="Cambiar quién pide">
              Cambiar
            </button>
          </div>
          <ul className="chk-datos">
            <li>
              <UserRound size={15} aria-hidden="true" /> {cliente.nombre}
            </li>
            {cliente.documento && (
              <li>
                <IdCard size={15} aria-hidden="true" /> Cédula {cliente.documento}
              </li>
            )}
            {cliente.telefono && (
              <li>
                <Phone size={15} aria-hidden="true" /> {cliente.telefono}
              </li>
            )}
          </ul>
          {cliente.solicitud && (
            <p className="chk-solicitud">
              <MessageSquareText size={15} aria-hidden="true" />
              <span>
                Pediste actualizar tus datos: «{cliente.solicitud}». El negocio lo verificará contigo.
              </span>
            </p>
          )}
        </div>

        <div className="chk-bloque">
          <div className="chk-bloque-cab">
            <h3>Dónde entregamos</h3>
            <button type="button" className="ident-cambiar" onClick={() => onEditar("entrega")} aria-label="Cambiar la entrega">
              Cambiar
            </button>
          </div>
          <p className="chk-direccion">
            <MapPin size={15} aria-hidden="true" />
            <span>
              {cliente.direccionEntrega || cliente.direccion}
              {cliente.direccionEntrega && <small> Solo para este pedido</small>}
            </span>
          </p>
          {observaciones.trim() && (
            <p className="chk-observacion">
              <MessageSquareText size={15} aria-hidden="true" />
              <span>{observaciones.trim()}</span>
            </p>
          )}
        </div>
      </div>

      <div className="chk-bloque">
        <div className="chk-bloque-cab">
          <h3>
            <ClipboardList size={16} aria-hidden="true" /> Tu pedido
          </h3>
          <button type="button" className="ident-cambiar" onClick={onEditarPedido} aria-label="Modificar productos y cantidades">
            Modificar
          </button>
        </div>
        <p className="chk-contadores">{textoReferencias(referencias)}</p>
        <ul className="chk-resumen-lineas">
          {visibles.map((i) => {
            const { variante, unidad } = partesPresentacion(i.presentacionNombre);
            const fuera = noDisponibles.has(i.presentacionId);
            return (
              <li key={i.presentacionId} className={fuera ? "is-agotada" : ""}>
                <span>
                  <b>
                    {i.productoNombre} {variante}
                  </b>
                  <small>
                    {cantidadConUnidad(i.cantidad, unidad)} × {formatoPrecio(i.precioUnitario)}
                  </small>
                </span>
                <span>{fuera ? "No disponible" : formatoPrecio(i.precioUnitario * i.cantidad)}</span>
              </li>
            );
          })}
          {ocultas === 0 &&
            personalizados.map((p) => (
              <li key={p.id}>
                <span>
                  <b>{p.nombre}</b>
                  <small>{cantidadConUnidad(p.cantidad, p.unidadNombre || "unidad")} · fuera de catálogo</small>
                </span>
                <span>Por cotizar</span>
              </li>
            ))}
        </ul>
        {ocultas > 0 && (
          <button type="button" className="chk-ver-mas" onClick={() => setTodas(true)}>
            Ver los {referencias} productos
          </button>
        )}
        <div className="resumen-total">
          <span>Total estimado</span>
          <span>{formatoPrecio(totalPrecio())}</span>
        </div>
        <AvisoPrecios compacto />
      </div>

      <div className="chk-bloque">
        <div className="chk-bloque-cab">
          <h3>
            <CreditCard size={16} aria-hidden="true" /> Pago
          </h3>
        </div>
        {/* Aquí no se elige ni se cobra nada: el total es una estimación. */}
        <p className="chk-pago">
          Al enviar el pedido <b>no se te cobra nada</b>. Primero confirmamos contigo el valor final.{" "}
          <Link href="/medios-de-pago" target="_blank" rel="noopener">
            Ver medios de pago
          </Link>
        </p>
      </div>

      <Consentimientos {...props} />
    </section>
  );
}

function Consentimientos({
  pideAcuerdo,
  pideAutorizacion,
  preguntaWhatsapp,
  acepta,
  onAcepta,
  autorizaDatos,
  onAutorizaDatos,
  aceptaWhatsapp,
  onAceptaWhatsapp,
  unaSolaVez,
  falta,
}: Props) {
  return (
    <div className="chk-acuerdos">
      {pideAcuerdo && (
        <div>
          <label className="checkout-acuerdo">
            <input id="chk-acuerdo" type="checkbox" aria-invalid={falta === "acuerdo"} checked={acepta} onChange={(e) => onAcepta(e.target.checked)} />
            <span>
              Confirmo que comprendo que los precios son estimados y estoy de acuerdo con que se
              ajusten según la cotización del día de la cosecha al procesarse en el sistema.
              {unaSolaVez && " Solo te lo preguntamos esta vez."}
            </span>
          </label>
          {falta === "acuerdo" && (
            <p className="chk-falta" role="alert">
              Marca esta casilla para poder enviar tu pedido.
            </p>
          )}
        </div>
      )}
      {preguntaWhatsapp && (
        <div>
          <label className="checkout-acuerdo checkout-acuerdo--opcional">
            <input type="checkbox" checked={aceptaWhatsapp} onChange={(e) => onAceptaWhatsapp(e.target.checked)} />
            <span>
              Quiero recibir por WhatsApp la confirmación y el estado de mi pedido. Puedes dejar de
              recibirlos cuando quieras respondiendo «BAJA».
            </span>
          </label>
        </div>
      )}
      {pideAutorizacion && (
        <div>
          <label className="checkout-acuerdo">
            <input id="chk-autorizacion" type="checkbox" aria-invalid={falta === "autorizacion"} checked={autorizaDatos} onChange={(e) => onAutorizaDatos(e.target.checked)} />
            <span>
              Autorizo el tratamiento de mis datos personales para gestionar mi pedido, según la{" "}
              <Link href="/politica-tratamiento-datos" target="_blank" rel="noopener">
                Política de Tratamiento de Datos
              </Link>{" "}
              y los{" "}
              <Link href="/terminos-y-condiciones" target="_blank" rel="noopener">
                Términos y Condiciones
              </Link>
              .
            </span>
          </label>
          {falta === "autorizacion" && (
            <p className="chk-falta" role="alert">
              Marca esta casilla: sin tu autorización no podemos registrar el pedido.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
