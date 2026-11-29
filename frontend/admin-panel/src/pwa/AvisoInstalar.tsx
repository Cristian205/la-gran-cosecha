import { useEffect, useState } from "react";
import { Share, SquarePlus, X } from "lucide-react";
import { instalar, useInstalacion } from "./instalacion";

/**
 * Invita a instalar el panel como app. Mismo criterio que la tienda: aparece
 * unos segundos después de entrar, se descarta por dos semanas y nunca sale
 * con la app ya instalada. Quien lo descartó y cambia de idea lo tiene siempre
 * en el menú de usuario → «Instalar app» (ver `Layout`), que lo vuelve a abrir
 * con el evento `EVENTO_MOSTRAR`.
 */
const CLAVE_DESCARTE = "kryonx_panel_instalar_descartado";
const PAUSA_TRAS_DESCARTE = 14 * 24 * 60 * 60 * 1000;
const ESPERA_ANTES_DE_MOSTRAR = 4000;
export const EVENTO_MOSTRAR = "panel:mostrar-instalar";

function descartadoHacePoco(): boolean {
  try {
    const cuando = Number(localStorage.getItem(CLAVE_DESCARTE));
    return !!cuando && Date.now() - cuando < PAUSA_TRAS_DESCARTE;
  } catch {
    return false;
  }
}

export function AvisoInstalar({ nombre }: { nombre?: string }) {
  const { modo, instalada } = useInstalacion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!modo || instalada || descartadoHacePoco()) return;
    const t = setTimeout(() => setVisible(true), ESPERA_ANTES_DE_MOSTRAR);
    return () => clearTimeout(t);
  }, [modo, instalada]);

  useEffect(() => {
    const mostrar = () => setVisible(true);
    window.addEventListener(EVENTO_MOSTRAR, mostrar);
    return () => window.removeEventListener(EVENTO_MOSTRAR, mostrar);
  }, []);

  if (!visible || !modo || instalada) return null;

  const cerrar = () => {
    setVisible(false);
    try {
      localStorage.setItem(CLAVE_DESCARTE, String(Date.now()));
    } catch {
      /* sin almacenamiento: solo se cierra por ahora */
    }
  };

  const alInstalar = async () => {
    const aceptada = await instalar();
    if (aceptada) setVisible(false);
    else cerrar();
  };

  const titulo = nombre ? `Instala el panel de ${nombre}` : "Instala el panel como app";

  return (
    <aside className="aviso-instalar" role="dialog" aria-label={titulo}>
      <div className="aviso-instalar-texto">
        <strong>{titulo}</strong>
        {modo === "ios" ? (
          <span>
            Toca <Share size={14} aria-label="Compartir" className="aviso-instalar-glifo" /> y luego{" "}
            <b>
              <SquarePlus size={14} aria-hidden className="aviso-instalar-glifo" /> Agregar a inicio
            </b>
            .
          </span>
        ) : (
          <span>Ábrelo desde un ícono en tu teléfono o tu PC, en su propia ventana y sin buscar el enlace.</span>
        )}
      </div>
      {modo === "nativo" && (
        <button type="button" className="btn primario aviso-instalar-boton" onClick={alInstalar}>
          Instalar
        </button>
      )}
      <button type="button" className="aviso-instalar-cerrar" onClick={cerrar} aria-label="Cerrar">
        <X size={18} />
      </button>
    </aside>
  );
}
