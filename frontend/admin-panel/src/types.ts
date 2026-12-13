export type NodoSidebar =
  | { tipo: "item"; clave: string }
  | { tipo: "grupo"; id: string; titulo: string; items: string[] };

/** Los documentos que acepta el backend (`Usuario.TIPOS_DOCUMENTO`). */
export type TipoDocumento = "CC" | "CE" | "TI" | "PA" | "PPT";

export interface Usuario {
  id: number;
  uid: string;
  nombre_usuario: string;
  email_usuario: string;
  rol_usuario: string;
  /** Datos personales. Vacíos en las cuentas creadas antes de pedirlos. */
  telefono_usuario: string;
  direccion_usuario: string;
  tipo_documento: TipoDocumento | "";
  numero_documento: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  es_administrador: boolean;
  debe_cambiar_password: boolean;
  permisos: string[];
  /** Los codenames que el PLAN del negocio incluye, sin importar el rol. Un
   *  codename puede estar en `permisos` (por ser dueño o por delegación) y
   *  aun así no estar aquí, si el negocio no contrató ese módulo. */
  permisos_del_plan: string[];
  ultimo_login_exitoso: string | null;
  fecha_creacion: string;
  sidebar_layout: NodoSidebar[] | null;
  notificaciones_silenciadas: string[];
  /** Rol dentro del negocio activo. Es el que decide el acceso; `rol_usuario`
   *  se conserva como etiqueta para la interfaz. */
  rol_en_negocio: string | null;
  /** Los negocios en los que trabaja esta persona. Solo viene en `/auth/me/`
   *  y en el login: en un listado del equipo llega como null. */
  negocios: Negocio[] | null;
}

export interface Negocio {
  uuid: string;
  slug: string;
  nombre: string;
  rol: string;
  activo: boolean;
  /** La dirección de su tienda (dominio principal verificado), o null si no tiene. */
  url_tienda?: string | null;
}

export interface PermisoItem {
  codename: string;
  etiqueta: string;
}

export interface ModuloPermisos {
  modulo: string;
  permisos: PermisoItem[];
}

export interface Categoria {
  id: number;
  nombre_categoria: string;
  abreviatura: string;
  orden: number;
  estado_categoria: boolean;
  imagen_url: string | null;
  /** Copy publicitario opcional para la vidriera de categorías de Inicio. */
  subtitulo: string;
  cta_texto: string;
  /** URL pública: /tienda/<slug>. La genera el servidor. */
  slug?: string;
  /** SEO de la página de la categoría. Opcionales: vacíos, se generan. */
  descripcion?: string;
  seo_titulo?: string;
  seo_descripcion?: string;
  preguntas_frecuentes?: PreguntaFrecuente[];
  num_productos?: number | null;
}

export interface PreguntaFrecuente {
  pregunta: string;
  respuesta: string;
}

export interface UnidadMedida {
  id: number;
  nombre_unidad: string;
  abreviatura_unidad: string;
  estado_unidad: boolean;
}

export interface HistorialPrecio {
  id: number;
  presentacion: number;
  presentacion_nombre: string;
  precio_anterior: string;
  precio_nuevo: string;
  usuario: number;
  usuario_nombre: string;
  usuario_rol:string;
  fecha_cambio: string;
}

export interface Presentacion {
  id: number;
  nombre_presentacion: string;
  unidad_venta: number;
  unidad_venta_nombre: string;
  factor_conversion: string;
  precio_unitario: string;
  estado_presentacion: boolean;
  /** Foto propia de la presentación; sin ella la tienda usa la del producto. */
  imagen_url?: string | null;
  producto?: number;
  unidad_venta_abreviatura?: string;
  /** Regla de cantidad (ver utils/cantidades.ts): desde cuánto… */
  cantidad_minima: string;
  /** …de cuánto en cuánto… */
  incremento_cantidad: string;
  /** …y con cuántos decimales como máximo (0 a 2). */
  decimales_cantidad: number;
  /** Posición dentro del producto. */
  orden: number;
  /** Para detectar que otra persona la editó mientras tanto (409). */
  version: number;
}

export interface Producto {
  id: number;
  codigo_producto: string;
  nombre_producto: string;
  categoria: number;
  categoria_nombre: string;
  unidad_base: number | null;
  unidad_base_nombre: string | null;
  tipo_cantidad: string;
  permite_fraccion: boolean;
  estado_producto: boolean;
  /** El producto lleva cuenta de sus existencias. */
  controla_stock: boolean;
  codigo_barras: string;
  /** Descripción corta que ve el cliente en la ficha de la tienda. */
  descripcion?: string;
  /** SEO opcional: vacíos, la tienda los genera con los datos reales. */
  seo_titulo?: string;
  seo_descripcion?: string;
  imagen_alt?: string;
  palabra_clave?: string;
  /** Anotado por el servidor: `cantidad - reservada`, sumando ubicaciones. */
  disponible: string;
  /** El más bajo de sus presentaciones activas. Lo anota el servidor. */
  precio_desde: string | null;
  imagen_url: string | null;
  orden: number;
  /** Solo las ACTIVAS: es lo que ve la tienda. */
  presentaciones: Presentacion[];
  num_presentaciones?: number;
  num_presentaciones_inactivas?: number;
  /** Ficha descriptiva (ver `catalog.Producto.ETIQUETAS`). Vacías por defecto. */
  etiquetas?: EtiquetaProducto[];
  ingredientes?: string[];
  alergenos?: string[];
  destacado?: boolean;
  /** Los grupos que ofrece, en orden, con sus opciones activas. */
  grupos_opciones?: GrupoOpcionesDeProducto[];
}

/** Lista cerrada: la misma que `catalog.Producto.ETIQUETAS`. «Más vendido» no
 *  está porque se calcula con las ventas, no se marca a mano. */
export type EtiquetaProducto = "recomendado" | "nuevo" | "picante" | "vegetariano" | "vegano" | "sin_gluten";

export interface OpcionDeGrupo {
  id?: number;
  nombre: string;
  precio_extra: string;
  activo?: boolean;
}

/** Un grupo de opciones tal como viene dentro de un producto. */
export interface GrupoOpcionesDeProducto {
  id: number;
  nombre: string;
  minimo: number;
  maximo: number;
  opciones: OpcionDeGrupo[];
}

/** Un grupo de opciones tal como lo administra el panel. */
export interface GrupoOpciones extends GrupoOpcionesDeProducto {
  orden: number;
  activo: boolean;
  num_productos: number;
}

/**
 * En qué punto del despacho va el pedido. Es distinto de `estado` (que habla
 * de la venta) y lo deduce el servidor de dónde está el pedido: sin fecha,
 * esperando planificación, en un lote, con plano de carga, confirmado, en
 * ruta o entregado. Lo calcula `apps/logistica/lotes.py`.
 */
export type EstadoLogistico =
  | "RECIBIDO"
  | "PENDIENTE_PLANIFICACION"
  | "EN_LOTE"
  | "PREPARADO"
  | "CONFIRMADO"
  | "EN_RUTA"
  | "ENTREGADO";

export interface LogisticaDePedido {
  estado: EstadoLogistico;
  etiqueta: string;
  lote: number | null;
  lote_numero: number | null;
  despacho: number | null;
}

/**
 * En qué punto va el pedido como documento, antes de salir a la calle. Lo
 * deduce el servidor de hechos ya registrados —la factura generada, el
 * producto sugerido sin aprobar— y no de una columna propia
 * (`apps/orders/estado_comercial.py`). «Entregado» no está aquí a
 * propósito: entregar es un hecho del despacho y vive en `logistica`.
 */
export type EstadoComercial = "POR_REVISAR" | "RECIBIDO" | "EDITADO" | "CERRADO" | "IMPRESO";

export interface ComercialDePedido {
  estado: EstadoComercial;
  etiqueta: string;
  /** Trae productos escritos a mano que nadie ha aprobado todavía. */
  por_revisar: boolean;
}

export interface Pedido {
  id: number;
  cliente: number | null;
  cliente_nombre: string;
  /** El valor guardado; para la tabla manda `comercial`. */
  estado: string;
  comercial?: ComercialDePedido | null;
  total_pedido: string;
  fecha_pedido: string;
  num_items: number;
  /** Solo si el negocio tiene el plano de carga activo. */
  logistica?: LogisticaDePedido | null;
}

export interface DetallePedido {
  id: number;
  detalle_id: number;
  presentacion_id: number | null;
  producto_id: number | null;
  presentacion_nombre: string | null;
  nombre_producto: string;
  categoria: string;
  unidad_id: number | null;
  unidad_nombre: string;
  cantidad: string;
  precio_unitario: string;
  subtotal: string;
  personalizado: boolean;
  estado_revision: "PENDIENTE" | "ACEPTADO" | "RECHAZADO" | null;
  /** CLIENTE: lo pidió en la tienda. ADMIN: lo agregó el negocio. */
  origen: OrigenLinea;
  agregado_por_nombre: string;
  /** Lo que pidió el cliente. `null` en lo que agregó el negocio. */
  cantidad_original: string | null;
  precio_original: string | null;
  fue_modificado: boolean;
  /** Observación de la línea. */
  nota: string;
  categoria_id: number | null;
}

export type OrigenLinea = "CLIENTE" | "ADMIN";

export interface ProductoPendiente {
  id: number;
  nombre_personalizado: string;
  cantidad: string;
  precio_unitario: string;
  unidad_id: number | null;
  unidad_nombre: string;
  categoria_id: number | null;
  categoria_nombre: string;
  pedido: number;
  cliente_nombre: string;
  fecha_modificacion: string;
  pedido_fecha: string;
  pedido_estado: string;
  /** Lo que el cliente añadió sobre el producto. */
  nota: string;
  subtotal: string;
}

export interface PedidoDetalle {
  id: number;
  cliente: number | null;
  cliente_nombre: string;
  estado: string;
  total_pedido: string;
  observaciones: string | null;
  fecha_pedido: string;
  detalles: DetallePedido[];
  /** Solo si el cliente pidió entregar ESTE pedido en otra dirección. */
  direccion_entrega?: string;
  /** A dónde se lleva: la puntual si la hay, si no la del cliente. */
  direccion_de_entrega?: string;
  fecha_modificacion: string | null;
  editado_por_nombre: string;
  cliente_telefono: string;
  cliente_direccion: string;
  cliente_documento: string;
  /** Logística que anota el negocio (vacío = la del cliente / sin dato). */
  telefono_entrega: string;
  telefono_de_contacto: string;
  recibe_nombre: string;
  fecha_programada: string | null;
  indicaciones_entrega: string;
  /** Nunca se le muestran al cliente. */
  notas_internas: string;
}

export type TipoEventoPedido =
  | "RECIBIDO"
  | "PRODUCTO_AGREGADO"
  | "PRODUCTO_ELIMINADO"
  | "CANTIDAD"
  | "PRECIO"
  | "PRESENTACION"
  | "PRODUCTO_EDITADO"
  | "ENTREGA"
  | "NOTAS"
  | "ESTADO"
  | "FACTURA"
  | "CATALOGO";

/** Foto de una línea guardada en un evento: sobrevive a la línea. */
export interface FotoLineaPedido {
  detalle_id: number;
  producto: string;
  presentacion: string;
  unidad: string;
  cantidad: string;
  precio_unitario: string;
  subtotal: string;
  origen: OrigenLinea;
  personalizado: boolean;
  cantidad_original?: string;
}

/** Un evento de la línea de tiempo del pedido (`/orders/<id>/linea-de-tiempo/`). */
export interface EventoPedido {
  id: string;
  tipo: TipoEventoPedido;
  descripcion: string;
  datos: {
    lineas?: FotoLineaPedido[];
    linea?: FotoLineaPedido;
    total?: string;
    direccion?: string;
    observaciones?: string;
    producto?: string;
    campo?: string;
    anterior?: string;
    nuevo?: string;
    cambios?: { campo: string; etiqueta: string; anterior: string; nuevo: string }[];
    sin_foto?: boolean;
    presentacion?: string;
  };
  usuario_nombre: string;
  fecha: string;
  /** Registrado antes de la auditoría detallada. */
  legado: boolean;
}

export interface HistorialDetallePedido {
  id: number;
  detalle: number;
  producto_nombre: string;
  campo: string;
  campo_etiqueta: string;
  valor_anterior: string;
  valor_nuevo: string;
  usuario: number;
  usuario_nombre: string;
  fecha: string;
  motivo: string | null;
}

export interface Lote {
  id: number;
  tipo: "IMPRESION" | "ENTREGA";
  tipo_display: string;
  usuario: number;
  usuario_nombre: string;
  cantidad_pedidos: number;
  total_lote: string;
  fecha_creacion: string;
}

export interface LoteDetalle extends Lote {
  pedidos: Pedido[];
}

export interface Cliente {
  id: number;
  nombre_cliente: string;
  /** El negocio (tienda, restaurante…) por el que pide `nombre_cliente`. */
  negocio_cliente?: string;
  telefono_cliente: string;
  direccion_cliente: string;
  /** Cédula con la que se identifica en la tienda (solo dígitos; vacía si no tiene). */
  documento_cliente: string;
  /** Cuándo aceptó en la tienda que el precio se ajusta al mercado; null si nunca. */
  acepto_precios_en: string | null;
  /** Cuándo autorizó el tratamiento de datos en la tienda (Ley 1581). Solo lo da el cliente. */
  autorizo_datos_en: string | null;
  /** Si acepta los avisos de sus pedidos por WhatsApp. */
  acepta_whatsapp: boolean;
  /** Cuándo lo decidió; null si nunca se le preguntó. */
  whatsapp_decidido_en: string | null;
  fecha_registro_cliente: string;
  total_pedidos: number;
  /** Cada alerta del catálogo ya resuelta: encendida o apagada para este cliente. */
  alertas: Record<string, boolean>;
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface SiteConfig {
  logo_url: string | null;
  nombre_empresa: string;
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
  /** Cómo se reconoce en la tienda a un cliente que vuelve ("cuenta": aún no disponible). */
  identificacion_clientes?: "nombre" | "cedula" | "cuenta";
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
  factura_eslogan: string;
  factura_nit: string;
  factura_proveedor: string;
  factura_telefono: string;
  factura_direccion: string;
  factura_logo_url: string | null;
  factura_aplicar_tinte_logo: boolean;
  factura_marca_agua_activa: boolean;
  factura_marca_agua_texto: string;
  factura_marca_agua_opacidad: number;
  factura_nota_pie: string;
  factura_chip_secundario: string;
  /**
   * Variables del tema del negocio que el panel administrativo sabe usar
   * (`--densidad-escala`, `--sombra-fuerza`) — las mismas que Apariencia ya
   * deja tocar para la tienda. Calculadas por el servidor, no un campo que
   * PATCH acepte guardar.
   */
  panel_variables?: Record<string, string>;
  /** Con qué letra escribe la tienda el nombre del negocio (para el sidebar). */
  marca_tipografia?: { fuente: string; italica: boolean };
}

export interface PromoBanner {
  id: number;
  imagen_url: string | null;
  /** Versión para pantallas pequeñas; sin ella, la de escritorio. */
  imagen_movil_url?: string | null;
  /** Programación: sin fechas se muestra mientras esté activo. ISO o null. */
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
  etiqueta: string;
  titulo: string;
  texto: string;
  cta_texto: string;
  cta_href: string;
  orden: number;
  activo: boolean;
}

/** Una pieza del carrusel de anuncios del cuerpo del Home. Mismo dato que
 *  `PromoBanner`, tabla aparte: ver el docstring de `content.Anuncio`. */
export interface Anuncio {
  id: number;
  imagen_url: string | null;
  imagen_movil_url?: string | null;
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
  etiqueta: string;
  titulo: string;
  texto: string;
  cta_texto: string;
  cta_href: string;
  orden: number;
  activo: boolean;
}

export interface Testimonio {
  id: number;
  nombre: string;
  rol: string;
  texto: string;
  estrellas: number;
  /** Foto de quien opina; sin ella se muestran sus iniciales. */
  foto_url?: string | null;
  orden: number;
  activo: boolean;
}

export interface TrustBadge {
  id: number;
  tipo: "insignia" | "estadistica";
  icono: "leaf" | "truck" | "shield" | "users";
  valor: string;
  etiqueta: string;
  orden: number;
  activo: boolean;
}

export interface BeneficioComercial {
  id: number;
  icono: "truck" | "clock" | "package" | "wallet" | "headset" | "check" | "shield" | "users" | "leaf" | "sprout" | "droplet" | "shopping-bag" | "apple" | "badge-check" | "handshake" | "headphones" | "user-check";
  titulo: string;
  texto: string;
  /** Si hay imagen, la tienda la muestra en lugar del ícono. */
  imagen_url?: string | null;
  orden: number;
  activo: boolean;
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
  activo: boolean;
  fecha_creacion: string;
}

export interface Estadisticas {
  caja_hoy: number;
  eficiencia: number;
  ventas_mes: number;
  crecimiento_mensual: number;
  ventas_anio: number;
  progreso_meta: number;
  pedidos_pendientes: number;
  /** Productos escritos a mano por clientes que esperan aprobación. */
  productos_por_revisar?: number;
  total_clientes: number;
  total_productos: number;
  total_categorias: number;
  total_usuarios: number;
  ventas_7dias: { labels: string[]; data: number[] };
  top_productos: { nombre: string; cantidad: number }[];
  productos_por_categoria: { categoria: string; total: number }[];
  actividad_reciente: { tipo: string; msj: string }[];
  ultimos_pedidos: {
    id: number;
    cliente: string;
    estado: string;
    total: string;
    num_items: number;
    fecha: string;
  }[];
}

export interface ReportePedidoFila {
  id: number;
  fecha: string;
  cliente: string;
  estado: string;
  num_items: number;
  total: string;
}

export interface ReporteVentas {
  desde: string;
  hasta: string;
  total_ventas: number;
  total_pedidos: number;
  ticket_promedio: number;
  total_unidades_vendidas: number;
  clientes_nuevos: number;
  ventas_por_dia: { labels: string[]; data: number[] };
  ventas_por_categoria: { categoria: string; total: number }[];
  top_productos: { nombre: string; cantidad: number; total: number }[];
  pedidos: ReportePedidoFila[];
}

/** Estados reales de `Pedido` (backend/apps/orders/models.py). */
export type EstadoPedido = "PENDIENTE" | "EDITADO" | "CERRADO" | "IMPRESO" | "ENTREGADO";

/**
 * `/admin/stats/panel/`: todo lo del dashboard para un período, calculado en
 * el backend. Venta = pedido ENTREGADO; "anterior" = los mismos días justo
 * antes del período.
 */
export interface Archivo {
  id: number;
  url: string | null;
  nombre_original: string;
  texto_alternativo: string;
  tipo: "IMAGEN" | "VIDEO" | "DOCUMENTO";
  content_type: string;
  tamano: number;
  ancho: number | null;
  alto: number | null;
  /** Vacío: no se diagnosticó (video, PDF, SVG o subido antes del optimizador). */
  calidad: "" | "BUENA" | "ACEPTABLE" | "BAJA";
  /** `{}` cuando no hay diagnóstico. */
  diagnostico: Partial<DiagnosticoImagen>;
  /** Bytes tal como se subió, antes de optimizarlo. */
  tamano_original: number | null;
  fecha_creacion: string;
  subido_por_nombre: string;
}

/** Lo que dice el optimizador del backend (apps/media/optimizador.py). */
export interface DiagnosticoImagen {
  calidad: "BUENA" | "ACEPTABLE" | "BAJA";
  pixelada: boolean;
  ampliada: boolean;
  ancho: number;
  alto: number;
  ancho_efectivo: number;
  alto_efectivo: number;
  bloque: number | null;
  motivos: string[];
  recomendacion: string;
}

export interface Notificacion {
  id: number;
  tipo: "PEDIDO_NUEVO" | "CLIENTE_NUEVO" | "PRODUCTO_PERSONALIZADO" | "SISTEMA";
  titulo: string;
  mensaje: string;
  enlace: string;
  leida: boolean;
  fecha_creacion: string;
}
