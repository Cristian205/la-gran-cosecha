"""
Conecta la cuenta Wompi de un negocio.

    python manage.py conectar_wompi --negocio mi-restaurante

Las llaves se piden por teclado, sin eco, y se guardan cifradas: pasarlas como
argumentos las dejaría en el historial de la terminal.
"""
from getpass import getpass

from django.core.management.base import BaseCommand, CommandError

from apps.billing.secretos import cifrar
from apps.compra.models import ConfiguracionCompra
from apps.tenancy.models import Tenant

#: campo: (cómo se llama en el panel de Wompi, por qué empieza)
SECRETOS = {
    "wompi_llave_privada": ("Llave privada", "prv_{}_"),
    "wompi_secreto_integridad": ("Secreto de integridad", "{}_integrity_"),
    "wompi_secreto_eventos": ("Secreto de eventos", "{}_events_"),
}


class Command(BaseCommand):
    help = "Guarda (cifradas) las llaves de Wompi de un negocio."

    def add_arguments(self, parser):
        parser.add_argument("--negocio", required=True, help="El identificador (slug) del negocio.")
        parser.add_argument("--desconectar", action="store_true", help="Borra las llaves guardadas.")

    def handle(self, *args, negocio, desconectar, **opciones):
        tenant = Tenant.objects.filter(slug=negocio).first()
        if tenant is None:
            raise CommandError(f"No hay ningún negocio «{negocio}».")
        config = ConfiguracionCompra.all_tenants.filter(
            tenant=tenant
        ).first() or ConfiguracionCompra(tenant=tenant)

        if desconectar:
            config.wompi_llave_publica = ""
            for campo in SECRETOS:
                setattr(config, campo, "")
            config.save()
            self.stdout.write(f"Wompi desconectado de «{tenant.nombre}».")
            return

        publica = input("Llave pública (pub_test_… o pub_prod_…): ").strip()
        ambiente = next((a for a in ("test", "prod") if publica.startswith(f"pub_{a}_")), None)
        if ambiente is None:
            raise CommandError("La llave pública empieza por pub_test_ o pub_prod_.")
        config.wompi_llave_publica = publica
        for campo, (nombre, prefijo) in SECRETOS.items():
            valor = getpass(f"{nombre} (no se ve al escribir): ").strip()
            esperado = prefijo.format(ambiente)
            # Mezclar llaves de prueba con reales es el error más común, y el
            # que deja pedidos «pagados» sin dinero.
            if not valor.startswith(esperado):
                raise CommandError(f"{nombre}: tiene que empezar por {esperado}")
            setattr(config, campo, cifrar(valor))
        config.save()

        self.stdout.write(self.style.SUCCESS(f"Wompi conectado a «{tenant.nombre}»."))
        if ambiente == "test":
            self.stdout.write("Son llaves de PRUEBA: no se cobra dinero real.")
        self.stdout.write("Falta un paso en el panel de Wompi. En «URL de eventos» pon:")
        self.stdout.write("    https://<dominio del backend>/api/webhooks/pagos/wompi/")
