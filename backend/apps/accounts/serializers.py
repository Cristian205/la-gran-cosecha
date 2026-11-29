from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from apps.common.permissions import es_owner_de, permisos_de
from apps.common.utils import convertir_texto_a_decimal  # noqa: F401 (reservado)

from .datos_personales import TIPOS_DOCUMENTO, DatosPersonalesMixin

Usuario = get_user_model()


def _codenames_activos():
    """
    El catálogo real de permisos, no la lista fija que hubo antes de `billing`.

    `apps.accounts.permisos.TODOS_LOS_CODENAMES` era la única fuente cuando el
    catálogo vivía en código; ahora vive en `PermisoDisponible`, editable desde
    el panel de Kryon X. Seguir validando contra la lista fija dejaría sin poder
    repartirse ningún permiso que se cree de aquí en adelante.
    """
    from apps.billing.models import PermisoDisponible  # noqa: PLC0415

    return set(PermisoDisponible.objects.filter(activo=True).values_list("codename", flat=True))



class UsuarioSerializer(serializers.ModelSerializer):
    """Representación de solo lectura de un usuario administrativo."""

    es_administrador = serializers.SerializerMethodField()
    permisos = serializers.SerializerMethodField()
    permisos_del_plan = serializers.SerializerMethodField()
    rol_en_negocio = serializers.SerializerMethodField()
    negocios = serializers.SerializerMethodField()

    class Meta:
        model = Usuario
        fields = [
            "id",
            "uid",
            "nombre_usuario",
            "email_usuario",
            "rol_usuario",
            "telefono_usuario",
            "direccion_usuario",
            "tipo_documento",
            "numero_documento",
            "is_active",
            "is_staff",
            "is_superuser",
            "es_administrador",
            "debe_cambiar_password",
            "permisos",
            "permisos_del_plan",
            "ultimo_login_exitoso",
            "fecha_creacion",
            "sidebar_layout",
            "notificaciones_silenciadas",
            "rol_en_negocio",
            "negocios",
        ]
        read_only_fields = fields

    def _tenant(self):
        """El negocio de la petición: los permisos son suyos, no del usuario."""
        contexto = self.context
        return contexto.get("tenant") or getattr(contexto.get("request"), "tenant", None)

    def get_es_administrador(self, obj):
        return es_owner_de(obj, self._tenant())

    def get_permisos(self, obj):
        tenant = self._tenant()
        if es_owner_de(obj, tenant):
            return sorted(_codenames_activos())
        return sorted(permisos_de(obj, tenant))

    def get_permisos_del_plan(self, obj):
        """
        Los codenames que el PLAN de este negocio incluye, sin importar el rol.

        `permisos` dice qué le toca a esta persona dentro de lo que su negocio
        contrató; esto dice qué contrató el negocio. El dueño de la cuenta se
        salta la primera comprobación (`get_permisos` le da todos los
        codenames) pero no tiene por qué saltarse la segunda: un plan que no
        incluye Reservas no debería mostrarle Reservas al dueño solo porque es
        el dueño. Por ahora esto solo acota lo que el panel ENSEÑA —el mismo
        criterio que ya aplicaba `PermisosDisponiblesView` para repartir— y no
        toca `requiere_permiso`, que sigue sin comprobar el plan.
        """
        tenant = self._tenant()
        suscripcion = getattr(tenant, "suscripcion", None)
        if suscripcion is None:
            return []
        return suscripcion.permisos_disponibles()

    def get_rol_en_negocio(self, obj):
        """
        El rol que manda desde la fase 3. `rol_usuario` se sigue exponiendo por
        compatibilidad con el panel, pero quien decide el acceso es este.
        """
        tenant = self._tenant()
        if tenant is None:
            return None
        pertenencia = obj.memberships.filter(tenant=tenant, activo=True).first()
        return pertenencia.rol if pertenencia else None

    def get_negocios(self, obj):
        """
        Los negocios en los que trabaja esta persona, para el selector del panel.

        Solo se calcula donde hace falta —el perfil propio, el login y el cambio
        de negocio— y quien lo pide lo declara con `incluir_negocios`. En un
        listado del equipo sería una consulta por fila para un dato que esa
        pantalla no usa.
        """
        if not self.context.get("incluir_negocios"):
            return None
        peticion = self.context.get("request")
        activo = getattr(peticion, "tenant", None) if peticion else None
        return [
            {
                "uuid": str(m.tenant.uuid),
                "slug": m.tenant.slug,
                "nombre": m.tenant.nombre,
                "rol": m.rol,
                "activo": m.tenant_id == getattr(activo, "id", None),
                # Cada negocio tiene su tienda: el panel previsualiza la del
                # negocio activo, no una dirección fija para todos.
                "url_tienda": m.tenant.url_publica(),
            }
            for m in obj.memberships.filter(activo=True)
            .select_related("tenant")
            .prefetch_related("tenant__dominios")
            if m.tenant.esta_operativo
        ]


class EditarUsuarioSerializer(DatosPersonalesMixin):
    """
    Edición administrativa de un usuario (nombre, rol, estado y datos
    personales). Todo opcional: se cambia lo que se envía. La vista pasa el
    usuario en `context["actual"]` para validar el documento contra el resto.
    """

    telefono_usuario = serializers.CharField(max_length=30, allow_blank=True, required=False)
    direccion_usuario = serializers.CharField(max_length=255, allow_blank=True, required=False)
    tipo_documento = serializers.ChoiceField(choices=TIPOS_DOCUMENTO, allow_blank=True, required=False)
    numero_documento = serializers.CharField(max_length=30, allow_blank=True, required=False)

    nombre_usuario = serializers.CharField(max_length=150, required=False)
    rol_usuario = serializers.ChoiceField(
        choices=[r[0] for r in Usuario.ROLES], required=False
    )
    is_active = serializers.BooleanField(required=False)

    def validate(self, attrs):
        actual = self.context.get("actual")
        return self.validar_documento(attrs, actual=actual, excluir_id=getattr(actual, "pk", None))


class PermisosUsuarioSerializer(serializers.Serializer):
    """Asignación de permisos granulares a un usuario que no es dueño."""

    permisos = serializers.ListField(child=serializers.CharField(), allow_empty=True)

    def validate_permisos(self, value):
        invalidos = set(value) - _codenames_activos()
        if invalidos:
            raise serializers.ValidationError(
                f"Permisos no reconocidos: {', '.join(sorted(invalidos))}"
            )
        return value


class LoginSerializer(serializers.Serializer):
    """Paso 1: credenciales."""

    email_usuario = serializers.EmailField()
    password = serializers.CharField(write_only=True, style={"input_type": "password"})
    #: El testigo de «dispositivo de confianza» de hoy, si el navegador tiene
    #: uno (ver `accounts/dispositivo.py`). Con él no se pide el código.
    dispositivo = serializers.CharField(required=False, allow_blank=True, max_length=500)


class SolicitarResetSerializer(serializers.Serializer):
    """Restablecimiento, paso 1: el correo de la cuenta."""

    email_usuario = serializers.EmailField()


class VerificarResetSerializer(serializers.Serializer):
    """Restablecimiento, paso 2: el ticket del paso 1 y el código del correo."""

    reset_ticket = serializers.CharField()
    codigo = serializers.RegexField(r"^\d{6}$", error_messages={"invalid": "El código tiene 6 dígitos."})


class NuevaPasswordSerializer(serializers.Serializer):
    """Restablecimiento, paso 3: la contraseña nueva, con las reglas de siempre."""

    cambio_ticket = serializers.CharField()
    password_nueva = serializers.CharField(write_only=True, style={"input_type": "password"})


class VerifyOtpSerializer(serializers.Serializer):
    """Paso 2: ticket firmado + código OTP."""

    otp_ticket = serializers.CharField()
    otp_token = serializers.CharField(max_length=6)
    #: Recordar este navegador hasta medianoche: no volver a pedir el código hoy.
    confiar_dispositivo = serializers.BooleanField(required=False, default=False)


class CrearUsuarioSerializer(DatosPersonalesMixin):
    """
    Alta de usuario administrativo (genera clave temporal). Exige los datos
    personales completos: teléfono, dirección, tipo y número de documento.
    """

    telefono_usuario = serializers.CharField(max_length=30)
    direccion_usuario = serializers.CharField(max_length=255)
    tipo_documento = serializers.ChoiceField(choices=TIPOS_DOCUMENTO)
    numero_documento = serializers.CharField(max_length=30)

    email = serializers.EmailField()
    nombre = serializers.CharField(max_length=150)
    rol = serializers.ChoiceField(
        choices=[r[0] for r in Usuario.ROLES], default="ANALISTA"
    )

    def validate_email(self, value):
        if Usuario.objects.filter(email_usuario__iexact=value).exists():
            raise serializers.ValidationError(
                "Ya existe una cuenta registrada con este correo."
            )
        return value

    def validate(self, attrs):
        return self.validar_documento(attrs)


class PreferenciasSerializer(serializers.Serializer):
    """
    Preferencias propias del usuario autenticado (estructura del sidebar,
    tipos de notificación silenciados) y su nombre. Todos los campos son
    opcionales para que `MeView.patch` pueda actualizar uno sin tocar el resto.

    El correo NO está: es la credencial de acceso y el destino del código de
    verificación; cambiarlo sin confirmar el nuevo dejaría la cuenta en manos
    de quien escriba la dirección. El rol tampoco: lo asigna el dueño.
    """

    nombre_usuario = serializers.CharField(max_length=150, required=False, trim_whitespace=True)
    sidebar_layout = serializers.JSONField(required=False)
    notificaciones_silenciadas = serializers.ListField(
        child=serializers.CharField(), required=False
    )

    def validate_nombre_usuario(self, value):
        nombre = " ".join(value.split())
        if len(nombre) < 2:
            raise serializers.ValidationError("Escribe tu nombre completo.")
        return nombre


class CambiarPasswordSerializer(serializers.Serializer):
    """Cambio de contraseña del propio usuario autenticado."""

    password_actual = serializers.CharField(write_only=True, style={"input_type": "password"})
    password_nueva = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate_password_nueva(self, value):
        validate_password(value, user=self.context["request"].user)
        return value
