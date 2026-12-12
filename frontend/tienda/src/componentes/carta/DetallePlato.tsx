"use client";

import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useTienda } from "@/estado/tienda";
import type { Producto } from "@/lib/tipos";
import { altDeProducto } from "@/lib/utiles";
import { FormularioPlato } from "./FormularioPlato";
import { FotoPlato } from "./FotoPlato";
import { usePlato } from "./usePlato";
import { detenerPagina } from "./sinScroll";

/**
 * El detalle de un plato sin salir de la carta. Es un `<dialog>` nativo: el
 * foco queda dentro, Escape lo cierra y el fondo no se puede tocar, sin
 * reimplementar nada de eso.
 */
export function DetallePlato() {
  const producto = useTienda((s) => s.vistaRapida);
  const cerrar = useTienda((s) => s.cerrarVistaRapida);
  const ref = useRef<HTMLDialogElement>(null);
  const ruta = usePathname();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (producto && !d.open) d.showModal();
    if (!producto && d.open) d.close();
    return producto ? detenerPagina() : undefined;
  }, [producto]);

  // Cambiar de página con la ventana abierta la dejaría encima de otra cosa.
  useEffect(() => cerrar(), [ruta, cerrar]);

  return (
    <dialog
      ref={ref}
      className="lz-detalle"
      aria-labelledby="lz-detalle-titulo"
      onClose={cerrar}
      onClick={(e) => {
        if (e.target === ref.current) cerrar();
      }}
    >
      {producto && <Contenido key={producto.id} producto={producto} cerrar={cerrar} />}
    </dialog>
  );
}

function Contenido({ producto, cerrar }: { producto: Producto; cerrar: () => void }) {
  const plato = usePlato(producto);
  return (
    <div className="lz-detalle-panel">
      <button type="button" className="lz-icono lz-detalle-cerrar" onClick={cerrar} aria-label="Cerrar">
        <X size={20} aria-hidden="true" />
      </button>
      <FotoPlato
        className="lz-detalle-foto"
        src={plato.tamano?.imagen_url || producto.imagen_url}
        alt={altDeProducto(producto)}
        sizes="(max-width: 820px) 100vw, 480px"
        prioridad
      />
      <FormularioPlato producto={producto} plato={plato} onAgregado={cerrar} idTitulo="lz-detalle-titulo" />
    </div>
  );
}

/** La ficha con URL propia: el mismo formulario, en la página. */
export function FichaPlato({ producto }: { producto: Producto }) {
  const plato = usePlato(producto);
  return (
    <div className="lz-ficha">
      <FotoPlato
        className="lz-ficha-foto"
        src={plato.tamano?.imagen_url || producto.imagen_url}
        alt={altDeProducto(producto)}
        sizes="(max-width: 900px) 100vw, 620px"
        prioridad
      />
      <FormularioPlato producto={producto} plato={plato} principal />
    </div>
  );
}
