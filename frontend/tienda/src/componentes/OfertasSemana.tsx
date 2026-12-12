"use client";

import { Flame, Minus, Plus, ShoppingBasket, Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { obtenerOfertas } from "@/lib/datos";
import { useAgregarAlCarrito } from "@/hooks/useAgregarAlCarrito";
import type { OfertaProducto } from "@/lib/tipos";
import { cantidadDelControl } from "@/lib/cantidadHumana";
import {
  ajustarCantidad,
  colorCategoria,
  formatoPrecio,
  cantidadInicial,
  reglaCantidad,
} from "@/lib/utiles";
import { Seccion, claseDeVariante } from "@/bloques/Seccion";
import { srcSetImagen } from "@/lib/imagen";

function tiempoRestante(fechaFin: string): string | null {
  const restante = new Date(fechaFin).getTime() - Date.now();
  if (restante <= 0) return null;
  const dias = Math.floor(restante / 86_400_000);
  const horas = Math.floor((restante % 86_400_000) / 3_600_000);
  const minutos = Math.floor((restante % 3_600_000) / 60_000);
  if (dias > 0) return `${dias}d ${horas}h`;
  if (horas > 0) return `${horas}h ${minutos}m`;
  return `${minutos}m`;
}

function TarjetaOferta({ oferta }: { oferta: OfertaProducto }) {
  const { agregar, agregado } = useAgregarAlCarrito();
  const regla = reglaCantidad(
    oferta.presentacion_detalle,
    oferta.producto_permite_fraccion,
    oferta.producto_tipo_cantidad
  );
  const { paso, minimo } = regla;
  const [cantidad, setCantidad] = useState(() => cantidadInicial(regla));
  const [restante, setRestante] = useState<string | null>(
    oferta.fecha_fin ? tiempoRestante(oferta.fecha_fin) : null
  );

  useEffect(() => {
    if (!oferta.fecha_fin) return;
    const id = setInterval(() => setRestante(tiempoRestante(oferta.fecha_fin!)), 30_000);
    return () => clearInterval(id);
  }, [oferta.fecha_fin]);

  function handleAgregar() {
    agregar({
      productoId: oferta.producto_id,
      productoNombre: oferta.producto_nombre,
      imagenUrl: oferta.producto_imagen_url,
      presentacionId: oferta.presentacion,
      presentacionNombre: `${oferta.presentacion_detalle.nombre_presentacion} · ${oferta.presentacion_detalle.unidad_venta_nombre}`,
      precioUnitario: parseFloat(oferta.precio_oferta),
      cantidad,
      permiteFraccion: oferta.producto_permite_fraccion,
      tipoCantidad: oferta.producto_tipo_cantidad,
      minimo,
      paso,
      decimales: regla.decimales,
    });
    setCantidad(cantidadInicial(regla));
  }

  return (
    <article className="oferta-card glass" id={`oferta-${oferta.id}`}>
      <div className="oferta-media">
        {oferta.producto_imagen_url ? (
          <img
            src={oferta.producto_imagen_url}
            srcSet={srcSetImagen(oferta.producto_imagen_url, [384, 640, 828])}
            sizes="(max-width: 780px) 50vw, 25vw"
            alt={oferta.producto_nombre}
            loading="lazy"
          />
        ) : (
          <Flame size={40} strokeWidth={1.5} />
        )}
        <span
          className="oferta-cat-pill"
          style={{ background: colorCategoria(oferta.producto_categoria) }}
        >
          {oferta.producto_categoria_nombre}
        </span>
        <span className="oferta-badge-ahorro">-{oferta.porcentaje_ahorro}%</span>
      </div>
      <div className="oferta-body">
        <h3 className="oferta-nombre">{oferta.producto_nombre}</h3>
        <span className="oferta-presentacion">
          {oferta.presentacion_detalle.nombre_presentacion} ·{" "}
          {oferta.presentacion_detalle.unidad_venta_nombre}
        </span>

        <div className="oferta-precios">
          <span className="oferta-precio-antes">{formatoPrecio(oferta.precio_normal)}</span>
          <span className="oferta-precio-ahora">{formatoPrecio(oferta.precio_oferta)}</span>
        </div>

        {restante ? (
          <span className="oferta-cuenta">
            <Timer size={13} /> Termina en {restante}
          </span>
        ) : (
          <span className="oferta-cuenta sin-fecha">Válida hasta agotar existencias</span>
        )}

        <div className="oferta-linea-cantidad">
          <div className="pc-stepper">
            <button type="button" aria-label="Disminuir" onClick={() => setCantidad((c) => ajustarCantidad(c, -paso, paso, minimo))}>
              <Minus size={14} />
            </button>
            {oferta.producto_permite_fraccion ? (
              <span className="pc-cantidad-valor">
                {cantidadDelControl(cantidad, oferta.presentacion_detalle.unidad_venta_nombre)}
              </span>
            ) : (
              <input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={cantidad}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  setCantidad(n > 0 ? n : 1);
                }}
              />
            )}
            <button type="button" aria-label="Aumentar" onClick={() => setCantidad((c) => ajustarCantidad(c, paso, paso, minimo))}>
              <Plus size={14} />
            </button>
          </div>

          <button className={`pc-btn-add ${agregado ? "agregado" : ""}`} onClick={handleAgregar}>
            <ShoppingBasket size={16} />
            <span>{agregado ? "¡Agregado!" : "Aprovechar oferta"}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

const VARIANTES = ["rejilla", "carrusel"] as const;

interface Props {
  kicker?: string;
  titulo?: string;
  subtitulo?: string;
  limite?: number;
  variante?: string;
}

export function OfertasSemana({
  kicker = "Por tiempo limitado",
  titulo = "Ofertas de la semana",
  subtitulo = "Precios que no se repiten",
  limite,
  variante,
}: Props) {
  const [ofertas, setOfertas] = useState<OfertaProducto[]>([]);

  useEffect(() => {
    obtenerOfertas()
      .then(setOfertas)
      .catch(() => setOfertas([]));
  }, []);

  const visibles = limite ? ofertas.slice(0, limite) : ofertas;
  if (visibles.length === 0) return null;

  return (
    <Seccion
      kicker={kicker}
      titulo={titulo}
      subtitulo={subtitulo}
      className="ofertas-seccion"
    >
      <div className={`grid ${claseDeVariante(variante, VARIANTES, "grid", "rejilla")}`}>
        {visibles.map((o) => (
          <TarjetaOferta key={o.id} oferta={o} />
        ))}
      </div>
    </Seccion>
  );
}
