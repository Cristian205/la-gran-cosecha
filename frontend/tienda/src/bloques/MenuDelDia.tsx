import Link from "next/link";
import { MenusDeHoy, hayMenusVisibles } from "@/componentes/menus/MenusDeHoy";
import type { MenuPublico } from "@/lib/tipos";
import { Seccion } from "./Seccion";

interface Props {
  kicker?: string;
  titulo?: string;
  subtitulo?: string;
  centrado?: boolean;
  mostrar_cerrados?: boolean;
  limite?: number;
  texto_sin_menu?: string;
  /** Lo que resolvió el servidor: `/menus/publico/hoy/`. Nulo si el negocio
   *  no tiene el módulo de menús (el backend responde 404). */
  datos?: { menus?: MenuPublico[] } | null;
}

/**
 * El menú de hoy en el inicio de la tienda.
 *
 * Llega resuelto desde el servidor (`requiere_datos`): un rastreador ve los
 * platos con su precio dentro del HTML, que es lo que posiciona «almuerzo
 * ejecutivo cerca de mí».
 *
 * Sin menú hoy se muestra el texto del negocio y no un hueco: un restaurante
 * que a las 10 de la mañana enseña una sección vacía parece cerrado. Pero si
 * el negocio no tiene el módulo, no se pinta nada: no hay nada que prometer.
 */
export function MenuDelDia({
  kicker = "Hoy",
  titulo = "Menú del día",
  subtitulo,
  centrado = false,
  mostrar_cerrados = false,
  limite = 12,
  texto_sin_menu = "Hoy no publicamos menú. Escríbenos y te contamos qué hay.",
  datos,
}: Props) {
  if (!datos || !Array.isArray(datos.menus)) return null;
  const menus = datos.menus;

  return (
    <Seccion kicker={kicker} titulo={titulo} subtitulo={subtitulo} centrado={centrado} className="bloque-menu-dia" id="menu-del-dia">
      {hayMenusVisibles(menus, mostrar_cerrados) ? (
        <>
          <MenusDeHoy menus={menus} limite={limite} mostrarCerrados={mostrar_cerrados} />
          <p className="bloque-menu-dia-pie">
            <Link href="/menu-del-dia" className="btn secundario">
              Ver el menú completo
            </Link>
          </p>
        </>
      ) : (
        <p className="menu-vacio">{texto_sin_menu}</p>
      )}
    </Seccion>
  );
}
