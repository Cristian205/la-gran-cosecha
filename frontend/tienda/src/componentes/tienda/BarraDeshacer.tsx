import { Undo2 } from "lucide-react";

/** Cuánto dura el "Deshacer" de una línea quitada. */
export const DESHACER_MS = 6000;

/** «Quitaste Tomate. Deshacer»: la usan el carrito y la revisión del pedido. */
export function BarraDeshacer({ nombre, onDeshacer }: { nombre: string; onDeshacer: () => void }) {
  return (
    <div className="chk-deshacer" role="status">
      <span>
        Quitaste <b>{nombre}</b>.
      </span>
      <button type="button" onClick={onDeshacer}>
        <Undo2 size={15} aria-hidden="true" /> Deshacer
      </button>
    </div>
  );
}
