import { Star } from "lucide-react";
import { desempaquetar } from "@/lib/datos";
import type { Paginated, Testimonio } from "@/lib/tipos";
import { Encabezado } from "./comun";

interface Props {
  titulo?: string;
  limite?: number;
  datos?: Paginated<Testimonio> | Testimonio[] | null;
}

/** Lo que dicen quienes ya comieron. Sin testimonios, no hay sección. */
export function CartaTestimonios({ titulo = "Lo que dicen en la mesa", limite = 3, datos }: Props) {
  const lista = (datos ? desempaquetar(datos) : []).slice(0, limite);
  if (lista.length === 0) return null;
  return (
    <section className="lz-seccion">
      <Encabezado titulo={titulo} />
      <ul className="lz-testimonios">
        {lista.map((t) => (
          <li key={t.id}>
            <figure>
              <p className="lz-estrellas" role="img" aria-label={`${t.estrellas} de 5 estrellas`}>
                {Array.from({ length: 5 }, (_, i) => (
                  <Star key={i} size={16} aria-hidden="true" className={i < t.estrellas ? "is-llena" : ""} />
                ))}
              </p>
              <blockquote>{t.texto}</blockquote>
              <figcaption>
                <strong>{t.nombre}</strong>
                {t.rol && <span>{t.rol}</span>}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}
