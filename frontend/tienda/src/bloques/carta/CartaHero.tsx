import Link from "next/link";
import { FotoPlato } from "@/componentes/carta/FotoPlato";

interface Props {
  titulo?: string;
  texto?: string;
  boton_texto?: string;
  boton_href?: string;
  boton2_texto?: string;
  boton2_href?: string;
  imagen?: string;
  imagen_alt?: string;
  plato_nombre?: string;
  plato_detalle?: string;
  plato_href?: string;
}

/**
 * La portada: el plato servido sobre la línea donde se juntan el mantel
 * blanco y el de la marca. La etiqueta del plato lleva a pedirlo: lo que se ve
 * en la foto se puede comprar.
 */
export function CartaHero({
  titulo = "Comida típica, servida como en casa",
  texto,
  boton_texto = "Explorar nuestro menú",
  boton_href = "/tienda#catalogo",
  boton2_texto = "Conocer el restaurante",
  boton2_href = "/nosotros",
  imagen,
  imagen_alt,
  plato_nombre,
  plato_detalle,
  plato_href,
}: Props) {
  const etiqueta = (
    <>
      <strong>{plato_nombre}</strong>
      {plato_detalle && <span>{plato_detalle}</span>}
    </>
  );
  return (
    <section className="lz-hero" id="contenido">
      <div className="lz-hero-cuerpo">
        <div className="lz-hero-texto">
          <h1>{titulo}</h1>
          {texto && <p>{texto}</p>}
          <div className="lz-acciones">
            {boton_texto && (
              <Link href={boton_href || "/tienda"} className="lz-boton">
                {boton_texto}
              </Link>
            )}
            {boton2_texto && (
              <Link href={boton2_href || "/nosotros"} className="lz-boton lz-boton--linea">
                {boton2_texto}
              </Link>
            )}
          </div>
        </div>
        <div className="lz-hero-mesa">
          <FotoPlato
            forma="plato"
            src={imagen}
            alt={imagen_alt || plato_nombre || "Plato típico colombiano"}
            sizes="(max-width: 900px) 84vw, 600px"
            prioridad
          />
          {plato_nombre &&
            (plato_href ? (
              <Link href={plato_href} className="lz-hero-etiqueta">
                {etiqueta}
              </Link>
            ) : (
              <p className="lz-hero-etiqueta">{etiqueta}</p>
            ))}
        </div>
      </div>
    </section>
  );
}
