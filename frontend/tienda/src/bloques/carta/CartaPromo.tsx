import Link from "next/link";
import { FotoPlato } from "@/componentes/carta/FotoPlato";

interface Props {
  titulo?: string;
  texto?: string;
  condiciones?: string;
  boton_texto?: string;
  boton_href?: string;
  imagen?: string;
  imagen_alt?: string;
}

/** Una promoción a la vez, en el color de la marca. Sin título no se dibuja. */
export function CartaPromo({ titulo, texto, condiciones, boton_texto, boton_href, imagen, imagen_alt }: Props) {
  if (!titulo) return null;
  return (
    <section className="lz-seccion">
      <div className="lz-promo">
        <div>
          <h2>{titulo}</h2>
          {texto && <p>{texto}</p>}
          {boton_texto && (
            <Link href={boton_href || "/tienda"} className="lz-boton lz-boton--claro">
              {boton_texto}
            </Link>
          )}
          {condiciones && <small>{condiciones}</small>}
        </div>
        <FotoPlato src={imagen} alt={imagen_alt || titulo} sizes="(max-width: 820px) 100vw, 640px" />
      </div>
    </section>
  );
}
