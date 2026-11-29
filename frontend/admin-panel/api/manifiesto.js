/**
 * El manifiesto de la app instalable del panel, servido desde el dominio del
 * propio panel (`/manifest.webmanifest`, ver la reescritura en vercel.json).
 *
 * El navegador solo ofrece instalar si el manifiesto es del mismo sitio, pero
 * su contenido es de cada negocio —nombre, color, logo—, y eso lo sabe el
 * backend. Esta función es el puente: le pregunta al backend por ESTE dominio
 * y devuelve su respuesta. Ver `backend/apps/content/app_panel.py`.
 *
 * Si el backend no contesta, sale un manifiesto neutro con los íconos de
 * `public/`: mejor una app «Panel» genérica que ninguna.
 */
const RESPALDO = {
  id: "/",
  name: "Panel de negocio",
  short_name: "Panel",
  lang: "es",
  start_url: "/?origen=app",
  scope: "/",
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#16a34a",
  icons: [
    { src: "/icono-panel-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icono-panel-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  ],
};

function enviar(res, cuerpo, segundos) {
  res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  res.setHeader("Cache-Control", `public, max-age=${segundos}`);
  res.status(200).send(JSON.stringify(cuerpo));
}

export default async function handler(req, res) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const api = String(process.env.VITE_API_URL || "").trim().replace(/\/+$/, "");

  // Una URL relativa («/api») no sirve desde aquí: hace falta la absoluta.
  if (!/^https?:\/\//i.test(api) || !host) return enviar(res, RESPALDO, 60);

  try {
    const respuesta = await fetch(
      `${api}/content/app-panel/manifiesto/?panel=${encodeURIComponent(host)}`,
      { headers: { Accept: "application/manifest+json, application/json" }, signal: AbortSignal.timeout(8000) }
    );
    if (!respuesta.ok) throw new Error(`El backend respondió ${respuesta.status}`);
    return enviar(res, await respuesta.json(), 3600);
  } catch (error) {
    console.error("No se pudo armar el manifiesto del panel:", error);
    return enviar(res, RESPALDO, 60);
  }
}
