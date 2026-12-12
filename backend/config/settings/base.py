"""
Configuración base compartida por todos los entornos.
Los valores sensibles y específicos de entorno se leen de variables de entorno
(.env) mediante django-environ. Ver .env.example.
"""
from datetime import timedelta
from pathlib import Path

import environ

# BASE_DIR apunta a backend/
BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env(
    DEBUG=(bool, False),
)

# Lee un archivo .env ubicado en backend/.env si existe
environ.Env.read_env(BASE_DIR / ".env")

# ==========================================================================
# SEGURIDAD
# ==========================================================================
SECRET_KEY = env("DJANGO_SECRET_KEY", default="unsafe-dev-key-change-me")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])

# ==========================================================================
# APLICACIONES
# ==========================================================================
DJANGO_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.humanize",
]

THIRD_PARTY_APPS = [
    "rest_framework",
    "rest_framework_simplejwt",
    "corsheaders",
    "django_filters",
]

LOCAL_APPS = [
    "apps.common",
    "apps.tenancy",
    "apps.billing",
    "apps.business",
    "apps.accounts",
    "apps.catalog",
    "apps.inventory",
    "apps.orders",
    "apps.pos",
    "apps.reservations",
    "apps.delivery",
    "apps.logistica",
    "apps.contact",
    "apps.content",
    "apps.storefront",
    "apps.notifications",
    "apps.mensajeria",
    "apps.media",
    # Restaurantes (ver docs/restaurantes). Van al final: dependen de los de
    # arriba y ninguno de los de arriba depende de ellos.
    "apps.menus",
    "apps.servicio_qr",
    "apps.preparacion",
    "apps.tiempo_real",
    "apps.compra",
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

# ==========================================================================
# MIDDLEWARE
# ==========================================================================
MIDDLEWARE = [
    # Primero de todos: responde /healthz sin validar el host ni tocar la base
    # de datos. Ver config/health.py.
    "config.health.HealthzMiddleware",
    # Mantiene `settings` al día con las credenciales guardadas desde el panel.
    "apps.billing.secretos.IntegracionesMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.tenancy.middleware.TenantMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.accounts.middleware.ForzarCambioPasswordMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# ==========================================================================
# BASE DE DATOS (PostgreSQL)
# ==========================================================================
DATABASES = {
    "default": env.db("DATABASE_URL")
}
# Conexiones persistentes por defecto: la base vive en Supabase y abrir una
# conexión nueva (TCP + TLS + autenticación contra el pooler) costaba varios
# viajes de red en CADA petición — en la tienda, cada tanda del catálogo. Con
# 60 s cada worker de Gunicorn reutiliza la suya, y `CONN_HEALTH_CHECKS`
# descarta la que el pooler haya cerrado entretanto en vez de fallar la
# petición. El modo transacción (6543) lo vuelve a apagar más abajo.
DATABASES["default"]["CONN_MAX_AGE"] = env.int("DB_CONN_MAX_AGE", default=60)
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True

# El pooler de Supabase en transaction mode (puerto 6543) reparte la MISMA
# conexión de servidor entre peticiones distintas, así que no puede sostener ni
# conexiones persistentes ni cursores del lado del servidor: los dos dependen
# de un estado que ya no le pertenece a nadie. Se corrige aquí en vez de en el
# .env porque olvidarlo no da un error claro, da resultados que se mezclan.
if str(DATABASES["default"].get("PORT")) == "6543":
    DATABASES["default"]["CONN_MAX_AGE"] = 0
    DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = True

if DATABASES["default"].get("ENGINE", "").endswith("postgresql"):
    _opciones_bd = DATABASES["default"].setdefault("OPTIONS", {})
    # Sin tope, psycopg espera lo que tarde el TCP del sistema (minutos) cuando
    # el host no responde: `migrate` se queda colgado y el despliegue muere por
    # el healthcheck sin un solo error en los registros. Así falla en segundos
    # y con el motivo a la vista.
    _opciones_bd.setdefault("connect_timeout", env.int("DB_CONNECT_TIMEOUT", default=10))
    # Supabase acepta TLS pero no lo exige por defecto. Si la URL no dice nada,
    # se exige: las credenciales viajan por internet público hasta el pooler.
    if str(DATABASES["default"].get("HOST", "")).endswith((".supabase.com", ".supabase.co")):
        _opciones_bd.setdefault("sslmode", "require")

# ==========================================================================
# MODELO DE USUARIO PERSONALIZADO
# ==========================================================================
AUTH_USER_MODEL = "accounts.Usuario"

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

# ==========================================================================
# INTERNACIONALIZACIÓN
# ==========================================================================
LANGUAGE_CODE = "es-co"
TIME_ZONE = "America/Bogota"
USE_I18N = True
USE_TZ = True

# ==========================================================================
# ARCHIVOS ESTÁTICOS Y MEDIA
# ==========================================================================
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = "/media/"
MEDIA_ROOT = env("MEDIA_ROOT", default=str(BASE_DIR / "media"))

# Imágenes subidas (apps/media/optimizador.py): se reducen a este lado máximo
# y se guardan en WebP con esta calidad. Los PNG pasan a WebP sin pérdida; si
# son fotos (el sin pérdida pesaría megas), con pérdida a la calidad ALTA.
IMAGENES_LADO_MAXIMO = env.int("IMAGENES_LADO_MAXIMO", default=2000)
IMAGENES_CALIDAD_WEBP = env.int("IMAGENES_CALIDAD_WEBP", default=80)
IMAGENES_CALIDAD_WEBP_ALTA = env.int("IMAGENES_CALIDAD_WEBP_ALTA", default=90)

# WhiteNoise: sirve estáticos comprimidos en producción sin depender de nginx.
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"
    },
}

# --------------------------------------------------------------------------
# Cloudflare R2 para los archivos subidos (media)
# --------------------------------------------------------------------------
# R2 habla el protocolo de S3, asi que se usa el backend S3 de django-storages.
# Solo se activa si estan las cuatro credenciales: sin ellas todo sigue
# guardandose en disco local, que es lo que se quiere en desarrollo.
R2_ACCOUNT_ID = env("R2_ACCOUNT_ID", default="")
R2_ACCESS_KEY_ID = env("R2_ACCESS_KEY_ID", default="")
R2_SECRET_ACCESS_KEY = env("R2_SECRET_ACCESS_KEY", default="")
R2_BUCKET_NAME = env("R2_BUCKET_NAME", default="")
# Dominio publico del bucket: el subdominio r2.dev que activa Cloudflare, o un
# dominio propio conectado al bucket. Sin el hay que firmar cada URL.
R2_PUBLIC_URL = env("R2_PUBLIC_URL", default="")
# Prefijo dentro del bucket. Mantiene las claves como media/categorias/foo.jpg,
# igual que las rutas que ya hay guardadas en la base de datos.
R2_LOCATION = env("R2_LOCATION", default="media")

USE_R2 = all([R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME])

if USE_R2:
    from botocore.config import Config as _BotoConfig

    _r2_dominio = R2_PUBLIC_URL.replace("https://", "").replace("http://", "").rstrip("/")

    STORAGES["default"] = {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": R2_BUCKET_NAME,
            "access_key": R2_ACCESS_KEY_ID,
            "secret_key": R2_SECRET_ACCESS_KEY,
            "endpoint_url": f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
            # R2 no tiene regiones al estilo AWS, pero boto3 exige uno.
            "region_name": "auto",
            "location": R2_LOCATION,
            # R2 no implementa las ACL de S3: mandar una da error. El acceso
            # publico se concede en el panel de Cloudflare, no por objeto.
            "default_acl": None,
            "querystring_auth": not bool(_r2_dominio),
            "custom_domain": _r2_dominio or None,
            # Sin esto un archivo con nombre repetido pisaria al anterior.
            "file_overwrite": False,
            "client_config": _BotoConfig(
                signature_version="s3v4",
                # boto3 >= 1.36 anade checksums CRC32 que R2 rechaza con
                # "not implemented". Se calculan solo cuando el API los exige.
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        },
    }

    # Con dominio publico las URLs las construye el propio storage; MEDIA_URL
    # se deja coherente para el codigo que aun lo consulte.
    if _r2_dominio:
        MEDIA_URL = f"https://{_r2_dominio}/{R2_LOCATION}/"

# ==========================================================================
# MULTIEMPRESA (TENANCY)
# ==========================================================================
# Permite elegir el negocio con la cabecera X-Tenant. Solo para desarrollo y
# tests: sin la comprobacion de pertenencia que trae la fase 4, en produccion
# seria un cambio de negocio a voluntad. Ver apps/tenancy/middleware.py.
TENANCY_ACEPTA_CABECERA = env.bool("TENANCY_ACEPTA_CABECERA", default=False)

# Qué negocio es cada panel administrativo, por el hostname desde el que se
# sirve: `host=slug,host=slug`. Solo vale para LEER sin sesión —la pantalla de
# acceso pide el logo, el color y el fondo antes de que haya token—; con
# sesión manda el negocio del JWT. Hace falta porque el panel llama al backend
# directamente, así que el `Host` de la petición es el de Render y no dice de
# qué negocio es. Ver `_tenant_del_origen` en apps/tenancy/middleware.py.
TENANCY_ORIGENES_PANEL = env.dict(
    "TENANCY_ORIGENES_PANEL",
    default={"panel-administrativo-la-gran-cosech.vercel.app": "la-gran-cosecha"},
)

# Clave compartida con el servidor de la tienda (Next.js). Ese servidor
# renderiza la pagina del visitante y pide el catalogo del negocio que toca,
# pero llama desde su propio host, asi que el Host no lo identifica. La clave
# distingue esa llamada de servidor a servidor de cualquiera hecha desde un
# navegador. Vacia = desactivada. NUNCA debe llegar al cliente.
TENANCY_CLAVE_SERVIDOR = env("TENANCY_CLAVE_SERVIDOR", default="")

#: Cuántas cédulas puede consultar un visitante de la tienda por minuto (ver
#: `orders.vistas_tienda.ConsultaClienteThrottle`). Quien busca su propio
#: historial usa dos o tres; quien prueba cédulas ajenas, cientos.
TASA_CONSULTA_CLIENTE = env("TASA_CONSULTA_CLIENTE", default="10/min")

# Pedido en la mesa (apps.servicio_qr). Cuánto puede tocar el borrador un
# mismo dispositivo y cuántas veces puede confirmar, y tras cuánto tiempo sin
# actividad una mesa SIN pedidos se da por abandonada (el siguiente que se
# siente no hereda el borrador del anterior).
TASA_MESA_EDITAR = env("TASA_MESA_EDITAR", default="60/min")
TASA_MESA_CONFIRMAR = env("TASA_MESA_CONFIRMAR", default="5/min")

# La compra directa, por visitante: crear pedidos, y mirar tarifas o el
# estado del pago (la confirmación pregunta seguido mientras el banco responde).
TASA_COMPRA_CREAR = env("TASA_COMPRA_CREAR", default="12/min")
TASA_COMPRA_LEER = env("TASA_COMPRA_LEER", default="60/min")
MESA_MINUTOS_INACTIVIDAD = env.int("MESA_MINUTOS_INACTIVIDAD", default=180)

# Tiempo real (apps.tiempo_real): el WebSocket del panel.
#
# Con REDIS_URL, los avisos viajan por Redis y llegan a TODOS los procesos (un
# aviso emitido por el worker 1 lo recibe el socket abierto en el worker 2).
# Sin Redis se usa la capa en memoria, que solo sirve con un proceso: vale para
# desarrollo y para la suite, no para producción con varios workers.
ASGI_APPLICATION = "config.asgi.application"
REDIS_URL = env("REDIS_URL", default="")
if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {"hosts": [REDIS_URL], "capacity": 1500, "expiry": 30},
        }
    }
else:
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ==========================================================================
# DJANGO REST FRAMEWORK
# ==========================================================================
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
    "DEFAULT_PAGINATION_CLASS": "apps.common.pagination.DefaultPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_FILTER_BACKENDS": (
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ),
}

# ==========================================================================
# SIMPLE JWT
# ==========================================================================
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        minutes=env.int("JWT_ACCESS_MINUTES", default=30)
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        days=env.int("JWT_REFRESH_DAYS", default=1)
    ),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": False,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}

# ==========================================================================
# CORS
# ==========================================================================
def origenes(nombre, defecto):
    """
    Una lista de orígenes leída del entorno, normalizada.

    `env.list` parte por comas y no toca nada más, así que
    `A, https://b.com/` da un espacio delante del segundo y una barra al final.
    Las dos cosas son inválidas para `django-cors-headers`, que lo comprueba en
    el arranque —`corsheaders.E014`— y tumba el despliegue entero antes de
    servir la primera petición.

    Y eso es lo que pasó: el backend llevaba días sin desplegarse por una barra
    de más en una variable de Render, mientras se buscaba el fallo en la tienda.
    El síntoma no se parecía en nada a la causa.

    Un origen es esquema + host + puerto y nada más. Se recorta lo que sobra en
    vez de rechazarlo: quien pega una URL desde la barra del navegador la pega
    con la barra final, y esa es la forma normal de escribirla.
    """
    limpios = []
    for bruto in env.list(nombre, default=defecto):
        origen = bruto.strip().rstrip("/")
        if origen and origen not in limpios:
            limpios.append(origen)
    return limpios


#: La tienda NO necesita estar aquí. Sus llamadas salen del servidor de Next,
#: no del navegador, así que no hay origen que comprobar; lo que la acredita es
#: `TENANCY_CLAVE_SERVIDOR`. Los que van aquí son los paneles.
CORS_ALLOWED_ORIGINS = origenes(
    "CORS_ALLOWED_ORIGINS",
    [
        "http://localhost:5173",  # storefront (Vite)
        "http://localhost:5174",  # admin-panel (Vite)
    ],
)
CSRF_TRUSTED_ORIGINS = origenes(
    "CSRF_TRUSTED_ORIGINS",
    ["http://localhost:5173", "http://localhost:5174"],
)

# ==========================================================================
# CORREO (OTP administrativo)
# ==========================================================================
EMAIL_BACKEND = env(
    "EMAIL_BACKEND",
    default="django.core.mail.backends.console.EmailBackend",
)
EMAIL_HOST = env("EMAIL_HOST", default="smtp.gmail.com")
EMAIL_PORT = env.int("EMAIL_PORT", default=587)
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
def _sin_comillas(valor: str) -> str:
    """
    Quita las comillas que envuelven un valor, si las lleva.

    `django-environ` las quita al leer un archivo `.env`, pero NO al leer una
    variable de entorno de verdad. Y en el panel de Render se escribe

        DEFAULT_FROM_EMAIL="Seguridad Kryon X <hola@ejemplo.com>"

    con las comillas puestas, porque es como se escribe en un `.env` y en un
    shell. Ahi sobreviven, y entonces `parseaddr` interpreta TODA la cadena
    como la direccion —remitente `Seguridad Kryon X <hola@ejemplo.com>`, sin
    arroba util— y Brevo la rechaza con un 400 que solo aparece en los
    registros del servidor.

    Se recorta aqui y no se rechaza porque escribirlas es lo natural: el error
    es de la herramienta, no de quien la usa.
    """
    valor = valor.strip()
    for comilla in ('"', "'"):
        if len(valor) >= 2 and valor.startswith(comilla) and valor.endswith(comilla):
            return valor[1:-1].strip()
    return valor


DEFAULT_FROM_EMAIL = _sin_comillas(
    env("DEFAULT_FROM_EMAIL", default="Seguridad Kryon X <no-reply@kryonx.local>")
)
EMAIL_TIMEOUT = 15

# Identidad de los correos GENERALES de la plataforma (código de acceso,
# restablecer contraseña, aviso de cambio). Son de Crafteech, no de cada
# negocio: la marca de un cliente nunca aparece en ellos. Los correos propios
# de un negocio (si se agregan) siguen usando su StoreSettings.
#
# El logo vive en apps/accounts/static/correo/ y lo sirve WhiteNoise desde el
# propio backend: una URL pública HTTPS, sin depender del bucket de media. Si
# el backend cambia de dominio, basta con definir CORREO_PLATAFORMA_LOGO_URL.
CORREO_PLATAFORMA = {
    "nombre": env("CORREO_PLATAFORMA_NOMBRE", default="Crafteech"),
    "sitio": env("CORREO_PLATAFORMA_SITIO", default="www.crafteech.com"),
    "logo_url": env(
        "CORREO_PLATAFORMA_LOGO_URL",
        default="https://api.crafteech.com/static/correo/crafteech-logo.png",
    ),
}

# Clave de la API de Brevo. Si esta puesta, produccion envia por HTTPS en vez
# de SMTP (ver prod.py): Render bloquea los puertos SMTP salientes.
BREVO_API_KEY = env("BREVO_API_KEY", default="")
# Clave con la que se cifran las credenciales guardadas desde el panel. Sin ella
# se deriva de SECRET_KEY: definirla aparte permite rotar SECRET_KEY sin perderlas.
INTEGRACIONES_CLAVE = env("INTEGRACIONES_CLAVE", default="")

# ==========================================================================
# WHATSAPP (apps.mensajeria) — Meta Cloud API con Twilio de respaldo
# ==========================================================================
# Las credenciales son de la PLATAFORMA y viven solo aquí, nunca en la base.
# Lo de cada negocio (su Phone number ID, su remitente de Twilio, sus
# plantillas y a quién alertar) se configura desde el panel.
# Guía completa: backend/WHATSAPP.md
META_WHATSAPP_TOKEN = _sin_comillas(env("META_WHATSAPP_TOKEN", default=""))
META_APP_SECRET = _sin_comillas(env("META_APP_SECRET", default=""))
META_WEBHOOK_VERIFY_TOKEN = _sin_comillas(env("META_WEBHOOK_VERIFY_TOKEN", default=""))
META_GRAPH_VERSION = env("META_GRAPH_VERSION", default="v21.0")
TWILIO_ACCOUNT_SID = _sin_comillas(env("TWILIO_ACCOUNT_SID", default=""))
TWILIO_AUTH_TOKEN = _sin_comillas(env("TWILIO_AUTH_TOKEN", default=""))
# URL pública del webhook de Twilio (estado de entrega). Sin ella Twilio no
# avisa si el mensaje se entregó o falló.
TWILIO_STATUS_CALLBACK_URL = env("TWILIO_STATUS_CALLBACK_URL", default="")
# Base pública con la que Twilio llama (https://api.tudominio.com). Hace falta
# detrás de un proxy para validar la firma con la URL correcta.
TWILIO_WEBHOOK_BASE_URL = env("TWILIO_WEBHOOK_BASE_URL", default="")
# Indicativo para teléfonos escritos sin él ("3001234567" → +573001234567).
WHATSAPP_INDICATIVO_PAIS = env("WHATSAPP_INDICATIVO_PAIS", default="57")
WHATSAPP_TIMEOUT = env.int("WHATSAPP_TIMEOUT", default=10)
# Enviar al confirmarse el pedido (en un hilo) además de con el comando
# `enviar_whatsapp`. Apagado, solo envía el comando.
WHATSAPP_ENVIO_INMEDIATO = env.bool("WHATSAPP_ENVIO_INMEDIATO", default=True)
WHATSAPP_ENVIO_EN_HILO = env.bool("WHATSAPP_ENVIO_EN_HILO", default=True)

# ==========================================================================
# PARÁMETROS DE NEGOCIO / OTP
# ==========================================================================
OTP_EXPIRY_MINUTES = env.int("OTP_EXPIRY_MINUTES", default=10)
# Firma del ticket pre-auth entre paso 1 (password) y paso 2 (OTP)
OTP_TICKET_SALT = "accounts.otp.ticket"
# Firma del «dispositivo de confianza hasta medianoche» (accounts/dispositivo.py)
OTP_DISPOSITIVO_SALT = "accounts.otp.dispositivo"
#: Códigos de acceso incorrectos seguidos antes de anular el código y
#: bloquear la cuenta, y cuánto dura ese bloqueo.
OTP_MAX_INTENTOS = env.int("OTP_MAX_INTENTOS", default=5)
OTP_BLOQUEO_MINUTOS = env.int("OTP_BLOQUEO_MINUTOS", default=15)
# Restablecimiento de contraseña: un ticket para el paso del código y otro,
# distinto, para el de la contraseña nueva. Sales propias: un ticket de un
# paso no se puede presentar en otro.
RESET_TICKET_SALT = "accounts.reset.ticket"
RESET_CAMBIO_SALT = "accounts.reset.cambio"
#: Intentos de código antes de anularlo (hay que pedir uno nuevo).
RESET_MAX_INTENTOS = 5
#: Tiempo mínimo entre dos envíos de código al mismo correo.
RESET_REENVIO_SEGUNDOS = 60
