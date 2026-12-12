import Link from "next/link";
import { FotoPlato } from "@/componentes/carta/FotoPlato";
import { parrafos } from "./comun";

interface Props {
  titulo?: string;
  texto?: string;
  puntos?: { titulo?: string; texto?: string }[];
  boton_texto?: string;
  boton_href?: string;
  imagen?: string;
  imagen_alt?: string;
  imagen2?: string;
  imagen2_alt?: string;
  invertida?: boolean;
  /** Abre la página: su título es el h1. */
  principal?: boolean;
}

/** De dónde viene la cocina: dos fotos, una historia corta y lo que la sostiene. */
export function CartaHistoria({
  titulo,
  texto,
  puntos = [],
  boton_texto,
  boton_href,
  imagen,
  imagen_alt,
  imagen2,
  imagen2_alt,
  invertida = false,
  principal = false,
}: Props) {
  const H = principal ? "h1" : "h2";
  const lista = puntos.filter((p) => p.titulo || p.texto);
  if (!titulo && !texto && lista.length === 0) return null;
  return (
    <section
      className={`lz-seccion lz-historia ${invertida ? "is-invertida" : ""}`}
      id={principal ? "contenido" : undefined}
    >
      <div className="lz-historia-fotos">
        <FotoPlato
          src={imagen}
          alt={imagen_alt || "La cocina del restaurante"}
          sizes="(max-width: 900px) 92vw, 560px"
          prioridad={principal}
        />
        {/* Vacía guarda el sitio de la segunda foto; sin la propiedad, no hay segunda. */}
        {imagen2 !== undefined && (
          <FotoPlato forma="plato" src={imagen2} alt={imagen2_alt || ""} sizes="(max-width: 900px) 40vw, 240px" />
        )}
      </div>
      <div className="lz-historia-texto">
        {titulo && <H>{titulo}</H>}
        {parrafos(texto).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {lista.length > 0 && (
          <dl>
            {lista.map((p, i) => (
              <div key={i}>
                <dt>{p.titulo}</dt>
                <dd>{p.texto}</dd>
              </div>
            ))}
          </dl>
        )}
        {boton_texto && (
          <Link href={boton_href || "/nosotros"} className="lz-boton lz-boton--linea">
            {boton_texto}
          </Link>
        )}
      </div>
    </section>
  );
}
