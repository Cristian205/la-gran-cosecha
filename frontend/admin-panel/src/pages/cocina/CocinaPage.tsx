import { ArrowLeft, Ban, ChefHat, Volume2, VolumeX, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  cambiarAgotado,
  moverComanda,
  obtenerComandas,
  obtenerEstaciones,
  obtenerPlatosDeHoy,
  type Comanda,
  type EstadoComanda,
  type Estacion,
  type PlatoDeHoy,
} from "../../api/cocina";
import { useAuth } from "../../auth/AuthContext";
import { Modal } from "../../components/Modal";
import { useCanal } from "../../tiempoReal/useCanal";
import { extraerMensajeError, tienePermiso } from "../../utils";
import { esSoloCocina } from "./acceso";
import "./cocina.css";

/** Las columnas del tablero, en el orden en que avanza un plato. */
const COLUMNAS: { estado: EstadoComanda; titulo: string }[] = [
  { estado: "PENDIENTE", titulo: "Nuevos" },
  { estado: "ACEPTADA", titulo: "Aceptados" },
  { estado: "EN_PREPARACION", titulo: "Preparando" },
  { estado: "LISTA", titulo: "Listos" },
];

/** El texto del botón según a dónde lleva. */
const BOTON: Partial<Record<EstadoComanda, string>> = {
  ACEPTADA: "Aceptar",
  EN_PREPARACION: "Empezar",
  LISTA: "¡Listo!",
  ENTREGADA: "Entregado",
};

/** Sin socket, el tablero se refresca solo con esta frecuencia. */
const SONDEO_SIN_CONEXION_MS = 15000;
const SONDEO_CON_CONEXION_MS = 60000;
/** Minutos a partir de los cuales una comanda se marca como demorada. */
const AVISO_MIN = 10;
const DEMORA_MIN = 20;

function minutosDesde(iso: string, ahora: number): number {
  return Math.max(0, Math.floor((ahora - new Date(iso).getTime()) / 60000));
}

/**
 * Un pitido corto sin archivos de audio. El navegador solo deja sonar después
 * de un gesto de la persona: por eso el sonido se activa con un botón.
 */
function usePitido() {
  const contexto = useRef<AudioContext | null>(null);
  const [activo, setActivo] = useState(false);

  const activar = () => {
    if (!contexto.current) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      contexto.current = new Ctor();
    }
    void contexto.current.resume();
    setActivo(true);
  };

  const sonar = useCallback(() => {
    const ctx = contexto.current;
    if (!activo || !ctx) return;
    for (const [i, frecuencia] of [880, 1320].entries()) {
      const osc = ctx.createOscillator();
      const vol = ctx.createGain();
      osc.frequency.value = frecuencia;
      osc.connect(vol);
      vol.connect(ctx.destination);
      const inicio = ctx.currentTime + i * 0.18;
      vol.gain.setValueAtTime(0.0001, inicio);
      vol.gain.exponentialRampToValueAtTime(0.25, inicio + 0.02);
      vol.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.16);
      osc.start(inicio);
      osc.stop(inicio + 0.17);
    }
  }, [activo]);

  return { activo, activar, apagar: () => setActivo(false), sonar };
}

function TarjetaComanda({
  comanda,
  ahora,
  nueva,
  ocupada,
  onMover,
}: {
  comanda: Comanda;
  ahora: number;
  nueva: boolean;
  ocupada: boolean;
  onMover: (c: Comanda, destino: EstadoComanda) => void;
}) {
  const minutos = minutosDesde(comanda.recibida_en, ahora);
  const urgencia = comanda.estado === "LISTA" ? "" : minutos >= DEMORA_MIN ? "demorada" : minutos >= AVISO_MIN ? "aviso" : "";
  return (
    <article className={`comanda ${urgencia ? `comanda--${urgencia}` : ""} ${nueva ? "comanda--nueva" : ""}`}>
      <header>
        <strong className="comanda-numero">#{comanda.numero}</strong>
        <span className="comanda-origen">
          {comanda.etiqueta_origen}
        </span>
        <time className="comanda-tiempo" dateTime={comanda.recibida_en} title="Desde que llegó">
          {minutos} min
        </time>
      </header>
      <ul className="comanda-lineas">
        {comanda.lineas.map((l) => (
          <li key={l.id}>
            <span className="comanda-cantidad">{l.cantidad}×</span>
            <div>
              <span className="comanda-plato">{l.nombre}</span>
              {l.opciones.length > 0 && <span className="comanda-opciones">{l.opciones.join(" · ")}</span>}
              {l.nota && <span className="comanda-nota">«{l.nota}»</span>}
            </div>
          </li>
        ))}
      </ul>
      {comanda.observaciones && <p className="comanda-observaciones">{comanda.observaciones}</p>}
      <footer>
        <span className="comanda-estacion">{comanda.estacion_nombre}</span>
        {comanda.acciones.map((destino) => (
          <button
            key={destino}
            type="button"
            className={`btn comanda-boton comanda-boton--${destino.toLowerCase()}`}
            disabled={ocupada}
            onClick={() => onMover(comanda, destino)}
          >
            {BOTON[destino] ?? destino}
          </button>
        ))}
      </footer>
    </article>
  );
}

function PlatosAgotables({ onCerrar }: { onCerrar: () => void }) {
  const [platos, setPlatos] = useState<PlatoDeHoy[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(() => {
    obtenerPlatosDeHoy()
      .then(setPlatos)
      .catch((err) => setError(extraerMensajeError(err, "No se pudieron cargar los platos de hoy.")));
  }, []);
  useEffect(cargar, [cargar]);
  useCanal("menus", cargar);

  async function alternar(p: PlatoDeHoy) {
    setPlatos((lista) => lista?.map((x) => (x.id === p.id ? { ...x, agotado: !p.agotado } : x)) ?? null);
    try {
      await cambiarAgotado(p.id, !p.agotado);
    } catch (err) {
      setError(extraerMensajeError(err, "No se pudo cambiar el plato."));
      cargar();
    }
  }

  return (
    <Modal titulo="Platos de hoy" subtitulo="Lo que se acabó deja de poder pedirse en las mesas al instante." onCerrar={onCerrar} amplio medio>
      {error && <div className="error-box" role="alert">{error}</div>}
      {!platos ? (
        <p className="vacio">Cargando…</p>
      ) : platos.length === 0 ? (
        <p className="vacio">Hoy no hay menús publicados.</p>
      ) : (
        <ul className="cocina-platos">
          {platos.map((p) => (
            <li key={p.id} className={p.agotado ? "agotado" : ""}>
              <div>
                <strong>{p.nombre}</strong>
                <span>
                  {p.menu}
                  {p.disponibles !== null && ` · quedan ${p.disponibles}`}
                </span>
              </div>
              <button type="button" className={`btn sm ${p.agotado ? "secundario" : "peligro"}`} onClick={() => alternar(p)}>
                {p.agotado ? "Hay de nuevo" : "Se acabó"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/**
 * La pantalla de cocina: pensada para una tablet colgada en la pared.
 *
 * Cuatro columnas, de izquierda a derecha como avanza un plato. Cada tarjeta
 * dice lo justo —número, mesa, minutos, qué lleva— y el único botón que la
 * persona puede pulsar en ese momento (el servidor decide cuáles). Lo nuevo
 * suena y se ilumina; lo que lleva demasiado se pone ámbar y luego rojo.
 *
 * Se actualiza por el socket al instante; si el socket se cae, se refresca
 * sola cada 15 s y lo dice arriba. No muestra dinero: no lo recibe.
 */
export function CocinaPage() {
  const { usuario } = useAuth();
  const puedeAgotar = tienePermiso(usuario, "menus.agotar_item");
  const soloCocina = esSoloCocina(usuario);

  const [comandas, setComandas] = useState<Comanda[]>([]);
  const [estaciones, setEstaciones] = useState<Estacion[]>([]);
  const [estacion, setEstacion] = useState<number | null>(() => {
    const guardada = Number(localStorage.getItem("cocina_estacion"));
    return Number.isFinite(guardada) && guardada > 0 ? guardada : null;
  });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupadas, setOcupadas] = useState<Set<number>>(new Set());
  const [nuevas, setNuevas] = useState<Set<number>>(new Set());
  const [verPlatos, setVerPlatos] = useState(false);
  const [ahora, setAhora] = useState(Date.now());
  const conocidas = useRef<Set<number> | null>(null);
  const pitido = usePitido();

  const cargar = useCallback(() => {
    obtenerComandas(estacion ?? undefined)
      .then((lista) => {
        // Lo que no estaba antes y llega como nuevo: suena y se ilumina. En
        // la primera carga no suena nada: no es «nuevo», es lo que había.
        const ids = new Set(lista.map((c) => c.id));
        if (conocidas.current) {
          const recien = lista.filter((c) => !conocidas.current!.has(c.id) && c.estado === "PENDIENTE");
          if (recien.length) {
            pitido.sonar();
            setNuevas((n) => new Set([...n, ...recien.map((c) => c.id)]));
            window.setTimeout(
              () => setNuevas((n) => new Set([...n].filter((id) => !recien.some((c) => c.id === id)))),
              8000
            );
          }
        }
        conocidas.current = ids;
        setComandas(lista);
        setError(null);
      })
      .catch((err) => setError(extraerMensajeError(err, "No se pudieron cargar las comandas.")))
      .finally(() => setCargando(false));
  }, [estacion, pitido]);

  useEffect(() => {
    conocidas.current = null;
    cargar();
  }, [estacion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    obtenerEstaciones().then(setEstaciones).catch(() => setEstaciones([]));
  }, []);

  // Un aviso trae a veces varios seguidos (una mesa pide para cocina y bar):
  // se agrupan en una sola recarga.
  const espera = useRef<number | null>(null);
  const conectado = useCanal("cocina", () => {
    if (espera.current !== null) return;
    espera.current = window.setTimeout(() => {
      espera.current = null;
      cargar();
    }, 250);
  });

  useEffect(() => {
    const id = window.setInterval(cargar, conectado ? SONDEO_CON_CONEXION_MS : SONDEO_SIN_CONEXION_MS);
    return () => window.clearInterval(id);
  }, [cargar, conectado]);

  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Que la tablet no apague la pantalla mientras la cocina está abierta. El
  // navegador suelta el bloqueo al ocultarse la pestaña, así que se vuelve a
  // pedir al volver. Donde no existe (o se niega), la pantalla se apaga como
  // siempre y no pasa nada más.
  useEffect(() => {
    type Bloqueo = { release: () => Promise<void> };
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Bloqueo> } }).wakeLock;
    if (!wakeLock) return;
    let bloqueo: Bloqueo | null = null;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      wakeLock.request("screen").then((b) => (bloqueo = b)).catch(() => undefined);
    };
    pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => {
      document.removeEventListener("visibilitychange", pedir);
      void bloqueo?.release().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const id = window.setTimeout(() => setAviso(null), 4000);
    return () => window.clearTimeout(id);
  }, [aviso]);

  function elegirEstacion(id: number | null) {
    setEstacion(id);
    try {
      if (id) localStorage.setItem("cocina_estacion", String(id));
      else localStorage.removeItem("cocina_estacion");
    } catch {
      /* sin almacenamiento: la elección dura lo que la pestaña */
    }
  }

  async function mover(c: Comanda, destino: EstadoComanda) {
    setOcupadas((s) => new Set(s).add(c.id));
    try {
      const actualizada = await moverComanda(c, destino);
      setComandas((lista) =>
        actualizada.estado === "ENTREGADA"
          ? lista.filter((x) => x.id !== c.id)
          : lista.map((x) => (x.id === c.id ? actualizada : x))
      );
    } catch (err) {
      setAviso(extraerMensajeError(err, "No se pudo mover la comanda."));
      cargar();
    } finally {
      setOcupadas((s) => {
        const otra = new Set(s);
        otra.delete(c.id);
        return otra;
      });
    }
  }

  const porColumna = useMemo(() => {
    const mapa = new Map<EstadoComanda, Comanda[]>(COLUMNAS.map((col) => [col.estado, []]));
    for (const c of comandas) mapa.get(c.estado)?.push(c);
    return mapa;
  }, [comandas]);

  return (
    <div className="cocina">
      <header className="cocina-barra">
        {!soloCocina && (
          <Link to="/" className="btn-icon" aria-label="Volver al panel">
            <ArrowLeft size={18} />
          </Link>
        )}
        <h1>
          <ChefHat size={20} /> Cocina
        </h1>
        {estaciones.length > 1 && (
          <div className="cocina-estaciones" role="tablist" aria-label="Estación">
            <button type="button" role="tab" aria-selected={estacion === null} className={estacion === null ? "activa" : ""} onClick={() => elegirEstacion(null)}>
              Todas
            </button>
            {estaciones
              .filter((e) => e.activo)
              .map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="tab"
                  aria-selected={estacion === e.id}
                  className={estacion === e.id ? "activa" : ""}
                  onClick={() => elegirEstacion(e.id)}
                >
                  {e.nombre}
                </button>
              ))}
          </div>
        )}
        <span className="cocina-espacio" />
        <span className={`cocina-conexion ${conectado ? "en-vivo" : ""}`} role="status">
          {conectado ? <Wifi size={15} /> : <WifiOff size={15} />}
          {conectado ? "En vivo" : "Sin conexión en vivo · se actualiza cada 15 s"}
        </span>
        {puedeAgotar && (
          <button type="button" className="btn secundario sm" onClick={() => setVerPlatos(true)}>
            <Ban size={14} /> Platos agotados
          </button>
        )}
        <button
          type="button"
          className={`btn sm ${pitido.activo ? "secundario" : ""}`}
          onClick={pitido.activo ? pitido.apagar : pitido.activar}
          aria-pressed={pitido.activo}
        >
          {pitido.activo ? <Volume2 size={14} /> : <VolumeX size={14} />} {pitido.activo ? "Sonido" : "Activar sonido"}
        </button>
      </header>

      {error && <div className="error-box" role="alert">{error}</div>}

      {cargando ? (
        <p className="vacio">Cargando…</p>
      ) : (
        <div className="cocina-tablero">
          {COLUMNAS.map((col) => {
            const lista = porColumna.get(col.estado) ?? [];
            return (
              <section key={col.estado} className={`cocina-columna cocina-columna--${col.estado.toLowerCase()}`} aria-label={col.titulo}>
                <h2>
                  {col.titulo} <span>{lista.length}</span>
                </h2>
                <div className="cocina-columna-lista">
                  {lista.length === 0 && <p className="cocina-vacia">—</p>}
                  {lista.map((c) => (
                    <TarjetaComanda
                      key={c.id}
                      comanda={c}
                      ahora={ahora}
                      nueva={nuevas.has(c.id)}
                      ocupada={ocupadas.has(c.id)}
                      onMover={mover}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {aviso && (
        <div className="cocina-aviso" role="alert">
          {aviso}
        </div>
      )}
      {verPlatos && <PlatosAgotables onCerrar={() => setVerPlatos(false)} />}
    </div>
  );
}
