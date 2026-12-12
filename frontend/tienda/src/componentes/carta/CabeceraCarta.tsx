"use client";

import { Menu, Search, ShoppingBag, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BusquedaGlobal } from "@/componentes/BusquedaGlobal";
import { useEnvoltorio, useSiteConfig } from "@/componentes/CapaCliente";
import type { EnlaceCabecera } from "@/componentes/Navbar";
import { useCart } from "@/estado/carrito";
import { srcSetImagen } from "@/lib/imagen";
import { enlaceActivo } from "@/lib/navegacion";

interface Props {
  enlaces: EnlaceCabecera[];
  mostrar_buscador: boolean;
  boton_texto: string;
  boton_href: string;
}

const BUSCAR = "Buscar un plato…";

/**
 * La cabecera de la variante «carta»: blanca, fija arriba, con el menú en
 * texto y una sola cosa pintada de marca, el botón de pedir.
 *
 * Bajo los 900 px el menú y el buscador se pliegan en un panel; el carrito y
 * el botón de pedir no, porque son lo que se vino a hacer.
 */
export function CabeceraCarta({ enlaces, mostrar_buscador, boton_texto, boton_href }: Props) {
  const { busqueda, buscar, abrirCarrito } = useEnvoltorio();
  const { config } = useSiteConfig();
  const unidades = useCart((s) => s.totalItems());
  const ruta = usePathname();
  const [panel, setPanel] = useState<"menu" | "buscar" | null>(null);
  const cabecera = useRef<HTMLElement>(null);
  const nombre = config.nombre_empresa || "Inicio";

  useEffect(() => setPanel(null), [ruta]);

  useEffect(() => {
    if (!panel) return;
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanel(null);
    };
    const fuera = (e: PointerEvent) => {
      if (!cabecera.current?.contains(e.target as Node)) setPanel(null);
    };
    document.addEventListener("keydown", alPulsar);
    document.addEventListener("pointerdown", fuera);
    return () => {
      document.removeEventListener("keydown", alPulsar);
      document.removeEventListener("pointerdown", fuera);
    };
  }, [panel]);

  const menu = enlaces.map((e) => (
    <Link
      key={`${e.href}-${e.texto}`}
      href={e.href}
      aria-current={enlaceActivo(ruta, e.href, e.exacto) ? "page" : undefined}
    >
      {e.texto}
    </Link>
  ));

  return (
    <header className="navbar--carta" ref={cabecera}>
      <a className="lz-saltar" href="#contenido">
        Saltar al contenido
      </a>
      <div className="lz-cab">
        <button
          type="button"
          className="lz-icono lz-cab-menu"
          onClick={() => setPanel(panel === "menu" ? null : "menu")}
          aria-expanded={panel === "menu"}
          aria-controls="lz-panel"
          aria-label={panel === "menu" ? "Cerrar el menú" : "Abrir el menú"}
        >
          {panel === "menu" ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>

        <Link href="/" className="lz-marca">
          {config.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={config.logo_url} srcSet={srcSetImagen(config.logo_url, [96, 128, 256])} sizes="120px" alt={nombre} />
          ) : (
            <span>{nombre}</span>
          )}
        </Link>

        <nav className="lz-nav" aria-label="Principal">
          {menu}
        </nav>

        {mostrar_buscador && (
          <>
            <div className="lz-cab-buscador">
              <BusquedaGlobal busqueda={busqueda} onBuscar={buscar} atajoTeclado placeholder={BUSCAR} />
            </div>
            <button
              type="button"
              className="lz-icono lz-cab-lupa"
              onClick={() => setPanel(panel === "buscar" ? null : "buscar")}
              aria-expanded={panel === "buscar"}
              aria-controls="lz-panel"
              aria-label={panel === "buscar" ? "Cerrar la búsqueda" : "Buscar"}
            >
              {panel === "buscar" ? <X size={21} aria-hidden="true" /> : <Search size={21} aria-hidden="true" />}
            </button>
          </>
        )}

        <button
          type="button"
          className="lz-icono lz-cab-carrito"
          onClick={abrirCarrito}
          aria-label={unidades > 0 ? `Ver el carrito: ${unidades} en total` : "Ver el carrito, está vacío"}
        >
          <ShoppingBag size={22} strokeWidth={1.9} aria-hidden="true" />
          {unidades > 0 && <span key={unidades}>{unidades}</span>}
        </button>

        {boton_texto && (
          <Link href={boton_href || "/tienda#catalogo"} className="lz-boton lz-boton--corto lz-cab-pedir">
            {boton_texto}
          </Link>
        )}
      </div>

      {panel && (
        <div className="lz-cab-panel" id="lz-panel">
          {panel === "menu" ? (
            <>
              {mostrar_buscador && (
                <div className="lz-cab-panel-buscar">
                  <BusquedaGlobal
                    busqueda={busqueda}
                    onBuscar={buscar}
                    onNavegar={() => setPanel(null)}
                    placeholder={BUSCAR}
                  />
                </div>
              )}
              <nav aria-label="Principal">{menu}</nav>
            </>
          ) : (
            <BusquedaGlobal
              busqueda={busqueda}
              onBuscar={buscar}
              onNavegar={() => setPanel(null)}
              autoFocus
              placeholder={BUSCAR}
            />
          )}
        </div>
      )}
    </header>
  );
}
