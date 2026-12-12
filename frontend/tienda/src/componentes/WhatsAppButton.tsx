"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useSiteConfig } from "@/componentes/CapaCliente";
import { whatsappHref } from "@/lib/utiles";
import { WhatsAppIcon } from "@/componentes/icons/WhatsAppIcon";

/**
 * Se retira solo cuando el pie está a la vista: ahí el footer ya ofrece
 * "Hablar por WhatsApp" en grande, así que el flotante solo taparía enlaces.
 */
function usePieALaVista(): boolean {
  const [visible, setVisible] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observador = new IntersectionObserver(
      ([entrada]) => setVisible(entrada.isIntersecting),
      { threshold: 0 }
    );
    // El pie puede montarse después que este botón (llega como bloque del
    // armazón): si aún no está, se espera a que aparezca en el DOM.
    let espera: MutationObserver | null = null;
    const pie = document.querySelector("footer.footer");
    if (pie) {
      observador.observe(pie);
    } else {
      espera = new MutationObserver(() => {
        const encontrado = document.querySelector("footer.footer");
        if (!encontrado) return;
        observador.observe(encontrado);
        espera?.disconnect();
        espera = null;
      });
      espera.observe(document.body, { childList: true, subtree: true });
    }
    return () => {
      observador.disconnect();
      espera?.disconnect();
    };
  }, [pathname]);

  return visible;
}

export function WhatsAppButton() {
  const { config } = useSiteConfig();
  const pathname = usePathname();
  const pieALaVista = usePieALaVista();

  // En /contacto no hay flotante: la página ya tiene su sección de WhatsApp
  // y sus accesos directos, y el botón solo tapaba contenido.
  if (!config.whatsapp_numero || pathname.startsWith("/contacto")) return null;

  // En móvil, dentro de la tienda el flotante se posaba justo encima del botón
  // "Agregar" de la tarjeta derecha, tapando la acción principal. Ahí se retira:
  // WhatsApp sigue a un toque desde la pestaña Contacto y desde el pie.
  // En la ficha de producto la acción principal es "Agregar al pedido": ahí
  // WhatsApp baja a secundario (más pequeño, sin pulso) y en móvil se retira.
  const enFicha = pathname.startsWith("/productos/");
  const enFlujoDeCompra = enFicha || pathname.startsWith("/tienda");

  return (
    <a
      className={`whatsapp-flotante ${enFlujoDeCompra ? "oculto-en-movil" : ""} ${enFicha ? "discreto" : ""} ${
        pieALaVista ? "oculto" : ""
      }`}
      href={whatsappHref(
        config.whatsapp_numero,
        config.compra_directa ? "Hola, tengo una pregunta sobre el menú." : "Hola, quiero ayuda para abastecer mi negocio."
      )}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={config.compra_directa ? "Escribir por WhatsApp" : "Hablar con un asesor por WhatsApp"}
      aria-hidden={pieALaVista}
      tabIndex={pieALaVista ? -1 : undefined}
    >
      <WhatsAppIcon size={30} />
    </a>
  );
}
