"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Info, Loader2, Minus, Plus, ShoppingBasket, Trash2, X } from "lucide-react";
import { useCart } from "@/estado/carrito";
import { useTienda } from "@/estado/tienda";
import { AvisoPrecios } from "@/componentes/AvisoPrecios";
import { BarraDeshacer, DESHACER_MS } from "@/componentes/tienda/BarraDeshacer";
import { CampoCantidad } from "@/componentes/tienda/CampoCantidad";
import { ImagenProducto } from "@/componentes/tienda/ImagenProducto";
import { cantidadConUnidad, partesPresentacion } from "@/lib/cantidadHumana";
import type { ItemCarrito, ItemPersonalizado } from "@/lib/tipos";
import {
  ajustarCantidad,
  formatoPrecio,
  normalizarTexto,
  reglaDeItem,
  type ReglaCantidad,
} from "@/lib/utiles";

function textoProductos(n: number): string {
  return `${n} producto${n === 1 ? "" : "s"}`;
}

/** Entrada y salida de una línea: colapsa su alto para que las de abajo suban
 *  en vez de saltar. Rápido y sin rebote: es una confirmación, no un adorno. */
const ANIM_LINEA = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, height: "auto" },
  exit: { opacity: 0, x: 24, height: 0, paddingBottom: 0, transition: { duration: 0.22 } },
  transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const },
};

/** Lo último que se quitó, para poder devolverlo con «Deshacer». */
type Quitado = { item: ItemCarrito } | { personalizado: ItemPersonalizado };

const RUTA_PEDIDO = "/tienda/pedido";

/**
 * El carrito («Tu pedido»): qué llevo, cuánto cuesta y qué hago ahora.
 *
 * Cada línea dice lo mismo y en el mismo orden: qué es, en qué presentación, a
 * cómo, cuánto llevo y cuánto suma. Aquí no hay formularios: los datos se piden
 * después, en el checkout.
 *
 * Tres zonas: encabezado y resumen fijos, y en medio la lista, que es lo único
 * que se desplaza. No se tapan entre sí: son hermanas en una columna, no capas.
 * En el teléfono ocupa la pantalla entera; en escritorio es un panel con la
 * lista a un lado y el resumen al otro.
 */
export function CartDrawer({ onCerrar }: { onCerrar: () => void }) {
  const {
    items,
    personalizados,
    agregar,
    agregarPersonalizado,
    cambiarCantidad,
    quitar,
    quitarPersonalizado,
    vaciar,
    totalLineas,
    totalPrecio,
  } = useCart();
  const router = useRouter();
  const ruta = usePathname();
  const rutaAlAbrir = useRef(ruta);
  const [abriendo, iniciarCambio] = useTransition();
  const panelRef = useRef<HTMLElement>(null);
  const hidratado = useCarritoHidratado();
  const notas = useTienda((s) => s.notasPedido);
  const [confirmandoVaciar, setConfirmandoVaciar] = useState(false);
  const [quitado, setQuitado] = useState<Quitado | null>(null);

  const lineas = totalLineas();
  const total = totalPrecio();
  const vacio = items.length === 0 && personalizados.length === 0;

  useEffect(() => {
    function alPresionar(e: KeyboardEvent) {
      if (e.key === "Escape") onCerrar();
    }
    document.addEventListener("keydown", alPresionar);
    document.body.classList.add("sin-scroll");
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", alPresionar);
      document.body.classList.remove("sin-scroll");
    };
  }, [onCerrar]);

  // Al continuar, el carrito se queda (con su botón en espera) hasta que el
  // checkout está listo: cerrarlo antes devolvía un momento al catálogo y
  // parecía que el toque no había hecho nada.
  useEffect(() => {
    if (ruta !== rutaAlAbrir.current) onCerrar();
  }, [ruta, onCerrar]);

  useEffect(() => {
    if (!quitado) return;
    const t = window.setTimeout(() => setQuitado(null), DESHACER_MS);
    return () => window.clearTimeout(t);
  }, [quitado]);

  function continuar() {
    if (ruta === RUTA_PEDIDO) onCerrar();
    else iniciarCambio(() => router.push(RUTA_PEDIDO));
  }

  // El botón que se acaba de pulsar desaparece con su línea: sin esto, el foco
  // caería en la página que está detrás.
  function quitarLinea(que: Quitado) {
    if ("item" in que) quitar(que.item.presentacionId);
    else quitarPersonalizado(que.personalizado.id);
    setQuitado(que);
    panelRef.current?.focus({ preventScroll: true });
  }

  function deshacer() {
    if (!quitado) return;
    if ("item" in quitado) agregar(quitado.item);
    else agregarPersonalizado(quitado.personalizado);
    setQuitado(null);
    panelRef.current?.focus({ preventScroll: true });
  }

  const avisoQuitado = quitado && (
    <div className="carrito-deshacer">
      <BarraDeshacer
        nombre={"item" in quitado ? quitado.item.productoNombre : quitado.personalizado.nombre}
        onDeshacer={deshacer}
      />
    </div>
  );

  return (
    <>
      <div className="overlay" onClick={onCerrar} />
      <aside
        className={`carrito ${hidratado && !vacio ? "carrito--lleno" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="carrito-titulo"
        tabIndex={-1}
        ref={panelRef}
      >
        <header className="carrito-cab">
          <button className="carrito-cab-btn carrito-volver" onClick={onCerrar} aria-label="Volver al catálogo">
            <ArrowLeft size={22} />
          </button>
          <div className="carrito-cab-texto">
            <h2 id="carrito-titulo">Tu pedido</h2>
            {hidratado && !vacio && <p>Revisa los productos que seleccionaste</p>}
          </div>
          {hidratado && !vacio && (
            <button type="button" className="carrito-vaciar" onClick={() => setConfirmandoVaciar(true)}>
              <Trash2 size={15} aria-hidden="true" />
              Vaciar
            </button>
          )}
          <button className="carrito-cab-btn carrito-cerrar" onClick={onCerrar} aria-label="Cerrar tu pedido">
            <X size={20} />
          </button>
          {confirmandoVaciar && !vacio && (
            <ConfirmarVaciar
              cuantos={lineas}
              onCancelar={() => setConfirmandoVaciar(false)}
              onVaciar={() => {
                vaciar();
                setQuitado(null);
                setConfirmandoVaciar(false);
                panelRef.current?.focus();
              }}
            />
          )}
        </header>

        {!hidratado ? (
          <CarritoCargando />
        ) : vacio ? (
          <>
            <CarritoVacio
              onExplorar={() => {
                onCerrar();
                router.push("/tienda");
              }}
            />
            {avisoQuitado}
          </>
        ) : (
          <>
            <div className="carrito-cuerpo">
              {notas.length > 0 && (
                <div className="carrito-nota" role="status">
                  <Info size={17} aria-hidden="true" />
                  <div>
                    {notas.map((n) => (
                      <p key={n}>{n}</p>
                    ))}
                  </div>
                </div>
              )}
              <ul className="carrito-lista">
                <AnimatePresence initial={false}>
                  {items.map((i) => (
                    <motion.li key={i.presentacionId} className="citem-envoltura" {...ANIM_LINEA}>
                      <LineaCatalogo
                        item={i}
                        onCantidad={cambiarCantidad}
                        onQuitar={() => quitarLinea({ item: i })}
                      />
                    </motion.li>
                  ))}
                  {personalizados.map((p) => (
                    <motion.li key={p.id} className="citem-envoltura" {...ANIM_LINEA}>
                      <Linea
                        nombre={p.nombre}
                        detalle={cantidadConUnidad(p.cantidad, p.unidadNombre || "unidad")}
                        imagen={
                          <ImagenProducto
                            className="citem-img"
                            tamanoIcono={26}
                            producto={{
                              nombre_producto: p.nombre,
                              imagen_url: null,
                              categoria: p.categoriaId,
                              categoria_nombre: p.categoriaNombre,
                            }}
                          />
                        }
                        onQuitar={() => quitarLinea({ personalizado: p })}
                      >
                        <span className="citem-cotizar">Por cotizar · fuera de catálogo</span>
                      </Linea>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </div>

            <footer className="carrito-resumen">
              {avisoQuitado}
              <div className="carrito-total">
                <p>
                  Subtotal estimado
                  <small>
                    {textoProductos(lineas)}
                    {personalizados.length > 0 && ` · ${personalizados.length} por cotizar`}
                  </small>
                </p>
                <strong key={total} className="carrito-cifra--cambia" aria-live="polite">
                  {formatoPrecio(total)}
                </strong>
              </div>
              <AvisoPrecios compacto />
              <div className="carrito-acciones">
                <button
                  type="button"
                  className="btn btn-verde btn-block carrito-cta"
                  onClick={continuar}
                  disabled={abriendo}
                  aria-busy={abriendo}
                >
                  {abriendo ? (
                    <>
                      <Loader2 size={19} className="girando" aria-hidden="true" />
                      Abriendo tu pedido…
                    </>
                  ) : (
                    <>
                      Continuar con mi pedido
                      <ArrowRight size={19} aria-hidden="true" />
                    </>
                  )}
                </button>
                <button type="button" className="carrito-seguir" onClick={onCerrar}>
                  Seguir comprando
                </button>
              </div>
            </footer>
          </>
        )}
      </aside>
    </>
  );
}

/** `useCart` se rehidrata después del primer render (`skipHydration`): hasta
 *  entonces "vacío" no es verdad, solo "todavía no sé". Lo usa también el
 *  checkout, para no mostrar "tu carrito está vacío" antes de leerlo. */
export function useCarritoHidratado(): boolean {
  // En el servidor no hay `localStorage` y zustand no monta la API `persist`:
  // allí `useCart.persist` es `undefined` (el checkout se pinta en el
  // servidor; el carrito lateral, no). Sin carrito que leer: "todavía no sé".
  const [hidratado, setHidratado] = useState(() => useCart.persist?.hasHydrated() ?? false);
  useEffect(() => {
    if (hidratado || !useCart.persist) return;
    const soltar = useCart.persist.onFinishHydration(() => setHidratado(true));
    if (useCart.persist.hasHydrated()) setHidratado(true);
    return soltar;
  }, [hidratado]);
  return hidratado;
}

/** La tarjeta de una línea. `children` es su zona de abajo: cantidad y subtotal. */
function Linea({
  nombre,
  detalle,
  unitario,
  imagen,
  onQuitar,
  children,
}: {
  nombre: string;
  detalle: string;
  unitario?: string;
  imagen: ReactNode;
  onQuitar: () => void;
  children: ReactNode;
}) {
  return (
    <article className="citem">
      {imagen}
      <div className="citem-info">
        <h3 className="citem-producto">{nombre}</h3>
        {detalle && <p className="citem-presentacion">{detalle}</p>}
        {unitario && <p className="citem-unitario">{unitario}</p>}
      </div>
      <button type="button" className="citem-quitar" onClick={onQuitar} aria-label={`Quitar ${nombre} del pedido`}>
        <Trash2 size={18} />
      </button>
      <div className="citem-pie">{children}</div>
    </article>
  );
}

function LineaCatalogo({
  item,
  onCantidad,
  onQuitar,
}: {
  item: ItemCarrito;
  onCantidad: (presentacionId: number, cantidad: number, minimo: number) => void;
  onQuitar: () => void;
}) {
  const regla = reglaDeItem(item);
  const subtotal = item.precioUnitario * item.cantidad;
  const { variante, unidad } = partesPresentacion(item.presentacionNombre);
  // Como en la tarjeta: una variedad que repite el nombre del producto no dice nada.
  const variedad = normalizarTexto(variante) === normalizarTexto(item.productoNombre) ? "" : variante;
  return (
    <Linea
      nombre={item.productoNombre}
      detalle={[variedad, unidad].filter(Boolean).join(" · ")}
      unitario={`${formatoPrecio(item.precioUnitario)}${unidad ? ` por ${unidad.toLowerCase()}` : ""}`}
      imagen={
        <ImagenProducto
          className="citem-img"
          tamanoIcono={26}
          producto={{
            nombre_producto: item.productoNombre,
            imagen_url: item.imagenUrl,
            categoria: item.productoId,
            categoria_nombre: item.productoNombre,
          }}
        />
      }
      onQuitar={onQuitar}
    >
      <CantidadLinea
        nombre={item.productoNombre}
        cantidad={item.cantidad}
        regla={regla}
        unidad={unidad}
        onCambiar={(n) => onCantidad(item.presentacionId, n, regla.minimo)}
        onQuitar={onQuitar}
      />
      <p className="citem-total">
        <small>Subtotal</small>
        <b key={subtotal} className="carrito-cifra--cambia">
          {formatoPrecio(subtotal)}
        </b>
      </p>
    </Linea>
  );
}

/**
 * Vaciar todo el carrito de un toque es fácil de hacer sin querer, así que
 * pide confirmación encima del propio encabezado: sin otro diálogo y sin que
 * la lista se mueva. Si no se confirma en unos segundos, se retira sola.
 */
function ConfirmarVaciar({
  cuantos,
  onVaciar,
  onCancelar,
}: {
  cuantos: number;
  onVaciar: () => void;
  onCancelar: () => void;
}) {
  const cancelarRef = useRef<HTMLButtonElement>(null);
  const alCancelar = useRef(onCancelar);
  alCancelar.current = onCancelar;

  useEffect(() => {
    cancelarRef.current?.focus();
    const t = window.setTimeout(() => alCancelar.current(), 8000);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div
      className="carrito-confirma"
      role="alertdialog"
      aria-label="Confirmar vaciar el pedido"
      onKeyDown={(e) => {
        // Escape cancela la confirmación sin cerrar todo el carrito.
        if (e.key === "Escape") {
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          onCancelar();
        }
      }}
    >
      <p>{cuantos === 1 ? "¿Quitar el producto?" : `¿Quitar los ${cuantos} productos?`}</p>
      <button type="button" ref={cancelarRef} onClick={onCancelar}>
        Cancelar
      </button>
      <button type="button" className="carrito-confirma-si" onClick={onVaciar}>
        Sí, vaciar
      </button>
    </div>
  );
}

/**
 * La cápsula − cantidad + del carrito. El número se puede escribir, igual que
 * en la tienda (`Cantidad` de QuickAdd): al enfocarlo muestra el número y en
 * reposo, cómo se dice. La usa también la revisión del pedido
 * del checkout: una sola forma de editar una línea en toda la tienda.
 */
export function CantidadLinea({
  nombre,
  cantidad,
  regla,
  unidad,
  onCambiar,
  onQuitar,
}: {
  nombre: string;
  cantidad: number;
  regla: ReglaCantidad;
  unidad: string;
  onCambiar: (cantidad: number) => void;
  /** Bajar desde el mínimo quita la línea, igual que en la tarjeta. Sin esto,
   *  el − se apaga en el mínimo. */
  onQuitar?: () => void;
}) {
  const { paso, minimo } = regla;
  const enElMinimo = cantidad <= minimo + 1e-9;

  return (
    <div className="qty qty--carrito" role="group" aria-label={`Cantidad de ${nombre}`}>
      <button
        type="button"
        onClick={() => (enElMinimo && onQuitar ? onQuitar() : onCambiar(ajustarCantidad(cantidad, -paso, paso, minimo)))}
        disabled={enElMinimo && !onQuitar}
        aria-label={enElMinimo && onQuitar ? `Quitar ${nombre} del pedido` : "Disminuir cantidad"}
      >
        <Minus size={17} />
      </button>
      <CampoCantidad
        cantidad={cantidad}
        unidad={unidad}
        paso={paso}
        minimo={minimo}
        etiqueta="Cantidad"
        onFijar={onCambiar}
      />
      <button type="button" onClick={() => onCambiar(ajustarCantidad(cantidad, paso, paso, minimo))} aria-label="Aumentar cantidad">
        <Plus size={17} />
      </button>
    </div>
  );
}

function CarritoVacio({ onExplorar }: { onExplorar: () => void }) {
  return (
    <div className="carrito-vacio">
      <span className="carrito-vacio-icono" aria-hidden="true">
        <ShoppingBasket size={30} />
      </span>
      <p className="carrito-vacio-titulo">Tu pedido está vacío</p>
      <p className="carrito-vacio-texto">Agrega frutas, verduras y más productos frescos para armar tu pedido.</p>
      <button className="btn btn-verde carrito-cta" onClick={onExplorar}>
        Explorar la tienda
        <ArrowRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

function CarritoCargando() {
  return (
    <div className="carrito-cuerpo" aria-busy="true" aria-label="Cargando tu carrito">
      {[0, 1].map((n) => (
        <div key={n} className="citem citem--esqueleto">
          <span className="esq citem-img" />
          <div className="citem-info">
            <span className="esq" style={{ width: "55%" }} />
            <span className="esq" style={{ width: "35%" }} />
            <span className="esq" style={{ width: "45%", height: "2rem", borderRadius: 999 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
