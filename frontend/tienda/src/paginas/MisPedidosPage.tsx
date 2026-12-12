"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, History, IdCard, Loader2, PackageX, RotateCcw } from "lucide-react";
import { historialCliente } from "@/lib/datos";
import type { HistorialCliente, ItemCarrito, PedidoHistorial } from "@/lib/tipos";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { mensajeDeConsulta } from "@/componentes/checkout/PasoIdentificacion";
import { useCart } from "@/estado/carrito";
import { soloDigitos, useClienteTienda } from "@/estado/clienteTienda";
import { useCargarPedido } from "@/hooks/useCargarPedido";
import { consultarCatalogo } from "@/lib/verificarPedido";
import { cantidadConUnidad } from "@/lib/cantidadHumana";
import { ajustarARegla, formatoCantidad, formatoPrecio, reglaCantidad } from "@/lib/utiles";

const FECHA = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "long", year: "numeric" });

/** Las líneas que todavía se venden, listas para el carrito con el precio de hoy. */
function aCarrito(pedido: PedidoHistorial): ItemCarrito[] {
  return pedido.lineas
    .filter((l) => l.disponible)
    .map((l) => {
      // La regla de HOY de la presentación: la cantidad de aquel pedido se
      // ajusta a ella, o el pedido repetido lo rechazaría el servidor.
      const regla = reglaCantidad(l, l.permite_fraccion, l.tipo_cantidad);
      return {
      productoId: l.producto_id,
      productoNombre: l.producto_nombre,
      imagenUrl: l.imagen_url,
      presentacionId: l.presentacion_id,
      presentacionNombre: l.presentacion_nombre,
      precioUnitario: Number(l.precio_actual),
      cantidad: ajustarARegla(Number(l.cantidad), regla),
      permiteFraccion: l.permite_fraccion,
      tipoCantidad: l.tipo_cantidad,
      minimo: regla.minimo,
      paso: regla.paso,
      decimales: regla.decimales,
      };
    });
}

/**
 * "Mis pedidos": el historial de una cédula, para repetir un pedido.
 *
 * Repetir no es enviarlo tal cual: el pedido elegido se carga en el carrito
 * con los precios de HOY, y desde ahí el cliente quita lo que no quiere o
 * sigue comprando para agregar más, igual que con cualquier pedido nuevo.
 */
export function MisPedidosPage() {
  const { config } = useSiteConfig();
  const recordada = useClienteTienda((s) => s.cedula);
  const recordar = useClienteTienda((s) => s.recordar);
  const olvidar = useClienteTienda((s) => s.olvidar);

  const [cedula, setCedula] = useState("");
  const [historial, setHistorial] = useState<HistorialCliente | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoConsultada = useRef(false);
  const unidades = useUnidades(historial);

  async function consultar(valor: string) {
    const digitos = soloDigitos(valor);
    if (digitos.length < 5) {
      setError("Escribe tu número de cédula, sin puntos.");
      return;
    }
    setError(null);
    setCargando(true);
    try {
      const datos = await historialCliente(digitos);
      setCedula(digitos);
      setHistorial(datos);
      if (datos.existe) recordar(digitos, datos.nombre ?? null);
    } catch (e) {
      setError(mensajeDeConsulta(e));
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    if (recordada && !autoConsultada.current) {
      autoConsultada.current = true;
      void consultar(recordada);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordada]);

  function cambiarCedula() {
    olvidar();
    setHistorial(null);
    setCedula("");
  }

  if (config.identificacion_clientes !== "cedula") {
    return (
      <div className="contenedor mis-pedidos-pagina">
        <div className="checkout glass">
          <h1>
            <History size={24} /> Mis pedidos
          </h1>
          <p className="ident-texto">Esta tienda todavía no tiene historial de pedidos por cédula.</p>
          <Link href="/tienda" className="btn btn-verde">
            Ir a la tienda
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="contenedor mis-pedidos-pagina">
      <div className="checkout glass">
        <h1>
          <History size={24} /> Mis pedidos
        </h1>

        {!historial ? (
          <div className="ident">
            <label className="ident-titulo" htmlFor="mp-cedula">
              <IdCard size={18} aria-hidden="true" /> Consulta con tu cédula
            </label>
            <p className="ident-texto">
              Mira lo que nos has pedido y repite cualquier pedido: podrás quitar o agregar productos antes de enviarlo.
            </p>
            <div className="ident-fila">
              <input
                id="mp-cedula"
                value={cedula}
                onChange={(e) => setCedula(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void consultar(cedula);
                }}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Número de cédula"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "mp-error" : undefined}
              />
              <button
                type="button"
                className="btn btn-verde ident-btn"
                onClick={() => void consultar(cedula)}
                disabled={cargando}
              >
                {cargando ? <Loader2 size={18} className="girando" aria-hidden="true" /> : "Ver pedidos"}
              </button>
            </div>
            {error && (
              <p className="ident-error" id="mp-error" role="alert">
                {error}
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="ident-cedula">
              <span>
                <IdCard size={15} aria-hidden="true" />
                {historial.existe ? <> Hola, <b>{historial.nombre}</b></> : <> Cédula <b>{cedula}</b></>}
              </span>
              <button type="button" className="ident-cambiar" onClick={cambiarCedula}>
                {historial.existe ? "¿No eres tú?" : "Cambiar"}
              </button>
            </div>

            {historial.pedidos.length === 0 ? (
              <div className="mp-vacio">
                <p className="mp-vacio-titulo">Aún no tienes pedidos con esta cédula</p>
                <p className="ident-texto">Cuando hagas tu primer pedido, lo verás aquí para repetirlo cuando quieras.</p>
                <Link href="/tienda" className="btn btn-verde">
                  Hacer mi primer pedido <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <>
                <p className="ident-texto">
                  Elige un pedido para repetirlo. Te lo preparamos con los precios de hoy y ahí puedes quitar o
                  agregar productos.
                </p>
                <ul className="mp-lista">
                  {historial.pedidos.map((p) => (
                    <TarjetaPedido key={p.id} pedido={p} unidades={unidades} />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * La unidad de cada presentación ("Kilogramo"), por id.
 *
 * El historial trae la variedad ("Tommy") pero no en qué unidad se pidió, y
 * "2 × Mango Tommy" no dice si fueron dos libras o dos cajas. Se completa con
 * el catálogo; si no responde, el historial se ve igual, sin la unidad.
 */
function useUnidades(historial: HistorialCliente | null): Map<number, string> {
  const ids = useMemo(
    () => (historial?.pedidos ?? []).flatMap((p) => p.lineas.map((l) => l.producto_id)),
    [historial]
  );
  const [unidades, setUnidades] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    if (ids.length === 0) return;
    let vivo = true;
    consultarCatalogo(ids)
      .then(({ productos }) => {
        if (!vivo) return;
        const mapa = new Map<number, string>();
        for (const p of productos.values()) for (const x of p.presentaciones) mapa.set(x.id, x.unidad_venta_nombre);
        setUnidades(mapa);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [ids]);
  return unidades;
}

function TarjetaPedido({ pedido, unidades }: { pedido: PedidoHistorial; unidades: Map<number, string> }) {
  const enCarrito = useCart((s) => s.totalLineas());
  const { cargar: cargarPedido, cargando } = useCargarPedido();
  const [preguntando, setPreguntando] = useState(false);

  const disponibles = aCarrito(pedido);
  const totalLineas = pedido.lineas.length + pedido.personalizados.length;

  function cargar(modo: "reemplazar" | "sumar") {
    setPreguntando(false);
    void cargarPedido(disponibles, {
      modo,
      noDisponibles: pedido.lineas.filter((l) => !l.disponible).map((l) => l.producto_nombre),
      especiales: pedido.personalizados.map((p) => p.nombre),
    });
  }

  function repetir() {
    if (disponibles.length === 0) return;
    if (enCarrito > 0) setPreguntando(true);
    else cargar("reemplazar");
  }

  return (
    <li className="mp-pedido">
      <div className="mp-pedido-cab">
        <div>
          <p className="mp-pedido-titulo">Pedido #{pedido.id}</p>
          <p className="mp-pedido-meta">
            {FECHA.format(new Date(pedido.fecha))} · {pedido.seguimiento?.etiqueta ?? pedido.estado}
          </p>
        </div>
        <span className="mp-pedido-total">{formatoPrecio(Number(pedido.total))}</span>
      </div>

      <details className="mp-pedido-detalle">
        <summary>
          Ver {totalLineas} {totalLineas === 1 ? "producto" : "productos"}
        </summary>
        <ul>
          {pedido.lineas.map((l) => (
            <li key={`${l.presentacion_id}-${l.cantidad}`} className={l.disponible ? "" : "is-agotada"}>
              <span>
                {l.producto_nombre} <small>{l.presentacion_nombre}</small>
                <small className="mp-cantidad">
                  {/* La unidad llega del catálogo un instante después; sin ella no se inventa. */}
                  {unidades.has(l.presentacion_id)
                    ? cantidadConUnidad(Number(l.cantidad), unidades.get(l.presentacion_id)!)
                    : formatoCantidad(Number(l.cantidad), true)}
                </small>
              </span>
              {l.disponible ? (
                <span className="mp-precio-hoy">{formatoPrecio(Number(l.precio_actual) * Number(l.cantidad))}</span>
              ) : (
                <span className="mp-agotado">
                  <PackageX size={13} aria-hidden="true" /> No disponible
                </span>
              )}
            </li>
          ))}
          {pedido.personalizados.map((p, i) => (
            <li key={`p-${i}`} className="is-agotada">
              <span>
                {p.nombre}
                <small className="mp-cantidad">{cantidadConUnidad(Number(p.cantidad), p.unidad || "unidad")}</small>
              </span>
              <span className="mp-agotado">Fuera de catálogo</span>
            </li>
          ))}
        </ul>
      </details>

      {preguntando ? (
        <div className="mp-pregunta" role="group" aria-label="Ya tienes productos en tu pedido">
          <p>Ya tienes productos en tu pedido. ¿Qué hacemos?</p>
          <div>
            <button type="button" className="btn btn-verde btn-sm" onClick={() => cargar("sumar")}>
              Agregarlos a lo que ya tengo
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => cargar("reemplazar")}>
              Dejar solo este pedido
            </button>
            <button type="button" className="ident-cambiar" onClick={() => setPreguntando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-verde btn-block mp-repetir"
          onClick={repetir}
          disabled={disponibles.length === 0 || cargando}
        >
          {cargando ? (
            <Loader2 size={16} className="girando" aria-hidden="true" />
          ) : (
            <RotateCcw size={16} aria-hidden="true" />
          )}
          {disponibles.length === 0 ? "Ningún producto sigue disponible" : cargando ? "Preparando tu pedido…" : "Repetir pedido"}
        </button>
      )}
    </li>
  );
}
