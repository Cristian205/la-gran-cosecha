# Restaurantes en Kryon X — Análisis funcional y técnico

> Estado: propuesta para revisión, antes de escribir código.
> Alcance: sitio público, menú del día, pedidos por QR en mesa, panel, cocina,
> roles, SEO y despliegue.

---

## 0. La decisión que ordena todo lo demás

**El restaurante no es un proyecto nuevo. Es Kryon X con un preset
«Restaurante» y tres módulos contratables nuevos.**

El encargo pide que «el menú público, los QR, las mesas, los pedidos y la
cocina compartan una misma fuente de información». Kryon X ya es esa fuente
para La Gran Cosecha y para los demás negocios. Si construyéramos otra
plataforma, tendríamos dos catálogos, dos sistemas de pedidos, dos sistemas de
usuarios y dos SEO, que es justo lo contrario de lo que se pide.

Además, la arquitectura ya tiene una regla que este diseño respeta
(`business/capacidades.py`, y un test la vigila):

> Se ramifica sobre **capacidades y módulos**, nunca sobre el sector.

Por eso ningún modelo se llama `Mesa` ni `Cocinero`, y no aparece ningún
`if sector == "restaurante"`. Los datos nombran («Mesa», «Cocina») y el código
pinta. Es el mismo criterio con el que ya se diseñaron `reservations.Recurso` y
el registro de paneles del POS.

### Lo que ya existe y se reutiliza

| Necesidad del encargo | Pieza existente | Cambio que necesita |
|---|---|---|
| Restaurante, sede, dominio propio | `tenancy.Tenant`, `Domain`, `inventory.Ubicacion` (sede) | Ninguno |
| Usuarios, login seguro | `accounts.Usuario`, login OTP + JWT | Ninguno |
| Roles y permisos por negocio | `tenancy.Membership` (rol + lista de permisos) y `accounts/permisos.py` | Roles nuevos y plantillas de permisos (§6) |
| Catálogo de platos, categorías, precios, fotos | `catalog.Categoria`, `Producto`, `PresentacionProducto`, `HistorialPrecio` | Opciones/adicionales, ingredientes y etiquetas (§4.1) |
| Mesas | `reservations.Recurso` (con `zona`, `capacidad`, `ubicacion`) | Pasa a ser la tabla común de mesas para reservas **y** QR |
| Pedido con precio congelado | `orders.Pedido`, `DetallePedido.nombre_congelado / precio_unitario` | Canal `MESA`, número del día, opciones congeladas |
| Trazabilidad del pedido | `orders.EventoPedido`, `HistorialDetallePedido` | Tipos de evento nuevos |
| Cobro y cuadre de caja | `pos.Venta`, `Turno`, `Pago`, paneles del POS | Un panel nuevo, «Cuenta de mesa» (sin tocar `apps.pos`) |
| Sitio público SSR, SEO, sitemap, robots | `frontend/tienda` (Next.js), `storefront` (bloques, temas, plantillas) | Bloques nuevos y la ruta `/m/[token]` |
| Promociones y campañas | `content.OfertaProducto`, `PromoBanner`, `Anuncio`, bloques `campana-*` | Ninguno; se reutilizan |
| Imágenes externas optimizadas | `media` + Cloudflare R2 + `optimizador.py` | Ninguno |
| Dashboard y estadísticas | `orders/stats.py`, `analitica.py`, `PerfilNegocio.dashboard` | Tarjetas nuevas: cocina y platos |
| Panel instalable en tablet | Rama actual `feature/panel-app-instalable` (PWA) | La pantalla de cocina se aprovecha de ella |

### Lo que falta y es nuevo

1. **`menus`**: menús fechados o recurrentes, con su precio, cupo y horario.
2. **`servicio_qr`**: los QR de mesa, las sesiones de mesa y el borrador del pedido.
3. **`preparacion`**: las comandas, las estaciones (cocina, bar) y sus estados.
4. **`tiempo_real`**: infraestructura de WebSockets (Django Channels + Redis).
   Hoy el panel refresca cada cierto tiempo (`setInterval` en `Layout.tsx`).

---

## 1. Arquitectura general

```mermaid
flowchart LR
  subgraph Cliente["Cliente en la mesa (móvil)"]
    QR[Escanea QR] --> T
  end

  subgraph Vercel
    T["tienda (Next.js SSR)<br/>sitio público + /m/[token]"]
    P["admin-panel (React + Vite, PWA)<br/>panel + /cocina"]
  end

  subgraph Railway
    API["Django + DRF (ASGI)<br/>HTTP + WebSocket"]
    R[(Redis<br/>channel layer)]
    DB[(PostgreSQL)]
  end

  R2[(Cloudflare R2<br/>imágenes)]

  T -- "REST (clave de servidor + dominio → tenant)" --> API
  P -- "REST con JWT" --> API
  P <-- "WebSocket /ws/panel/ (ticket)" --> API
  API --> DB
  API <--> R
  API --> R2
  T -. "imágenes" .-> R2
```

**Responsabilidades.**

- **`tienda`** renderiza en el servidor el sitio del restaurante, que se indexa.
  La ruta `/m/[token]` es la experiencia de mesa: no se indexa y no entra al
  sitemap.
- **`admin-panel`** atiende a los administradores y, en la ruta `/cocina`, a la
  pantalla de comandas a pantalla completa. No es una tercera aplicación, porque
  comparte login, permisos y PWA con el panel.
- **API** es la única fuente de verdad. Valida precios, cupos, vigencia del
  menú, permisos y transiciones de estado. El frontend solo muestra.
- **Tiempo real.** Los eventos se emiten con `transaction.on_commit`, de modo que
  nunca se notifica algo que luego se revierte. El personal recibe eventos por
  WebSocket. El comensal consulta el estado de su pedido por *polling* ligero
  (§1.2).

### 1.1 Dependencias entre módulos

El sentido de las dependencias importa. Las flechas van del módulo que importa
al que es importado:

```
servicio_qr ──▶ menus ──▶ catalog
     │            
     ├────────▶ orders ◀── preparacion
     ├────────▶ reservations.Recurso
     └────────▶ pos.paneles  (registra «Cuenta de mesa»)
tiempo_real ◀── (todos publican eventos a través de él)
```

`orders`, `pos` y `catalog` no importan ninguno de los módulos nuevos. Se puede
no contratar QR ni cocina y el resto sigue intacto. Es la misma prueba que ya
pasó `reservations` respecto del POS.

### 1.2 Tiempo real: qué se usa y por qué

| Quién | Mecanismo | Razón |
|---|---|---|
| Cocina, panel de pedidos, dashboard | **WebSocket** (Channels). Grupos `t{tenant}:preparacion:{estacion}` y `t{tenant}:panel` | Requisito: los pedidos nuevos aparecen sin recargar |
| Comensal viendo «su pedido» | **Polling** cada 8 s a un endpoint barato | Es anónimo, de bajo volumen y de vida corta. Un socket público abierto por mesa añade superficie de ataque sin aportar nada perceptible |

Hay tres reglas para que la cocina **no pierda pedidos**:

1. Cada evento lleva un cursor monótono (el `id` del evento de la comanda).
2. Al reconectar, el cliente pide `GET /api/preparacion/comandas/?desde=<cursor>`.
   El WebSocket acelera, pero la verdad siempre es REST.
3. Si el socket cae, se vuelve a polling cada 10 s y se muestra un indicador
   «Sin conexión en vivo».

**Autenticación del socket.** No se pone el JWT en la URL, porque queda en los
logs. El panel pide `POST /api/tiempo-real/ticket/`, que devuelve un ticket de
un solo uso con 30 s de vida guardado en Redis, y abre
`wss://api…/ws/panel/?ticket=…`. El consumidor valida el ticket, la pertenencia
activa y el permiso antes de unirse a un grupo.

**Infraestructura.** Para esto hace falta:

- Pasar de `gunicorn config.wsgi` a `gunicorn -k uvicorn.workers.UvicornWorker config.asgi`.
- Un servicio Redis en Railway.
- `channels` y `channels-redis` en `requirements.txt`.

`config/asgi.py` ya existe.

---

## 2. Estructura de carpetas

Solo se listan las carpetas nuevas o las que cambian.

```
backend/
├─ apps/
│  ├─ menus/                    NUEVO · menús del día y recurrentes
│  │  ├─ models.py              Menu, ItemMenu
│  │  ├─ vigencia.py            ¿qué menú rige ahora en esta sede? (zona horaria del negocio)
│  │  ├─ operaciones.py         publicar, pausar, finalizar, duplicar, reservar_cupo, liberar_cupo
│  │  ├─ serializers.py · views.py · urls.py · admin.py
│  │  └─ migrations/
│  ├─ servicio_qr/              NUEVO · QR de mesa, sesiones y borradores
│  │  ├─ models.py              PuntoQR, SesionMesa, Borrador, LineaBorrador
│  │  ├─ tokens.py              generación y rotación de tokens
│  │  ├─ operaciones.py         abrir_sesion, editar_borrador, confirmar (transacción única)
│  │  ├─ imagenes.py            QR en PNG/SVG con logo y texto; plantilla PDF
│  │  ├─ paneles.py             panel del POS «Cuenta de mesa»
│  │  ├─ throttles.py           límites por sesión e IP
│  │  └─ serializers.py · views_publicas.py · views.py · urls.py
│  ├─ preparacion/              NUEVO · comandas y estaciones
│  │  ├─ models.py              Estacion, Comanda, LineaComanda
│  │  ├─ maquina.py             transiciones permitidas (una sola tabla)
│  │  ├─ operaciones.py         crear_desde_pedido, transicionar
│  │  ├─ metricas.py            tiempos p50/p90 por estación y franja
│  │  └─ serializers.py · views.py · urls.py
│  ├─ tiempo_real/              NUEVO · Channels
│  │  ├─ consumers.py           PanelConsumer
│  │  ├─ tickets.py             emisión y validación de tickets
│  │  ├─ publicar.py            publicar(tenant, canal, evento), siempre en on_commit
│  │  └─ routing.py
│  ├─ catalog/                  + GrupoOpciones, Opcion, ProductoGrupoOpciones; campos del plato
│  ├─ orders/                   + canal MESA, numero_dia, contexto, DetallePedido.opciones, estado CANCELADO
│  ├─ accounts/permisos.py      + módulos Menús, Mesas y QR, Cocina; PLANTILLAS_DE_ROL
│  ├─ tenancy/models.py         + roles COCINA, MESERO, CAJERO, SUPERVISOR
│  ├─ business/                 + preset «Restaurante» (migración de datos), capacidad nueva
│  └─ billing/migrations/       + productos «menus», «pedidos-mesa», «cocina»
├─ config/asgi.py               ProtocolTypeRouter (http + websocket)
└─ tests/
   ├─ test_menus.py
   ├─ test_pedido_mesa.py
   ├─ test_pedido_mesa_concurrencia.py   (marcado postgres)
   ├─ test_cocina.py
   ├─ test_permisos_restaurante.py
   └─ test_tiempo_real.py

frontend/tienda/src/
├─ app/
│  ├─ m/[mesa]/[token]/page.tsx entrada del QR: resuelve la mesa por el token y redirige al menú
│  ├─ mesa/                     experiencia de mesa (noindex)
│  │  ├─ page.tsx               menú del día con barra de pedido
│  │  ├─ plato/[slug]/page.tsx  detalle con opciones
│  │  ├─ pedido/page.tsx        revisión del borrador y confirmación
│  │  └─ pedido/[numero]/page.tsx  estado del pedido confirmado
│  ├─ menu-del-dia/page.tsx     versión pública e indexable (sin pedir)
│  └─ api/mesa/…                route handlers: cookie de borrador + clave de servidor
├─ bloques/
│  ├─ MenuDelDia.tsx            bloque nuevo del motor
│  ├─ PlatosDestacados.tsx      bloque nuevo, con tratamiento visual distinto
│  ├─ HorariosUbicacion.tsx     bloque nuevo
│  └─ (Galeria, BannerPromocional, campañas… ya existen)
├─ componentes/mesa/
│  ├─ TarjetaPlato.tsx · SelectorOpciones.tsx · BarraPedido.tsx
│  ├─ HojaPedido.tsx · LineaPedido.tsx · ConfirmacionPedido.tsx
│  └─ EstadoPedido.tsx
└─ estado/borradorMesa.ts       espejo local del borrador del servidor

frontend/admin-panel/src/
├─ pages/
│  ├─ menus/                    MenusPage (calendario), EditorMenu, DuplicarMenu
│  ├─ mesas/                    MesasPage (plano por zona), QrMesa, ImprimirQR
│  ├─ cocina/                   CocinaPage (pantalla completa), TarjetaComanda, HistorialCocina
│  ├─ orders/                   + filtro canal «Mesa», vista en tablero
│  ├─ products/                 + pestaña «Opciones y adicionales», ingredientes, etiquetas
│  └─ dashboard/                + tarjetas: cocina, platos más vendidos, menús publicados
├─ tiempoReal/
│  ├─ cliente.ts                socket + ticket + reconexión + recuperación con cursor
│  └─ useCanal.ts               hook de suscripción
└─ sidebarConfig.ts             entradas condicionadas por módulo y permiso
```

---

## 3. Diagrama de base de datos

Solo se muestran las tablas que participan en el flujo de restaurante. Las
marcadas con ★ son nuevas y las demás ya existen. Todas las de negocio heredan
de `ModeloConTenant`.

```mermaid
erDiagram
  TENANT ||--o{ UBICACION : "sedes"
  TENANT ||--o{ MEMBERSHIP : "personal"
  USUARIO ||--o{ MEMBERSHIP : ""

  CATEGORIA ||--o{ PRODUCTO : ""
  PRODUCTO ||--o{ PRESENTACION : "porciones/tamaños"
  PRODUCTO ||--o{ PRODUCTO_GRUPO_OPCIONES : "★"
  GRUPO_OPCIONES ||--o{ PRODUCTO_GRUPO_OPCIONES : "★"
  GRUPO_OPCIONES ||--o{ OPCION : "★"

  UBICACION ||--o{ MENU : "★ por sede"
  MENU ||--o{ ITEM_MENU : "★"
  PRESENTACION ||--o{ ITEM_MENU : "★ plato reutilizable"

  UBICACION ||--o{ RECURSO : "mesas"
  RECURSO ||--|| PUNTO_QR : "★ token permanente"
  RECURSO ||--o{ SESION_MESA : "★ una ABIERTA a la vez"
  SESION_MESA ||--o{ BORRADOR : "★ uno por dispositivo"
  BORRADOR ||--o{ LINEA_BORRADOR : "★"
  ITEM_MENU ||--o{ LINEA_BORRADOR : "★"
  BORRADOR |o--o| PEDIDO : "★ al confirmar"
  SESION_MESA |o--o| VENTA : "★ cuenta cobrada"

  PEDIDO ||--o{ DETALLE_PEDIDO : "precio y opciones congelados"
  PEDIDO ||--o{ EVENTO_PEDIDO : "trazabilidad"
  PEDIDO ||--o{ COMANDA : "★ una por estación"
  ESTACION ||--o{ COMANDA : "★"
  COMANDA ||--o{ LINEA_COMANDA : "★ sin precios"
  DETALLE_PEDIDO ||--o{ LINEA_COMANDA : "★"
  CATEGORIA }o--o{ ESTACION : "★ enrutamiento"

  TURNO ||--o{ VENTA : ""
  VENTA ||--o{ LINEA_VENTA : ""
```

**Por qué el borrador no es un `Pedido`.** Un pedido sin confirmar no es un
pedido. Si viviera en `orders.Pedido` con estado `BORRADOR`, cada consulta de
estadísticas, cada listado del panel y cada alerta tendrían que excluirlo, y
basta con que una lo olvide para que el dashboard cuente pedidos que nadie
hizo. El borrador vive en `servicio_qr` y se convierte en `Pedido` en una sola
transacción al confirmar. El estado «Borrador» que pide el encargo existe, pero
en su sitio.

**Por qué la comanda no es el `Pedido`.** `Pedido.estado` ya tiene un
significado comercial (`PENDIENTE`, `EDITADO`, `CERRADO`, `ENTREGADO`,
`IMPRESO`) que usan los mayoristas. El ciclo de cocina (aceptado, en
preparación, listo) es otro eje. Además, un pedido con bebida y plato va a dos
estaciones con tiempos distintos. Por eso: un pedido tiene una o varias
comandas, y cada comanda tiene su propio estado.

---

## 4. Modelos Django propuestos

Es código orientativo: muestra campos, restricciones y reglas. Los nombres
siguen las convenciones del repositorio.

### 4.1 `catalog`: el plato

```python
# --- Producto: campos nuevos (todos opcionales y con valor por defecto) -----
class Producto(ModeloConTenant):
    ...
    #: Lista corta y cerrada para que la tienda la pinte con un estilo propio.
    #: «Más vendido» NO está aquí: se calcula a partir de las ventas (analitica.py).
    #: Marcarlo a mano sería una promesa que nadie verifica.
    ETIQUETAS = ("recomendado", "nuevo", "picante", "vegetariano", "vegano", "sin_gluten")
    etiquetas = models.JSONField(default=list, blank=True)
    ingredientes = models.JSONField(default=list, blank=True)   # ["arroz", "pollo", …]
    alergenos = models.JSONField(default=list, blank=True)
    destacado = models.BooleanField(default=False)               # «Platos destacados»


# --- Opciones: acompañamientos, adicionales, términos de cocción ------------
class GrupoOpciones(ModeloConTenant):
    """«Acompañamiento», «Término de la carne», «Adicionales».
    Es genérico a propósito: a una boutique le sirve para «Grabado» y a una
    pizzería para «Ingredientes extra». No hay nada de restaurante en el esquema."""
    nombre = models.CharField(max_length=80)
    minimo = models.PositiveSmallIntegerField(default=0)   # 1 = obligatorio
    maximo = models.PositiveSmallIntegerField(default=1)   # 1 = elegir uno
    orden = models.PositiveIntegerField(default=0)
    activo = models.BooleanField(default=True)
    # CheckConstraint: maximo >= minimo y maximo >= 1


class Opcion(ModeloConTenant):
    grupo = models.ForeignKey(GrupoOpciones, on_delete=models.CASCADE, related_name="opciones")
    tenant_heredado_de = "grupo"
    nombre = models.CharField(max_length=80)
    precio_extra = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    #: Si la opción consume algo que se inventaría (una gaseosa adicional).
    presentacion = models.ForeignKey("catalog.PresentacionProducto", null=True, blank=True,
                                     on_delete=models.PROTECT)
    activo = models.BooleanField(default=True)
    orden = models.PositiveIntegerField(default=0)


class ProductoGrupoOpciones(ModeloConTenant):
    producto = models.ForeignKey(Producto, on_delete=models.CASCADE, related_name="grupos_opciones")
    grupo = models.ForeignKey(GrupoOpciones, on_delete=models.PROTECT)
    tenant_heredado_de = "producto"
    orden = models.PositiveIntegerField(default=0)
    # UniqueConstraint(producto, grupo)
```

### 4.2 `menus`

```python
class Menu(ModeloConTenant):
    """
    Lo que se puede pedir en una franja. Sirve para dos casos con una sola tabla:

      DIARIO      «Almuerzo del martes 3», con fecha.
      RECURRENTE  «Carta», «Desayunos», con días de la semana y sin fecha.

    Sin el tipo recurrente, un restaurante con carta fija tendría que crear un
    menú cada día, y la primera mañana que lo olvide no podría vender nada.

    «Finalizar automáticamente» NO es una tarea programada: la vigencia se
    calcula (vigencia.py) a partir de fecha, días y horario. Una tarea que no
    corre deja un menú abierto, y un cálculo no tiene ese fallo.
    """
    class Tipo(models.TextChoices):
        DIARIO = "DIARIO", "Del día"
        RECURRENTE = "RECURRENTE", "Recurrente"

    class Estado(models.TextChoices):
        BORRADOR = "BORRADOR", "Borrador"       # no se ve
        PUBLICADO = "PUBLICADO", "Publicado"    # se ve dentro de su horario; con fecha futura = «programado»
        PAUSADO = "PAUSADO", "Pausado"          # se ve, pero no se puede pedir
        FINALIZADO = "FINALIZADO", "Finalizado" # cierre manual antes de la hora

    ubicacion = models.ForeignKey("inventory.Ubicacion", null=True, blank=True,
                                  on_delete=models.PROTECT, related_name="menus")  # sede; null = todas
    nombre = models.CharField(max_length=120)
    descripcion = models.CharField(max_length=500, blank=True)
    imagen = models.ImageField(upload_to=ruta_menu, blank=True, null=True)
    tipo = models.CharField(max_length=12, choices=Tipo.choices, default=Tipo.DIARIO)
    fecha = models.DateField(null=True, blank=True)              # DIARIO
    dias_semana = models.JSONField(default=list, blank=True)     # RECURRENTE: [0..6]
    hora_inicio = models.TimeField()
    hora_fin = models.TimeField()
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.BORRADOR)
    prioridad = models.PositiveSmallIntegerField(default=0)       # si dos rigen a la vez, el mayor va primero
    duplicado_de = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL)
    publicado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                      on_delete=models.SET_NULL, related_name="+")
    fecha_publicacion = models.DateTimeField(null=True, blank=True)
    # clean(): DIARIO exige fecha; RECURRENTE exige dias_semana; hora_fin > hora_inicio


class ItemMenu(ModeloConTenant):
    """Un plato del catálogo dentro de un menú. El plato es el mismo en todos los
    menús; aquí cambian el precio, el cupo y la disponibilidad del día."""
    menu = models.ForeignKey(Menu, on_delete=models.CASCADE, related_name="items")
    tenant_heredado_de = "menu"
    presentacion = models.ForeignKey("catalog.PresentacionProducto", on_delete=models.PROTECT)
    precio = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)  # null = precio de catálogo
    cupo = models.PositiveIntegerField(null=True, blank=True)      # null = sin límite
    vendidos = models.PositiveIntegerField(default=0)              # lo mueven solo operaciones.*
    agotado = models.BooleanField(default=False)                   # interruptor manual de cocina
    descripcion = models.CharField(max_length=300, blank=True)     # sobrescribe la del catálogo para hoy
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["menu", "presentacion"], name="menus_item_unico"),
            models.CheckConstraint(condition=Q(cupo__isnull=True) | Q(vendidos__lte=F("cupo")),
                                   name="menus_no_sobrevender"),
        ]

    @property
    def precio_vigente(self):
        return self.precio if self.precio is not None else self.presentacion.precio_unitario
```

**Reservar cupo sin sobrevender.** La reserva se hace con un `UPDATE`
condicional dentro de la transacción de confirmación:

```python
filas = ItemMenu.objects.filter(
    pk=item.pk, agotado=False,
).filter(Q(cupo__isnull=True) | Q(vendidos__lte=F("cupo") - cantidad)
).update(vendidos=F("vendidos") + cantidad)
if filas == 0:
    raise Agotado(item)   # → 409 con la lista de platos que ya no alcanzan
```

Con dos clientes peleando por el último plato, uno gana y el otro recibe un
409 claro. La `CheckConstraint` es la segunda red de seguridad. Cancelar una
comanda devuelve el cupo con la operación inversa.

### 4.3 `servicio_qr`

```python
class PuntoQR(ModeloConTenant):
    """
    El QR impreso de una mesa. Es PERMANENTE: lo que cambia cada día es el menú,
    no el código. Va en una tabla aparte de `Recurso` para poder ROTAR el token
    (porque alguien fotografió el QR, por ejemplo) sin tocar la mesa ni su
    historial.
    """
    recurso = models.OneToOneField("reservations.Recurso", on_delete=models.CASCADE,
                                   related_name="punto_qr")
    tenant_heredado_de = "recurso"
    #: secrets.token_urlsafe(16): 128 bits, opaco. Es lo ÚNICO que identifica
    #: la mesa.
    token = models.CharField(max_length=32, unique=True, db_index=True)
    activo = models.BooleanField(default=True)
    rotado_en = models.DateTimeField(null=True, blank=True)

    def url(self, dominio):
        # https://restaurante.com/m/mesa-4/Xk9…
        # El tramo `mesa-4` es `Recurso.codigo`: sirve para que una persona lea
        # la URL y sepa de qué mesa es, y para revisar las impresiones. El
        # servidor NO lo usa para identificar la mesa (ver §7.4).
        return f"https://{dominio}/m/{self.recurso.codigo}/{self.token}"


class SesionMesa(ModeloConTenant):
    """La mesa «abierta»: desde el primer escaneo hasta que se cobra o caduca.
    Varios comensales de la misma mesa comparten la sesión."""
    class Estado(models.TextChoices):
        ABIERTA = "ABIERTA", "Abierta"
        CERRADA = "CERRADA", "Cerrada"

    recurso = models.ForeignKey("reservations.Recurso", on_delete=models.PROTECT, related_name="sesiones")
    tenant_heredado_de = "recurso"
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.ABIERTA)
    abierta_en = models.DateTimeField(auto_now_add=True)
    ultima_actividad = models.DateTimeField(auto_now=True)
    cerrada_en = models.DateTimeField(null=True, blank=True)
    cerrada_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name="+")
    venta = models.ForeignKey("pos.Venta", null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        constraints = [models.UniqueConstraint(
            fields=["recurso"], condition=Q(estado="ABIERTA"),
            name="servicio_una_sesion_abierta_por_mesa")]


class Borrador(ModeloConTenant):
    """
    El carrito de UN dispositivo dentro de la sesión de la mesa. Cada comensal
    tiene el suyo para que dos personas editando a la vez no se pisen. Cada
    confirmación es una «ronda»: un pedido.

    Es además la llave anti doble clic: confirmar pasa el borrador de BORRADOR a
    CONFIRMADO bajo `select_for_update`. Un segundo clic encuentra CONFIRMADO y
    devuelve EL MISMO pedido, sin crear otro.
    """
    class Estado(models.TextChoices):
        BORRADOR = "BORRADOR", "Borrador"
        CONFIRMADO = "CONFIRMADO", "Confirmado"
        ABANDONADO = "ABANDONADO", "Abandonado"

    sesion = models.ForeignKey(SesionMesa, on_delete=models.CASCADE, related_name="borradores")
    tenant_heredado_de = "sesion"
    #: SHA-256 del secreto que viaja en una cookie httpOnly. El secreto en claro
    #: no se guarda en la base de datos.
    clave_hash = models.CharField(max_length=64, unique=True)
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.BORRADOR)
    nombre_comensal = models.CharField(max_length=60, blank=True)   # opcional: «Ana»
    observaciones = models.CharField(max_length=300, blank=True)
    version = models.PositiveIntegerField(default=1)                 # bloqueo optimista
    pedido = models.OneToOneField("orders.Pedido", null=True, blank=True,
                                  on_delete=models.PROTECT, related_name="borrador_mesa")
    actualizado_en = models.DateTimeField(auto_now=True)


class LineaBorrador(ModeloConTenant):
    borrador = models.ForeignKey(Borrador, on_delete=models.CASCADE, related_name="lineas")
    tenant_heredado_de = "borrador"
    item = models.ForeignKey("menus.ItemMenu", on_delete=models.CASCADE)
    cantidad = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(50)])
    opciones = models.JSONField(default=list, blank=True)   # [opcion_id, …]; se validan contra el grupo
    nota = models.CharField(max_length=200, blank=True)     # «sin cebolla»
```

**El precio NO se guarda en el borrador.** Se muestra calculado. El precio se
congela una sola vez, en `DetallePedido`, en el momento de confirmar. Así, si
el administrador corrige un precio mientras el cliente arma su pedido, el
cliente ve el precio nuevo antes de confirmar, no después.

### 4.4 `orders`: cambios

```python
class Pedido(ModeloConTenant):
    # CANCELADO llega en la fase 6, junto con lo que lo hace seguro: liberar
    # la reserva de inventario y el cupo del menú, y excluirlo de la analítica.
    CANALES = [..., ("MESA", "Mesa (QR)")]
    #: Número corto que se canta en cocina: «pedido 37». Es consecutivo por
    #: negocio y día de operación, y se asigna con un contador bloqueado
    #: (mismo patrón que la numeración de ventas por turno).
    numero_dia = models.PositiveIntegerField(null=True, blank=True)
    fecha_operacion = models.DateField(null=True, blank=True)
    #: Lo que aporta el módulo de origen, igual que `pos.Venta.contexto`:
    #: {"recurso_id": 4, "recurso_nombre": "Mesa 4", "sesion_id": 91}.
    #: orders no sabe qué es una mesa.
    contexto = models.JSONField(default=dict, blank=True)
    # UniqueConstraint(tenant, fecha_operacion, numero_dia) con condición numero_dia no nulo


class DetallePedido(ModeloConTenant):
    ...
    #: Opciones congeladas: [{"grupo": "Acompañamiento", "opcion": "Papa criolla",
    #:                        "precio_extra": "2000.00"}]
    #: precio_unitario YA incluye Σ precio_extra (lo que se cobró por unidad),
    #: así que subtotal, factura y analítica no cambian.
    opciones = models.JSONField(default=list, blank=True)
    # `nota`, `nombre_congelado` y `precio_unitario` ya existen y se reutilizan.
```

### 4.5 `preparacion`

```python
class Estacion(ModeloConTenant):
    """«Cocina», «Bar», «Parrilla». Decide qué pantalla ve cada plato.
    En la fase 1 hay una sola estación y todo va a ella."""
    nombre = models.CharField(max_length=60)
    categorias = models.ManyToManyField("catalog.Categoria", blank=True)  # vacío = recibe lo que no tenga otra estación
    activo = models.BooleanField(default=True)
    orden = models.PositiveIntegerField(default=0)


class Comanda(ModeloConTenant):
    class Estado(models.TextChoices):
        PENDIENTE = "PENDIENTE", "Nuevo"
        ACEPTADA = "ACEPTADA", "Aceptado"
        EN_PREPARACION = "EN_PREPARACION", "En preparación"
        LISTA = "LISTA", "Listo"
        ENTREGADA = "ENTREGADA", "Entregado"
        CANCELADA = "CANCELADA", "Cancelado"

    pedido = models.ForeignKey("orders.Pedido", on_delete=models.PROTECT, related_name="comandas")
    tenant_heredado_de = "pedido"
    estacion = models.ForeignKey(Estacion, on_delete=models.PROTECT, related_name="comandas")
    estado = models.CharField(max_length=16, choices=Estado.choices, default=Estado.PENDIENTE)
    etiqueta_origen = models.CharField(max_length=80)        # «Mesa 4 · Terraza», copiada
    numero = models.PositiveIntegerField()                   # = pedido.numero_dia
    responsable = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name="+")
    recibida_en = models.DateTimeField(auto_now_add=True)
    aceptada_en = models.DateTimeField(null=True, blank=True)
    iniciada_en = models.DateTimeField(null=True, blank=True)
    lista_en = models.DateTimeField(null=True, blank=True)
    entregada_en = models.DateTimeField(null=True, blank=True)
    motivo_cancelacion = models.CharField(max_length=200, blank=True)
    version = models.PositiveIntegerField(default=1)
    # Index(tenant, estacion, estado, recibida_en)


class LineaComanda(ModeloConTenant):
    """Lo que la cocina necesita saber, y nada más: sin precios."""
    comanda = models.ForeignKey(Comanda, on_delete=models.CASCADE, related_name="lineas")
    tenant_heredado_de = "comanda"
    detalle = models.ForeignKey("orders.DetallePedido", on_delete=models.PROTECT)
    nombre = models.CharField(max_length=255)
    cantidad = models.DecimalField(max_digits=10, decimal_places=2)
    opciones = models.JSONField(default=list, blank=True)    # solo nombres
    nota = models.CharField(max_length=255, blank=True)
```

**La máquina de estados** vive en un solo lugar, `maquina.py`:

```python
TRANSICIONES = {
    "PENDIENTE":      {"ACEPTADA", "CANCELADA"},
    "ACEPTADA":       {"EN_PREPARACION", "CANCELADA"},
    "EN_PREPARACION": {"LISTA", "CANCELADA"},
    "LISTA":          {"ENTREGADA"},
    "ENTREGADA":      set(),
    "CANCELADA":      set(),
}
# Quién puede ordenar cada transición (se verifica en el servidor):
PERMISO_POR_DESTINO = {
    "ACEPTADA": "preparacion.change_comanda",
    "EN_PREPARACION": "preparacion.change_comanda",
    "LISTA": "preparacion.change_comanda",
    "ENTREGADA": "preparacion.entregar_comanda",   # mesero o administrador
    "CANCELADA": "preparacion.cancelar_comanda",   # el cocinero NO cancela por defecto
}
```

`operaciones.transicionar(comanda, destino, usuario, version)` hace lo
siguiente:

1. Bloquea la fila.
2. Comprueba la transición, el permiso y la versión. Si la versión no coincide
   devuelve 409, porque alguien la movió antes desde otra tablet.
3. Sella la hora correspondiente.
4. Escribe un `EventoPedido`.
5. Publica el evento en `on_commit`.

---

## 5. Endpoints de la API

Convenciones:

- Los endpoints públicos resuelven el negocio por el dominio, con el mismo
  middleware y la misma clave de servidor que ya usa `tienda`.
- Los endpoints del panel exigen JWT, una pertenencia activa, el módulo
  contratado y un permiso.
- Todos los listados tienen paginación.
- Los errores de negocio devuelven 409 con un `codigo` estable (`AGOTADO`,
  `MENU_NO_VIGENTE`, `MESA_INACTIVA`, `VERSION_DESACTUALIZADA`).

### 5.1 Públicos: sitio y mesa

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/publico/menus/vigentes/?ubicacion=` | Menús que rigen ahora, con sus platos, precio, opciones y disponibilidad |
| GET | `/api/publico/menus/hoy/` | Lo de hoy, incluidos los menús que aún no abren (para la página indexable) |
| GET | `/api/catalog/…` | Carta y detalle de plato (ya existe; se añaden opciones y etiquetas) |
| POST | `/api/publico/mesa/{mesa}/{token}/entrar/` | Resuelve el QR por el token (el tramo `{mesa}` solo se lee, ver §7.4), abre o se une a la sesión y crea el borrador. Devuelve la mesa, la ruta correcta y, la primera vez, la `clave` que el route handler de Next guarda en la cookie httpOnly `kx_mesa` y quita del cuerpo |
| GET | `/api/publico/mesa/` | Todo en una petición: la mesa, los menús de hoy de su sede, el borrador con precios calculados y alertas («ya no hay ajiaco») y las rondas ya enviadas |
| POST | `/api/publico/mesa/lineas/` | Agregar `{item, cantidad, opciones, nota}`. Una línea igual suma cantidad |
| PATCH · DELETE | `/api/publico/mesa/lineas/{id}/` | Cambiar cantidad, opciones o nota · quitar |
| PATCH | `/api/publico/mesa/borrador/` | `nombre_comensal` y `observaciones` |
| POST | `/api/publico/mesa/confirmar/` | `{version}` → 201 `{pedido, pedidos}`. Idempotente: un segundo clic devuelve 200 con el mismo pedido |
| GET | `/api/publico/mesa/pedidos/` | Las rondas de ESTE dispositivo y su estado, para el sondeo (no se expone un código de seguimiento: la cookie ya identifica al comensal) |

El comensal se identifica con la cabecera `X-Mesa-Clave`, que solo pone el servidor de la tienda a partir de la cookie. Throttles: editar `TASA_MESA_EDITAR` (60/min), confirmar `TASA_MESA_CONFIRMAR` (5/min), por dispositivo o por IP del visitante.

### 5.2 Panel: menús y catálogo

| Método | Ruta | Permiso |
|---|---|---|
| GET/POST | `/api/menus/` (filtros `fecha`, `desde`, `hasta`, `estado`, `ubicacion`) | `menus.view_menu` / `menus.change_menu` |
| GET/PATCH/DELETE | `/api/menus/{id}/` | `menus.change_menu` |
| POST | `/api/menus/{id}/publicar/` · `pausar/` · `reanudar/` · `finalizar/` | `menus.change_menu` |
| POST | `/api/menus/{id}/duplicar/` `{fecha}` | `menus.change_menu` |
| GET/POST | `/api/menus/{id}/items/` | `menus.change_menu` |
| PATCH/DELETE | `/api/menus/{id}/items/{item}/` | `menus.change_menu` |
| POST | `/api/menus/items/{item}/agotar/` · `reponer/` | `menus.agotar_item` (también la cocina) |
| CRUD | `/api/catalog/grupos-opciones/` y `/opciones/` | `catalog.change_producto` |

### 5.3 Panel: mesas y QR

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/servicio/mesas/` | Mesas con su QR (se crea la primera vez que se mira) y su estado ahora: `LIBRE`, `ABIERTA`, `CON_PEDIDOS`. `servicio_qr.view_sesionmesa` o `change_puntoqr` |
| POST · PATCH | `/api/servicio/mesas/` · `{id}/` | Crear (el código sale del nombre) y editar. No se borran: se apagan. `servicio_qr.change_puntoqr` |
| POST | `/api/servicio/mesas/{id}/rotar/` · `qr-activo/` `{activo}` | `servicio_qr.change_puntoqr` (en la bitácora `EventoPuntoQR`) |
| GET | `/api/servicio/mesas/{id}/qr/?formato=svg\|png&tamano=` | `servicio_qr.change_puntoqr`. `Cache-Control: no-store`: el token es secreto |
| GET | `/api/servicio/mesas/{id}/historial/` | Sesiones recientes y cambios del QR |
| POST | `/api/servicio/mesas/{id}/cerrar/` | `servicio_qr.change_sesionmesa`. Libera la mesa; en la fase 6 lo hará el POS al cobrar |

La hoja para imprimir (seis tarjetas por carta) se arma en el panel y se imprime desde el navegador; «Guardar como PDF» cubre la plantilla PDF que se había previsto en el servidor.

### 5.4 Panel: pedidos, cocina, dashboard y tiempo real

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/orders/pedidos/?canal=MESA&estado_preparacion=` | `orders.view_pedido` (ya existe; se añaden filtros) |
| POST | `/api/orders/pedidos/{id}/cancelar/` `{motivo}` | `orders.change_pedido`. Cancela las comandas y libera el cupo |
| GET | `/api/preparacion/comandas/?estacion=&estado=&desde=<cursor>` | `preparacion.view_comanda` |
| POST | `/api/preparacion/comandas/{id}/transicion/` `{destino, version, motivo?}` | Según el destino (§4.5) |
| GET | `/api/preparacion/comandas/historial/?fecha=` | `preparacion.view_comanda` |
| CRUD | `/api/preparacion/estaciones/` | `preparacion.change_estacion` |
| GET | `/api/admin/stats/restaurante/?desde=&hasta=&ubicacion=` | `analitica.view_ventas`: ventas, pedidos por estado, platos top, tiempos de cocina |
| GET | `/api/admin/stats/cocina/?fecha=` | `preparacion.view_comanda`: solo tiempos, sin dinero |
| POST | `/api/tiempo-real/ticket/` | Usuario autenticado con pertenencia activa |
| WS | `/ws/panel/?ticket=` → mensajes `{"suscribir": "preparacion:3"}` | Se valida el permiso del canal al suscribir |

**Eventos del socket:**

- `comanda.creada`, `comanda.cambio_estado`
- `item_menu.agotado`, `item_menu.repuesto`
- `mesa.estado`
- `pedido.cancelado`
- `dashboard.tick` (agregado y con *debounce*)

---

## 6. Roles y permisos

### 6.1 Cómo se expresa

Kryon X ya tiene el mecanismo correcto: `Membership.rol` y
`Membership.permisos` (una lista de codenames). `OWNER`, `ADMIN` y `MANAGER`
tienen acceso total, y el resto tiene solo lo que su lista dice. La propuesta
no cambia el mecanismo. Hace tres cosas:

1. **Añadir roles** a `Membership.ROLES`. En la fase 1 entra solo `COCINA`
   (en el panel, «Cocinero»); `MESERO`, `CAJERO` y `SUPERVISOR` se añaden
   cuando un negocio los necesite, porque cada rol se crea cuando tiene quien lo
   use. El rol **nombra** y el permiso **decide**: el servidor nunca pregunta
   `rol == "COCINA"`, pregunta `tiene_permiso(...)`. Al cambiar a un rol con
   plantilla, o desde uno con plantilla, los permisos vuelven a la plantilla
   del rol nuevo.
2. **Añadir plantillas de rol** a `accounts/permisos.py`
   (`PLANTILLAS_DE_ROL = {"COCINA": [...], ...}`). Al crear un cocinero, su
   lista nace con esa plantilla, y el administrador puede ajustarla. Así,
   añadir «Cajero» es una entrada en un diccionario y no una rama de código.
3. **Añadir módulos al catálogo curado:** «Menús», «Mesas y QR», «Cocina» y
   «Estadísticas financieras».

Cada vista del panel declara su permiso con la clase que ya usa el
repositorio. **El frontend oculta lo que no toca, pero quien protege es el
servidor.** Hay un test por rol que recorre los endpoints y espera 403.

**La cocina no recibe precios en ningún caso.** No es que el frontend los
oculte: los serializadores de comanda no tienen campos de dinero. Así no
dependemos de que nadie olvide un `if`.

### 6.2 Matriz

✔ = acceso completo · 👁 = solo lectura · ◐ = parcial (ver nota) · ✖ = sin acceso

| Módulo / acción | Administrador (OWNER/ADMIN/MANAGER) | Cocinero (COCINA) | Mesero* | Cajero* | Supervisor* |
|---|---|---|---|---|---|
| Dashboard financiero (ventas, ingresos) | ✔ | ✖ | ✖ | ◐ ventas de su turno | ✔ |
| Indicadores de cocina (tiempos, en cola) | ✔ | 👁 | 👁 | ✖ | ✔ |
| Usuarios, roles y permisos | ✔ | ✖ | ✖ | ✖ | ✖ |
| Catálogo: platos, categorías, precios, opciones | ✔ | ✖ | 👁 sin costos | 👁 | 👁 |
| Menús del día: crear, publicar, duplicar | ✔ | ✖ | ✖ | ✖ | ✔ |
| Marcar plato agotado / repuesto | ✔ | ✔ | ✔ | ✖ | ✔ |
| Mesas y generación de QR | ✔ | ✖ | 👁 estado | 👁 estado | ✔ |
| Rotar el token de un QR | ✔ | ✖ | ✖ | ✖ | ✖ |
| Pedidos: ver | ✔ | ◐ solo comandas, sin precios | ✔ | ✔ | ✔ |
| Pedidos: cancelar | ✔ | ✖ | ✖ | ✖ | ✔ |
| Comandas: aceptar, preparar, listo | ✔ | ✔ | ✖ | ✖ | ✔ |
| Comandas: entregado | ✔ | ✖ | ✔ | ✖ | ✔ |
| Historial de cocina | ✔ | 👁 | 👁 | ✖ | ✔ |
| Cerrar mesa / cobrar cuenta (POS) | ✔ | ✖ | ✖ | ✔ | ✔ |
| Promociones, campañas, contenido, SEO | ✔ | ✖ | ✖ | ✖ | ✖ |
| Configuración general del negocio | ✔ | ✖ | ✖ | ✖ | ✖ |

\* Los roles futuros solo cuestan su plantilla. Se crean cuando el negocio los
pida, y la tabla muestra que el diseño los admite sin cambios.

### 6.3 Plantilla del cocinero

```python
PLANTILLAS_DE_ROL = {
    "COCINA": [
        "preparacion.view_comanda",
        "preparacion.change_comanda",
        "menus.agotar_item",
    ],
    ...
}
```

Al iniciar sesión, el panel lee los permisos efectivos. Si el usuario solo
tiene permisos de cocina, entra directamente en `/cocina`, sin barra lateral.

---

## 7. Flujos del pedido por QR

### 7.1 Secuencia completa

```mermaid
sequenceDiagram
  autonumber
  actor C as Comensal
  participant T as tienda (Next.js)
  participant A as API
  participant DB as PostgreSQL
  participant K as Cocina (WebSocket)

  C->>T: Escanea https://restaurante.com/m/mesa-4/Xk9…
  T->>A: POST /publico/mesa/mesa-4/Xk9…/sesion/ (dominio → tenant)
  A->>DB: PuntoQR por token Y tenant; mesa activa
  alt token inválido, de otro negocio o mesa inactiva
    A-->>T: 404 / 409 MESA_INACTIVA
    T-->>C: «Este código no está activo. Pide ayuda al personal.»
  else válido
    A->>DB: obtiene o abre SesionMesa (una ABIERTA por mesa) y crea Borrador
    A-->>T: mesa, menú vigente, borrador, secreto
    T-->>C: Set-Cookie kx_borrador (httpOnly) → redirige a /mesa
  end

  loop navegar y armar
    C->>T: agrega, quita, cambia cantidad, opciones, nota
    T->>A: POST/PATCH/DELETE /publico/borrador/lineas
    A->>DB: valida item ∈ menú vigente, opciones ∈ grupo, límites
    A-->>T: borrador con totales recalculados
  end
  Note over C,T: Si recarga la página o vuelve al menú, la cookie<br/>recupera la mesa y el borrador del servidor.

  C->>T: «Revisar pedido» → resumen → «Confirmar»
  T->>A: POST /publico/borrador/confirmar {version}
  A->>DB: BEGIN; SELECT borrador FOR UPDATE
  alt ya CONFIRMADO (doble clic)
    A-->>T: 200 el mismo pedido
  else BORRADOR
    A->>DB: menú vigente y no pausado; reserva el cupo de cada línea (UPDATE condicional)
    alt algún plato no alcanza
      A->>DB: ROLLBACK
      A-->>T: 409 AGOTADO [platos]
      T-->>C: marca las líneas afectadas y deja quitarlas o cambiarlas
    else todo disponible
      A->>DB: Pedido(canal=MESA, numero_dia, contexto) + DetallePedido (precio y opciones congelados)
      A->>DB: Comanda(s) por estación + EventoPedido; borrador → CONFIRMADO
      A->>DB: COMMIT
      A--)K: on_commit → comanda.creada
      A-->>T: 201 {numero: 37, estado: PENDIENTE}
      T-->>C: «Pedido #37 recibido» + estado en vivo
    end
  end

  K->>A: Aceptar / Iniciar / Listo (transicion + version)
  C->>T: polling cada 8 s
  T->>A: GET /publico/pedidos/{codigo}
  A-->>T: «En preparación»
```

Después del paso 21, el comensal puede pedir otra ronda: se crea un borrador
nuevo en la misma sesión.

### 7.2 Estados

```mermaid
stateDiagram-v2
  direction LR
  state "Borrador (servicio_qr)" as B {
    [*] --> BORRADOR
    BORRADOR --> CONFIRMADO: confirmar
    BORRADOR --> ABANDONADO: la sesión se cierra o caduca
  }
  state "Comanda (preparacion)" as K {
    [*] --> PENDIENTE
    PENDIENTE --> ACEPTADA
    ACEPTADA --> EN_PREPARACION
    EN_PREPARACION --> LISTA
    LISTA --> ENTREGADA
    PENDIENTE --> CANCELADA
    ACEPTADA --> CANCELADA
    EN_PREPARACION --> CANCELADA
  }
  CONFIRMADO --> PENDIENTE: crea Pedido + Comanda
```

**Cómo se ven los estados del encargo:**

| Estado del encargo | Dónde vive |
|---|---|
| Borrador | `Borrador.BORRADOR` |
| Pendiente | `Comanda.PENDIENTE` |
| Aceptado | `Comanda.ACEPTADA` |
| En preparación | `Comanda.EN_PREPARACION` |
| Listo | `Comanda.LISTA` |
| Entregado | `Comanda.ENTREGADA` |
| Cancelado | `Comanda.CANCELADA` + `Pedido.CANCELADO` |

Si un pedido tiene varias estaciones, el panel muestra el estado más atrasado
de sus comandas.

### 7.3 Cierre de la mesa

```mermaid
flowchart LR
  A[Mesa con pedidos entregados] --> B[Cajero abre el POS]
  B --> C["Panel «Cuenta de mesa»<br/>elige la sesión abierta"]
  C --> D["Carga las líneas de los pedidos de la sesión"]
  D --> E["Cobra: Venta.contexto =<br/>{sesion_id, recurso_id}"]
  E --> F[SesionMesa → CERRADA<br/>borradores abiertos → ABANDONADO]
  F --> G[El siguiente escaneo abre una sesión nueva]
```

### 7.4 Controles de seguridad del flujo

| Riesgo | Control |
|---|---|
| Cambiar la mesa desde la URL | La URL lleva el número de mesa (`/m/mesa-4/Xk9…`) para que se pueda leer, pero la mesa la decide **solo el token** (opaco, 128 bits). Si alguien cambia `mesa-4` por `mesa-7` con el mismo token, sigue en la mesa 4: el servidor responde con la mesa real y la tienda reescribe la URL a la correcta. Si cambia el token, cae en 404. Después del escaneo, ninguna petición envía `mesa_id` |
| Mesa renombrada después de imprimir el QR | Como el número de la URL no identifica nada, los QR impresos siguen funcionando aunque la mesa pase de «4» a «Terraza 4». Al rotar el token se imprime un QR nuevo con el código actual de la mesa |
| Usar el token de un negocio en el dominio de otro | El token se busca dentro del tenant que resuelve el dominio. Si es de otro negocio, 404. Se añade a `test_aislamiento` |
| Usar el borrador de otro dispositivo | Secreto en cookie httpOnly y SameSite=Lax. En la base de datos solo se guarda su hash |
| QR fotografiado y usado desde fuera del local | La sesión caduca tras N minutos sin actividad. La comanda nace `PENDIENTE` y la cocina la acepta. Se puede rotar el token. Opcional: capacidad `pedido_requiere_aceptacion` |
| Pedir un plato agotado o de un menú no vigente | Se valida al editar **y** de nuevo dentro de la transacción de confirmación |
| Doble clic o doble envío | La transición del borrador se hace con bloqueo. Es idempotente y devuelve el mismo pedido |
| Precio manipulado en el cliente | El cliente nunca envía precios. Se calculan y se congelan en el servidor |
| Abuso de los endpoints públicos | Throttles de DRF por sesión e IP (editar: 60/min; confirmar: 5/min). Máximo 50 unidades por línea y 30 líneas por borrador |
| Dos tablets moviendo la misma comanda | Campo `version` con bloqueo optimista; la segunda recibe 409 y refresca |
| Operaciones administrativas sin rastro | `EventoPedido`, `HistorialPrecio` y la auditoría existente se extienden a menús (publicar, pausar, cambiar precio o cupo) y a QR (rotar, desactivar) |

---

## 8. Propuesta visual: sitio público

**Principios:**

- La fotografía manda.
- Una sola acción principal por pantalla.
- En la mesa se usa con el pulgar y una sola mano.

El sitio no se programa página por página. Es una **plantilla del motor**
(`storefront`) con un tema propio, de modo que cada restaurante cambia orden,
colores y textos desde el panel.

### 8.1 Inicio (sitio indexable)

```
┌───────────────────────────────────────────────┐
│ [logo]  Menú  Promociones  Ubicación   [WhatsApp]│
├───────────────────────────────────────────────┤
│                                               │
│      FOTO A SANGRE DEL PLATO / DEL LOCAL      │
│      «Cocina de mercado, todos los días»      │
│      [ Ver el menú de hoy ]  [ Reservar ]     │
│                                               │
├───────────────────────────────────────────────┤
│ HOY · Almuerzo 12:00–15:30          ver todo →│
│ ┌──────┐ ┌──────┐ ┌──────┐   (carrusel)       │
│ │ foto │ │ foto │ │ foto │                    │
│ │Ajiaco│ │Bandeja││Sopa  │                    │
│ │$18.000│$22.000 │Agotado│                    │
│ └──────┘ └──────┘ └──────┘                    │
├───────────────────────────────────────────────┤
│ DESTACADOS  (tarjeta grande, foto 4:5,        │
│ texto sobre degradado, etiqueta «Plato de la  │
│ semana»: se ve distinta a la grilla normal)   │
├───────────────────────────────────────────────┤
│ Categorías: Desayunos · Almuerzos · Bebidas…  │
│ Promociones (bloques campana-* existentes)    │
│ Galería (bloque Galeria existente)            │
│ Horario + mapa + contacto + redes             │
└───────────────────────────────────────────────┘
                                   [💬] flotante
```

### 8.2 Experiencia en la mesa (`/mesa`, móvil)

```
┌─────────────────────────┐   ┌─────────────────────────┐   ┌─────────────────────────┐
│ Mesa 4 · Terraza        │   │ ←          [foto 16:9]  │   │ Tu pedido · Mesa 4      │
│ Almuerzo · hasta 15:30  │   │ Bandeja paisa  $22.000  │   │ ─────────────────────── │
│ [Entradas][Fuertes][Beb]│   │ Frijol, arroz, chicha-  │   │ 2× Bandeja paisa  44.000│
│ ┌─────────────────────┐ │   │ rrón, huevo, arepa…     │   │    + Aguacate      4.000│
│ │      FOTO 4:3       │ │   │ Acompañamiento (elige 1)│   │    «sin cebolla»   [−][+]│
│ │ Bandeja paisa       │ │   │ ○ Arepa  ● Patacón      │   │ 1× Limonada        6.000│
│ │ ★ Recomendado       │ │   │ Adicionales (hasta 3)   │   │ ─────────────────────── │
│ │ $22.000   [ + ]     │ │   │ ☑ Aguacate      +2.000  │   │ Observaciones ______    │
│ └─────────────────────┘ │   │ Nota: sin cebolla_____  │   │ Total          $54.000  │
│ ┌─────────────────────┐ │   │                         │   │                         │
│ │ Ajiaco  · Quedan 3  │ │   │  [−] 2 [+]              │   │ [ Confirmar pedido ]    │
│ └─────────────────────┘ │   │ [Agregar · $48.000]     │   │  Seguir viendo el menú  │
├─────────────────────────┤   └─────────────────────────┘   └─────────────────────────┘
│ Ver pedido (3) $54.000 ▸│ ← barra fija, siempre visible
└─────────────────────────┘
          ▼ al confirmar
┌─────────────────────────┐
│        ✓  #37           │
│   Pedido recibido       │
│ ●──●──○──○              │
│ Recibido · Aceptado ·   │
│ Preparando · Listo      │
│ [ Pedir algo más ]      │
└─────────────────────────┘
```

**Detalles que marcan la diferencia:**

- La barra «Ver pedido» está siempre presente y se anima suavemente al agregar.
- «Quedan 3» aparece solo cuando el cupo es bajo.
- Los platos agotados se ven en gris y no se pueden agregar. Si un plato se
  agota mientras está en el borrador, la línea se marca y se ofrece quitarla.
- No se pide registro, nombre ni teléfono. El nombre del comensal es opcional,
  para que el mesero sepa a quién llevar cada plato.
- Botón visible «Llamar al mesero» (sugerido para una fase posterior).

### 8.3 SEO y marketing

Mucho de esto ya lo resuelve `tienda`:

- SSR.
- `sitemap.ts` y `robots.ts`.
- Metadatos por producto y categoría.
- Contenido SEO editable (PR #49 y #50).
- Imágenes optimizadas.

Lo nuevo es:

- JSON-LD `Restaurant`, con `servesCuisine`, `openingHoursSpecification`,
  `hasMenu`, `acceptsReservations` y `address`.
- JSON-LD `Menu` → `MenuSection` → `MenuItem` (con `offers`) en
  `/menu-del-dia` y en la carta.
- Open Graph por plato: la foto del plato a 1200×630 y el botón «Compartir por
  WhatsApp» (`wa.me/?text=` con la URL del plato).
- `/m/*` y `/mesa/*` con `noindex`, fuera del sitemap y con `Disallow` en
  `robots`.
- Google Analytics 4 y la verificación de Search Console configurables por
  negocio. Eventos: `ver_plato`, `agregar_al_pedido`, `confirmar_pedido`
  (sin datos personales).
- Campañas como «plato de la semana», «almuerzo especial» o «descuento» con
  `OfertaProducto`, `Anuncio`, `PromoBanner` y los bloques `campana-*`, que ya
  existen. No se crea un sistema de promociones paralelo.

---

## 9. Propuesta visual: panel administrativo y cocina

### 9.1 Dashboard

```
┌──────────┬─────────────────────────────────────────────────────────────┐
│ Kryon X  │ Hoy · Sede Centro ▾                         🔔  Dani ▾      │
│          ├─────────────────────────────────────────────────────────────┤
│ Inicio   │ [Pedidos 84] [Pendientes 3] [En prep. 6] [Listos 2] [Ventas │
│ Pedidos  │  $3.4M ▲12%]  ← tarjetas que se actualizan en vivo           │
│ Cocina   │ ┌──────────────────────────────┐ ┌────────────────────────┐ │
│ Menús    │ │ Ventas por hora (hoy vs. la  │ │ Platos más vendidos    │ │
│ Mesas    │ │ media de los mismos días)    │ │ 1 Bandeja      ███ 31  │ │
│ Carta    │ │                              │ │ 2 Ajiaco       ██  22  │ │
│ Caja     │ └──────────────────────────────┘ └────────────────────────┘ │
│ Promos   │ ┌──────────────────────────────┐ ┌────────────────────────┐ │
│ Usuarios │ │ Cocina: espera p50 7m, p90   │ │ Mesas: ▣▣□▣□□▣□ 5/8    │ │
│ Ajustes  │ │ 16m · ▲ a las 13:00          │ │ Menú del día: publicado│ │
│          │ └──────────────────────────────┘ │ 2 platos agotados      │ │
└──────────┴──────────────────────────────────┴────────────────────────┘
```

Las tarjetas se declaran en `PerfilNegocio.dashboard`, como ya hace el motor.
El preset «Restaurante» trae este orden por defecto.

### 9.2 Editor del menú del día

Es un calendario semanal donde cada día tiene sus menús, con chips de estado
(Borrador / Programado / Publicado / Pausado). Dentro de un menú:

- Una tabla de platos con foto, precio editable, cupo con barra de vendidos e
  interruptor de agotado.
- Un botón «Agregar del catálogo» con buscador.
- Acciones arriba: **Duplicar a otra fecha**, **Publicar** y **Pausar**.
- Una vista previa en móvil al lado, tal como la verá el comensal.

### 9.3 Mesas y QR

Es un plano por zona: cada mesa es una tarjeta coloreada según su ocupación
(libre / armando / con pedidos / por cobrar). Cada tarjeta tiene las acciones
«Ver QR», «Historial» y «Desactivar».

Para imprimir, hay una hoja con la plantilla elegida (1, 4, 6 u 8 por hoja),
con el logo en el centro del QR (corrección de errores H), el nombre de la mesa
debajo y el texto «Escanea para ver el menú y pedir». El número de mesa también
va dentro del propio código (`/m/mesa-4/…`), así que una impresión se puede
comprobar escaneándola, sin depender de la etiqueta de papel. Se descarga en PNG, SVG o
PDF.

### 9.4 Pantalla de cocina (tablet horizontal)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ COCINA                  ● En vivo     🔊 Sonido activado     13:42       │
├──────────────────────┬──────────────────────┬────────────────────────────┤
│ NUEVOS (2)           │ EN PREPARACIÓN (4)   │ LISTOS (1)                 │
│ ┌──────────────────┐ │ ┌──────────────────┐ │ ┌────────────────────────┐ │
│ │ #37 · Mesa 4  2m │ │ │ #33 · Mesa 1 ▓14m│ │ │ #31 · Mesa 6        ✓  │ │
│ │ 2 Bandeja paisa  │ │ │ 1 Ajiaco         │ │ │ esperando al mesero    │ │
│ │   + Aguacate     │ │ │ ⚠ ALÉRGICO MANÍ  │ │ └────────────────────────┘ │
│ │   ✎ sin cebolla  │ │ │                  │ │                            │
│ │ 1 Limonada       │ │ │ [   LISTO   ]    │ │                            │
│ │ [  ACEPTAR  ]    │ │ └──────────────────┘ │                            │
│ └──────────────────┘ │                      │                            │
└──────────────────────┴──────────────────────┴────────────────────────────┘
```

- Los botones miden al menos 56 px y tienen un solo verbo: **Aceptar**,
  **Iniciar** y **Listo**. Deshacer está disponible durante 5 s.
- El tiempo transcurrido cambia de color: verde hasta 10 min, ámbar hasta 20 y
  rojo después. Los umbrales se configuran.
- Las notas y alergias van en un recuadro de alto contraste. No se muestran
  precios.
- Un pedido nuevo entra con animación y sonido. Los navegadores exigen un gesto
  para reproducir audio, así que al iniciar el turno se toca «Activar sonido».
- La pantalla no se apaga (*Wake Lock API*) y la app es instalable (PWA de la
  rama actual).
- Arriba hay un indicador de conexión. Si se pierde el socket, la pantalla pasa
  a polling y lo dice.
- Cada estación puede tener su propia pantalla. Con un solo cocinero se puede
  usar «modo simple»: Aceptar e Iniciar en un solo toque.

### 9.5 Lenguaje visual

- Se usa el sistema de temas existente (`storefront/tema.py`) en el sitio y
  `theme/` en el panel.
- **Panel:** fondo claro y neutro, un color de acento por negocio, tarjetas con
  radio de 12 px y sombras suaves. Los estados usan colores semánticos fijos:
  ámbar para pendiente, azul para en preparación, verde para listo, gris para
  entregado y rojo para cancelado.
- **Cocina:** tema oscuro por defecto (menos deslumbramiento) y tipografía
  grande. Se lee a un metro de distancia.
- **Movimiento:** 150–250 ms con `ease-out`, y se respeta
  `prefers-reduced-motion`.

---

## 10. Plan de implementación por fases

Cada fase termina en algo que se puede usar, con tests verdes y desplegado
detrás de su módulo contratable. Nada queda a medias en producción: el módulo
no se vende hasta que su fase está completa.

| Fase | Contenido | Criterio de salida |
|---|---|---|
| **0. Decisiones** (este documento) | Validar §11. Revisar `orders/inventario.py` (riesgo de doble descuento, §11), la zona horaria del negocio y la auditoría existente | Documento aprobado |
| **1. Base de datos y permisos** ✅ | Modelos de `menus`, `servicio_qr`, `preparacion` (con RLS); extensiones de `catalog` y `orders`; rol `COCINA` y su plantilla; productos de `billing` en `BORRADOR` | Migraciones reversibles. Tests de modelo, de máquina de estados y de roles (`tests/test_restaurante_fase1.py`). El test de «no ramificar por sector» sigue verde. Los módulos se añaden al preset «Restaurante» cuando pasen a `ACTIVO`, y la capacidad `pedido_requiere_aceptacion` llega en la fase 5 junto con la función que la lee |
| **2. Catálogo y sitio público** ✅ | Ficha del plato (etiquetas, ingredientes, alérgenos, destacado) y grupos de opciones, en la API y en el editor del panel (visible solo con Menús en el plan). Vigencia calculada de menús y `GET /api/menus/publico/hoy/` (se adelantó de la fase 3). Bloques `menu-del-dia`, `platos-destacados` y `horarios-ubicacion`. Plantilla «Restaurante», enlazada al preset. `/menu-del-dia` indexable, con JSON-LD `Menu` y en el sitemap | `tests/test_restaurante_fase2.py`. La galería de varias fotos por plato pasa a la fase 7 (marketing), junto con el Open Graph por plato |
| **3. Menús del día (panel)** ✅ | Sección «Menús» del panel: calendario semanal (los recurrentes aparecen en cada día que rigen), editor con pestañas Platos / Datos / Historial. Publicar, pausar, reanudar y finalizar por operaciones con la fila bloqueada; duplicar a otra fecha (también la única forma de reofrecer uno finalizado); precio y cupo por plato guardados al salir del campo; agotar/reponer con su propio permiso (la cocina agota, no cambia precios). Auditoría en `EventoMenu`, con el valor de antes y después | `tests/test_restaurante_fase3.py`: transiciones, publicar sin platos o en un día pasado (409), duplicar sin lo vendido, el cupo no baja de lo vendido, un plato con ventas no se quita, 403 sin el módulo |
| **4. QR y pedido en mesa** ✅ | Panel «Mesas y QR»: una tarjeta por mesa (la misma tabla `Recurso` de reservas) con su estado (libre, armando pedido, con pedidos y total), su QR generado en el servidor con `segno` (SVG para imprenta, PNG), cambiar código (rotar) y desactivar con bitácora en `EventoPuntoQR`, liberar la mesa e imprimir una hoja con todos los QR (desde el navegador: «Guardar como PDF» reemplaza a la plantilla PDF del servidor). Tienda: `/m/<mesa>/<token>` es un route handler que abre la sesión, guarda la clave en la cookie httpOnly `kx_mesa` y redirige a `/mesa`, una sola página con hojas inferiores (elegir opciones, revisar y enviar) y el estado de cada ronda con sondeo cada 8 s. Confirmación en una transacción: cupo por `UPDATE` condicional, reserva de inventario como la tienda, `Pedido` con número del día, `DetallePedido` con precio del menú más adicionales congelado y comandas por estación (si el negocio tiene «Cocina»). La cookie identifica al DISPOSITIVO: tras confirmar, la siguiente ronda abre un borrador nuevo en la misma mesa. Una mesa sin pedidos caduca a los `MESA_MINUTOS_INACTIVIDAD` | `tests/test_restaurante_fase4.py` (30): la mesa la decide el token, token de otro negocio 404, opciones validadas, menú pausado, precio congelado, idempotencia, versión vieja, el último plato para uno solo, todo o nada, inventario, otra ronda, caducidad, rotar, imagen, permisos. `test_restaurante_fase4_concurrencia.py` (`postgres`): dos confirmaciones a la vez por el último plato |
| **5. Tiempo real y cocina** ✅ | Backend por ASGI (Gunicorn con workers de Uvicorn, el mismo servicio de Railway) con Channels y Redis (`REDIS_URL`; sin ella, capa en memoria, válida solo con un proceso). App `tiempo_real`: ticket de 60 s firmado, pedido con el JWT, WebSocket `/ws/panel/`, canales `cocina`, `mesas` y `menus` por negocio, con el mismo módulo y permisos que su pantalla. Los mensajes son AVISOS («la comanda 41 cambió») y cada pantalla vuelve a pedir sus datos por la API: el socket no es una puerta lateral y al reconectar se recarga todo (sustituye a la recuperación por cursor). Pantalla `/cocina` a pantalla completa: cuatro columnas, filtro por estación, minutos con aviso a los 10 y 20, sonido al llegar algo nuevo, Wake Lock, botones que decide el servidor y panel «Platos agotados». Transiciones con la fila bloqueada y `version`; entregar la última comanda descuenta el inventario y deja el pedido ENTREGADO. Capacidad `pedido_requiere_aceptacion` (encendida por defecto). Quien solo tiene permisos de cocina entra directo a `/cocina`. Cancelar comandas queda para la fase 6, con la devolución del cupo | `tests/test_restaurante_fase5.py` (20): aceptar por defecto y sin aceptación, reparto por estación, la cocina no recibe ningún dato de dinero, ciclo completo, saltos y cancelación rechazados, dos tablets (409), el cocinero no entrega, inventario al entregar, una de dos estaciones, ticket vencido o alterado, el socket sin ticket se cierra (4401), solo escucha quien puede, el aviso de un negocio no llega a otro, HTTP por ASGI |
| **6. Panel operativo y cierre** | Pedidos con filtro «Mesa» y tablero, cancelación con liberación de cupo, plano de mesas en vivo, panel POS «Cuenta de mesa», dashboard del restaurante | Ciclo completo: escanear → pedir → cocinar → entregar → cobrar → la mesa queda libre |
| **7. Marketing y SEO** | JSON-LD Restaurant/Menu, OG por plato, compartir por WhatsApp, GA4 y Search Console por negocio, eventos de analítica | Rich Results Test sin errores. `/mesa` excluida del índice |
| **8. Pruebas y producción** | Pruebas de carga (hora punta: 30 mesas confirmando a la vez), seguridad (OWASP en los endpoints públicos), responsive (360 px, tablet, escritorio), ensayo en un restaurante piloto, copias de seguridad verificadas con una restauración | Checklist de despliegue firmado y un piloto real sin incidencias graves durante una semana |

El orden sigue el del encargo, con una excepción deliberada: **la cocina va
antes que el panel operativo completo**. Un pedido confirmado que nadie ve en
la cocina no sirve, y el piloto puede funcionar con cocina y QR antes de tener
el dashboard pulido.

---

## 11. Decisiones tomadas

Validadas antes de empezar la fase 1.

1. **Pago.** Se cobra al final en caja, con el POS y el panel «Cuenta de
   mesa». El pago desde el móvil queda fuera de esta versión.
2. **Varios comensales por mesa.** Un borrador por dispositivo y una ronda
   (un pedido) por cada confirmación. La cuenta es de la mesa.
3. **Aceptación humana.** Toda comanda pasa por «Aceptar» por defecto
   (capacidad `pedido_requiere_aceptacion`, que llega en la fase 5).
4. **Inventario.** Verificado: un pedido *reserva* existencias al crearse y la
   caja *descuenta* al cobrar. El pedido de mesa sigue el camino de la tienda
   (reserva al confirmar y consume al entregar), y la «Cuenta de mesa» del POS
   solo cobra, **sin mover inventario**. Esto se prueba en la fase 6.
5. **Hosting del backend.** Railway, con Redis para los WebSockets. Desde la
   fase 5 el mismo servicio corre por ASGI (`gunicorn config.asgi:application`
   con `uvicorn_worker.UvicornWorker`). Para activarlo: añadir un Redis al
   proyecto de Railway y pasar su URL al backend como `REDIS_URL`. Sin Redis
   todo sigue funcionando, pero con varios workers un aviso solo llega a los
   sockets de su mismo proceso.
6. **Zona horaria.** Hoy es global (`TIME_ZONE = "America/Bogota"`), y alcanza
   para restaurantes en Colombia. La zona por negocio se añade cuando haya un
   cliente fuera de esa zona horaria.
7. **Varias fotos por plato.** `media.Archivo` es una biblioteca y el producto
   tiene una sola imagen. La galería por producto pasa a la fase 7, con el Open
   Graph por plato: las dos son la misma pieza (qué foto representa al plato).
8. **QR por mesa.** Cada mesa tiene su propio QR, con URL
   `/m/<codigo-de-mesa>/<token>`. El número de la URL se puede leer, pero la
   mesa la identifica solo el token.
9. **Auditoría.** Hoy solo existe la de pedidos (`EventoPedido`). La de
   menús (publicar, pausar, cambiar precio o cupo) y la de QR (rotar,
   desactivar) entra con sus operaciones, en las fases 3 y 4.
