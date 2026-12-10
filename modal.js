import { getSession, saveSession } from './db.js';
import { getPublicado } from './publicados.js';

const $ = (id) => document.getElementById(id);

let root, blur, form, gallery, badge, toastEl, btnSave, btnClose, fileInput;
let F = {};
let current = null;      // { id, n, imagenes: [{ name, type, blob, url }] }
let dirty = false;
let openToken = 0;
let toastTimer = 0;
let lastFocus = null;
let onSavedCb = () => {};
let onCloseCb = () => {};

const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export const isModalOpen = () => !!root && !root.hidden;

export function initModal({ onSaved, onClose } = {}) {
  root = $('modal');
  if (!root) return;
  onSavedCb = onSaved || onSavedCb;
  onCloseCb = onClose || onCloseCb;

  blur = root.querySelector('.modal-blur');
  form = $('session-form');
  gallery = $('gallery');
  badge = $('modal-badge');
  toastEl = $('modal-toast');
  btnSave = $('btn-save');
  btnClose = $('btn-close');
  fileInput = $('f-imagenes');
  F = {
    titulo: $('f-titulo'), fecha: $('f-fecha'), objetivos: $('f-objetivos'),
    tematicas: $('f-tematicas'), desarrollo: $('f-desarrollo'), reflexion: $('f-reflexion')
  };

  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  btnClose.addEventListener('click', requestClose);
  blur.addEventListener('click', requestClose);
  form.addEventListener('input', () => { dirty = true; });
  fileInput.addEventListener('change', onFiles);

  document.addEventListener('keydown', (e) => {
    if (!isModalOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); requestClose(); return; }
    if (e.key === 'Tab') trapFocus(e);
  });
}

function trapFocus(e) {
  const items = [...root.querySelectorAll('input:not([hidden]), textarea, button')].filter((el) => !el.disabled && el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

function toast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('is-error', isError);
  toastEl.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-show'), 2400);
}

function revokeAll() {
  if (current) current.imagenes.forEach((im) => URL.revokeObjectURL(im.url));
}

function renderGallery() {
  gallery.textContent = '';
  // Evidencias del documento (fijas, no se pueden quitar)
  (current.base || []).forEach((src, i) => {
    const fig = document.createElement('figure');
    fig.className = 'thumb';
    const a = document.createElement('a');
    a.href = src; a.target = '_blank'; a.rel = 'noopener';
    const img = document.createElement('img');
    img.src = src; img.alt = (current.cap || `Evidencia de la bitácora ${i + 1}`); img.loading = 'lazy';
    a.appendChild(img); fig.appendChild(a); gallery.appendChild(fig);
  });
  current.imagenes.forEach((im, i) => {
    const fig = document.createElement('figure');
    fig.className = 'thumb';
    const a = document.createElement('a');
    a.href = im.url; a.target = '_blank'; a.rel = 'noopener';
    const img = document.createElement('img');
    img.src = im.url; img.alt = im.name || `Evidencia ${i + 1}`;
    a.appendChild(img);
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'thumb-x'; x.textContent = '×';
    x.setAttribute('aria-label', `Quitar ${im.name || 'imagen'}`);
    x.addEventListener('click', () => {
      URL.revokeObjectURL(im.url);
      current.imagenes.splice(i, 1);
      dirty = true;
      renderGallery();
    });
    fig.append(a, x);
    gallery.appendChild(fig);
  });
}

// Reduce fotos grandes (máx. 1600 px) para ahorrar espacio en IndexedDB
async function compress(file, max = 1600, quality = 0.86) {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (s === 1 && file.size < 600 * 1024) { bmp.close && bmp.close(); return file; }
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    return blob && blob.size < file.size ? blob : file;
  } catch (e) {
    return file;
  }
}

async function onFiles() {
  const files = [...fileInput.files].filter((f) => f.type.startsWith('image/'));
  fileInput.value = '';
  if (!files.length || !current) return;
  for (const file of files) {
    const blob = await compress(file);
    current.imagenes.push({ name: file.name, type: blob.type || file.type, blob, url: URL.createObjectURL(blob) });
  }
  dirty = true;
  renderGallery();
}

export async function openSession({ id, n, base = null }) {
  if (!root || isModalOpen()) return;
  const token = ++openToken;
  revokeAll();
  current = { id, n, imagenes: [], base: base ? (base.imgs || []) : [], cap: base ? base.cap : '' };
  dirty = false;

  badge.textContent = `Sesión ${n}`;
  F.titulo.value = base ? base.titulo : `Sesión ${n}`;
  F.fecha.value = (base && base.fecha) || todayISO();
  F.objetivos.value = F.tematicas.value = F.reflexion.value = '';
  F.desarrollo.value = base ? (base.hecho || '') : '';
  renderGallery();

  lastFocus = document.activeElement;
  root.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => root.classList.add('is-open'));
  F.titulo.focus({ preventScroll: true });

  try {
    const rec = (await getSession(id)) || (await getPublicado(id));
    if (token !== openToken || !rec) return;
    F.titulo.value = rec.titulo || `Sesión ${n}`;
    F.fecha.value = rec.fecha || '';
    F.objetivos.value = rec.objetivos || '';
    F.tematicas.value = rec.tematicas || '';
    F.desarrollo.value = rec.desarrollo || '';
    F.reflexion.value = rec.reflexion || '';
    current.imagenes = (rec.imagenes || []).map((im) => ({ name: im.name, type: im.type, blob: im.blob, url: URL.createObjectURL(im.blob) }));
    renderGallery();
  } catch (e) {
    toast('No se pudieron leer los datos guardados', true);
  }
}

async function save() {
  if (!current) return;
  btnSave.disabled = true;
  try {
    await saveSession({
      id: current.id,
      n: current.n,
      titulo: F.titulo.value.trim() || `Sesión ${current.n}`,
      fecha: F.fecha.value,
      objetivos: F.objetivos.value,
      tematicas: F.tematicas.value,
      desarrollo: F.desarrollo.value,
      reflexion: F.reflexion.value,
      imagenes: current.imagenes.map(({ name, type, blob }) => ({ name, type, blob })),
      updatedAt: Date.now()
    });
    dirty = false;
    toast('Guardado exitoso ✓');
    onSavedCb(current.id);
  } catch (e) {
    toast('No se pudo guardar. Revisa el espacio del navegador.', true);
  } finally {
    btnSave.disabled = false;
  }
}

function requestClose() {
  if (dirty && !window.confirm('Hay cambios sin guardar. ¿Cerrar de todas formas?')) return;
  closeSession();
}

export function closeSession() {
  if (!isModalOpen()) return;
  openToken++;
  root.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  setTimeout(() => { if (!root.classList.contains('is-open')) root.hidden = true; }, 320);
  revokeAll();
  current = null;
  dirty = false;
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  onCloseCb();
}
