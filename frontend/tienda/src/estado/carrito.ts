import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ItemCarrito, ItemPersonalizado } from "@/lib/tipos";

/**
 * Qué línea es esta. Casi siempre, su presentación; un plato con opciones o
 * con una nota trae su propia `clave` para no fundirse con el mismo plato
 * pedido de otra forma.
 */
export function claveDeLinea(i: Pick<ItemCarrito, "clave" | "presentacionId">): string {
  return i.clave ?? String(i.presentacionId);
}

interface CartState {
  items: ItemCarrito[];
  personalizados: ItemPersonalizado[];
  agregar: (item: ItemCarrito) => void;
  /** `minimo`: la cantidad mínima de esa presentación (por defecto 1). */
  cambiarCantidad: (linea: number | string, cantidad: number, minimo?: number) => void;
  quitar: (linea: number | string) => void;
  /** Pone al día los precios de las líneas, por clave, cuando el servidor dice otros. */
  actualizarPrecios: (precios: Record<string, number>) => void;
  /** Cambia las líneas por su versión al día (ver `lib/verificarPedido.ts`); no agrega ni quita. */
  ponerAlDia: (items: ItemCarrito[]) => void;
  agregarPersonalizado: (item: ItemPersonalizado) => void;
  quitarPersonalizado: (id: string) => void;
  vaciar: () => void;
  /** Deja en el carrito exactamente estas líneas (repetir un pedido anterior). */
  reemplazar: (items: ItemCarrito[]) => void;
  totalItems: () => number;
  /** Número de líneas del pedido (productos distintos), no de unidades. */
  totalLineas: () => number;
  totalPrecio: () => number;
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      personalizados: [],

      agregar: (item) =>
        set((state) => {
          const existente = state.items.find(
            (i) => claveDeLinea(i) === claveDeLinea(item)
          );
          if (existente) {
            return {
              items: state.items.map((i) =>
                claveDeLinea(i) === claveDeLinea(item)
                  ? { ...i, cantidad: i.cantidad + item.cantidad }
                  : i
              ),
            };
          }
          return { items: [...state.items, item] };
        }),

      cambiarCantidad: (linea, cantidad, minimo = 1) =>
        set((state) => ({
          items: state.items.map((i) =>
            claveDeLinea(i) === String(linea)
              ? { ...i, cantidad: Math.max(minimo, cantidad) }
              : i
          ),
        })),

      quitar: (linea) =>
        set((state) => ({
          items: state.items.filter((i) => claveDeLinea(i) !== String(linea)),
        })),

      actualizarPrecios: (precios) =>
        set((state) => ({
          items: state.items.map((i) => {
            const nuevo = precios[claveDeLinea(i)];
            return nuevo === undefined ? i : { ...i, precioUnitario: nuevo };
          }),
        })),

      ponerAlDia: (items) =>
        set((state) => {
          const alDia = new Map(items.map((i) => [claveDeLinea(i), i]));
          return { items: state.items.map((i) => alDia.get(claveDeLinea(i)) ?? i) };
        }),

      agregarPersonalizado: (item) =>
        set((state) => ({ personalizados: [...state.personalizados, item] })),

      quitarPersonalizado: (id) =>
        set((state) => ({
          personalizados: state.personalizados.filter((p) => p.id !== id),
        })),

      vaciar: () => set({ items: [], personalizados: [] }),

      reemplazar: (items) => set({ items, personalizados: [] }),

      totalItems: () =>
        get().items.reduce((acc, i) => acc + i.cantidad, 0) +
        get().personalizados.reduce((acc, p) => acc + p.cantidad, 0),

      // "3 productos" debe significar tres productos distintos. Contar unidades
      // hacía que 1½ libras de un solo producto se anunciaran como "2
      // productos", que es justo lo que el cliente no tiene en el carrito.
      totalLineas: () => get().items.length + get().personalizados.length,

      totalPrecio: () =>
        get().items.reduce((acc, i) => acc + i.precioUnitario * i.cantidad, 0),
    }),
    {
      name: "kryonx-carrito",
      // El HTML del servidor no puede conocer lo que hay en el `localStorage`
      // del navegador, asi que siempre sale con el carrito vacio. Sin esto,
      // `persist` rehidrataba en cuanto este modulo se evaluaba en el
      // navegador -antes de que React llegara a comparar el marcado- y la
      // primera pintura del cliente ya mostraba el carrito guardado mientras
      // el HTML del servidor decia que estaba vacio: un desajuste de
      // hidratacion en la insignia del carrito, en la barra movil y en
      // cualquier sitio que leyera `items`/`personalizados` al pintarse.
      //
      // Con esto la primera pintura del cliente coincide con el servidor
      // -vacia- y `CapaCliente` dispara la rehidratacion de verdad despues,
      // ya como una actualizacion de estado normal y no como parte del
      // render inicial.
      skipHydration: true,
    }
  )
);
