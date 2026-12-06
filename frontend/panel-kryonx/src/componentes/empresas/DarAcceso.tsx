import { Check, Copy } from "lucide-react";
import { useState } from "react";
import type { AccesoConcedido, Negocio } from "../../api/tipos";
import { usarPlataforma } from "../../datos/plataforma";
import { Aviso, Boton, Campo } from "../../ui/basicos";
import { Modal } from "../../ui/Modal";

/**
 * Darle a alguien acceso total a una empresa: su dueño o un administrador.
 *
 * Es la puerta de entrada de una empresa recién creada, que no tiene a nadie
 * dentro para dar de alta a su equipo. El resto del equipo (cocina, ventas)
 * lo crea esa persona desde el panel de la empresa.
 *
 * Si el correo ya tiene cuenta, conserva su contraseña y suma esta empresa.
 * Si no, se crea con una clave temporal que se ve UNA vez aquí y que tendrá
 * que cambiar al entrar.
 */
export function DarAcceso({
  negocio,
  onCerrar,
  onConcedido,
}: {
  negocio: Negocio;
  onCerrar: () => void;
  onConcedido: (r: AccesoConcedido) => void;
}) {
  const { darAcceso } = usarPlataforma();
  const [email, setEmail] = useState("");
  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState<"OWNER" | "ADMIN">("OWNER");
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<AccesoConcedido | null>(null);
  const [copiada, setCopiada] = useState(false);

  async function conceder() {
    setTrabajando(true);
    setError(null);
    try {
      const r = await darAcceso(negocio.id, { email: email.trim(), nombre: nombre.trim(), rol });
      setHecho(r);
      onConcedido(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiada(true);
    } catch {
      /* sin portapapeles: la clave sigue a la vista para copiarla a mano */
    }
  }

  if (hecho) {
    return (
      <Modal
        titulo="Acceso concedido"
        descripcion={`${hecho.miembro.nombre} · ${hecho.miembro.email}`}
        ancho={480}
        onCerrar={onCerrar}
        pie={
          <Boton variante="primario" onClick={onCerrar}>
            Listo
          </Boton>
        }
      >
        {hecho.cuenta_nueva && hecho.password_temporal ? (
          <div className="flex flex-col gap-3">
            <p>
              Se creó la cuenta. Esta es su clave temporal: <strong>no se volverá a mostrar</strong>. Al entrar por
              primera vez tendrá que cambiarla.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-lg bg-black/30 text-base tracking-wide select-all">
                {hecho.password_temporal}
              </code>
              <Boton
                icono={copiada ? <Check size={14} /> : <Copy size={14} />}
                onClick={() => copiar(hecho.password_temporal!)}
              >
                {copiada ? "Copiada" : "Copiar"}
              </Boton>
            </div>
          </div>
        ) : (
          <p>
            Esa cuenta ya existía: entra con su contraseña de siempre y elige «{negocio.nombre}» en el selector de
            negocio del panel (o entra por el dominio del panel de esta empresa).
          </p>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      titulo="Dar acceso"
      descripcion={`Quién podrá entrar al panel de ${negocio.nombre} y administrarlo.`}
      ancho={480}
      onCerrar={onCerrar}
      pie={
        <>
          <Boton onClick={onCerrar} disabled={trabajando}>
            Cancelar
          </Boton>
          <Boton variante="primario" cargando={trabajando} disabled={!email.trim()} onClick={conceder}>
            Dar acceso
          </Boton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Aviso>{error}</Aviso>}
        <Campo etiqueta="Correo" ayuda="Si ya tiene cuenta en Kryon X, conserva su contraseña y suma esta empresa.">
          <input
            autoFocus
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="dueno@restaurante.com"
            spellCheck={false}
          />
        </Campo>
        <Campo etiqueta="Nombre" ayuda="Solo hace falta si la cuenta es nueva.">
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" />
        </Campo>
        <Campo etiqueta="Rol" ayuda="Los dos entran a todo. El dueño, además, puede crear otros dueños.">
          <select value={rol} onChange={(e) => setRol(e.target.value as "OWNER" | "ADMIN")}>
            <option value="OWNER">Dueño</option>
            <option value="ADMIN">Administrador</option>
          </select>
        </Campo>
      </div>
    </Modal>
  );
}
