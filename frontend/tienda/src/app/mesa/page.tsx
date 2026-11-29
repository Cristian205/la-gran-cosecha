import type { Metadata } from "next";
import { ExperienciaMesa } from "@/componentes/mesa/ExperienciaMesa";
import "./mesa.css";

/**
 * Donde se pide desde la mesa. Se llega escaneando el QR (`/m/<mesa>/<token>`),
 * que deja la cookie del comensal y redirige aquí.
 *
 * No se indexa: sin la cookie esta página no muestra nada útil, y la versión
 * pública e indexable del menú es `/menu-del-dia`.
 */
export const metadata: Metadata = {
  title: "Pedir en la mesa",
  robots: { index: false, follow: false },
};

export default async function PaginaMesa({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="contenedor pagina-mesa">
      <ExperienciaMesa errorDeEntrada={error} />
    </main>
  );
}
