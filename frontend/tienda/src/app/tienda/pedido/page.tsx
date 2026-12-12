import type { Metadata } from "next";
import { CheckoutCarta } from "@/componentes/carta/CheckoutCarta";
import { configuracionDeLaTienda } from "@/lib/negocio";
import { CheckoutPage } from "@/paginas/CheckoutPage";

export const metadata: Metadata = {
  title: "Tu pedido",
  // El carrito es privado de cada visitante y no aporta nada indexado; peor
  // aún, competiría con el catálogo por la misma intención de búsqueda.
  robots: { index: false, follow: true },
};

export default async function Pedido() {
  const config = await configuracionDeLaTienda();
  return config?.compra_directa ? <CheckoutCarta /> : <CheckoutPage />;
}
