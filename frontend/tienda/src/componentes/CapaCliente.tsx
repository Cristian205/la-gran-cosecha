"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { MotionConfig } from "motion/react";
import { BarraPedidoEscritorio } from "./BarraPedidoEscritorio";
import { CartDrawer } from "./CartDrawer";
import { InstalarApp } from "./InstalarApp";
import { MobileCartBar } from "./MobileCartBar";
import { WhatsAppButton } from "./WhatsAppButton";
import { AvisoCookies } from "./AvisoCookies";
import { AvisoAgregado } from "./tienda/AvisoAgregado";
import { ProductQuickView } from "./tienda/ProductQuickView";
import { BarraCarritoCarta, CarritoCarta } from "./carta/CarritoCarta";
import { DetallePlato } from "./carta/DetallePlato";
import { useCart } from "@/estado/carrito";
import { useClienteTienda } from "@/estado/clienteTienda";
import { useTienda } from "@/estado/tienda";
import { useUltimoPedido } from "@/estado/ultimoPedido";
import type { Categoria, SiteConfig } from "@/lib/tipos";

/**
 * El envoltorio interactivo de la tienda.
 *
 * La configuración del negocio llega YA RESUELTA desde el servidor y aquí solo
 * se reparte. En la tienda anterior este contexto la pedía por su cuenta con
 * un efecto, lo que dejaba la primera pintura sin identidad; ahora el HTML sale
 * del servidor con los colores y los textos correctos y esto solo permite que
 * los componentes de cliente la consulten sin pasarla de mano en mano.
 */
const ContextoConfig = createContext<SiteConfig | null>(null);

declare global {
  interface Window {
    /** La app ya montó y recuperó su estado (la lee la pantalla de carga). */
    __tiendaLista?: boolean;
  }
}

/**
 * Conserva la forma `{ config, cargando }` que ya usaban los componentes.
 *
 * `cargando` es siempre false y se mantiene a propósito: la configuración
 * llega resuelta del servidor, pero cambiar la firma obligaría a tocar los
 * diez componentes que la consultan sin ganar nada.
 */
export function useSiteConfig(): { config: SiteConfig; cargando: boolean } {
  const config = useContext(ContextoConfig);
  if (!config) {
    throw new Error("useSiteConfig debe usarse dentro de CapaCliente");
  }
  return { config, cargando: false };
}

/**
 * Abre el carrito y comparte el texto buscado.
 *
 * En la tienda anterior este estado vivía en `App.tsx` y bajaba por
 * propiedades hasta la barra y el catálogo. Con el enrutado de Next ya no hay
 * un componente común que lo sostenga —cada ruta es su propio árbol—, así que
 * sube al contexto. La barra escribe y el catálogo lee.
 */
interface Envoltorio {
  abrirCarrito: () => void;
  busqueda: string;
  buscar: (valor: string) => void;
}

const ContextoEnvoltorio = createContext<Envoltorio | null>(null);

export function useEnvoltorio(): Envoltorio {
  const ctx = useContext(ContextoEnvoltorio);
  if (!ctx) throw new Error("useEnvoltorio debe usarse dentro de CapaCliente");
  return ctx;
}

/**
 * Las categorías de la tienda, resueltas en el servidor por el layout.
 *
 * Las usa el pie para enlazar cada categoría desde TODAS las páginas: son los
 * enlaces HTML que llevan a un rastreador del inicio a `/tienda/<slug>` y de
 * ahí a cada producto. Vienen del servidor (y no de un `fetch` al montar) para
 * que estén en el HTML que Google recibe.
 */
const ContextoCategorias = createContext<Categoria[]>([]);

export function useCategoriasDeLaTienda(): Categoria[] {
  return useContext(ContextoCategorias);
}

export function CapaCliente({
  config,
  categorias = [],
  children,
}: {
  config: SiteConfig;
  categorias?: Categoria[];
  children: ReactNode;
}) {
  const [carritoAbierto, setCarritoAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  // Estable: el carrito engancha el teclado y el foco a esta función.
  const cerrarCarrito = useCallback(() => {
    setCarritoAbierto(false);
    // Las notas de un pedido repetido son de esta apertura: ya se leyeron.
    useTienda.getState().anotarPedido([]);
  }, []);
  // En el checkout el pedido YA es la página, con su total fijo abajo: la
  // barra "Ver pedido" llevaría al mismo sitio y en el móvil tapaba ese total.
  const ruta = usePathname();
  const enCheckout = ruta === "/tienda/pedido" || ruta.startsWith("/tienda/pedido/");
  // En la mesa se pide con su propia barra (`ExperienciaMesa`): el carrito de
  // la tienda es otro pedido —con envío y datos de cliente— y mostrar los dos
  // haría que alguien sentado en el restaurante pidiera a domicilio.
  const enMesa = ruta === "/mesa";

  // El carrito y el ultimo pedido se guardan con `skipHydration` (ver
  // `estado/carrito.ts` y `estado/ultimoPedido.ts`): la primera pintura del
  // cliente sale igual que el servidor, y aqui -ya montado, fuera del
  // render- se cargan de verdad desde el `localStorage`.
  useEffect(() => {
    // Con todo recuperado la app está lista: es la última etapa de la
    // pantalla de carga de la app instalada (ver PantallaArranque).
    Promise.allSettled([
      useCart.persist.rehydrate(),
      useUltimoPedido.persist.rehydrate(),
      useClienteTienda.persist.rehydrate(),
    ]).finally(() => {
      window.__tiendaLista = true;
      window.dispatchEvent(new Event("tienda:lista"));
    });
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <ContextoConfig.Provider value={config}>
      <ContextoCategorias.Provider value={categorias}>
        <ContextoEnvoltorio.Provider
          value={{
            abrirCarrito: () => {
              // La vista rápida es un <dialog> modal en la capa superior: si
              // siguiera abierta, taparía el carrito que se acaba de pedir.
              useTienda.getState().cerrarVistaRapida();
              setCarritoAbierto(true);
            },
            busqueda,
            buscar: setBusqueda,
          }}
        >
          {children}
          <WhatsAppButton />
          {!enCheckout && !enMesa && config.compra_directa && (
            <BarraCarritoCarta onAbrir={() => setCarritoAbierto(true)} />
          )}
          {!enCheckout && !enMesa && !config.compra_directa && (
            <>
              <MobileCartBar onAbrir={() => setCarritoAbierto(true)} />
              <BarraPedidoEscritorio onAbrir={() => setCarritoAbierto(true)} />
            </>
          )}
          <AvisoAgregado />
          <InstalarApp />
          <AvisoCookies />
          {/* Compra directa: el mismo estado (carrito, detalle abierto), otra
              experiencia encima. Ver `componentes/carta/`. */}
          {config.compra_directa ? <DetallePlato /> : <ProductQuickView />}
          {carritoAbierto &&
            (config.compra_directa ? (
              <CarritoCarta onCerrar={() => setCarritoAbierto(false)} />
            ) : (
              <CartDrawer onCerrar={cerrarCarrito} />
            ))}
        </ContextoEnvoltorio.Provider>
      </ContextoCategorias.Provider>
      </ContextoConfig.Provider>
    </MotionConfig>
  );
}
