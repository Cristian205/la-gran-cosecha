import { franja, textoDeEstado } from "@/lib/menus";
import type { MenuPublico } from "@/lib/tipos";
import { TarjetaPlato } from "./TarjetaPlato";

interface Props {
  menus: MenuPublico[];
  /** Cuántos platos por menú. Sin límite en la página propia del menú. */
  limite?: number;
  /** Los menús de hoy que ya cerraron. Apagado, a las 4 p. m. el almuerzo deja de verse. */
  mostrarCerrados?: boolean;
  /** Si los platos de la primera fila se piden sin esperar al scroll. */
  primeraFilaPrioritaria?: boolean;
}

/**
 * Los menús de hoy, uno debajo de otro, cada uno con su franja y su estado.
 *
 * Lo comparten el bloque `menu-del-dia` y la página `/menu-del-dia`: el mismo
 * menú tiene que verse igual en el inicio y en su página, o el cliente duda
 * cuál de los dos es el de verdad.
 */
export function MenusDeHoy({ menus, limite, mostrarCerrados = false, primeraFilaPrioritaria = false }: Props) {
  const visibles = menus.filter((m) => m.items.length > 0 && (mostrarCerrados || m.estado_publico !== "CERRADO"));

  return (
    <div className="menus-de-hoy">
      {visibles.map((menu, i) => (
        <section key={menu.id} className={`menu-hoy menu-hoy--${menu.estado_publico.toLowerCase()}`} aria-labelledby={`menu-${menu.id}`}>
          <header className="menu-hoy-cabecera">
            <div>
              <h3 id={`menu-${menu.id}`} className="menu-hoy-nombre">
                {menu.nombre}
              </h3>
              <p className="menu-hoy-franja">{franja(menu)}</p>
            </div>
            <span className={`menu-hoy-estado menu-hoy-estado--${menu.estado_publico.toLowerCase()}`}>
              <span aria-hidden className="menu-hoy-punto" />
              {textoDeEstado(menu)}
            </span>
          </header>
          {menu.descripcion && <p className="menu-hoy-descripcion">{menu.descripcion}</p>}
          <div className="menu-hoy-platos">
            {(limite ? menu.items.slice(0, limite) : menu.items).map((item, j) => (
              <TarjetaPlato key={item.id} item={item} prioritaria={primeraFilaPrioritaria && i === 0 && j < 3} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** ¿Hay algo que enseñar? Lo usan el bloque y la página para decidir el texto vacío. */
export function hayMenusVisibles(menus: MenuPublico[], mostrarCerrados = false): boolean {
  return menus.some((m) => m.items.length > 0 && (mostrarCerrados || m.estado_publico !== "CERRADO"));
}
