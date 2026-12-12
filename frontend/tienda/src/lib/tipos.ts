export interface Categoria {
  id: number;
  nombre_categoria: string;
  /** La URL pública de la categoría: /tienda/<slug>. Puede faltar si el backend es anterior. */
  slug?: string | null;
  abreviatura: string;
  orden: number;
  estado_categoria: boolean;
  imagen_url: string | null;
  /** Copy publicitario opcional, para la variante "vidriera" del bloque de categorías. */
  subtitulo?: string;
  cta_texto?: string;
  /** SEO opcional de /tienda/<slug> (panel). Vacíos, se generan con los datos. */
  descripcion?: string;
  seo_titulo?: string;
  seo_descripcion?: string;
  preguntas_frecuentes?: { pregunta: string; respuesta: string }[];
  /** Productos activos en la categoría. Lo anota el backend. */
  num_productos?: number | null;
}

export interface Presentacion {
  id: number;
  nombre_presentacion: string;
  unidad_venta: number;
  unidad_venta_nombre: string;
  factor_conversion: string;
  precio_unitario: string;
  estado_presentacion: boolean;
  /** Foto propia de la presentación (el bulto, la caja…); null = la del producto. */
  imagen_url?: string | null;
  /** Regla de cantidad de ESTA presentación (desde cuánto, de cuánto en
   *  cuánto, cuántos decimales). El servidor la vuelve a validar al pedir.
   *  Opcional: un servidor anterior no la manda y se usa la del producto. */
  cantidad_minima?: string;
  incremento_cantidad?: string;
  decimales_cantidad?: number;
}

export interface Producto {
  id: number;
  codigo_producto: string;
  nombre_producto: string;
  /** Identificador de URL, único por negocio: /productos/<slug>. */
  slug: string;
  categoria: number;
  categoria_nombre: string;
  unidad_base: number | null;
  unidad_base_nombre: string | null;
  tipo_cantidad: string;
  permite_fraccion: boolean;
  estado_producto: boolean;
  imagen_url: string | null;
  /** Descripción corta que escribe el negocio; vacía si no la puso. */
  descripcion?: string;
  /** SEO opcional (panel). Vacíos, la tienda los genera con los datos reales. */
  seo_titulo?: string;
  seo_descripcion?: string;
  /** Texto alternativo propio de la foto; vacío = nombre y variedad. */
  imagen_alt?: string;
  palabra_clave?: string;
  orden: number;
  /** Precio más bajo entre las presentaciones activas; lo anota el backend. */
  precio_desde: string | null;
  /** El producto lleva cuenta de existencias. Si es false, `disponible` no dice nada. */
  controla_stock?: boolean;
  /** Lo que se puede prometer: existencias menos lo ya reservado. */
  disponible?: string;
  presentaciones: Presentacion[];
  /** Solo en `/orders/productos-mas-vendidos/`: true si sale del ranking de
   *  ventas y no del relleno de un negocio sin historial. Es lo único que
   *  autoriza a llamarlo "Más pedido". */
  por_ventas?: boolean;
  /** Ficha del plato (módulo Menús). Vacías en los negocios que no la usan. */
  etiquetas?: EtiquetaProducto[];
  ingredientes?: string[];
  alergenos?: string[];
  destacado?: boolean;
  grupos_opciones?: GrupoOpciones[];
}

/** La misma lista cerrada que `catalog.Producto.ETIQUETAS`. */
export type EtiquetaProducto = "recomendado" | "nuevo" | "picante" | "vegetariano" | "vegano" | "sin_gluten";

export interface GrupoOpciones {
  id: number;
  nombre: string;
  minimo: number;
  maximo: number;
  opciones: { id: number; nombre: string; precio_extra: string }[];
}

/** Un plato dentro de un menú, tal como lo da `/menus/publico/hoy/`. */
export interface ItemMenu {
  id: number;
  producto_id: number;
  nombre: string;
  slug: string;
  presentacion: string;
  descripcion: string;
  imagen_url: string | null;
  imagen_alt: string;
  etiquetas: EtiquetaProducto[];
  ingredientes: string[];
  alergenos: string[];
  destacado: boolean;
  categoria: string;
  precio: string;
  precio_catalogo: string;
  /** Cuántas porciones quedan; null = sin límite. */
  disponibles: number | null;
  disponible: boolean;
  grupos_opciones: GrupoOpciones[];
}

/** ABIERTO se puede pedir; los otros tres solo se muestran. */
export type EstadoMenu = "ABIERTO" | "PAUSADO" | "PROXIMO" | "CERRADO";

export interface MenuPublico {
  id: number;
  nombre: string;
  descripcion: string;
  imagen_url: string | null;
  tipo: "DIARIO" | "RECURRENTE";
  fecha: string | null;
  /** "12:00:00" */
  hora_inicio: string;
  hora_fin: string;
  estado_publico: EstadoMenu;
  se_puede_pedir: boolean;
  items: ItemMenu[];
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface UnidadMedida {
  id: number;
  nombre_unidad: string;
  abreviatura_unidad: string;
  /** Solo con `?en_catalogo=1`: cuántos productos se venden por esta unidad. */
  num_productos?: number | null;
}

export interface ItemCarrito {
  productoId: number;
  productoNombre: string;
  imagenUrl: string | null;
  presentacionId: number;
  presentacionNombre: string;
  precioUnitario: number;
  cantidad: number;
  permiteFraccion: boolean;
  tipoCantidad: string;
  /** Regla de la presentación al agregarla. Los carritos guardados antes de
   *  existir no la tienen: entonces manda `permiteFraccion`/`tipoCantidad`. */
  minimo?: number;
  paso?: number;
  decimales?: number;
  /**
   * Identidad de la línea cuando la presentación sola no basta: la misma
   * bandeja con y sin aguacate son dos líneas. Sin ella —lo normal fuera de
   * las tiendas de compra directa— la línea es su presentación.
   */
  clave?: string;
  /** Lo que se eligió para el plato. `precioUnitario` ya incluye los extras. */
  opciones?: OpcionElegida[];
  /** Lo que la cocina debe saber de esta línea. */
  nota?: string;
  /** Para volver a abrir el plato desde el carrito. */
  slug?: string;
}

export interface OpcionElegida {
  id: number;
  grupo: string;
  nombre: string;
  precioExtra: number;
}

export interface ItemPersonalizado {
  id: string;
  nombre: string;
  cantidad: number;
  unidadId: number | null;
  unidadNombre: string;
  categoriaId: number;
  categoriaNombre: string;
}

/**
 * En qué paso va un pedido para el cliente (ver `orders/seguimiento.py`):
 * 0 Recibido · 1 En revisión · 2 Confirmado · 3 En preparación ·
 * 4 Despachado · 5 Entregado. Lo deduce Django de hechos registrados.
 */
export interface SeguimientoPedido {
  paso: number;
  clave: string;
  etiqueta: string;
}

export interface RespuestaPedido {
  success: boolean;
  pedido_id: number;
  total: number | string;
  estado: string;
  /** Enmascarado ("Juan P."): quien pidió con cédula no escribió su nombre. */
  cliente_nombre?: string;
  /** Lo que QUEDÓ GUARDADO en Django (opcionales: un backend anterior no los manda). */
  fecha?: string;
  referencias?: number;
  /** Decimal en texto: puede haber cantidades fraccionarias (kg). */
  unidades?: string;
  seguimiento?: SeguimientoPedido;
}

/** Lo que la tienda puede saber de una cédula: lo justo para reconocerse. */
export interface ClienteConsultado {
  existe: boolean;
  nombre?: string;
  /** "•••• 4567" */
  telefono?: string;
  /** "Cra 12…" */
  direccion?: string;
  /** Aún no completó su primer pedido: hay que pedirle datos y el acuerdo. */
  requiere_datos?: boolean;
  /** Cliente de antes de pedir la autorización de datos: se le pide una vez. */
  requiere_autorizacion?: boolean;
  /** Nunca se le preguntó si quiere avisos por WhatsApp. */
  pregunta_whatsapp?: boolean;
}

export interface LineaHistorial {
  producto_id: number;
  producto_nombre: string;
  presentacion_id: number;
  presentacion_nombre: string;
  imagen_url: string | null;
  cantidad: string;
  precio_actual: string;
  permite_fraccion: boolean;
  tipo_cantidad: string;
  cantidad_minima?: string;
  incremento_cantidad?: string;
  decimales_cantidad?: number;
  disponible: boolean;
}

export interface PedidoHistorial {
  id: number;
  fecha: string;
  estado: string;
  /** El paso real; `estado` es la columna cruda y casi siempre dice «Pendiente». */
  seguimiento?: SeguimientoPedido;
  total: string;
  lineas: LineaHistorial[];
  personalizados: { nombre: string; cantidad: string; unidad: string }[];
}

export interface HistorialCliente extends ClienteConsultado {
  pedidos: PedidoHistorial[];
}

export interface SiteConfig {
  /** Las variables CSS del tema, ya resueltas por el backend. */
  variables_tema?: Record<string, string>;
  /** Lo que este negocio cambió, por código de token. Lo usa el editor. */
  tokens?: Record<string, string>;
  /**
   * Si este negocio recibe pedidos por internet.
   *
   * Hay negocios cuyo canal es el mostrador: su tienda es un catalogo que
   * se puede ver, no un comercio. Ocultar el boton es cortesia; quien de
   * verdad rechaza el pedido es el servidor.
   */
  acepta_pedidos_online?: boolean;
  /**
   * La tienda vende al consumidor final y cobra en el momento: precios en
   * firme, personalización del producto, domicilio y pago en línea. Cambia la
   * tarjeta, el detalle, el carrito y el checkout (ver `componentes/carta/`).
   */
  compra_directa?: boolean;
  /**
   * Cómo se reconoce a un cliente que vuelve. "nombre": como siempre.
   * "cedula": se identifica con su cédula, da sus datos una sola vez y puede
   * ver y repetir sus pedidos. ("cuenta" todavía no se puede elegir.)
   */
  identificacion_clientes?: "nombre" | "cedula" | "cuenta";
  /** El nombre del negocio. Lo devuelve el backend desde StoreSettings. */
  nombre_empresa: string;
  logo_url: string | null;
  color_primario: string;
  color_primario_texto: string;
  color_secundario: string;
  color_secundario_texto: string;
  color_fondo: string;
  color_superficie: string;
  color_texto: string;
  fuente: string;
  radio_boton: string;
  ancho_buscador: number;
  espaciado_navbar: number;
  whatsapp_numero: string;
  whatsapp_mensaje_pedido: string;
  instagram_url: string;
  facebook_url: string;
  tiktok_url: string;
  telefono: string;
  email: string;
  direccion: string;
  ciudad: string;
  horario: string;
  historia: string;
  mision: string;
  paso1_titulo: string;
  paso1_texto: string;
  paso2_titulo: string;
  paso2_texto: string;
  paso3_titulo: string;
  paso3_texto: string;
  cotizacion_titulo: string;
  cotizacion_texto: string;
  cta_final_titulo: string;
  cta_final_texto: string;
  /** Datos del emisor de la factura. El centro legal los usa de respaldo
   *  para la razón social y el NIT mientras no se diligencien allí. */
  factura_nit?: string;
  factura_proveedor?: string;
  factura_telefono?: string;
  factura_direccion?: string;
}

export interface PromoBanner {
  id: number;
  imagen_url: string | null;
  /** Versión para pantallas pequeñas; sin ella, la de escritorio. */
  imagen_movil_url?: string | null;
  etiqueta: string;
  titulo: string;
  texto: string;
  cta_texto: string;
  cta_href: string;
  orden: number;
}

/** Una pieza del carrusel de anuncios del cuerpo del Home. Mismo dato que
 *  `PromoBanner`, tabla aparte: ver el docstring de `content.Anuncio`. */
export interface Anuncio {
  id: number;
  imagen_url: string | null;
  /** Versión para pantallas pequeñas; sin ella, la de escritorio. */
  imagen_movil_url?: string | null;
  etiqueta: string;
  titulo: string;
  texto: string;
  cta_texto: string;
  cta_href: string;
  orden: number;
}

export interface Testimonio {
  id: number;
  nombre: string;
  rol: string;
  texto: string;
  estrellas: number;
  /** Foto de quien opina; sin ella, sus iniciales. */
  foto_url?: string | null;
}

export interface TrustBadge {
  id: number;
  tipo: "insignia" | "estadistica";
  icono: "leaf" | "truck" | "shield" | "users";
  valor: string;
  etiqueta: string;
}

export interface BeneficioComercial {
  id: number;
  icono: "truck" | "clock" | "package" | "wallet" | "headset" | "check" | "shield" | "users" | "basket";
  titulo: string;
  texto: string;
  /** Si existe, se muestra en lugar del ícono. */
  imagen_url?: string | null;
}

export interface OfertaProducto {
  id: number;
  presentacion: number;
  presentacion_detalle: Presentacion;
  producto_id: number;
  producto_nombre: string;
  producto_imagen_url: string | null;
  producto_categoria: number;
  producto_categoria_nombre: string;
  producto_permite_fraccion: boolean;
  producto_tipo_cantidad: string;
  precio_normal: string;
  precio_oferta: string;
  porcentaje_ahorro: number;
  fecha_fin: string | null;
}

// ==========================================================================
// Motor de tiendas
// ==========================================================================

/**
 * Un bloque colocado en una página.
 *
 * `tipo` es la llave del registro de React; `props` son sus opciones, sin
 * tipar aquí a propósito: cada bloque conoce las suyas y declararlas todas en
 * una unión gigante obligaría a tocar este archivo por cada bloque nuevo.
 */
export interface BloqueColocado {
  id: string;
  tipo: string;
  variante: string;
  props: Record<string, unknown>;
  visible: { movil: boolean; tablet: boolean; escritorio: boolean };
  /** Lo declara el catálogo, no la página: es propiedad del componente. */
  a_sangre: boolean;
  /**
   * El aspecto propio de ESTE bloque, ya como variables CSS.
   *
   * Se guarda por código de token y llega traducido: la correspondencia vive en
   * el backend (`composicion.para_la_tienda`) para que exista una sola. Vacío
   * —lo normal— significa que el bloque obedece al tema del negocio, que es
   * como se comportaban todos hasta la fase 12.
   */
  estilo: Record<string, string>;
}

export interface PaginaTienda {
  ruta: string;
  titulo: string;
  tipo: "HOME" | "CATALOGO" | "PRODUCTO" | "CATEGORIA" | "LIBRE";
  seo_titulo: string;
  seo_descripcion: string;
  bloques: BloqueColocado[];
  version: { numero: number; estado: string } | null;
  /**
   * Solo en la vista de prueba de una plantilla: el aspecto que esa plantilla
   * propone, sin haberlo escrito en el negocio. Viaja con la composicion del
   * armazon para que el layout pueda repintar la tienda entera — si no, la
   * previa saldria con la maqueta de la plantilla y el color del negocio.
   */
  aspecto?: {
    tokens: Record<string, string>;
    marca: Record<string, string>;
  };
}
