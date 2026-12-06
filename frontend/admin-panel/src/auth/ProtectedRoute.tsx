import { Navigate } from "react-router-dom";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Cargador } from "../components/cargador/Cargador";
import { ForzarCambioPasswordPage } from "../pages/ForzarCambioPasswordPage";
import { SinNegocioPage } from "../pages/SinNegocioPage";
import { tienePermiso } from "../utils";
import { useAuth } from "./AuthContext";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { usuario, cargando, negocios, setUsuario } = useAuth();

  if (cargando) {
    // Una sola consulta (el perfil) sin avance medible: indeterminado.
    return (
      <Cargador
        variante="pantalla"
        icono={ShieldCheck}
        titulo="Preparando tu panel"
        descripcion="Verificamos tu sesión y tus permisos antes de mostrar la información."
        etapa="Verificando la sesión"
      />
    );
  }
  if (!usuario) {
    return <Navigate to="/login" replace />;
  }
  if (usuario.debe_cambiar_password) {
    return (
      <ForzarCambioPasswordPage
        onCompletado={() => setUsuario({ ...usuario, debe_cambiar_password: false })}
      />
    );
  }
  // `negocios` llega como null en respuestas que no son el perfil propio; solo
  // una lista vacía significa de verdad "no tiene ningún negocio".
  if (usuario.negocios !== null && negocios.length === 0 && !usuario.is_superuser) {
    return <SinNegocioPage />;
  }
  return <>{children}</>;
}

/** Oculta una página (redirige al Dashboard) si el usuario no tiene el permiso "Ver X" del módulo. */
export function RequierePermiso({ permiso, children }: { permiso: string; children: ReactNode }) {
  const { usuario } = useAuth();
  if (!tienePermiso(usuario, permiso)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}
