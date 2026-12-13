import { Copy, FolderUp, Pencil, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { eliminarArchivo, subirArchivo } from "../../api/media";
import { ArchivosGrid } from "../../components/ArchivosGrid";
import { CargarMasArchivos } from "../../components/CargarMasArchivos";
import { Tooltip } from "../../components/Tooltip";
import { usarBiblioteca } from "../../components/usarBiblioteca";
import type { Archivo } from "../../types";
import { extraerMensajeError, formatoTamano } from "../../utils";
import { alertaError, confirmarEliminar } from "../../utils/alertas";
import { ArchivoFormModal } from "./ArchivoFormModal";

const FILTROS: { valor: Archivo["tipo"] | ""; etiqueta: string }[] = [
  { valor: "", etiqueta: "Todos" },
  { valor: "IMAGEN", etiqueta: "Imágenes" },
  { valor: "VIDEO", etiqueta: "Videos" },
  { valor: "DOCUMENTO", etiqueta: "Documentos" },
];

const TIPOS_ACEPTADOS =
  "image/png,image/jpeg,image/webp,image/gif,image/svg+xml,video/mp4,video/webm,video/quicktime,application/pdf";

export function ArchivosTab() {
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Archivo["tipo"] | "">("");
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiadoId, setCopiadoId] = useState<number | null>(null);
  const [editando, setEditando] = useState<Archivo | null>(null);
  const biblioteca = usarBiblioteca({ tipo: filtro || undefined, busqueda });
  const { archivos, total, peso, cargando } = biblioteca;

  async function subir(lista: FileList | null) {
    if (!lista || lista.length === 0) return;
    setError(null);
    setSubiendo(true);
    try {
      for (const archivo of Array.from(lista)) {
        await subirArchivo(archivo);
      }
    } catch {
      setError("No se pudo subir uno o más archivos (revisa el formato y el tamaño).");
    } finally {
      setSubiendo(false);
      // También si una falló: las anteriores ya están en la biblioteca.
      void biblioteca.recargar();
    }
  }

  async function eliminar(a: Archivo) {
    if (!(await confirmarEliminar(`¿Eliminar "${a.nombre_original}"?`, "Esta acción no se puede deshacer.")))
      return;
    try {
      await eliminarArchivo(a.id);
      biblioteca.quitar(a);
    } catch (err) {
      alertaError(extraerMensajeError(err, "No se pudo eliminar el archivo."));
    }
  }

  function copiarEnlace(a: Archivo) {
    if (!a.url) return;
    navigator.clipboard.writeText(a.url).then(() => {
      setCopiadoId(a.id);
      setTimeout(() => setCopiadoId(null), 1500);
    });
  }

  return (
    <div className="panel">
      <div className="cabecera">
        <h2>
          Biblioteca de archivos ({total})
          {total > 0 && (
            <span className="archivos-peso-total" title="Lo que ocupan todos los archivos que coinciden con la búsqueda y el filtro">
              {" "}· {formatoTamano(peso)} en total
            </span>
          )}
        </h2>
        <label className="btn primario sm archivos-subir-btn">
          <FolderUp size={15} /> {subiendo ? "Subiendo…" : "Subir archivos"}
          <input
            type="file"
            multiple
            accept={TIPOS_ACEPTADOS}
            onChange={(e) => subir(e.target.files)}
            disabled={subiendo}
            hidden
          />
        </label>
      </div>

      {(error ?? biblioteca.error) && (
        <div className="error-box" style={{ margin: "0 1.2rem 1rem" }}>
          {error ?? biblioteca.error}
        </div>
      )}

      <div className="filtros-bar">
        <div className="buscador">
          <Search size={16} />
          <input
            placeholder="Buscar por nombre…"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
        </div>
        <div className="segmentado">
          {FILTROS.map((f) => (
            <button
              key={f.valor}
              type="button"
              className={filtro === f.valor ? "activo" : ""}
              onClick={() => setFiltro(f.valor)}
            >
              {f.etiqueta}
            </button>
          ))}
        </div>
      </div>

      <div style={{ padding: "0 1.2rem 1.2rem" }}>
        <ArchivosGrid
          archivos={archivos}
          cargando={cargando}
          renderAcciones={(a) => (
            <>
              <Tooltip label="Editar">
                <button
                  type="button"
                  className="btn-icon editar"
                  onClick={() => setEditando(a)}
                  aria-label={`Editar ${a.nombre_original}`}
                >
                  <Pencil size={15} />
                </button>
              </Tooltip>
              <Tooltip label={copiadoId === a.id ? "¡Copiado!" : "Copiar enlace"}>
                <button
                  type="button"
                  className="btn-icon copiar"
                  onClick={() => copiarEnlace(a)}
                  aria-label="Copiar enlace"
                >
                  <Copy size={15} />
                </button>
              </Tooltip>
              <Tooltip label="Eliminar">
                <button
                  type="button"
                  className="btn-icon peligro"
                  onClick={() => eliminar(a)}
                  aria-label="Eliminar"
                >
                  <Trash2 size={15} />
                </button>
              </Tooltip>
            </>
          )}
        />
        {!cargando && (
          <CargarMasArchivos
            mostrados={archivos.length}
            total={total}
            hayMas={biblioteca.hayMas}
            cargando={biblioteca.cargandoMas}
            onCargar={biblioteca.cargarMas}
          />
        )}
      </div>

      {editando && (
        <ArchivoFormModal
          archivo={editando}
          onCerrar={() => setEditando(null)}
          onGuardado={(guardado) => {
            biblioteca.reemplazar(guardado);
            setEditando(null);
          }}
        />
      )}
    </div>
  );
}
