"use client";

import Link from "next/link";
import { useCategoriasDeLaTienda } from "@/componentes/CapaCliente";
import { FotoPlato } from "@/componentes/carta/FotoPlato";
import { desempaquetar } from "@/lib/datos";
import type { Categoria, Paginated } from "@/lib/tipos";
import { Encabezado } from "./comun";

interface Props {
  titulo?: string;
  texto?: string;
  datos?: Paginated<Categoria> | Categoria[] | null;
}

/** Las categorías, cada una en su plato. En el teléfono se deslizan de lado. */
export function CartaCategorias({ titulo = "¿Qué se te antoja?", texto, datos }: Props) {
  const delArmazon = useCategoriasDeLaTienda();
  const lista = (datos ? desempaquetar(datos) : delArmazon).filter((c) => (c.num_productos ?? 1) > 0);
  if (lista.length === 0) return null;

  return (
    <section className="lz-seccion lz-categorias" id="categorias">
      <Encabezado titulo={titulo} texto={texto} />
      <ul>
        {lista.map((c) => (
          <li key={c.id}>
            <Link href={`/tienda?categoria=${c.id}#catalogo`}>
              <FotoPlato forma="plato" src={c.imagen_url} alt="" sizes="(max-width: 640px) 30vw, 170px" />
              <span>{c.nombre_categoria}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
