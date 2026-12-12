import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmacionCarta } from "@/componentes/carta/ConfirmacionCarta";
import { configuracionDeLaTienda } from "@/lib/negocio";

export const metadata: Metadata = {
  title: "Tu pedido",
  // La referencia es la llave del pedido: ni se indexa ni viaja en `Referer`.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** A dónde vuelve la pasarela, y la confirmación de los pedidos sin pago en línea. */
export default async function PaginaConfirmacion({ params }: { params: Promise<{ referencia: string }> }) {
  const [{ referencia }, config] = await Promise.all([params, configuracionDeLaTienda()]);
  if (!config?.compra_directa || !/^[A-Z0-9-]{10,60}$/.test(referencia)) notFound();
  return (
    <Suspense>
      <ConfirmacionCarta referencia={referencia} />
    </Suspense>
  );
}
