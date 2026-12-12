import { productosAlMomento } from "@/lib/datos";
import type { ItemCarrito, PedidoHistorial, Producto, RespuestaPedido } from "@/lib/tipos";
import { ajustarARegla, reglaCantidad } from "@/lib/utiles";

/**
 * El pedido contra el catálogo de HOY.
 *
 * Un carrito guarda el precio y la regla de cantidad del momento en que se
 * agregó cada producto, y vive semanas en el navegador; un pedido repetido, lo
 * que se vendía entonces. Antes de confirmar hay que ponerlos al día: si no, el
 * cliente aprueba un total que el servidor ya no va a calcular, o descubre al
 * enviar que algo dejó de venderse.
 *
 * Aquí no se decide ningún precio: se copian los del catálogo. El servidor
 * vuelve a validar todo al recibir el pedido.
 */

/** El filtro `?ids=` del catálogo atiende como mucho 50 por consulta
 *  (`filtrar_ids` en `backend/apps/catalog/filters.py`). */
const IDS_POR_CONSULTA = 50;

export interface CatalogoDeHoy {
  /** Los productos por los que se preguntó: el que se pidió y no volvió, ya no se vende. */
  consultados: Set<number>;
  productos: Map<number, Producto>;
}

export async function consultarCatalogo(productoIds: number[]): Promise<CatalogoDeHoy> {
  const ids = [...new Set(productoIds)];
  const tandas: number[][] = [];
  for (let i = 0; i < ids.length; i += IDS_POR_CONSULTA) tandas.push(ids.slice(i, i + IDS_POR_CONSULTA));
  const resultados = await Promise.all(tandas.map(productosAlMomento));
  return { consultados: new Set(ids), productos: new Map(resultados.flat().map((p) => [p.id, p])) };
}

export interface Cotejo {
  /** Todas las líneas, al día. Las que ya no se venden van tal cual estaban. */
  items: ItemCarrito[];
  /** `presentacionId` de las líneas que ya no se pueden pedir. */
  noDisponibles: number[];
  /** Nombres de los productos cuyo precio cambió. */
  preciosCambiados: string[];
  /** Nombres de los productos cuya cantidad se ajustó a la regla de hoy. */
  cantidadesAjustadas: string[];
}

/** Pone al día unas líneas. Es pura: quien llama decide qué hacer con el resultado. */
export function cotejar(items: ItemCarrito[], { consultados, productos }: CatalogoDeHoy): Cotejo {
  const r: Cotejo = { items: [], noDisponibles: [], preciosCambiados: [], cantidadesAjustadas: [] };
  for (const item of items) {
    // Agregado mientras se consultaba: acaba de salir del catálogo, está al día.
    if (!consultados.has(item.productoId)) {
      r.items.push(item);
      continue;
    }
    const producto = productos.get(item.productoId);
    const presentacion = producto?.presentaciones.find(
      (p) => p.id === item.presentacionId && p.estado_presentacion !== false
    );
    const agotado = producto?.controla_stock === true && Number(producto.disponible ?? 0) <= 0;
    if (!producto || !presentacion || agotado) {
      r.items.push(item);
      r.noDisponibles.push(item.presentacionId);
      continue;
    }
    const regla = reglaCantidad(presentacion, producto.permite_fraccion, producto.tipo_cantidad);
    const precioUnitario = parseFloat(presentacion.precio_unitario);
    const cantidad = ajustarARegla(item.cantidad, regla);
    if (Math.abs(precioUnitario - item.precioUnitario) > 0.001) r.preciosCambiados.push(item.productoNombre);
    if (Math.abs(cantidad - item.cantidad) > 1e-6) r.cantidadesAjustadas.push(item.productoNombre);
    r.items.push({
      ...item,
      productoNombre: producto.nombre_producto,
      presentacionNombre: `${presentacion.nombre_presentacion} · ${presentacion.unidad_venta_nombre}`,
      imagenUrl: presentacion.imagen_url || item.imagenUrl || producto.imagen_url,
      precioUnitario,
      cantidad,
      permiteFraccion: producto.permite_fraccion,
      tipoCantidad: producto.tipo_cantidad,
      minimo: regla.minimo,
      paso: regla.paso,
      decimales: regla.decimales,
    });
  }
  return r;
}

/** "Mora", "Mora y Lulo", "Mora, Lulo y 3 más": una lista que cabe en un aviso. */
export function listarNombres(nombres: string[], maximo = 3): string {
  const unicos = [...new Set(nombres)];
  if (unicos.length <= maximo) {
    return unicos.length < 2 ? unicos.join("") : `${unicos.slice(0, -1).join(", ")} y ${unicos[unicos.length - 1]}`;
  }
  return `${unicos.slice(0, maximo).join(", ")} y ${unicos.length - maximo} más`;
}

/** Cuánto puede adelantar el reloj del teléfono al del servidor. */
const MARGEN_RELOJ_MS = 2 * 60_000;

/**
 * El pedido que se intentó enviar, si de verdad llegó.
 *
 * Con mala señal la respuesta se puede perder DESPUÉS de que el servidor
 * guardara el pedido: el cliente ve un error, vuelve a pulsar y pide dos veces.
 * Antes de reenviar se busca en su historial un pedido posterior al primer
 * intento con exactamente las mismas líneas.
 */
export function buscarPedidoEnviado(
  pedidos: PedidoHistorial[],
  items: ItemCarrito[],
  numPersonalizados: number,
  desde: number
): PedidoHistorial | null {
  const huella = (lineas: { id: number; cantidad: number }[]) =>
    lineas
      .map((l) => `${l.id}:${l.cantidad.toFixed(2)}`)
      .sort()
      .join("|");
  const buscada = huella(items.map((i) => ({ id: i.presentacionId, cantidad: i.cantidad })));
  return (
    pedidos.find(
      (p) =>
        new Date(p.fecha).getTime() >= desde - MARGEN_RELOJ_MS &&
        p.personalizados.length === numPersonalizados &&
        huella(p.lineas.map((l) => ({ id: l.presentacion_id, cantidad: Number(l.cantidad) }))) === buscada
    ) ?? null
  );
}

/** Un pedido del historial con la forma de la respuesta al crearlo. */
export function comoRespuesta(pedido: PedidoHistorial, nombre?: string): RespuestaPedido {
  return {
    success: true,
    pedido_id: pedido.id,
    total: pedido.total,
    estado: pedido.estado,
    cliente_nombre: nombre,
    fecha: pedido.fecha,
    referencias: pedido.lineas.length + pedido.personalizados.length,
    seguimiento: pedido.seguimiento,
  };
}
