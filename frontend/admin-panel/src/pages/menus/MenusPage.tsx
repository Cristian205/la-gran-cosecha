import { ChevronLeft, ChevronRight, Plus, Repeat } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { obtenerMenus, type Menu } from "../../api/menus";
import { useAuth } from "../../auth/AuthContext";
import { useCanal } from "../../tiempoReal/useCanal";
import { extraerMensajeError, tienePermiso } from "../../utils";
import { diaCorto, fechaLocalISO, hoyISO, sumarDias } from "../../utils/fechas";
import { EditorMenu } from "./EditorMenu";
import { DIAS, diasLegibles, etiquetaDeEstado, franja } from "./textos";
import "./menus.css";
import HeroVista from "../../components/HeroVista";

/** El lunes de la semana de `d`. La semana del negocio empieza en lunes. */
function lunesDe(d: Date): Date {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  r.setDate(r.getDate() - ((r.getDay() + 6) % 7));
  return r;
}

/** ¿Rige este recurrente ese día de la semana? La regla de `vigencia.rige_el_dia`. */
function rigeEl(menu: Menu, indice: number): boolean {
  return menu.dias_semana.includes(indice);
}

/**
 * Los menús de la semana.
 *
 * Es un calendario y no una tabla porque la pregunta de todos los días es
 * «¿qué hay el jueves?», y una tabla obliga a leer fechas para responderla.
 * Los recurrentes —la carta, los desayunos— aparecen en cada día que rigen,
 * marcados con el ícono de repetir, para que se vea de un vistazo qué se
 * ofrece de verdad ese día y no solo lo que se armó para él.
 */
export function MenusPage() {
  const { usuario } = useAuth();
  const puedeEditar = tienePermiso(usuario, "menus.change_menu");

  const [lunes, setLunes] = useState(() => lunesDe(new Date()));
  const [menus, setMenus] = useState<Menu[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ id: number | null; fecha?: string } | null>(null);

  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)), [lunes]);
  const hoy = hoyISO();

  const cargar = useCallback(() => {
    setError(null);
    obtenerMenus({ desde: fechaLocalISO(lunes), hasta: fechaLocalISO(sumarDias(lunes, 6)) })
      .then(setMenus)
      .catch((err) => setError(extraerMensajeError(err, "No se pudieron cargar los menús.")))
      .finally(() => setCargando(false));
  }, [lunes]);

  useEffect(cargar, [cargar]);
  // Lo que la cocina agota se ve aquí sin recargar la página.
  useCanal("menus", cargar);

  const recurrentes = menus.filter((m) => m.tipo === "RECURRENTE");

  return (
    <div className="pagina pagina-menus">
      <HeroVista
        titulo="Menús"
        descripcion="Planea el menú de cada día de la semana y publícalo en la tienda."
        acciones={
          <>
            <div className="menus-semana" role="group" aria-label="Semana">
              <button type="button" className="btn-icon" aria-label="Semana anterior" onClick={() => setLunes(sumarDias(lunes, -7))}>
                <ChevronLeft size={18} />
              </button>
              <button type="button" className="btn secundario sm" onClick={() => setLunes(lunesDe(new Date()))}>
                Esta semana
              </button>
              <button type="button" className="btn-icon" aria-label="Semana siguiente" onClick={() => setLunes(sumarDias(lunes, 7))}>
                <ChevronRight size={18} />
              </button>
              <span className="menus-rango">
                {diaCorto(dias[0])} – {diaCorto(dias[6])}
              </span>
            </div>
            {puedeEditar && (
              <button className="btn" onClick={() => setEditor({ id: null, fecha: hoy })}>
                <Plus size={15} /> Nuevo menú
              </button>
            )}
          </>
        }
      />

      {error && <div className="error-box" role="alert">{error}</div>}

      {cargando ? (
        <p className="vacio">Cargando…</p>
      ) : (
        <>
          <div className="menus-calendario">
            {dias.map((dia, i) => {
              const iso = fechaLocalISO(dia);
              const delDia = menus
                // Los del día, en cualquier estado (también los finalizados:
                // son historia de ese día). Los recurrentes, solo si siguen vivos.
                .filter((m) => (m.tipo === "DIARIO" ? m.fecha === iso : m.estado !== "FINALIZADO" && rigeEl(m, i)))
                .sort((a, b) => b.prioridad - a.prioridad || a.hora_inicio.localeCompare(b.hora_inicio));
              const pasado = iso < hoy;
              return (
                <section
                  key={iso}
                  className={`menus-dia ${iso === hoy ? "menus-dia--hoy" : ""} ${pasado ? "menus-dia--pasado" : ""}`}
                  aria-label={`${DIAS[i]} ${diaCorto(dia)}`}
                >
                  <header className="menus-dia-cabecera">
                    <span>{DIAS[i]}</span>
                    <strong>{dia.getDate()}</strong>
                    {iso === hoy && <em>Hoy</em>}
                  </header>
                  <div className="menus-dia-lista">
                    {delDia.map((m) => {
                      const estado = etiquetaDeEstado(m);
                      return (
                        <button key={m.id} type="button" className="menus-tarjeta" onClick={() => setEditor({ id: m.id })}>
                          <span className="menus-tarjeta-nombre">
                            {m.tipo === "RECURRENTE" && <Repeat size={12} aria-label="Se repite cada semana" />}
                            {m.nombre}
                          </span>
                          <span className="menus-tarjeta-franja">{franja(m)}</span>
                          <span className="menus-tarjeta-pie">
                            <span className={`menu-estado menu-estado--${estado.clase}`}>{estado.texto}</span>
                            <span>
                              {m.items.length} {m.items.length === 1 ? "plato" : "platos"}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                    {delDia.length === 0 && <p className="menus-dia-vacio">Sin menú</p>}
                    {puedeEditar && !pasado && (
                      <button
                        type="button"
                        className="menus-dia-agregar"
                        onClick={() => setEditor({ id: null, fecha: iso })}
                        aria-label={`Nuevo menú para el ${DIAS[i].toLowerCase()} ${dia.getDate()}`}
                      >
                        <Plus size={14} aria-hidden /> Agregar
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          {recurrentes.length > 0 && (
            <section className="panel menus-recurrentes" aria-labelledby="menus-recurrentes-titulo">
              <h3 id="menus-recurrentes-titulo">
                <Repeat size={15} aria-hidden /> Se repiten cada semana
              </h3>
              <ul>
                {recurrentes.map((m) => {
                  const estado = etiquetaDeEstado(m);
                  return (
                    <li key={m.id}>
                      <button type="button" onClick={() => setEditor({ id: m.id })}>
                        <strong>{m.nombre}</strong>
                        <span>
                          {diasLegibles(m.dias_semana)} · {franja(m)}
                        </span>
                        <span className={`menu-estado menu-estado--${estado.clase}`}>{estado.texto}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {editor && (
        <EditorMenu
          key={editor.id ?? `nuevo-${editor.fecha}`}
          menuId={editor.id}
          fechaInicial={editor.fecha}
          onCerrar={() => setEditor(null)}
          onCambio={(menu) => {
            cargar();
            // Al crear o duplicar, el editor pasa al menú nuevo.
            if (menu && menu.id !== editor.id) setEditor({ id: menu.id });
          }}
        />
      )}
    </div>
  );
}
