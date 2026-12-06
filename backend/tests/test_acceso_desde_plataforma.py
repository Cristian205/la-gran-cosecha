"""
Dar acceso a un negocio desde el Control Center.

Un negocio recién creado no tiene a nadie dentro, y su equipo se administra
desde su propio panel: sin esto no habría forma de entrar. La plataforma abre
la puerta con un dueño o un administrador; el resto lo da de alta ese dueño.
"""
import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.tenancy.models import Membership, Tenant

pytestmark = pytest.mark.django_db

Usuario = get_user_model()


@pytest.fixture
def plataforma(negocio):
    usuario = Usuario.objects.create_user(
        email_usuario="kryonx@ejemplo.test", nombre_usuario="Equipo Kryon X",
        password="clave-de-prueba-123", is_staff=True,
    )
    usuario.es_staff_plataforma = True
    usuario.save(update_fields=["es_staff_plataforma"])
    cliente = APIClient()
    cliente.force_authenticate(user=usuario)
    return cliente


@pytest.fixture
def restaurante(db):
    return Tenant.objects.create(slug="restaurante", nombre="Restaurante", estado="PRUEBA")


def _url(negocio):
    return f"/api/platform/tenants/{negocio.pk}/equipo/"


def test_crear_el_dueno_de_un_negocio_nuevo(plataforma, restaurante):
    r = plataforma.post(_url(restaurante), {"email": "Dueno@Restaurante.test", "nombre": "Ana Pérez"}, format="json")
    assert r.status_code == 201, r.content
    datos = r.json()
    assert datos["cuenta_nueva"] is True
    assert len(datos["password_temporal"]) >= 12
    assert datos["miembro"]["rol"] == "OWNER"
    assert datos["miembro"]["tiene_acceso_total"] is True

    usuario = Usuario.objects.get(email_usuario="dueno@restaurante.test")
    assert usuario.check_password(datos["password_temporal"])
    assert usuario.debe_cambiar_password is True
    assert usuario.is_staff is True
    assert Membership.objects.filter(usuario=usuario, tenant=restaurante, activo=True).exists()


def test_una_cuenta_que_ya_existe_solo_suma_el_negocio(plataforma, restaurante, usuario_owner):
    """Quien ya trabaja en otro negocio conserva su contraseña y gana este."""
    antes = usuario_owner.password
    r = plataforma.post(_url(restaurante), {"email": usuario_owner.email_usuario, "rol": "ADMIN"}, format="json")
    assert r.status_code == 201, r.content
    assert r.json()["cuenta_nueva"] is False
    assert "password_temporal" not in r.json()
    usuario_owner.refresh_from_db()
    assert usuario_owner.password == antes
    assert usuario_owner.memberships.filter(activo=True).count() == 2

    r = plataforma.post(_url(restaurante), {"email": usuario_owner.email_usuario, "rol": "ADMIN"}, format="json")
    assert r.status_code == 409


def test_una_cuenta_nueva_necesita_nombre(plataforma, restaurante):
    r = plataforma.post(_url(restaurante), {"email": "nadie@restaurante.test"}, format="json")
    assert r.status_code == 400
    assert "nombre" in r.json()


def test_solo_se_da_acceso_total(plataforma, restaurante):
    """El resto del equipo lo da de alta el negocio, con su contexto."""
    r = plataforma.post(
        _url(restaurante), {"email": "x@restaurante.test", "nombre": "X", "rol": "COCINA"}, format="json"
    )
    assert r.status_code == 400


def test_un_dueno_de_negocio_no_puede_dar_accesos_de_plataforma(api_owner, restaurante):
    r = api_owner.post(_url(restaurante), {"email": "x@restaurante.test", "nombre": "X"}, format="json")
    assert r.status_code == 403
