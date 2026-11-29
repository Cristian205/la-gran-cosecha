import { AlertTriangle, Ban, CheckCircle2, Copy, History, ImageOff, Pause, Play, Send, Trash2, UtensilsCrossed } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  accionMenu,
  actualizarMenu,
  actualizarPlato,
  agregarPlato,
  crearMenu,
  duplicarMenu,
  eliminarMenu,
  historialMenu,
  marcarAgotado,
  obtenerMenu,
  quitarPlato,
  type AccionMenu,
  type EventoMenu,
  type ItemMenu,
  type Menu,
  type MenuPayload,
} from "../../api/menus";
import { obtenerProductos } from "../../api/resources";
import { useAuth } from "../../auth/AuthContext";
import { Combobox } from "../../components/Combobox";
import { Modal } from "../../components/Modal";
import { PasosModal } from "../../components/PasosModal";
import type { Producto } from "../../types";
import { extraerMensajeError, formatoPrecio, tienePermiso } from "../../utils";
import { alertaError, alertaExito, confirmarAccion, confirmarEliminar } from "../../utils/alertas";
import { fechaCorta, hoyISO } from "../../utils/fechas";
import { DIAS_CORTOS, diasLegibles, etiquetaDeEstado, franja } from "./textos";

interface Props {
  /** Null = crear uno nuevo. */
  menuId: number | null;
  /** La fecha con la que nace uno nuevo (el día en que se pulsó «+»). */
  fechaInicial?: string;
  onCerrar: () => void;
  /** Algo cambió: la semana se recarga. Con el menú nuevo si se creó o duplicó. */
  onCambio: (menu?: Menu) => void;
}

type Pestana = "platos" | "datos" | "historial";

const VACIO: MenuPayload = {
  nombre: "",
  descripcion: "",
  tipo: "DIARIO",
  fecha: null,
  dias_semana: [],
  hora_inicio: "12:00",
  hora_fin: "15:30",
  prioridad: 0,
};

const hhmm = (h: string) => h.slice(0, 5);

/**
 * Un menú: sus datos, sus platos y lo que le pasó.
 *
 * Los platos se guardan uno a uno, al momento (precio y cupo al salir del
 * campo): con un menú publicado, la cocina y el salón están mirando, y un
 * «Guardar» al final que alguien olvida pulsar deja el menú distinto de lo
 * que se cree. Los datos del menú sí van con su botón, porque cambian juntos.
 */
export function EditorMenu({ menuId, fechaInicial, onCerrar, onCambio }: Props) {
  const { usuario } = useAuth();
  const puedeEditar = tienePermiso(usuario, "menus.change_menu");
  const puedeAgotar = tienePermiso(usuario, "menus.agotar_item");

  const [menu, setMenu] = useState<Menu | null>(null);
  const [cargando, setCargando] = useState(menuId !== null);
  const [pestana, setPestana] = useState<Pestana>(menuId === null ? "datos" : "platos");
  const [datos, setDatos] = useState<MenuPayload>({ ...VACIO, fecha: fechaInicial ?? hoyISO() });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [productos, setProductos] = useState<Producto[] | null>(null);
  const [historial, setHistorial] = useState<EventoMenu[] | null>(null);
  const [duplicando, setDuplicando] = useState(false);
  const [fechaCopia, setFechaCopia] = useState(hoyISO());

  function aplicar(m: Menu) {
    setMenu(m);
    setDatos({
      nombre: m.nombre,
      descripcion: m.descripcion,
      tipo: m.tipo,
      fecha: m.fecha,
      dias_semana: m.dias_semana,
      hora_inicio: hhmm(m.hora_inicio),
      hora_fin: hhmm(m.hora_fin),
      prioridad: m.prioridad,
    });
  }

  useEffect(() => {
    if (menuId === null) return;
    obtenerMenu(menuId)
      .then(aplicar)
      .catch((err) => alertaError(extraerMensajeError(err, "No se pudo abrir el menú.")))
      .finally(() => setCargando(false));
  }, [menuId]);

  useEffect(() => {
    if (pestana === "platos" && productos === null && menu) {
      obtenerProductos({ estado: "activos" })
        .then(setProductos)
        .catch(() => setProductos([]));
    }
    if (pestana === "historial" && menu) {
      setHistorial(null);
      historialMenu(menu.id)
        .then(setHistorial)
        .catch(() => setHistorial([]));
    }
  }, [pestana, menu?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const editable = puedeEditar && menu?.estado !== "FINALIZADO";

  /** Las presentaciones que todavía no están en el menú, para el buscador. */
  const opcionesPlato = useMemo(() => {
    const yaEstan = new Set(menu?.items.map((i) => i.presentacion));
    return (productos ?? []).flatMap((p) =>
      p.presentaciones
        .filter((pr) => !yaEstan.has(pr.id))
        .map((pr) => ({
          valor: pr.id,
          etiqueta: p.presentaciones.length > 1 ? `${p.nombre_producto} · ${pr.nombre_presentacion}` : p.nombre_producto,
          detalle: formatoPrecio(pr.precio_unitario),
        }))
    );
  }, [productos, menu?.items]);

  async function refrescar() {
    if (!menu) return;
    const m = await obtenerMenu(menu.id);
    aplicar(m);
    onCambio();
  }

  async function guardarDatos(e: React.FormEvent) {
    e.preventDefault();
    if (guardando) return;
    const payload: MenuPayload = {
      ...datos,
      nombre: datos.nombre.trim(),
      fecha: datos.tipo === "DIARIO" ? datos.fecha : null,
      dias_semana: datos.tipo === "RECURRENTE" ? datos.dias_semana : [],
    };
    const locales: Record<string, string> = {};
    if (!payload.nombre) locales.nombre = "Escribe el nombre del menú.";
    if (payload.tipo === "DIARIO" && !payload.fecha) locales.fecha = "Elige la fecha.";
    if (payload.tipo === "RECURRENTE" && payload.dias_semana.length === 0) locales.dias_semana = "Elige al menos un día.";
    if (payload.hora_fin <= payload.hora_inicio) locales.hora_fin = "Debe ser posterior a la hora de inicio.";
    setErrores(locales);
    if (Object.keys(locales).length) return;

    setGuardando(true);
    try {
      if (menu) {
        aplicar(await actualizarMenu(menu.id, payload));
        alertaExito("Menú actualizado");
        onCambio();
      } else {
        const nuevo = await crearMenu(payload);
        aplicar(nuevo);
        setPestana("platos");
        onCambio(nuevo);
      }
    } catch (err) {
      const datosError = (err as { response?: { data?: Record<string, unknown> } })?.response?.data ?? {};
      const porCampo: Record<string, string> = {};
      for (const [campo, valor] of Object.entries(datosError)) {
        if (Array.isArray(valor)) porCampo[campo] = String(valor[0]);
      }
      if (Object.keys(porCampo).length) setErrores(porCampo);
      else alertaError(extraerMensajeError(err, "No se pudo guardar el menú."));
    } finally {
      setGuardando(false);
    }
  }

  async function ejecutar(accion: AccionMenu) {
    if (!menu || ocupado) return;
    if (accion === "finalizar") {
      const ok = await confirmarAccion(
        "¿Finalizar el menú?",
        "Deja de verse y de poder pedirse. No se reabre: para volver a ofrecerlo, duplícalo.",
        "Finalizar"
      );
      if (!ok) return;
    }
    setOcupado(true);
    try {
      aplicar(await accionMenu(menu.id, accion));
      onCambio();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo completar la acción."));
    } finally {
      setOcupado(false);
    }
  }

  async function duplicar(fecha: string | null) {
    if (!menu || ocupado) return;
    setDuplicando(false);
    setOcupado(true);
    try {
      const copia = await duplicarMenu(menu.id, fecha);
      alertaExito("Menú duplicado. Revísalo y publícalo cuando esté listo.");
      onCambio(copia);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo duplicar el menú."));
    } finally {
      setOcupado(false);
    }
  }

  async function eliminar() {
    if (!menu) return;
    if (!(await confirmarEliminar(`¿Eliminar el borrador «${menu.nombre}»?`))) return;
    try {
      await eliminarMenu(menu.id);
      onCambio();
      onCerrar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo eliminar el menú."));
    }
  }

  async function agregar(presentacion: number | "") {
    if (!menu || presentacion === "") return;
    try {
      await agregarPlato(menu.id, presentacion);
      await refrescar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo agregar el plato."));
    }
  }

  async function guardarPlato(item: ItemMenu, cambios: Partial<Pick<ItemMenu, "precio" | "cupo">>) {
    const igual = Object.entries(cambios).every(([k, v]) => {
      const actual = item[k as keyof ItemMenu];
      return k === "precio" ? Number(actual ?? NaN) === Number(v ?? NaN) || (actual === null && v === null) : actual === v;
    });
    if (igual) return;
    try {
      await actualizarPlato(item.id, cambios);
      await refrescar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo guardar el plato."));
      await refrescar();
    }
  }

  async function alternarAgotado(item: ItemMenu) {
    try {
      await marcarAgotado(item.id, !item.agotado);
      await refrescar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo cambiar la disponibilidad."));
    }
  }

  async function quitar(item: ItemMenu) {
    if (!(await confirmarEliminar(`¿Quitar «${item.producto_nombre}» del menú?`))) return;
    try {
      await quitarPlato(item.id);
      await refrescar();
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo quitar el plato."));
    }
  }

  // ---------------------------------------------------------------- pie
  const acciones = menu && puedeEditar && (
    <>
      {menu.estado === "BORRADOR" && (
        <button type="button" className="btn peligro btn-con-icono" onClick={eliminar} disabled={ocupado}>
          <Trash2 size={15} aria-hidden /> Eliminar
        </button>
      )}
      <button
        type="button"
        className="btn secundario btn-con-icono"
        // Uno recurrente se copia tal cual; uno del día necesita su fecha.
        onClick={() => (menu.tipo === "DIARIO" ? setDuplicando(true) : duplicar(null))}
        disabled={ocupado}
      >
        <Copy size={15} aria-hidden /> Duplicar
      </button>
      <span className="pie-espacio" />
      {menu.estado === "PUBLICADO" && (
        <button type="button" className="btn secundario btn-con-icono" onClick={() => ejecutar("pausar")} disabled={ocupado}>
          <Pause size={15} aria-hidden /> Pausar
        </button>
      )}
      {menu.estado === "PAUSADO" && (
        <button type="button" className="btn secundario btn-con-icono" onClick={() => ejecutar("reanudar")} disabled={ocupado}>
          <Play size={15} aria-hidden /> Reanudar
        </button>
      )}
      {(menu.estado === "PUBLICADO" || menu.estado === "PAUSADO") && (
        <button type="button" className="btn secundario btn-con-icono" onClick={() => ejecutar("finalizar")} disabled={ocupado}>
          <Ban size={15} aria-hidden /> Finalizar
        </button>
      )}
      {menu.estado === "BORRADOR" && (
        <button
          type="button"
          className="btn primario btn-con-icono"
          onClick={() => ejecutar("publicar")}
          disabled={ocupado || menu.items.length === 0}
          title={menu.items.length === 0 ? "Agrega al menos un plato" : undefined}
        >
          <Send size={15} aria-hidden /> Publicar
        </button>
      )}
    </>
  );

  const pie =
    pestana === "datos" && editable ? (
      <>
        <button type="button" className="btn secundario" onClick={onCerrar} disabled={guardando}>
          Cancelar
        </button>
        <button type="submit" form="form-menu" className="btn primario" disabled={guardando} aria-busy={guardando}>
          {guardando ? "Guardando…" : menu ? "Guardar cambios" : "Crear y agregar platos"}
        </button>
      </>
    ) : (
      acciones || (
        <button type="button" className="btn secundario" onClick={onCerrar}>
          Cerrar
        </button>
      )
    );

  const estado = menu ? etiquetaDeEstado(menu) : null;
  const subtitulo = menu ? (
    <span className="menu-subtitulo">
      <span className={`menu-estado menu-estado--${estado!.clase}`}>{estado!.texto}</span>
      {menu.tipo === "DIARIO" ? menu.fecha : diasLegibles(menu.dias_semana)} · {franja(menu)}
    </span>
  ) : (
    "Un menú es lo que se ofrece en una franja: el almuerzo de hoy, la carta de siempre."
  );

  return (
    <Modal
      amplio
      ancho
      cerrarConEscape
      titulo={menu ? menu.nombre : "Nuevo menú"}
      subtitulo={subtitulo}
      clase="modal-menu"
      onCerrar={onCerrar}
      footer={pie}
      subcabecera={
        menu && (
          <PasosModal
            etiqueta="Secciones del menú"
            variante="pestanas"
            activo={pestana}
            onCambiar={(p) => setPestana(p as Pestana)}
            pasos={[
              { clave: "platos", titulo: "Platos", detalle: `${menu.items.length} ${menu.items.length === 1 ? "plato" : "platos"}` },
              { clave: "datos", titulo: "Datos", detalle: "Nombre, día y horario" },
              { clave: "historial", titulo: "Historial", detalle: "Quién cambió qué" },
            ]}
          />
        )
      }
    >
      {cargando ? (
        <p className="vacio">Cargando…</p>
      ) : (
        <>
          {menu?.estado === "FINALIZADO" && (
            <div className="aviso-menu" role="status">
              <AlertTriangle size={15} aria-hidden /> Este menú está finalizado y ya no se edita. Duplícalo para volver a ofrecerlo.
            </div>
          )}

          {/* ------------------------------------------------ Platos */}
          {pestana === "platos" && menu && (
            <section className="menu-platos" aria-label="Platos del menú">
              {editable && (
                <div className="menu-agregar">
                  <Combobox
                    id="menu-agregar-plato"
                    valor=""
                    opciones={opcionesPlato}
                    onCambiar={agregar}
                    placeholder={productos === null ? "Cargando el catálogo…" : "Agregar un plato del catálogo…"}
                    buscable
                    deshabilitado={productos === null}
                    icono={<UtensilsCrossed size={15} />}
                  />
                </div>
              )}

              {menu.items.length === 0 ? (
                <p className="vacio">Todavía no hay platos. Agrégalos desde el catálogo: el mismo plato sirve para todos los menús.</p>
              ) : (
                <ul className="menu-lista-platos">
                  {menu.items.map((item) => {
                    const usado = item.cupo ? Math.min(100, (item.vendidos / item.cupo) * 100) : 0;
                    return (
                      <li key={item.id} className={`menu-plato ${item.agotado ? "menu-plato--agotado" : ""}`}>
                        <div className="menu-plato-foto">
                          {item.imagen_url ? <img src={item.imagen_url} alt="" /> : <ImageOff size={18} aria-hidden />}
                        </div>
                        <div className="menu-plato-info">
                          <strong>{item.producto_nombre}</strong>
                          <span>
                            {item.presentacion_nombre} · {item.categoria_nombre}
                          </span>
                          {item.agotado && <span className="menu-plato-sello">Agotado</span>}
                        </div>

                        <label className="menu-plato-campo">
                          <span>Precio</span>
                          <input
                            inputMode="decimal"
                            disabled={!editable}
                            defaultValue={item.precio ?? ""}
                            placeholder={formatoPrecio(item.precio_catalogo)}
                            key={`p-${item.id}-${item.precio}`}
                            onBlur={(e) => {
                              const v = e.target.value.replace(/[^\d.]/g, "");
                              guardarPlato(item, { precio: v === "" ? null : v });
                            }}
                          />
                        </label>

                        <label className="menu-plato-campo">
                          <span>Cupo</span>
                          <input
                            inputMode="numeric"
                            disabled={!editable}
                            defaultValue={item.cupo ?? ""}
                            placeholder="Sin límite"
                            key={`c-${item.id}-${item.cupo}`}
                            onBlur={(e) => {
                              const v = e.target.value.replace(/\D/g, "");
                              guardarPlato(item, { cupo: v === "" ? null : Number(v) });
                            }}
                          />
                          {item.cupo !== null ? (
                            <span className="menu-cupo" aria-label={`${item.vendidos} de ${item.cupo} vendidos`}>
                              <span className="menu-cupo-barra">
                                <span style={{ width: `${usado}%` }} />
                              </span>
                              {item.vendidos}/{item.cupo}
                            </span>
                          ) : (
                            item.vendidos > 0 && <span className="menu-cupo">{item.vendidos} vendidos</span>
                          )}
                        </label>

                        <div className="menu-plato-acciones">
                          {puedeAgotar && menu.estado !== "FINALIZADO" && (
                            <button
                              type="button"
                              className={`btn sm ${item.agotado ? "primario" : "secundario"}`}
                              onClick={() => alternarAgotado(item)}
                            >
                              {item.agotado ? (
                                <>
                                  <CheckCircle2 size={14} aria-hidden /> Reponer
                                </>
                              ) : (
                                "Agotar"
                              )}
                            </button>
                          )}
                          {editable && (
                            <button
                              type="button"
                              className="btn-icon peligro"
                              aria-label={`Quitar ${item.producto_nombre}`}
                              onClick={() => quitar(item)}
                              disabled={item.vendidos > 0}
                              title={item.vendidos > 0 ? "Ya tiene ventas: márcalo agotado" : undefined}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="campo-ayuda">
                Precio vacío = el del catálogo. Cupo vacío = sin límite. Se guardan al salir del campo.
              </p>
            </section>
          )}

          {/* ------------------------------------------------- Datos */}
          {pestana === "datos" && (
            <form id="form-menu" className="menu-datos" onSubmit={guardarDatos} noValidate>
              <fieldset disabled={!editable && menu !== null} className="menu-datos-campos">
                <div className="campo">
                  <label htmlFor="mn-nombre">Nombre</label>
                  <input
                    id="mn-nombre"
                    autoFocus={!menu}
                    maxLength={120}
                    value={datos.nombre}
                    placeholder="Ej: Almuerzo ejecutivo, Desayunos, Carta"
                    onChange={(e) => setDatos({ ...datos, nombre: e.target.value })}
                    aria-invalid={errores.nombre ? true : undefined}
                  />
                  {errores.nombre && <p className="campo-error" role="alert">{errores.nombre}</p>}
                </div>

                <div className="campo">
                  <span className="menu-etiqueta">¿Cuándo se ofrece?</span>
                  <div className="menu-tipo" role="radiogroup" aria-label="Tipo de menú">
                    {(["DIARIO", "RECURRENTE"] as const).map((tipo) => (
                      <label key={tipo} className={`menu-tipo-opcion ${datos.tipo === tipo ? "activa" : ""}`}>
                        <input
                          type="radio"
                          name="mn-tipo"
                          checked={datos.tipo === tipo}
                          onChange={() => setDatos({ ...datos, tipo })}
                        />
                        <strong>{tipo === "DIARIO" ? "Un día concreto" : "Todas las semanas"}</strong>
                        <span>{tipo === "DIARIO" ? "El almuerzo del martes 3" : "La carta, los desayunos"}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {datos.tipo === "DIARIO" ? (
                  <div className="campo">
                    <label htmlFor="mn-fecha">Fecha</label>
                    <input
                      id="mn-fecha"
                      type="date"
                      value={datos.fecha ?? ""}
                      onChange={(e) => setDatos({ ...datos, fecha: e.target.value || null })}
                      aria-invalid={errores.fecha ? true : undefined}
                    />
                    {errores.fecha && <p className="campo-error" role="alert">{errores.fecha}</p>}
                  </div>
                ) : (
                  <div className="campo">
                    <span className="menu-etiqueta">Días</span>
                    <div className="menu-dias" role="group" aria-label="Días de la semana">
                      {DIAS_CORTOS.map((d, i) => {
                        const activo = datos.dias_semana.includes(i);
                        return (
                          <button
                            type="button"
                            key={d}
                            aria-pressed={activo}
                            className={`menu-dia ${activo ? "activo" : ""}`}
                            onClick={() =>
                              setDatos({
                                ...datos,
                                dias_semana: activo
                                  ? datos.dias_semana.filter((x) => x !== i)
                                  : [...datos.dias_semana, i].sort((a, b) => a - b),
                              })
                            }
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                    {errores.dias_semana && <p className="campo-error" role="alert">{errores.dias_semana}</p>}
                  </div>
                )}

                <div className="menu-horas">
                  <div className="campo">
                    <label htmlFor="mn-inicio">Desde</label>
                    <input id="mn-inicio" type="time" value={datos.hora_inicio} onChange={(e) => setDatos({ ...datos, hora_inicio: e.target.value })} />
                  </div>
                  <div className="campo">
                    <label htmlFor="mn-fin">Hasta</label>
                    <input
                      id="mn-fin"
                      type="time"
                      value={datos.hora_fin}
                      onChange={(e) => setDatos({ ...datos, hora_fin: e.target.value })}
                      aria-invalid={errores.hora_fin ? true : undefined}
                    />
                    {errores.hora_fin && <p className="campo-error" role="alert">{errores.hora_fin}</p>}
                  </div>
                  <div className="campo">
                    <label htmlFor="mn-prioridad">Prioridad</label>
                    <input
                      id="mn-prioridad"
                      type="number"
                      min={0}
                      max={100}
                      value={datos.prioridad}
                      onChange={(e) => setDatos({ ...datos, prioridad: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                </div>
                <p className="campo-ayuda">
                  Fuera de este horario el menú se ve, pero no se puede pedir: cierra solo, sin que nadie lo apague. Si dos menús
                  coinciden, el de mayor prioridad sale primero.
                </p>

                <div className="campo">
                  <label htmlFor="mn-descripcion">Descripción</label>
                  <textarea
                    id="mn-descripcion"
                    rows={2}
                    maxLength={500}
                    value={datos.descripcion}
                    placeholder="Ej: Incluye sopa del día, plato fuerte y jugo natural."
                    onChange={(e) => setDatos({ ...datos, descripcion: e.target.value })}
                  />
                </div>
              </fieldset>
            </form>
          )}

          {/* --------------------------------------------- Historial */}
          {pestana === "historial" && (
            <section aria-label="Historial del menú">
              {historial === null ? (
                <p className="vacio">Cargando…</p>
              ) : historial.length === 0 ? (
                <p className="vacio">Sin movimientos todavía.</p>
              ) : (
                <ol className="menu-historial">
                  {historial.map((ev) => (
                    <li key={ev.id}>
                      <History size={14} aria-hidden />
                      <div>
                        <strong>{ev.tipo_nombre}</strong>
                        <span>{ev.descripcion}</span>
                        <small>
                          {fechaCorta(ev.fecha)}
                          {ev.usuario_nombre ? ` · ${ev.usuario_nombre}` : ""}
                        </small>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </>
      )}

      {duplicando && menu && (
        <Modal
          amplio
          medio
          cerrarConEscape
          titulo="Duplicar menú"
          subtitulo={`Una copia de «${menu.nombre}» en borrador, con sus platos, precios y cupos. Nada vendido.`}
          onCerrar={() => setDuplicando(false)}
          footer={
            <>
              <button type="button" className="btn secundario" onClick={() => setDuplicando(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn primario"
                disabled={!fechaCopia || fechaCopia < hoyISO()}
                onClick={() => duplicar(fechaCopia)}
              >
                Duplicar
              </button>
            </>
          }
        >
          <div className="campo">
            <label htmlFor="mn-fecha-copia">¿Para qué día?</label>
            <input
              id="mn-fecha-copia"
              type="date"
              min={hoyISO()}
              value={fechaCopia}
              onChange={(e) => setFechaCopia(e.target.value)}
              autoFocus
            />
          </div>
        </Modal>
      )}
    </Modal>
  );
}
