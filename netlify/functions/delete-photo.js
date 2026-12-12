const crypto = require("node:crypto");

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders(), body: "" };
  }
  if (event.httpMethod !== "POST") {
    return json(405, { ok: false, error: "Método no permitido" });
  }

  try {
    const { public_id } = JSON.parse(event.body || "{}");
    if (typeof public_id !== "string" ||
        public_id.length > 240 ||
        /[&=]/.test(public_id)) {
      return json(400, { ok: false, error: "Identificador no válido" });
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      return json(500, { ok: false, error: "Falta configurar Cloudinary en Netlify" });
    }

    // Verificar en Cloudinary que el recurso pertenece a la carpeta y etiquetas de esta galería.
    const lookup = await fetch(
      `https://api.cloudinary.com/v1_1/${cloudName}/resources/image/upload/${encodeURIComponent(public_id)}`,
      { headers: { "Authorization": "Basic " + Buffer.from(`${apiKey}:${apiSecret}`).toString("base64") } }
    );
    if (!lookup.ok) return json(404, { ok: false, error: "Fotografía no encontrada" });
    const asset = await lookup.json();
    // Cloudinary puede devolver la carpeta y las etiquetas con distinta
    // representación según la configuración de carpetas. Basta con que
    // una de las dos señales identifique inequívocamente esta galería.
    const inGalleryFolder =
      asset.asset_folder === "tanzania-gallery" ||
      (typeof asset.public_id === "string" && asset.public_id.startsWith("tanzania-gallery/"));
    const hasGalleryDayTag = Array.isArray(asset.tags) && asset.tags.some(tag =>
      /^tanzania_day_(0[1-9]|1[01])$/.test(String(tag).trim())
    );
    if (!inGalleryFolder && !hasGalleryDayTag) {
      return json(403, { ok: false, error: "Solo se pueden borrar fotos de la galería del viaje" });
    }

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const params = `invalidate=true&public_id=${public_id}&timestamp=${timestamp}`;
    const signature = crypto.createHash("sha1")
      .update(params + apiSecret, "utf8")
      .digest("hex");

    const body = new URLSearchParams({
      public_id, timestamp, invalidate: "true",
      api_key: apiKey, signature
    });

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`,
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }
    );
    const data = await response.json();
    if (!response.ok || data.result !== "ok") {
      return json(502, { ok: false, error: "Cloudinary no confirmó el borrado" });
    }
    return json(200, { ok: true });
  } catch (error) {
    return json(400, { ok: false, error: "Solicitud no válida" });
  }
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  };
}
function json(statusCode, value) {
  return { statusCode, headers: { "Content-Type": "application/json", ...corsHeaders() }, body: JSON.stringify(value) };
}
