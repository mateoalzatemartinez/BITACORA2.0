import { getReflexion, saveReflexion, deleteReflexion } from './db.js';

const $ = (id) => document.getElementById(id);

let root, blur, form, badge, toastEl, btnSave, btnClose, btnDelete;
let F = {};
let current = null;      // { id: number | null }
let dirty = false;
let openToken = 0;
let toastTimer = 0;
let lastFocus = null;
let onSavedCb = () => {};
let onDeletedCb = () => {};
let onCloseCb = () => {};

const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export const isRefModalOpen = () => !!root && !root.hidden;

export function initRefModal({ onSaved, onDeleted, onClose } = {}) {
  root = $('modal-ref');
  if (!root) return;
  onSavedCb = onSaved || onSavedCb;
  onDeletedCb = onDeleted || onDeletedCb;
  onCloseCb = onClose || onCloseCb;

  blur = root.querySelector('.modal-blur');
  form = $('ref-form');
  badge = $('ref-badge');
  toastEl = $('ref-toast');
  btnSave = $('ref-save');
  btnClose = $('ref-close');
  btnDelete = $('ref-delete');
  F = { titulo: $('r-titulo'), fecha: $('r-fecha'), texto: $('r-texto') };

  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  btnClose.addEventListener('click', requestClose);
  blur.addEventListener('click', requestClose);
  btnDelete.addEventListener('click', remove);
  form.addEventListener('input', () => { dirty = true; });

  document.addEventListener('keydown', (e) => {
    if (!isRefModalOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); requestClose(); return; }
    if (e.key === 'Tab') trapFocus(e);
  });
}

function trapFocus(e) {
  const items = [...root.querySelectorAll('input, textarea, button')].filter((el) => !el.disabled && !el.hidden && el.offsetParent !== null);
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

/** id = null → nueva reflexión; id = número → leer / editar esa reflexión */
export async function openReflexion(id = null, periodo = 0) {
  if (!root || isRefModalOpen()) return;
  const token = ++openToken;
  current = { id, periodo };
  dirty = false;

  badge.textContent = id == null ? 'Nueva reflexión' : 'Reflexión';
  F.titulo.value = '';
  F.fecha.value = todayISO();
  F.texto.value = '';
  btnDelete.hidden = id == null;

  lastFocus = document.activeElement;
  root.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => root.classList.add('is-open'));
  F.titulo.focus({ preventScroll: true });

  if (id != null) {
    try {
      const rec = await getReflexion(id);
      if (token !== openToken || !rec) return;
      F.titulo.value = rec.titulo || '';
      F.fecha.value = rec.fecha || '';
      F.texto.value = rec.texto || '';
      current.createdAt = rec.createdAt;
      if (rec.periodo != null) current.periodo = rec.periodo;
    } catch (e) {
      toast('No se pudo leer la reflexión', true);
    }
  }
}

async function save() {
  if (!current) return;
  const titulo = F.titulo.value.trim();
  const texto = F.texto.value;
  if (!titulo && !texto.trim()) { toast('Escribe un título o tu reflexión', true); return; }
  btnSave.disabled = true;
  try {
    const now = Date.now();
    const rec = {
      titulo: titulo || texto.trim().slice(0, 48),
      fecha: F.fecha.value,
      texto,
      periodo: current.periodo,
      createdAt: current.createdAt || now,
      updatedAt: now
    };
    if (current.id != null) rec.id = current.id;
    const id = await saveReflexion(rec);       // con autoincremento devuelve el id nuevo
    rec.id = id;
    current.id = id;
    current.createdAt = rec.createdAt;
    badge.textContent = 'Reflexión';
    btnDelete.hidden = false;
    dirty = false;
    toast('Guardado exitoso ✓');
    onSavedCb(rec);
  } catch (e) {
    toast('No se pudo guardar. Revisa el espacio del navegador.', true);
  } finally {
    btnSave.disabled = false;
  }
}

async function remove() {
  if (!current || current.id == null) return;
  if (!window.confirm('¿Eliminar esta reflexión? Su electrón desaparecerá.')) return;
  const id = current.id;
  try {
    await deleteReflexion(id);
    dirty = false;
    onDeletedCb(id);
    closeReflexion();
  } catch (e) {
    toast('No se pudo eliminar', true);
  }
}

function requestClose() {
  if (dirty && !window.confirm('Hay cambios sin guardar. ¿Cerrar de todas formas?')) return;
  closeReflexion();
}

export function closeReflexion() {
  if (!isRefModalOpen()) return;
  openToken++;
  root.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  setTimeout(() => { if (!root.classList.contains('is-open')) root.hidden = true; }, 320);
  current = null;
  dirty = false;
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  onCloseCb();
}
