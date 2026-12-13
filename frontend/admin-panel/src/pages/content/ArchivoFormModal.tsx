import { useState, type FormEvent } from "react";
import { actualizarArchivo } from "../../api/media";
import { Modal } from "../../components/Modal";
import type { Archivo } from "../../types";
import { extraerMensajeError, formatoTamano } from "../../utils";

interface Props {
  archivo: Archivo;
  onCerrar: () => void;
  onGuardado: (archivo: Archivo) => void;
}

/** Lo editable de un archivo ya subido: cómo se llama y, si es imagen, su alt. */
export function ArchivoFormModal({ archivo, onCerrar, onGuardado }: Props) {
  const esImagen = archivo.tipo === "IMAGEN";
  const [nombre, setNombre] = useState(archivo.nombre_original);
  const [alt, setAlt] = useState(archivo.texto_alternativo);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (guardando) return;
    if (!nombre.trim()) {
      setError("El nombre es obligatorio.");
      return;
    }
    setError(null);
    setGuardando(true);
    try {
      onGuardado(
        await actualizarArchivo(archivo.id, {
          nombre_original: nombre.trim(),
          ...(esImagen && { texto_alternativo: alt.trim() }),
        })
      );
    } catch (err) {
      setError(extraerMensajeError(err, "No se pudo guardar el archivo."));
      setGuardando(false);
    }
  }

  return (
    <Modal
      titulo="Editar archivo"
      onCerrar={onCerrar}
      amplio
      medio
      cerrarConEscape
      footer={
        <>
          <button type="button" className="btn secundario" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" form="form-archivo" className="btn primario" disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <form id="form-archivo" onSubmit={guardar}>
        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}
        {esImagen && archivo.url && (
          <div className="archivo-editar-previa">
            <img src={archivo.url} alt={archivo.texto_alternativo} />
            <span>
              {archivo.ancho && archivo.alto ? `${archivo.ancho} × ${archivo.alto} px · ` : ""}
              {formatoTamano(archivo.tamano)}
            </span>
          </div>
        )}
        <div className="campo">
          <label htmlFor="archivo-nombre">Nombre *</label>
          <input id="archivo-nombre" value={nombre} maxLength={255} onChange={(e) => setNombre(e.target.value)} />
          <p className="campo-ayuda">Con este nombre lo encuentras en la biblioteca. El enlace del archivo no cambia.</p>
        </div>
        {esImagen && (
          <div className="campo">
            <label htmlFor="archivo-alt">Texto alternativo (alt)</label>
            <input
              id="archivo-alt"
              value={alt}
              maxLength={125}
              onChange={(e) => setAlt(e.target.value)}
              placeholder="Bolsa de arveja verde de 500 g"
              aria-describedby="archivo-alt-ayuda"
            />
            <p className="campo-ayuda" id="archivo-alt-ayuda">
              Describe lo que se ve. Se copia al producto cuando eliges esta foto y el producto aún no tiene su propio
              texto. {alt.length}/125
            </p>
          </div>
        )}
      </form>
    </Modal>
  );
}
