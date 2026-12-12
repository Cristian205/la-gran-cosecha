"use client";

import { Loader2, RotateCcw, Search, SearchX, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { TarjetaPlato, TarjetaPlatoEspera } from "@/componentes/carta/TarjetaPlato";
import { useCatalogoContexto, volverAlInicioDelCatalogo } from "@/contextos/CatalogoContexto";
import { OPCIONES_ORDEN, type OrdenCatalogo } from "@/lib/datos";
import { Encabezado } from "./comun";

interface Props {
  titulo?: string;
  texto?: string;
}

/**
 * La carta completa: categorías, búsqueda y orden sobre la misma lista.
 *
 * El estado lo lleva `CatalogoProvider`, el mismo de las demás tiendas: los
 * filtros viven en la URL y la primera tanda llega pintada del servidor.
 */
export function CartaCatalogo({ titulo = "Nuestro menú", texto }: Props) {
  const c = useCatalogoContexto();
  const pestanas = useRef<HTMLDivElement>(null);
  const activa = c?.categoriaActiva ?? null;
  const primera = useRef(true);

  // La pestaña elegida queda a la vista aunque la fila se desplace de lado, y
  // la lista nueva se empieza a leer por arriba.
  useEffect(() => {
    const fila = pestanas.current;
    const boton = fila?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (fila && boton) {
      fila.scrollTo({ left: boton.offsetLeft - (fila.clientWidth - boton.clientWidth) / 2, behavior: "smooth" });
    }
    if (primera.current) primera.current = false;
    else volverAlInicioDelCatalogo();
  }, [activa]);

  if (!c) return null;
  const buscando = c.cargando || c.esperandoBusqueda;
  const total = c.total ?? 0;

  const herramientas = (
    <div className="lz-herramientas">
      <div className="lz-buscar">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          value={c.busqueda}
          onChange={(e) => c.buscar(e.target.value)}
          placeholder="Buscar en el menú"
          aria-label="Buscar en el menú"
        />
        {c.busqueda && (
          <button type="button" onClick={() => c.buscar("")} aria-label="Borrar la búsqueda">
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <label className="lz-orden">
        <span>Ordenar por</span>
        <select value={c.orden} onChange={(e) => c.cambiarOrden(e.target.value as OrdenCatalogo)}>
          {OPCIONES_ORDEN.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.etiqueta}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <section className="lz-seccion lz-catalogo catalogo" id="catalogo">
      <Encabezado titulo={titulo || "Nuestro menú"} texto={texto} accion={herramientas} principal />

      <div className="lz-filtros">
        <div className="lz-pestanas" ref={pestanas} role="group" aria-label="Categorías">
          <button type="button" aria-pressed={activa === null} onClick={() => c.cambiarCategoria(null)}>
            Todo
          </button>
          {c.categorias
            .filter((x) => (x.num_productos ?? 1) > 0)
            .map((x) => (
              <button key={x.id} type="button" aria-pressed={activa === x.id} onClick={() => c.cambiarCategoria(x.id)}>
                {x.nombre_categoria}
              </button>
            ))}
        </div>
      </div>

      <p className="lz-cuenta" role="status">
        {buscando ? "Buscando…" : c.error ? "" : `${total} ${total === 1 ? "plato" : "platos"}`}
      </p>

      {c.error && c.productos.length === 0 ? (
        <div className="lz-vacio">
          <RotateCcw size={30} strokeWidth={1.5} aria-hidden="true" />
          <h3>No pudimos cargar el menú</h3>
          <p>Revisa tu conexión e inténtalo otra vez.</p>
          <button type="button" className="lz-boton" onClick={c.reintentar}>
            Intentar de nuevo
          </button>
        </div>
      ) : c.cargando ? (
        <div className="lz-rejilla" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => (
            <TarjetaPlatoEspera key={i} />
          ))}
        </div>
      ) : c.productos.length === 0 ? (
        <div className="lz-vacio">
          <SearchX size={30} strokeWidth={1.5} aria-hidden="true" />
          <h3>{c.busqueda.trim() ? `Nada coincide con “${c.busqueda.trim()}”` : "No hay platos en esta categoría"}</h3>
          <p>Prueba con otra palabra o mira el menú completo.</p>
          <button type="button" className="lz-boton" onClick={c.limpiarFiltros}>
            Ver todo el menú
          </button>
        </div>
      ) : (
        <>
          <div className={`lz-rejilla ${c.esperandoBusqueda ? "is-espera" : ""}`}>
            {c.productos.map((p, i) => (
              <TarjetaPlato key={p.id} producto={p} prioridad={i < 4} />
            ))}
          </div>
          {c.hayMas && (
            <button
              type="button"
              className="lz-boton lz-boton--linea lz-mas"
              onClick={c.error ? c.reintentar : c.cargarMas}
              disabled={c.cargandoMas}
            >
              {c.cargandoMas && <Loader2 size={18} className="lz-gira" aria-hidden="true" />}
              {c.error ? "No cargó. Intentar de nuevo" : c.cargandoMas ? "Cargando…" : "Ver más platos"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
