"use client";

import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { obtenerCategorias } from "@/lib/datos";
import type { Categoria } from "@/lib/tipos";
import { colorCategoriaTematicoTinte, iconoCategoria } from "@/lib/utiles";
import { claseDeVariante } from "./Seccion";
import { useCatalogoContexto } from "@/contextos/CatalogoContexto";
import { esClicNormal, hrefDeCategoria } from "@/lib/rutas";

/**
 * La navegación de categorías DENTRO del catálogo (CategoryNav) — distinta de
 * otras dos piezas que se le parecen y no hay que confundir:
 *
 *   `categorias-destacadas`  es un DESTINO: tarjetas grandes que llevan a
 *                            "/tienda?categoria=X". Vive en el Inicio.
 *   `barra-categorias`       son atajos EDITORIALES fijos a mano, del
 *                            armazón. No lee el catálogo real.
 *   `categorias-navegacion`  (este) es un FILTRO en vivo: lee las categorías
 *                            reales y, si hay un `CatalogoProvider` alrededor,
 *                            elegir una no navega a ningún sitio — cambia qué
 *                            pinta `grid-productos` en la misma pantalla.
 *
 * Cada categoría es una ficha visual —su render 3D sobre su propio color,
 * el nombre y cuántos productos tiene— en vez de un botón de texto: se
 * reconoce antes de leerla. En móvil es una fila con desplazamiento lateral;
 * la elegida se distingue por color, borde y `aria-pressed`, no solo por tono.
 *
 * En el teléfono la fila se queda fija bajo la cabecera mientras se recorre el
 * catálogo: con 190 productos, cambiar de categoría (o volver a «Todos») no
 * puede costar subir hasta arriba. La elegida se desplaza sola a la vista.
 *
 * Elegir una lleva la vista al COMIENZO del catálogo: si la rejilla está más
 * abajo, porque filtrar algo que no se ve parece no haber hecho nada; y si ya
 * se bajó por la lista, porque quedarse al fondo de una categoría nueva hace
 * creer que se acabaron los productos.
 *
 * Cada ficha es SIEMPRE un enlace HTML real a la página de su categoría
 * (`/tienda/<slug>`), también dentro del catálogo: es lo que Google sigue para
 * llegar a cada categoría y, desde ahí, a todos sus productos. Dentro de un
 * `CatalogoProvider`, el clic normal se intercepta y filtra en el sitio, como
 * siempre; abrir en otra pestaña (Ctrl/⌘, botón central) lleva a la página.
 */
const VARIANTES = ["pills"] as const;

interface Props {
  todos_texto?: string;
  /** Un título visible sobre la fila. Vacío = sin título (solo `aria-label`). */
  titulo?: string;
  variante?: string;
}

export function CategoryNavigation({ todos_texto = "Todos", titulo = "", variante }: Props) {
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const catalogo = useCatalogoContexto();

  useEffect(() => {
    if (catalogo) return; // el contexto ya las trae
    obtenerCategorias().then(setCategorias).catch(() => undefined);
  }, [catalogo]);

  const activa = catalogo?.categoriaActiva ?? null;
  const nav = useRef<HTMLElement>(null);
  const fila = useRef<HTMLUListElement>(null);

  // Su alto real, para que los saltos del catálogo paren debajo de ella. Cero
  // donde no va fija (tablet, escritorio): allí no tapa nada.
  const hayFila = (catalogo?.categorias.length ?? 0) > 0 || categorias.length > 0;
  useEffect(() => {
    const el = nav.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const raiz = document.documentElement;
    const obs = new ResizeObserver(() =>
      raiz.style.setProperty("--catnav-alto", `${getComputedStyle(el).position === "sticky" ? el.offsetHeight : 0}px`)
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      raiz.style.removeProperty("--catnav-alto");
    };
  }, [hayFila]);

  // La elegida, centrada en la fila. Se mueve solo la fila (`scrollTo`):
  // `scrollIntoView` movería también la página.
  useEffect(() => {
    const ul = fila.current;
    const ficha = ul?.querySelector<HTMLElement>(".is-activa");
    if (!ul || !ficha || ul.scrollWidth <= ul.clientWidth) return;
    const centro = ficha.getBoundingClientRect().left - ul.getBoundingClientRect().left + ficha.offsetWidth / 2;
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ul.scrollTo({ left: ul.scrollLeft + centro - ul.clientWidth / 2, behavior: quieto ? "auto" : "smooth" });
  }, [activa, hayFila]);

  const lista = catalogo?.categorias.length ? catalogo.categorias : categorias;
  if (lista.length === 0) return null;

  const clase = claseDeVariante(variante, VARIANTES, "categorias-nav", "pills");
  const total = catalogo?.totalCatalogo ?? null;

  // Llevar la vista al comienzo de la lista lo hace `cambiarCategoria`, para
  // todos los sitios desde donde se filtra (estas fichas, el panel de filtros
  // del móvil, los chips de filtros activos, el buscador).
  function elegir(id: number | null) {
    catalogo?.cambiarCategoria(id);
  }

  return (
    <nav ref={nav} className={`catnav ${clase}`} aria-label="Categorías del catálogo">
      {titulo && <h2 className="catnav-titulo">{titulo}</h2>}
      <ul ref={fila} className="catnav-lista">
        <li>
          <Ficha
            activa={activa === null}
            onClick={() => elegir(null)}
            href="/tienda"
            enContexto={Boolean(catalogo)}
            icono={<LayoutGrid size={26} aria-hidden="true" className="catnav-icono-todos" />}
            nombre={todos_texto}
            cuenta={total}
          />
        </li>
        {lista.map((c) => {
          const Icono = iconoCategoria(c.nombre_categoria);
          return (
            <li key={c.id}>
              <Ficha
                activa={activa === c.id}
                onClick={() => elegir(c.id)}
                href={hrefDeCategoria(c)}
                enContexto={Boolean(catalogo)}
                tinte={colorCategoriaTematicoTinte(c.nombre_categoria, c.id)}
                icono={<Icono size={40} aria-hidden="true" />}
                nombre={c.nombre_categoria}
                cuenta={c.num_productos ?? null}
              />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Ficha({
  activa,
  onClick,
  href,
  enContexto,
  tinte,
  icono,
  nombre,
  cuenta,
}: {
  activa: boolean;
  onClick: () => void;
  href: string;
  enContexto: boolean;
  tinte?: string;
  icono: ReactNode;
  nombre: string;
  cuenta: number | null;
}) {
  const clase = `catnav-ficha ${activa ? "is-activa" : ""}`;
  const estilo = tinte ? ({ "--cat-tinte": tinte } as CSSProperties) : undefined;
  const contenido = (
    <>
      <span className="catnav-media">{icono}</span>
      <span className="catnav-nombre">{nombre}</span>
      {cuenta !== null && cuenta > 0 && (
        <span className="catnav-cuenta">
          {cuenta} <span className="sr-only">productos</span>
        </span>
      )}
    </>
  );

  // Con contexto, el clic normal filtra en el sitio (sin navegar); el enlace
  // sigue ahí para el rastreador y para abrir la categoría en otra pestaña.
  function alPulsar(e: MouseEvent<HTMLAnchorElement>) {
    if (!enContexto || !esClicNormal(e)) return;
    e.preventDefault();
    onClick();
  }
  return (
    <Link
      href={href}
      className={clase}
      style={estilo}
      onClick={alPulsar}
      aria-current={activa ? (enContexto ? "true" : "page") : undefined}
    >
      {contenido}
    </Link>
  );
}
