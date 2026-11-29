"use client";

import { QrCode, ShoppingBag } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { MarcadorSinPie } from "@/componentes/MarcadorSinPie";
import { srcSetImagen, urlImagen } from "@/lib/imagen";
import {
  ErrorDeMesa,
  mesaApi,
  pedidoTerminado,
  TEXTO_ERROR_ENTRADA,
  type BorradorMesa,
  type DatosMesa,
} from "@/lib/mesa";
import { franja, textoDeEstado, UMBRAL_QUEDAN_POCAS } from "@/lib/menus";
import type { ItemMenu, MenuPublico } from "@/lib/tipos";
import { formatoPrecio } from "@/lib/utiles";
import { HojaPedido } from "./HojaPedido";
import { SelectorPlato } from "./SelectorPlato";
import { TusPedidos } from "./TusPedidos";

/** Cada cuánto se pregunta por el estado de los pedidos en curso. */
const SONDEO_MS = 8000;

function PlatoMesa({ item, pedible, onElegir }: { item: ItemMenu; pedible: boolean; onElegir: () => void }) {
  const quedanPocas = item.disponible && item.disponibles !== null && item.disponibles <= UMBRAL_QUEDAN_POCAS;
  const activo = pedible && item.disponible;
  return (
    <article className={`plato plato--mesa ${item.disponible ? "" : "plato--agotado"}`}>
      <button type="button" className="plato-enlace" onClick={onElegir} disabled={!activo}>
        <div className="plato-foto">
          {item.imagen_url ? (
            <img
              src={urlImagen(item.imagen_url, 480)}
              srcSet={srcSetImagen(item.imagen_url)}
              sizes="(max-width: 640px) 44vw, 260px"
              alt={item.imagen_alt}
              loading="lazy"
            />
          ) : (
            <span className="plato-foto-vacia" aria-hidden>
              {item.nombre.slice(0, 1)}
            </span>
          )}
          {!item.disponible && <span className="plato-sello">Agotado</span>}
          {quedanPocas && (
            <span className="plato-sello plato-sello--pocas">
              {item.disponibles === 1 ? "Queda 1" : `Quedan ${item.disponibles}`}
            </span>
          )}
        </div>
        <div className="plato-cuerpo">
          <h3 className="plato-nombre">{item.nombre}</h3>
          {item.descripcion && <p className="plato-descripcion">{item.descripcion}</p>}
          <p className="plato-precio">
            <strong>{formatoPrecio(item.precio)}</strong>
            {activo && <span className="plato-mas" aria-hidden>+</span>}
          </p>
        </div>
      </button>
    </article>
  );
}

function SeccionMenu({ menu, onElegir }: { menu: MenuPublico; onElegir: (i: ItemMenu) => void }) {
  return (
    <section className={`menu-hoy menu-hoy--${menu.estado_publico.toLowerCase()}`} aria-labelledby={`menu-${menu.id}`}>
      <header className="menu-hoy-cabecera">
        <div>
          <h2 id={`menu-${menu.id}`} className="menu-hoy-nombre">{menu.nombre}</h2>
          <p className="menu-hoy-franja">{franja(menu)}</p>
        </div>
        <span className={`menu-hoy-estado menu-hoy-estado--${menu.estado_publico.toLowerCase()}`}>
          <span className="menu-hoy-punto" aria-hidden />
          {textoDeEstado(menu)}
        </span>
      </header>
      <div className="menu-hoy-platos mesa-platos">
        {menu.items.map((item) => (
          <PlatoMesa key={item.id} item={item} pedible={menu.se_puede_pedir} onElegir={() => onElegir(item)} />
        ))}
      </div>
    </section>
  );
}

/**
 * La mesa: el menú de hoy, lo que se está armando y lo que ya se envió.
 *
 * Una sola página con hojas que suben desde abajo, y no varias rutas: en el
 * móvil de una mesa cada navegación es una espera, y el comensal no debería
 * perder de vista el menú para elegir una opción.
 *
 * Los cambios del borrador se ENCOLAN: se mandan de uno en uno y en orden.
 * Así un «+1» rápido seguido de «Enviar» confirma la versión que incluye ese
 * «+1», y no choca con ella.
 */
export function ExperienciaMesa({ errorDeEntrada }: { errorDeEntrada?: string }) {
  const [datos, setDatos] = useState<DatosMesa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [plato, setPlato] = useState<ItemMenu | null>(null);
  const [hojaAbierta, setHojaAbierta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [recien, setRecien] = useState<number | null>(null);
  const cola = useRef<Promise<unknown>>(Promise.resolve());
  const borradorActual = useRef<BorradorMesa | null>(null);

  const cargar = useCallback(async () => {
    try {
      const d = await mesaApi.cargar();
      borradorActual.current = d.borrador;
      setDatos(d);
      setError(null);
    } catch (e) {
      const err = e as ErrorDeMesa;
      setError(TEXTO_ERROR_ENTRADA[err.codigo] ?? err.message);
    }
  }, []);

  useEffect(() => {
    if (errorDeEntrada) {
      setError(TEXTO_ERROR_ENTRADA[errorDeEntrada] ?? TEXTO_ERROR_ENTRADA.QR_INVALIDO);
      return;
    }
    void cargar();
  }, [cargar, errorDeEntrada]);

  // El estado de los pedidos en curso, mientras la pestaña está a la vista.
  const enCurso = datos?.pedidos.some((p) => !pedidoTerminado(p)) ?? false;
  useEffect(() => {
    if (!enCurso) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      mesaApi
        .pedidos()
        .then(({ pedidos }) => setDatos((d) => (d ? { ...d, pedidos } : d)))
        .catch(() => undefined);
    }, SONDEO_MS);
    return () => window.clearInterval(id);
  }, [enCurso]);

  useEffect(() => {
    if (!aviso) return;
    const id = window.setTimeout(() => setAviso(null), 4000);
    return () => window.clearTimeout(id);
  }, [aviso]);

  /** Una operación sobre el borrador, en la cola. Devuelve si salió bien. */
  function encolar(operacion: () => Promise<{ borrador: BorradorMesa }>): Promise<boolean> {
    const siguiente = cola.current.then(async () => {
      try {
        const { borrador } = await operacion();
        borradorActual.current = borrador;
        setDatos((d) => (d ? { ...d, borrador } : d));
        return true;
      } catch (e) {
        const err = e as ErrorDeMesa;
        if (err.codigo === "SIN_MESA") {
          setError(TEXTO_ERROR_ENTRADA.SIN_MESA);
        } else {
          setAviso(err.message);
          // Lo que cambió en el servidor (un plato agotado) se ve al recargar.
          if (err.estado === 409) void cargar();
        }
        return false;
      }
    });
    cola.current = siguiente;
    return siguiente;
  }

  async function confirmar() {
    setOcupado(true);
    await cola.current; // que termine lo pendiente: la versión buena es la última
    const version = borradorActual.current?.version;
    if (!version) return setOcupado(false);
    try {
      const { pedido } = await mesaApi.confirmar(version);
      setHojaAbierta(false);
      setRecien(pedido?.numero ?? null);
      await cargar();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      const err = e as ErrorDeMesa;
      setAviso(err.message);
      await cargar();
    } finally {
      setOcupado(false);
    }
  }

  if (error) {
    return (
      <div className="mesa-vacia">
        <MarcadorSinPie />
        <QrCode size={40} aria-hidden />
        <p>{error}</p>
      </div>
    );
  }
  if (!datos) {
    return (
      <div className="mesa-vacia" aria-busy="true">
        <MarcadorSinPie />
        <p>Cargando el menú…</p>
      </div>
    );
  }

  const { mesa, menus, borrador, pedidos } = datos;
  const conAlertas = borrador.lineas.some((l) => l.alerta);

  return (
    <div className="mesa">
      <MarcadorSinPie />
      <header className="mesa-cabecera">
        <p className="mesa-sobre">Estás en</p>
        <h1>
          {mesa.nombre}
          {mesa.zona && <small> · {mesa.zona}</small>}
        </h1>
      </header>

      {recien && (
        <div className="mesa-recibido" role="status">
          <strong>¡Pedido #{recien} enviado!</strong>
          <span>La cocina ya lo tiene. Aquí abajo ves cómo va.</span>
          <button type="button" onClick={() => setRecien(null)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      )}

      <TusPedidos pedidos={pedidos} />

      {menus.length === 0 ? (
        <p className="menu-vacio">Hoy no hay menú publicado todavía. Pregúntale al personal qué hay.</p>
      ) : (
        <div className="menus-de-hoy">
          {menus.map((m) => (
            <SeccionMenu key={m.id} menu={m} onElegir={setPlato} />
          ))}
        </div>
      )}

      {borrador.unidades > 0 && (
        <div className="barra-mesa">
          <button type="button" className={`barra-mesa-boton ${conAlertas ? "con-alerta" : ""}`} onClick={() => setHojaAbierta(true)}>
            <span className="barra-mesa-cuenta">
              <ShoppingBag size={18} aria-hidden /> {borrador.unidades}
            </span>
            <span>{conAlertas ? "Revisa tu pedido" : "Ver pedido"}</span>
            <strong>{formatoPrecio(borrador.total)}</strong>
          </button>
        </div>
      )}

      {aviso && (
        <div className="mesa-aviso" role="alert">
          {aviso}
        </div>
      )}

      {plato && (
        <SelectorPlato
          item={plato}
          onCerrar={() => setPlato(null)}
          onAgregar={(cantidad, opciones, nota) => encolar(() => mesaApi.agregar(plato.id, cantidad, opciones, nota))}
        />
      )}

      {hojaAbierta && (
        <HojaPedido
          borrador={borrador}
          mesa={mesa.nombre}
          ocupado={ocupado}
          onCerrar={() => setHojaAbierta(false)}
          onCantidad={(linea, cantidad) => void encolar(() => mesaApi.cambiar(linea, { cantidad }))}
          onQuitar={(linea) => void encolar(() => mesaApi.quitar(linea))}
          onDatos={(cambios) => void encolar(() => mesaApi.datos(cambios))}
          onConfirmar={confirmar}
        />
      )}
    </div>
  );
}
