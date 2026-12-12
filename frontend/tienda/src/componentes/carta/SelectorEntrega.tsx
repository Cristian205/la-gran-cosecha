"use client";

import { Bike, Store } from "lucide-react";
import { useEffect } from "react";
import { useEntrega } from "@/estado/entrega";
import { formatoPrecio } from "@/lib/utiles";

/**
 * Domicilio o recoger, y a qué barrio. Es el mismo control en el carrito y en
 * el checkout: se responde una vez.
 */
export function SelectorEntrega({ errorZona }: { errorZona?: string }) {
  const { opciones, modo, zona, cargar, elegirModo, elegirZona } = useEntrega();

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const zonas = opciones?.domicilio.zonas ?? [];
  const conDomicilio = opciones?.domicilio.disponible ?? true;
  const conRecoger = opciones?.recoger.disponible ?? true;

  return (
    <div className="lz-entrega">
      <div className="lz-segmentos" role="radiogroup" aria-label="Cómo lo quieres recibir">
        {conDomicilio && (
          <label className={modo === "domicilio" ? "is-activo" : ""}>
            <input type="radio" name="lz-modo" checked={modo === "domicilio"} onChange={() => elegirModo("domicilio")} />
            <Bike size={18} aria-hidden="true" /> Domicilio
          </label>
        )}
        {conRecoger && (
          <label className={modo === "recoger" ? "is-activo" : ""}>
            <input type="radio" name="lz-modo" checked={modo === "recoger"} onChange={() => elegirModo("recoger")} />
            <Store size={18} aria-hidden="true" /> Recoger
          </label>
        )}
      </div>
      {modo === "domicilio" && zonas.length > 0 && (
        <label className={`lz-campo ${errorZona ? "is-error" : ""}`}>
          <span>Zona de entrega</span>
          <select value={zona} onChange={(e) => elegirZona(e.target.value)} aria-invalid={Boolean(errorZona)}>
            <option value="">Elige tu zona</option>
            {zonas.map((z) => (
              <option key={z.codigo} value={z.codigo}>
                {z.nombre} · {z.tarifa > 0 ? formatoPrecio(z.tarifa) : "Gratis"}
              </option>
            ))}
          </select>
          {errorZona && <em role="alert">{errorZona}</em>}
        </label>
      )}
    </div>
  );
}
