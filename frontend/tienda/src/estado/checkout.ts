import { create } from "zustand";
import type { ClienteConsultado } from "@/lib/tipos";

export interface DatosNuevos {
  nombre: string;
  /** Nombre del negocio por el que pide. */
  negocio: string;
  codigoPais: string;
  telefono: string;
  direccion: string;
}

/** Lo que un cliente conocido pide cambiar (ver `PasoDatos` y `PasoEntrega`). */
export interface Actualizacion {
  /** Otra dirección, solo para este pedido. */
  direccionEntrega: string;
  /** Qué dato suyo cambió: lo verifica el negocio. */
  solicitud: string;
}

export interface BorradorCheckout {
  cedula: string;
  consulta: ClienteConsultado | null;
  datos: DatosNuevos;
  actualizacion: Actualizacion;
  observaciones: string;
}

const VACIO: BorradorCheckout = {
  cedula: "",
  consulta: null,
  datos: { nombre: "", negocio: "", codigoPais: "+57", telefono: "", direccion: "" },
  actualizacion: { direccionEntrega: "", solicitud: "" },
  observaciones: "",
};

interface EstadoCheckout extends BorradorCheckout {
  cambiar: (cambios: Partial<BorradorCheckout>) => void;
  limpiar: () => void;
}

/**
 * Lo que se lleva escrito en el checkout.
 *
 * Vive fuera de la página para que salir a agregar un producto que faltaba y
 * volver no obligue a escribirlo todo otra vez. Solo en memoria, a propósito:
 * son datos personales y no se guardan en el navegador sin permiso; al cerrar o
 * recargar la página desaparecen. Se borra al enviar el pedido.
 */
export const useCheckout = create<EstadoCheckout>()((set) => ({
  ...VACIO,
  cambiar: (cambios) => set(cambios),
  limpiar: () => set(VACIO),
}));
