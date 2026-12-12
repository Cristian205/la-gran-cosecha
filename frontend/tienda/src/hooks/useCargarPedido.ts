"use client";

import { useCallback, useState } from "react";
import { useEnvoltorio } from "@/componentes/CapaCliente";
import { useCart } from "@/estado/carrito";
import { useTienda } from "@/estado/tienda";
import { consultarCatalogo, cotejar, listarNombres } from "@/lib/verificarPedido";
import type { ItemCarrito } from "@/lib/tipos";

interface Opciones {
  /** `sumar` a lo que ya hay en el carrito o dejar solo este pedido. */
  modo?: "sumar" | "reemplazar";
  /** Lo que ya se sabe que no se puede repetir, para decirlo junto con el resto. */
  noDisponibles?: string[];
  /** Productos fuera de catálogo del pedido anterior: no se repiten solos. */
  especiales?: string[];
}

/**
 * Repetir un pedido: sus productos al carrito con los precios y la
 * disponibilidad de HOY, y el carrito abierto para quitar, cambiar o seguir
 * comprando antes de enviarlo.
 *
 * Lo comparten «Mis pedidos» (por cédula) y «Repetir pedido» (el último de este
 * navegador). Lo que no se pudo traer se dice dentro del carrito, que es lo que
 * el cliente va a estar mirando.
 */
export function useCargarPedido() {
  const { abrirCarrito } = useEnvoltorio();
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(
    async (lineas: ItemCarrito[], { modo = "sumar", noDisponibles = [], especiales = [] }: Opciones = {}) => {
      setCargando(true);
      let items = lineas;
      const fuera = [...noDisponibles];
      try {
        const cotejo = cotejar(lineas, await consultarCatalogo(lineas.map((i) => i.productoId)));
        const agotados = new Set(cotejo.noDisponibles);
        fuera.push(...cotejo.items.filter((i) => agotados.has(i.presentacionId)).map((i) => i.productoNombre));
        items = cotejo.items.filter((i) => !agotados.has(i.presentacionId));
      } catch {
        // Sin catálogo a mano se cargan como estaban: el checkout los vuelve a
        // cotejar y el servidor tiene la última palabra.
      }
      const { reemplazar, agregar } = useCart.getState();
      if (modo === "reemplazar") reemplazar(items);
      else items.forEach((i) => agregar(i));

      const notas = [];
      if (fuera.length > 0) {
        notas.push(
          fuera.length === 1
            ? `${fuera[0]} ya no está disponible y no se agregó.`
            : `${fuera.length} productos ya no están disponibles y no se agregaron: ${listarNombres(fuera)}.`
        );
      }
      if (especiales.length > 0) {
        notas.push(
          `${listarNombres(especiales)}: ${
            especiales.length === 1 ? "era un producto especial" : "eran productos especiales"
          }. Pídelo de nuevo desde la tienda si lo necesitas.`
        );
      }
      notas.push("Los precios son los de hoy. Revisa las cantidades antes de continuar.");
      useTienda.getState().anotarPedido(notas);
      setCargando(false);
      abrirCarrito();
    },
    [abrirCarrito]
  );

  return { cargar, cargando };
}
