import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { esSoloCocina } from "./acceso";

/**
 * La portada del panel. Quien solo trabaja en la cocina no tiene nada que
 * hacer en el tablero de ventas: entra directo a la pantalla de cocina.
 */
export function Inicio({ children }: { children: ReactNode }) {
  const { usuario } = useAuth();
  if (esSoloCocina(usuario)) return <Navigate to="/cocina" replace />;
  return <>{children}</>;
}
