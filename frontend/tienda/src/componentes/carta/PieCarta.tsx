"use client";

import Link from "next/link";
import { useCategoriasDeLaTienda, useSiteConfig } from "@/componentes/CapaCliente";
import type { EnlaceCabecera } from "@/componentes/Navbar";
import { hrefDeCategoria } from "@/lib/rutas";
import { telHref, whatsappHref } from "@/lib/utiles";

interface Props {
  lema?: string;
  enlaces?: EnlaceCabecera[];
  max_categorias?: number;
  nota_legal?: string;
  legales: { href: string; texto: string }[];
  credito: { nombre: string; href: string };
}

/** Solo enlaces web: lo que no lo sea no se vuelve un enlace del pie. */
const esWeb = (url?: string) => Boolean(url && /^https?:\/\//i.test(url));

/** El pie de la variante «carta»: una lámina de la marca con todo lo práctico. */
export function PieCarta({ lema, enlaces = [], max_categorias = 7, nota_legal, legales, credito }: Props) {
  const { config } = useSiteConfig();
  const categorias = useCategoriasDeLaTienda().slice(0, max_categorias);
  const redes = [
    { nombre: "Instagram", url: config.instagram_url },
    { nombre: "Facebook", url: config.facebook_url },
    { nombre: "TikTok", url: config.tiktok_url },
  ].filter((r) => esWeb(r.url));

  return (
    <footer className="footer footer--carta">
      <div className="contenedor">
        <div className="lz-pie">
          <div className="lz-pie-marca">
            <p className="lz-pie-nombre">{config.nombre_empresa}</p>
            {lema && <p>{lema}</p>}
            {redes.length > 0 && (
              <ul className="lz-pie-redes" aria-label="Redes sociales">
                {redes.map((r) => (
                  <li key={r.nombre}>
                    <a href={r.url} target="_blank" rel="noopener noreferrer">
                      {r.nombre}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {enlaces.length > 0 && (
            <nav aria-labelledby="lz-pie-nav">
              <h2 id="lz-pie-nav">El restaurante</h2>
              <ul>
                {enlaces.map((e) => (
                  <li key={e.href + e.texto}>
                    <Link href={e.href}>{e.texto}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {categorias.length > 0 && (
            <nav aria-labelledby="lz-pie-menu">
              <h2 id="lz-pie-menu">Menú</h2>
              <ul>
                {categorias.map((c) => (
                  <li key={c.id}>
                    <Link href={hrefDeCategoria(c)}>{c.nombre_categoria}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div>
            <h2>Contacto</h2>
            <ul>
              {(config.direccion || config.ciudad) && (
                <li>{[config.direccion, config.ciudad].filter(Boolean).join(", ")}</li>
              )}
              {config.horario && <li className="lz-pie-horario">{config.horario}</li>}
              {config.telefono && (
                <li>
                  <a href={telHref(config.telefono)}>{config.telefono}</a>
                </li>
              )}
              {config.whatsapp_numero && (
                <li>
                  <a
                    href={whatsappHref(config.whatsapp_numero, "Hola, tengo una pregunta sobre el menú.")}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    WhatsApp
                  </a>
                </li>
              )}
              {config.email && (
                <li>
                  <a href={`mailto:${config.email}`}>{config.email}</a>
                </li>
              )}
            </ul>
          </div>
        </div>
        <div className="lz-pie-legal">
          <p suppressHydrationWarning>
            © {new Date().getFullYear()} {config.nombre_empresa}. {nota_legal || "Todos los derechos reservados."}
          </p>
          <ul>
            {legales.map((l) => (
              <li key={l.href}>
                <Link href={l.href}>{l.texto}</Link>
              </li>
            ))}
          </ul>
          <p>
            Tienda creada por{" "}
            <a href={credito.href} target="_blank" rel="noopener noreferrer">
              {credito.nombre}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
