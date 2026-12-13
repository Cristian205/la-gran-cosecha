import { Search } from "lucide-react";
import { useState } from "react";
import type { Archivo } from "../types";
import { ArchivosGrid } from "./ArchivosGrid";
import { CargarMasArchivos } from "./CargarMasArchivos";
import { Modal } from "./Modal";
import { usarBiblioteca } from "./usarBiblioteca";

interface Props {
  onCerrar: () => void;
  onSeleccionar: (archivo: Archivo) => void;
}

export function MediaPickerModal({ onCerrar, onSeleccionar }: Props) {
  const [busqueda, setBusqueda] = useState("");
  const { archivos, total, hayMas, cargando, cargandoMas, error, cargarMas } = usarBiblioteca({
    tipo: "IMAGEN",
    busqueda,
  });

  return (
    <Modal ancho titulo="Elegir de la biblioteca" onCerrar={onCerrar}>
      <div className="buscador" style={{ marginBottom: "1rem" }}>
        <Search size={16} />
        <input
          placeholder="Buscar por nombre…"
          data-sin-cambios
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          autoFocus
        />
      </div>
      {error && <div className="error-box">{error}</div>}
      <ArchivosGrid archivos={archivos} cargando={cargando} onClicTarjeta={onSeleccionar} />
      {!cargando && (
        <CargarMasArchivos
          mostrados={archivos.length}
          total={total}
          hayMas={hayMas}
          cargando={cargandoMas}
          onCargar={cargarMas}
        />
      )}
    </Modal>
  );
}
