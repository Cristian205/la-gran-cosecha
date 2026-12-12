import Link from "next/link";
import { TarjetaPlato } from "@/componentes/carta/TarjetaPlato";
import { desempaquetar } from "@/lib/datos";
import type { Paginated, Producto } from "@/lib/tipos";
import { Encabezado } from "./comun";

interface Props {
  titulo?: string;
  texto?: string;
  /** Con qué título salir mientras no haya ventas que respalden «más pedidos». */
  titulo_sin_ventas?: string;
  limite?: number;
  datos?: Paginated<Producto> | Producto[] | null;
}

/**
 * Los más pedidos. Solo se llaman así cuando salen del ranking de ventas
 * (`por_ventas`); un restaurante que abre hoy muestra los mismos platos con
 * un título que no afirma nada que no haya pasado.
 */
export function CartaFavoritos({
  titulo = "Los más pedidos",
  titulo_sin_ventas = "Para empezar",
  texto,
  limite = 4,
  datos,
}: Props) {
  const platos = (datos ? desempaquetar(datos) : []).slice(0, limite);
  if (platos.length === 0) return null;
  return (
    <section className="lz-seccion" id="favoritos">
      <Encabezado
        titulo={platos.some((p) => p.por_ventas) ? titulo : titulo_sin_ventas}
        texto={texto}
        accion={
          <Link href="/tienda" className="lz-enlace">
            Ver todo el menú
          </Link>
        }
      />
      <div className="lz-rejilla">
        {platos.map((p) => (
          <TarjetaPlato key={p.id} producto={p} />
        ))}
      </div>
    </section>
  );
}
