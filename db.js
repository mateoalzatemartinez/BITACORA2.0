/* BitacoraDB (versión 3)
   · sesiones    (keyPath: id)               → { id, n, titulo, fecha, objetivos, tematicas, desarrollo, reflexion,
                                                 imagenes: [{ name, type, blob }], updatedAt }
   · reflexiones (keyPath: id, autoIncrement) → { id, titulo, fecha, texto, createdAt, updatedAt }
   · decisiones  (keyPath: id, autoIncrement) → { id, texto, fecha, slot, createdAt, updatedAt } */

const DB_NAME = 'BitacoraDB';
const VERSION = 3;
const S_SESIONES = 'sesiones';
const S_REFLEXIONES = 'reflexiones';
const S_DECISIONES = 'decisiones';

let dbPromise = null;

function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB no disponible')); return; }
      const req = indexedDB.open(DB_NAME, VERSION);
      // Crea lo que falte; los datos de la versión 1 (sesiones) se conservan intactos
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(S_SESIONES)) db.createObjectStore(S_SESIONES, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(S_REFLEXIONES)) db.createObjectStore(S_REFLEXIONES, { keyPath: 'id', autoIncrement: true });
        if (!db.objectStoreNames.contains(S_DECISIONES)) db.createObjectStore(S_DECISIONES, { keyPath: 'id', autoIncrement: true });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

// Ejecuta una operación dentro de una transacción y resuelve al completarse
function run(store, mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

/* ---------- Sesiones (cubos) ---------- */
export const getSession = (id) => run(S_SESIONES, 'readonly', (s) => s.get(id));
export const saveSession = (rec) => run(S_SESIONES, 'readwrite', (s) => s.put(rec));
export const getAllKeys = () => run(S_SESIONES, 'readonly', (s) => s.getAllKeys());

/* ---------- Reflexiones (electrones) ---------- */
export const getReflexion = (id) => run(S_REFLEXIONES, 'readonly', (s) => s.get(id));
export const getAllReflexiones = () => run(S_REFLEXIONES, 'readonly', (s) => s.getAll());
export const saveReflexion = (rec) => run(S_REFLEXIONES, 'readwrite', (s) => s.put(rec));   // devuelve el id
export const deleteReflexion = (id) => run(S_REFLEXIONES, 'readwrite', (s) => s.delete(id));

/* ---------- Decisiones (nodos del árbol) ---------- */
export const getDecision = (id) => run(S_DECISIONES, 'readonly', (s) => s.get(id));
export const getAllDecisiones = () => run(S_DECISIONES, 'readonly', (s) => s.getAll());
export const saveDecision = (rec) => run(S_DECISIONES, 'readwrite', (s) => s.put(rec));   // devuelve el id
export const deleteDecision = (id) => run(S_DECISIONES, 'readwrite', (s) => s.delete(id));

/* ---------- Copia de seguridad ---------- */
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function exportBackup() {
  const all = await run(S_SESIONES, 'readonly', (s) => s.getAll());
  const reflexiones = await getAllReflexiones();
  const decisiones = await getAllDecisiones();
  const sesiones = [];
  for (const rec of all) {
    const imagenes = [];
    for (const im of rec.imagenes || []) {
      imagenes.push({ name: im.name, type: im.type, data: await blobToDataURL(im.blob) });
    }
    sesiones.push({ ...rec, imagenes });
  }
  const payload = { app: 'BitacoraDB', version: 3, exportedAt: new Date().toISOString(), sesiones, reflexiones, decisiones };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const stamp = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bitacora-respaldo-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return sesiones.length + reflexiones.length + decisiones.length;
}

export async function importBackup(file) {
  const data = JSON.parse(await file.text());
  if (!data || (!Array.isArray(data.sesiones) && !Array.isArray(data.reflexiones) && !Array.isArray(data.decisiones))) throw new Error('Formato no válido');

  const recs = [];
  for (const r of data.sesiones || []) {
    if (!r || typeof r.id !== 'string') continue;
    const imagenes = [];
    for (const im of r.imagenes || []) {
      if (!im || !im.data) continue;
      const blob = await (await fetch(im.data)).blob();
      imagenes.push({ name: im.name || 'imagen', type: im.type || blob.type, blob });
    }
    recs.push({ ...r, imagenes });
  }
  const refs = (data.reflexiones || []).filter((r) => r && r.id != null);
  const decs = (data.decisiones || []).filter((r) => r && r.id != null);

  if (recs.length) await run(S_SESIONES, 'readwrite', (s) => { recs.forEach((r) => s.put(r)); });
  if (refs.length) await run(S_REFLEXIONES, 'readwrite', (s) => { refs.forEach((r) => s.put(r)); });
  if (decs.length) await run(S_DECISIONES, 'readwrite', (s) => { decs.forEach((r) => s.put(r)); });
  return recs.length + refs.length + decs.length;
}
