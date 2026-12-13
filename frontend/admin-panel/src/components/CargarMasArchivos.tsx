interface Props {
  mostrados: number;
  total: number;
  hayMas: boolean;
  cargando: boolean;
  onCargar: () => void;
}

/** Pie de la biblioteca: cuántos se ven de cuántos hay, y el botón para seguir. */
export function CargarMasArchivos({ mostrados, total, hayMas, cargando, onCargar }: Props) {
  if (!hayMas) return null;
  return (
    <div className="archivos-mas">
      <span role="status">
        Mostrando {mostrados} de {total}
      </span>
      <button type="button" className="btn secundario sm" onClick={onCargar} disabled={cargando}>
        {cargando ? "Cargando…" : "Cargar más"}
      </button>
    </div>
  );
}
