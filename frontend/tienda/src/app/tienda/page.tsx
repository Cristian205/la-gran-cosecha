import type { Metadata } from "next";
import { CapaEditor } from "@/bloques/CapaEditor";
import { Lienzo } from "@/bloques/Lienzo";
import { composicionDe, datosDeLosBloques } from "@/lib/pagina";
import { configuracionDeLaTienda, tituloDePagina } from "@/lib/negocio";
import { CatalogoProvider } from "@/contextos/CatalogoContexto";
import { desempaquetar } from "@/lib/datos";
import { categoriasDeLaTienda, rutaDeCategoria, tituloDeCategoria } from "@/lib/seo";
import type { Categoria, Paginated, Producto } from "@/lib/tipos";

/**
 * El catálogo.
 *
 * Igual que el Inicio: no compone nada, pide la composición de "/tienda" y la
 * pinta. Lo único propio de esta ruta es `CatalogoProvider`, envuelto
 * alrededor del lienzo — es el canal que coordina entre sí a los bloques de
 * catálogo (`categorias-navegacion`, `catalogo-toolbar`, `grid-productos` en
 * modo interactivo), ver `contextos/CatalogoContexto.tsx`.
 */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const [config, pagina, parametros] = await Promise.all([
    configuracionDeLaTienda(),
    composicionDe("/tienda"),
    searchParams,
  ]);

  // `/tienda?categoria=2` es el catálogo filtrado por el visitante; su
  // contenido es el de la página propia de esa categoría, que es la que debe
  // indexarse. El resto de combinaciones (orden, unidad, producto) son la
  // misma vitrina y apuntan a `/tienda`.
  const idCategoria = Number(parametros.categoria);
  if (Number.isInteger(idCategoria) && idCategoria > 0) {
    const categoria = (await categoriasDeLaTienda()).find((c) => c.id === idCategoria);
    const ruta = categoria ? rutaDeCategoria(categoria) : null;
    if (categoria && ruta) {
      return {
        title: tituloDeCategoria(categoria),
        alternates: { canonical: ruta },
      };
    }
  }

  const titulo = tituloDePagina(pagina?.seo_titulo, config?.nombre_empresa) ?? "Catálogo";
  const descripcion =
    pagina?.seo_descripcion ||
    `Explora el catálogo completo de ${
      config?.nombre_empresa ?? "la tienda"
    } y arma tu pedido en minutos.`;

  return { title: titulo, description: descripcion, alternates: { canonical: "/tienda" } };
}

export default async function Tienda({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parametros = await searchParams;
  const pagina = await composicionDe("/tienda");
  const datos = await datosDeLosBloques(pagina);
  const bloques = pagina?.bloques ?? [];

  // La primera tanda del catálogo, ya resuelta por el servidor: es lo que
  // siembra `CatalogoProvider` para que el rastreador no vea un esqueleto de
  // carga. Se busca por TIPO y no por un id fijo porque la composición decide
  // cuál bloque es "el" grid del catálogo, no este archivo.
  const bloqueGrid = bloques.find((b) => b.tipo === "grid-productos" || b.tipo === "carta-catalogo");
  const datosIniciales = bloqueGrid
    ? (datos[bloqueGrid.id] as Paginated<Producto> | undefined)
    : undefined;

  // Mismo criterio que arriba, para el conteo de categorías del hero y para
  // que `categorias-navegacion` no dibuje sus píldoras vacías en el HTML que
  // recibe el rastreador.
  const bloqueCategorias = bloques.find((b) => b.tipo === "categorias-navegacion");
  const categoriasBrutas = bloqueCategorias
    ? (datos[bloqueCategorias.id] as Paginated<Categoria> | Categoria[] | undefined)
    : undefined;
  const categoriasIniciales = categoriasBrutas
    ? desempaquetar(categoriasBrutas)
    : // `carta-catalogo` lleva las categorías dentro: se resuelven aquí mismo.
      bloqueGrid?.tipo === "carta-catalogo"
      ? await categoriasDeLaTienda()
      : undefined;

  if (parametros.editor === "1") {
    return (
      <CatalogoProvider datosIniciales={datosIniciales} categoriasIniciales={categoriasIniciales}>
        <CapaEditor
          inicial={bloques}
          datos={datos}
          origenPanel={process.env.NEXT_PUBLIC_PANEL_URL ?? ""}
        />
      </CatalogoProvider>
    );
  }

  // `vista-tienda` acota los ajustes móviles del catálogo (ver "Tienda en el
  // móvil" en global.css) a esta ruta: las tarjetas y los bloques también
  // viven en otras páginas, que no deben cambiar.
  return (
    <CatalogoProvider datosIniciales={datosIniciales} categoriasIniciales={categoriasIniciales}>
      <div className="vista-tienda">
        <Lienzo bloques={bloques} datos={datos} />
      </div>
    </CatalogoProvider>
  );
}
