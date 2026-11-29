import { Check } from "lucide-react";
import { PASOS_PEDIDO, TEXTO_ESTADO, type PedidoMesa } from "@/lib/mesa";
import { formatoPrecio } from "@/lib/utiles";

/**
 * Las rondas que este móvil ya envió, con su progreso. Se actualiza sola
 * (ver `ExperienciaMesa`): el comensal no tiene que recargar para saber si su
 * plato ya está listo.
 */
export function TusPedidos({ pedidos }: { pedidos: PedidoMesa[] }) {
  if (pedidos.length === 0) return null;
  return (
    <section className="tus-pedidos" aria-labelledby="tus-pedidos-titulo">
      <h2 id="tus-pedidos-titulo">Tus pedidos</h2>
      <ol>
        {[...pedidos].reverse().map((p) => {
          const paso = p.estado === "RECIBIDO" ? 0 : PASOS_PEDIDO.indexOf(p.estado);
          return (
            <li key={p.numero} className={`tu-pedido tu-pedido--${p.estado.toLowerCase()}`}>
              <header>
                <strong>Pedido #{p.numero}</strong>
                <span className="tu-pedido-estado" aria-live="polite">
                  {TEXTO_ESTADO[p.estado]}
                </span>
              </header>
              {p.estado !== "CANCELADA" && (
                <ol className="tu-pedido-pasos" aria-hidden>
                  {PASOS_PEDIDO.map((e, i) => (
                    <li key={e} className={i <= paso ? "hecho" : ""}>
                      {i < paso ? <Check size={12} /> : null}
                    </li>
                  ))}
                </ol>
              )}
              <ul className="tu-pedido-lineas">
                {p.lineas.map((l, i) => (
                  <li key={i}>
                    {l.cantidad} × {l.nombre}
                    {l.opciones.length > 0 && <small> · {l.opciones.join(", ")}</small>}
                  </li>
                ))}
              </ul>
              <footer>{formatoPrecio(p.total)}</footer>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
