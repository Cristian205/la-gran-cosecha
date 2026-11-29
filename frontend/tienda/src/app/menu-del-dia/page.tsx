import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MenusDeHoy, hayMenusVisibles } from "@/componentes/menus/MenusDeHoy";
import { pedirAlBackend } from "@/lib/api";
import { franja } from "@/lib/menus";
import { configuracionDeLaTienda, negocioDeLaPeticion } from "@/lib/negocio";
import type { MenuPublico } from "@/lib/tipos";

/**
 * El menú de hoy en su propia página, indexable.
 *
 * Es la página a la que apuntan Google y quien comparte el enlace por
 * WhatsApp: «¿qué hay de almuerzo?». Por eso se renderiza en el servidor con
 * los platos y sus precios dentro del HTML, y lleva datos estructurados de
 * schema.org (`Menu` → `MenuSection` → `MenuItem`).
 *
 * NO es la experiencia de mesa: aquí se mira, no se pide. Pedir desde la mesa
 * va por el QR, en `/m/<mesa>/<token>`, que no se indexa.
 *
 * Un negocio sin el módulo de menús no tiene esta página (404). Uno con el
 * módulo pero sin menú hoy sí la tiene, y lo dice.
 */

async function menusDeHoy(): Promise<MenuPublico[] | null> {
  const datos = await pedirAlBackend<{ menus: MenuPublico[] }>("/menus/publico/hoy/");
  return datos?.menus ?? null;
}

export async function generateMetadata(): Promise<Metadata> {
  const [config, menus] = await Promise.all([configuracionDeLaTienda(), menusDeHoy()]);
  const negocio = config?.nombre_empresa ?? "";
  const platos = (menus ?? []).flatMap((m) => m.items.map((i) => i.nombre)).slice(0, 4);
  return {
    title: "Menú del día",
    description: platos.length
      ? `Hoy en ${negocio || "el menú"}: ${platos.join(", ")}. Consulta precios y horario.`
      : `El menú de hoy${negocio ? ` en ${negocio}` : ""}: platos, precios y horario.`,
    alternates: { canonical: "/menu-del-dia" },
  };
}

/** `MenuItem` de schema.org con su precio. Solo lo que es verdad hoy. */
function datosEstructurados(menus: MenuPublico[], base: string, negocio?: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Menu",
    name: negocio ? `Menú del día · ${negocio}` : "Menú del día",
    url: `${base}/menu-del-dia`,
    inLanguage: "es-CO",
    hasMenuSection: menus.map((menu) => ({
      "@type": "MenuSection",
      name: menu.nombre,
      description: `${menu.descripcion ? `${menu.descripcion} · ` : ""}${franja(menu)}`,
      hasMenuItem: menu.items.map((item) => ({
        "@type": "MenuItem",
        name: item.nombre,
        ...(item.descripcion ? { description: item.descripcion } : {}),
        ...(item.imagen_url ? { image: item.imagen_url } : {}),
        url: `${base}/productos/${item.slug}`,
        ...(item.etiquetas.includes("vegetariano") ? { suitableForDiet: "https://schema.org/VegetarianDiet" } : {}),
        ...(item.etiquetas.includes("vegano") ? { suitableForDiet: "https://schema.org/VeganDiet" } : {}),
        ...(item.etiquetas.includes("sin_gluten") ? { suitableForDiet: "https://schema.org/GlutenFreeDiet" } : {}),
        offers: {
          "@type": "Offer",
          price: item.precio,
          priceCurrency: "COP",
          availability: item.disponible ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
        },
      })),
    })),
  };
}

/** JSON dentro de un <script>: un nombre con «</script>» no debe poder cerrarlo. */
function jsonSeguro(valor: unknown): string {
  return JSON.stringify(valor).replace(/</g, "\\u003c");
}

export default async function MenuDelDiaPage() {
  const [menus, config, { host }] = await Promise.all([menusDeHoy(), configuracionDeLaTienda(), negocioDeLaPeticion()]);
  if (menus === null) notFound();

  const conPlatos = menus.filter((m) => m.items.length > 0);
  const hay = hayMenusVisibles(menus, true);

  return (
    <div className="pagina-menu contenedor">
      {conPlatos.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonSeguro(datosEstructurados(conPlatos, `https://${host}`, config?.nombre_empresa)) }}
        />
      )}
      <header className="pagina-menu-cabecera">
        <h1>Menú del día</h1>
        <p>
          {hay
            ? "Lo que preparamos hoy, con su precio y su horario."
            : "Hoy no publicamos menú. Escríbenos y te contamos qué hay."}
        </p>
      </header>
      {hay && <MenusDeHoy menus={menus} mostrarCerrados primeraFilaPrioritaria />}
    </div>
  );
}
