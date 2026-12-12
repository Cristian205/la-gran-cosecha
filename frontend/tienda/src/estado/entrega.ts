import { create } from "zustand";
import { compraApi, type ModoEntrega, type OpcionesCompra } from "@/lib/compra";

/**
 * Cómo se entrega este pedido, compartido entre el carrito y el checkout: el
 * domicilio que se vio en el carrito es el mismo que se cobra después.
 *
 * Vive en memoria y no en `localStorage`: las tarifas cambian, y una zona
 * guardada hace un mes puede no existir.
 */
interface EstadoEntrega {
  opciones: OpcionesCompra | null;
  fallo: boolean;
  modo: ModoEntrega;
  zona: string;
  cargar: () => Promise<void>;
  elegirModo: (modo: ModoEntrega) => void;
  elegirZona: (zona: string) => void;
}

let enCurso: Promise<void> | null = null;

export const useEntrega = create<EstadoEntrega>()((set, get) => ({
  opciones: null,
  fallo: false,
  modo: "domicilio",
  zona: "",
  cargar: () => {
    if (get().opciones) return Promise.resolve();
    enCurso ??= compraApi
      .opciones()
      .then((opciones) =>
        set((s) => ({
          opciones,
          fallo: false,
          modo: opciones.domicilio.disponible ? s.modo : "recoger",
        }))
      )
      .catch(() => set({ fallo: true }))
      .finally(() => {
        enCurso = null;
      });
    return enCurso;
  },
  elegirModo: (modo) => set({ modo }),
  elegirZona: (zona) => set({ zona }),
}));
