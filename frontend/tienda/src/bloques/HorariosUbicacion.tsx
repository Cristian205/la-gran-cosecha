import { Clock, MapPin, Navigation } from "lucide-react";
import { Seccion } from "./Seccion";

interface Horario {
  dias?: string;
  horas?: string;
}

interface Props {
  kicker?: string;
  titulo?: string;
  subtitulo?: string;
  centrado?: boolean;
  horarios?: Horario[];
  direccion?: string;
  referencia?: string;
  mapa_url?: string;
  mapa_embebido?: string;
}

/** Solo enlaces web: un `javascript:` pegado en el constructor no se vuelve un botón. */
function enlaceSeguro(url?: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Solo mapas de Google embebidos. Un `<iframe>` con cualquier URL que alguien
 * pegue sería una ventana a cualquier sitio dentro de la tienda; restringirlo
 * al formato de «Insertar un mapa» es lo que deja ofrecer el mapa sin abrir
 * esa puerta.
 */
function mapaPermitido(url?: string): string | null {
  const seguro = enlaceSeguro(url);
  if (!seguro) return null;
  const u = new URL(seguro);
  const deGoogle = u.protocol === "https:" && (u.hostname === "www.google.com" || u.hostname === "maps.google.com");
  return deGoogle && u.pathname.startsWith("/maps/embed") ? seguro : null;
}

/**
 * Horario, dirección y cómo llegar.
 *
 * Es contenido que escribe el negocio, no datos: no pide nada al servidor.
 * Sin horario ni dirección no se pinta, igual que la galería sin fotos.
 */
export function HorariosUbicacion({
  kicker = "Visítanos",
  titulo = "Horario y ubicación",
  subtitulo,
  centrado = false,
  horarios = [],
  direccion,
  referencia,
  mapa_url,
  mapa_embebido,
}: Props) {
  const filas = horarios.filter((h) => h.dias || h.horas);
  const comoLlegar = enlaceSeguro(mapa_url);
  const mapa = mapaPermitido(mapa_embebido);
  if (filas.length === 0 && !direccion) return null;

  return (
    <Seccion kicker={kicker} titulo={titulo} subtitulo={subtitulo} centrado={centrado} className="bloque-horarios">
      <div className={`horarios ${mapa ? "horarios--con-mapa" : ""}`}>
        <div className="horarios-datos">
          {filas.length > 0 && (
            <div className="horarios-bloque">
              <p className="horarios-rotulo">
                <Clock size={16} aria-hidden /> Horario
              </p>
              <dl className="horarios-lista">
                {filas.map((h, i) => (
                  <div key={i}>
                    <dt>{h.dias}</dt>
                    <dd>{h.horas}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {direccion && (
            <div className="horarios-bloque">
              <p className="horarios-rotulo">
                <MapPin size={16} aria-hidden /> Dirección
              </p>
              <address className="horarios-direccion">
                {direccion}
                {referencia && <span>{referencia}</span>}
              </address>
              {comoLlegar && (
                <a className="btn primario horarios-boton" href={comoLlegar} target="_blank" rel="noopener noreferrer">
                  <Navigation size={16} aria-hidden /> Cómo llegar
                </a>
              )}
            </div>
          )}
        </div>
        {mapa && (
          <iframe
            className="horarios-mapa"
            src={mapa}
            title={`Mapa: ${direccion ?? titulo}`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
          />
        )}
      </div>
    </Seccion>
  );
}
