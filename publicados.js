/* Datos publicados: tus ediciones de la matriz de cubos, guardadas en datos-publicados.json.
   Cualquiera que abra el enlace las ve; si alguien edita una sesión, su cambio se guarda solo en su navegador. */
let cache = null;

export function loadPublicados() {
  if (!cache) {
    cache = fetch('datos-publicados.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : { sesiones: {} }))
      .catch(() => ({ sesiones: {} }));
  }
  return cache;
}

// Ids (reg_N) de las sesiones con datos publicados
export async function idsPublicados() {
  return Object.keys((await loadPublicados()).sesiones || {});
}

// Devuelve la sesión publicada con sus imágenes convertidas a Blob (o undefined si no hay)
export async function getPublicado(id) {
  const rec = ((await loadPublicados()).sesiones || {})[id];
  if (!rec) return undefined;
  const imagenes = [];
  for (const im of rec.imagenes || []) {
    try {
      const blob = await (await fetch(im.data)).blob();
      imagenes.push({ name: im.name || 'imagen', type: im.type || blob.type, blob });
    } catch (e) { /* imagen ilegible: se omite */ }
  }
  return { ...rec, imagenes };
}
