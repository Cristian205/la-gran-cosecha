import { AlertTriangle, Download, History, LayoutGrid, Pencil, Plus, Power, Printer, QrCode, RefreshCw, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { obtenerUbicaciones } from "../../api/inventario";
import {
  activarQr,
  actualizarMesa,
  cerrarMesa,
  crearMesa,
  historialMesa,
  imagenQr,
  obtenerMesas,
  rotarQr,
  type HistorialMesa,
  type Mesa,
  type MesaPayload,
} from "../../api/mesas";
import { useAuth } from "../../auth/AuthContext";
import { useCanal } from "../../tiempoReal/useCanal";
import { Modal } from "../../components/Modal";
import { extraerMensajeError, formatoPrecio, tienePermiso } from "../../utils";
import { alertaError, confirmarAccion } from "../../utils/alertas";
import { fechaISO } from "../../utils/fechas";
import "./mesas.css";
import HeroVista from "../../components/HeroVista";

/** Sin conexión en vivo, el estado de las mesas se refresca solo con esta frecuencia. */
const REFRESCO_MS = 20000;

const TEXTO_ESTADO: Record<Mesa["estado"]["estado"], string> = {
  LIBRE: "Libre",
  ABIERTA: "Armando pedido",
  CON_PEDIDOS: "Con pedidos",
};

function hora(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
}

/** La imagen del QR de una mesa, bajada con la sesión del panel. */
function useImagenQr(mesa: Mesa | null, version: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!mesa?.qr?.url) {
      setUrl(null);
      return;
    }
    let vivo = true;
    let creada: string | null = null;
    imagenQr(mesa.id)
      .then((blob) => {
        if (!vivo) return;
        creada = URL.createObjectURL(blob);
        setUrl(creada);
      })
      .catch(() => vivo && setUrl(null));
    return () => {
      vivo = false;
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [mesa?.id, mesa?.qr?.url, version]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}

function MiniQr({ mesa }: { mesa: Mesa }) {
  const url = useImagenQr(mesa, mesa.qr?.ruta ?? "");
  if (!mesa.qr?.url) return <span className="mesa-qr-mini mesa-qr-mini--vacio"><QrCode size={22} /></span>;
  return url ? <img className="mesa-qr-mini" src={url} alt={`QR de ${mesa.nombre}`} /> : <span className="mesa-qr-mini" />;
}

async function descargar(mesa: Mesa, formato: "svg" | "png") {
  try {
    const blob = await imagenQr(mesa.id, formato, 1200);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `qr-${mesa.codigo}.${formato}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    alertaError(extraerMensajeError(err, "No se pudo descargar el QR."));
  }
}

// ==========================================================================
// Ver el QR de una mesa
// ==========================================================================
function DetalleQr({
  mesa,
  puedeGestionar,
  onCambio,
  onCerrar,
}: {
  mesa: Mesa;
  puedeGestionar: boolean;
  onCambio: (m: Mesa) => void;
  onCerrar: () => void;
}) {
  const imagen = useImagenQr(mesa, mesa.qr?.ruta ?? "");
  const [historial, setHistorial] = useState<HistorialMesa | null>(null);
  const [verHistorial, setVerHistorial] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (verHistorial) historialMesa(mesa.id).then(setHistorial).catch(() => setHistorial(null));
  }, [verHistorial, mesa.id, mesa.qr?.ruta]);

  async function rotar() {
    const ok = await confirmarAccion(
      `¿Cambiar el QR de ${mesa.nombre}?`,
      "El código impreso dejará de funcionar en este instante y tendrás que imprimir y pegar el nuevo. Úsalo si alguien fotografió el QR y está pidiendo desde fuera. Quienes ya están sentados no pierden su pedido.",
      "Cambiar el QR"
    );
    if (!ok) return;
    setOcupado(true);
    try {
      onCambio(await rotarQr(mesa.id));
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo cambiar el QR."));
    } finally {
      setOcupado(false);
    }
  }

  async function alternarActivo() {
    const activo = !mesa.qr?.activo;
    if (!activo) {
      const ok = await confirmarAccion(
        `¿Desactivar el QR de ${mesa.nombre}?`,
        "Quien lo escanee verá «Este código no está activo». Puedes volver a activarlo cuando quieras; el código impreso sigue siendo el mismo.",
        "Desactivar"
      );
      if (!ok) return;
    }
    setOcupado(true);
    try {
      onCambio(await activarQr(mesa.id, activo));
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo cambiar el QR."));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Modal titulo={`QR · ${mesa.nombre}`} onCerrar={onCerrar} amplio medio>
      {!mesa.qr?.url ? (
        <div className="aviso-mesas">
          <AlertTriangle size={16} /> Este negocio todavía no tiene un dominio. Asígnale uno para que el QR lleve a su tienda.
        </div>
      ) : (
        <div className="qr-detalle">
          <div className={`qr-grande ${mesa.qr.activo ? "" : "qr-grande--inactivo"}`}>
            {imagen ? <img src={imagen} alt={`QR de ${mesa.nombre}`} /> : <span>Generando…</span>}
            {!mesa.qr.activo && <strong>Desactivado</strong>}
          </div>
          <div className="qr-datos">
            <span className="qr-etiqueta">Dirección que abre</span>
            <code className="qr-url">{mesa.qr.url}</code>
            <p className="campo-ayuda">
              El número de la mesa va en la dirección para que se pueda leer; lo que la identifica es el código final, que es secreto.
            </p>
            {mesa.qr.rotado_en && <p className="campo-ayuda">Último cambio de código: {fechaISO(mesa.qr.rotado_en, true)}</p>}
            <div className="qr-acciones">
              <button className="btn secundario sm" onClick={() => descargar(mesa, "png")}>
                <Download size={14} /> PNG
              </button>
              <button className="btn secundario sm" onClick={() => descargar(mesa, "svg")}>
                <Download size={14} /> SVG (imprenta)
              </button>
            </div>
            {puedeGestionar && (
              <div className="qr-acciones">
                <button className="btn secundario sm" disabled={ocupado} onClick={alternarActivo}>
                  <Power size={14} /> {mesa.qr.activo ? "Desactivar" : "Activar"}
                </button>
                <button className="btn peligro sm" disabled={ocupado} onClick={rotar}>
                  <RefreshCw size={14} /> Cambiar código
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <button type="button" className="btn secundario sm qr-ver-historial" onClick={() => setVerHistorial((v) => !v)}>
        <History size={14} /> {verHistorial ? "Ocultar historial" : "Ver historial"}
      </button>
      {verHistorial && historial && (
        <div className="qr-historial">
          <h4>Sesiones recientes</h4>
          {historial.sesiones.length === 0 ? (
            <p className="campo-ayuda">Nadie ha pedido desde esta mesa todavía.</p>
          ) : (
            <ul>
              {historial.sesiones.map((s) => (
                <li key={s.id}>
                  <span>{fechaISO(s.abierta_en, true)}</span>
                  <span>{s.estado === "ABIERTA" ? "Abierta" : `Cerrada ${hora(s.cerrada_en)}`}</span>
                  <span>
                    {s.pedidos} {s.pedidos === 1 ? "pedido" : "pedidos"} · {formatoPrecio(s.total)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <h4>Cambios del QR</h4>
          <ul>
            {historial.eventos.map((e) => (
              <li key={e.id}>
                <span>{fechaISO(e.fecha, true)}</span>
                <span>{e.tipo_display}</span>
                <span>{e.usuario ?? "Sistema"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

// ==========================================================================
// Crear o editar una mesa
// ==========================================================================
function FormMesa({
  mesa,
  ubicaciones,
  onGuardado,
  onCerrar,
}: {
  mesa: Mesa | null;
  ubicaciones: { id: number; nombre: string }[];
  onGuardado: (m: Mesa) => void;
  onCerrar: () => void;
}) {
  const [datos, setDatos] = useState<MesaPayload>(() => ({
    nombre: mesa?.nombre ?? "",
    codigo: mesa?.codigo ?? "",
    zona: mesa?.zona ?? "",
    capacidad: mesa?.capacidad ?? 4,
    ubicacion: mesa?.ubicacion ?? (ubicaciones.length === 1 ? ubicaciones[0].id : null),
    activo: mesa?.activo ?? true,
  }));
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      const cuerpo = { ...datos };
      if (!cuerpo.codigo) delete cuerpo.codigo;
      onGuardado(mesa ? await actualizarMesa(mesa.id, cuerpo) : await crearMesa(cuerpo));
    } catch (err) {
      setError(extraerMensajeError(err, "No se pudo guardar la mesa."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal
      titulo={mesa ? `Editar ${mesa.nombre}` : "Nueva mesa"}
      onCerrar={onCerrar}
      amplio
      medio
      footer={
        <>
          <button type="button" className="btn secundario" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" form="form-mesa" className="btn" disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <form id="form-mesa" onSubmit={guardar}>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="mesas-form">
          <div className="campo">
            <label htmlFor="mesa-nombre">Nombre</label>
            <input
              id="mesa-nombre"
              required
              maxLength={80}
              value={datos.nombre}
              placeholder="Mesa 4"
              onChange={(e) => setDatos({ ...datos, nombre: e.target.value })}
            />
          </div>
          <div className="campo">
            <label htmlFor="mesa-codigo">Código en la dirección</label>
            <input
              id="mesa-codigo"
              maxLength={40}
              pattern="[a-z0-9-]+"
              value={datos.codigo}
              placeholder="Se genera del nombre (mesa-4)"
              onChange={(e) => setDatos({ ...datos, codigo: e.target.value.toLowerCase() })}
            />
            {mesa && <p className="campo-ayuda">Cambiarlo no invalida el QR impreso: la mesa la identifica el código secreto.</p>}
          </div>
          <div className="campo">
            <label htmlFor="mesa-zona">Zona</label>
            <input
              id="mesa-zona"
              maxLength={60}
              value={datos.zona}
              placeholder="Salón, Terraza…"
              onChange={(e) => setDatos({ ...datos, zona: e.target.value })}
            />
          </div>
          <div className="campo">
            <label htmlFor="mesa-capacidad">Puestos</label>
            <input
              id="mesa-capacidad"
              type="number"
              min={0}
              max={99}
              value={datos.capacidad}
              onChange={(e) => setDatos({ ...datos, capacidad: Number(e.target.value) })}
            />
          </div>
          {ubicaciones.length > 1 && (
            <div className="campo">
              <label htmlFor="mesa-sede">Sede</label>
              <select
                id="mesa-sede"
                value={datos.ubicacion ?? ""}
                onChange={(e) => setDatos({ ...datos, ubicacion: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">Sin sede (ve todos los menús)</option>
                {ubicaciones.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {mesa && (
          <label className="campo-switch">
            <input type="checkbox" checked={!!datos.activo} onChange={(e) => setDatos({ ...datos, activo: e.target.checked })} />
            Mesa en uso (si la apagas, su QR deja de recibir pedidos)
          </label>
        )}
      </form>
    </Modal>
  );
}

// ==========================================================================
// Hoja para imprimir
// ==========================================================================
function HojaImpresion({ mesas, nombreNegocio, onListo }: { mesas: Mesa[]; nombreNegocio: string; onListo: () => void }) {
  const [imagenes, setImagenes] = useState<Record<number, string>>({});

  useEffect(() => {
    let vivo = true;
    const creadas: string[] = [];
    Promise.all(
      mesas.map((m) =>
        imagenQr(m.id).then((b) => {
          const url = URL.createObjectURL(b);
          creadas.push(url);
          return [m.id, url] as const;
        })
      )
    )
      .then((pares) => vivo && setImagenes(Object.fromEntries(pares)))
      .catch((err) => {
        alertaError(extraerMensajeError(err, "No se pudieron preparar los QR."));
        onListo();
      });
    return () => {
      vivo = false;
      creadas.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [mesas]); // eslint-disable-line react-hooks/exhaustive-deps

  const listas = Object.keys(imagenes).length === mesas.length && mesas.length > 0;
  useEffect(() => {
    if (!listas) return;
    const fin = () => onListo();
    window.addEventListener("afterprint", fin, { once: true });
    // Un respiro para que las <img> pinten antes de abrir el diálogo.
    const id = window.setTimeout(() => window.print(), 300);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("afterprint", fin);
    };
  }, [listas]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="impresion-qr" aria-hidden>
      {mesas.map((m) => (
        <div key={m.id} className="impresion-qr-tarjeta">
          <p className="impresion-qr-negocio">{nombreNegocio}</p>
          <h2>{m.nombre}</h2>
          {imagenes[m.id] && <img src={imagenes[m.id]} alt="" />}
          <p className="impresion-qr-texto">Escanea para ver el menú y pedir</p>
          <p className="impresion-qr-codigo">{m.codigo}</p>
        </div>
      ))}
    </div>
  );
}

// ==========================================================================
// La página
// ==========================================================================
/**
 * Las mesas del negocio: su estado ahora mismo y su QR.
 *
 * Una tarjeta por mesa, agrupadas por zona, porque la pregunta del mesero es
 * «¿qué mesa está pidiendo?» y se responde mirando, no leyendo una tabla.
 * Veinte mesas, veinte QR distintos: cada uno le dice al sistema qué mesa es.
 */
export function MesasPage() {
  const { usuario, negocioActivo } = useAuth();
  const puedeGestionar = tienePermiso(usuario, "servicio_qr.change_puntoqr");
  const puedeCerrar = tienePermiso(usuario, "servicio_qr.change_sesionmesa");

  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ubicaciones, setUbicaciones] = useState<{ id: number; nombre: string }[]>([]);
  const [viendo, setViendo] = useState<number | null>(null);
  const [editando, setEditando] = useState<Mesa | "nueva" | null>(null);
  const [imprimiendo, setImprimiendo] = useState<Mesa[] | null>(null);

  const cargar = useCallback(() => {
    obtenerMesas()
      .then((m) => {
        setMesas(m);
        setError(null);
      })
      .catch((err) => setError(extraerMensajeError(err, "No se pudieron cargar las mesas.")))
      .finally(() => setCargando(false));
  }, []);

  // En vivo: cada aviso («alguien escaneó la 4», «la 7 pidió») recarga. Sin
  // socket, se vuelve a preguntar cada 20 s como antes.
  const enVivo = useCanal("mesas", cargar);
  useEffect(cargar, [cargar]);
  useEffect(() => {
    if (enVivo) return;
    const id = window.setInterval(() => document.visibilityState === "visible" && cargar(), REFRESCO_MS);
    return () => window.clearInterval(id);
  }, [cargar, enVivo]);

  useEffect(() => {
    if (!puedeGestionar) return;
    obtenerUbicaciones()
      .then((u) => setUbicaciones(u.filter((x) => x.activa).map((x) => ({ id: x.id, nombre: x.nombre }))))
      .catch(() => setUbicaciones([]));
  }, [puedeGestionar]);

  const porZona = useMemo(() => {
    const grupos = new Map<string, Mesa[]>();
    for (const m of mesas) {
      const zona = m.zona || "Sin zona";
      grupos.set(zona, [...(grupos.get(zona) ?? []), m]);
    }
    return [...grupos.entries()];
  }, [mesas]);

  const reemplazar = (m: Mesa) => setMesas((lista) => {
    const existe = lista.some((x) => x.id === m.id);
    return existe ? lista.map((x) => (x.id === m.id ? m : x)) : [...lista, m];
  });

  async function cerrar(m: Mesa) {
    const ok = await confirmarAccion(
      `¿Liberar ${m.nombre}?`,
      m.estado.pedidos
        ? `Tiene ${m.estado.pedidos} ${m.estado.pedidos === 1 ? "pedido" : "pedidos"} por ${formatoPrecio(m.estado.total)}. Hazlo cuando ya se haya cobrado: el siguiente que escanee empezará una cuenta nueva.`
        : "Lo que estuvieran armando sin enviar se descarta.",
      "Liberar mesa"
    );
    if (!ok) return;
    try {
      reemplazar(await cerrarMesa(m.id));
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo liberar la mesa."));
    }
  }

  const sinDominio = mesas.length > 0 && mesas.every((m) => !m.qr?.url);
  const imprimibles = mesas.filter((m) => m.activo && m.qr?.activo && m.qr.url);
  const mesaViendo = mesas.find((m) => m.id === viendo) ?? null;
  const ocupadas = mesas.filter((m) => m.estado.estado !== "LIBRE").length;

  return (
    <div className="pagina pagina-mesas">
      <HeroVista
        titulo="Mesas y QR"
        descripcion="Tus mesas, su estado y el código QR con el que los clientes piden desde la mesa."
        indicadores={mesas.length > 0 ? [{ icono: LayoutGrid, valor: mesas.length, etiqueta: "Mesas" }, { icono: Users, valor: ocupadas, etiqueta: "Ocupadas", tono: ocupadas > 0 ? "verde" : "neutro" }] : undefined}
        acciones={
          <>
            {imprimibles.length > 0 && (
              <button className="btn secundario" onClick={() => setImprimiendo(imprimibles)}>
                <Printer size={15} /> Imprimir QR
              </button>
            )}
            {puedeGestionar && (
              <button className="btn" onClick={() => setEditando("nueva")}>
                <Plus size={15} /> Nueva mesa
              </button>
            )}
          </>
        }
      />

      {error && <div className="error-box" role="alert">{error}</div>}
      {sinDominio && (
        <div className="aviso-mesas">
          <AlertTriangle size={16} /> Este negocio todavía no tiene un dominio verificado, así que sus QR no tendrían a dónde llevar.
        </div>
      )}

      {cargando ? (
        <p className="vacio">Cargando…</p>
      ) : mesas.length === 0 ? (
        <div className="panel mesas-vacio">
          <QrCode size={32} />
          <p>Todavía no hay mesas. Crea una por cada mesa del local: cada una tendrá su propio QR.</p>
          {puedeGestionar && (
            <button className="btn" onClick={() => setEditando("nueva")}>
              <Plus size={15} /> Crear la primera mesa
            </button>
          )}
        </div>
      ) : (
        porZona.map(([zona, lista]) => (
          <section key={zona} className="mesas-zona" aria-label={zona}>
            <h3>{zona}</h3>
            <div className="mesas-grid">
              {lista.map((m) => (
                <article
                  key={m.id}
                  className={`mesa-tarjeta mesa-tarjeta--${m.estado.estado.toLowerCase()} ${m.activo ? "" : "mesa-tarjeta--apagada"}`}
                >
                  <button type="button" className="mesa-tarjeta-qr" onClick={() => setViendo(m.id)} aria-label={`Ver el QR de ${m.nombre}`}>
                    <MiniQr mesa={m} />
                  </button>
                  <div className="mesa-tarjeta-info">
                    <strong>{m.nombre}</strong>
                    <span className="mesa-tarjeta-meta">
                      {m.capacidad > 0 && (
                        <>
                          <Users size={12} /> {m.capacidad}
                        </>
                      )}
                      {!m.activo && " · Apagada"}
                      {m.qr && !m.qr.activo && " · QR desactivado"}
                    </span>
                    <span className={`mesa-estado mesa-estado--${m.estado.estado.toLowerCase()}`}>
                      {TEXTO_ESTADO[m.estado.estado]}
                      {m.estado.estado === "CON_PEDIDOS" &&
                        ` · ${m.estado.pedidos} · ${formatoPrecio(m.estado.total)}`}
                    </span>
                    {m.estado.desde && <small>Desde las {hora(m.estado.desde)}</small>}
                  </div>
                  <div className="mesa-tarjeta-acciones">
                    {puedeGestionar && (
                      <button className="btn-icon" onClick={() => setEditando(m)} aria-label={`Editar ${m.nombre}`}>
                        <Pencil size={15} />
                      </button>
                    )}
                    {puedeCerrar && m.estado.estado !== "LIBRE" && (
                      <button className="btn secundario sm" onClick={() => cerrar(m)}>
                        Liberar
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      )}

      {mesaViendo && (
        <DetalleQr mesa={mesaViendo} puedeGestionar={puedeGestionar} onCambio={reemplazar} onCerrar={() => setViendo(null)} />
      )}
      {editando && (
        <FormMesa
          mesa={editando === "nueva" ? null : editando}
          ubicaciones={ubicaciones}
          onCerrar={() => setEditando(null)}
          onGuardado={(m) => {
            reemplazar(m);
            setEditando(null);
          }}
        />
      )}
      {imprimiendo && (
        <HojaImpresion
          mesas={imprimiendo}
          nombreNegocio={negocioActivo?.nombre ?? ""}
          onListo={() => setImprimiendo(null)}
        />
      )}
    </div>
  );
}
