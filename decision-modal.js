import { getDecision, saveDecision, deleteDecision } from './db.js';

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

export const isDecModalOpen = () => !!root && !root.hidden;

let allocSlot = () => 0;

export function initDecModal({ onSaved, onDeleted, onClose, allocSlot: alloc } = {}) {
  if (alloc) allocSlot = alloc;
  root = $('modal-dec');
  if (!root) return;
  onSavedCb = onSaved || onSavedCb;
  onDeletedCb = onDeleted || onDeletedCb;
  onCloseCb = onClose || onCloseCb;

  blur = root.querySelector('.modal-blur');
  form = $('dec-form');
  badge = $('dec-badge');
  toastEl = $('dec-toast');
  btnSave = $('dec-save');
  btnClose = $('dec-close');
  btnDelete = $('dec-delete');
  F = { fecha: $('d-fecha'), texto: $('d-texto') };

  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  btnClose.addEventListener('click', requestClose);
  blur.addEventListener('click', requestClose);
  btnDelete.addEventListener('click', remove);
  form.addEventListener('input', () => { dirty = true; });

  document.addEventListener('keydown', (e) => {
    if (!isDecModalOpen()) return;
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
export async function openDecision(id = null, periodo = 0) {
  if (!root || isDecModalOpen()) return;
  const token = ++openToken;
  current = { id, periodo };
  dirty = false;

  badge.textContent = id == null ? 'Nueva decisión' : 'Decisión';
  F.fecha.value = todayISO();
  F.texto.value = '';
  btnDelete.hidden = id == null;

  lastFocus = document.activeElement;
  root.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => root.classList.add('is-open'));
  F.texto.focus({ preventScroll: true });

  if (id != null) {
    try {
      const rec = await getDecision(id);
      if (token !== openToken || !rec) return;
      F.fecha.value = rec.fecha || '';
      F.texto.value = rec.texto || '';
      current.createdAt = rec.createdAt;
      current.slot = rec.slot;
      if (rec.periodo != null) current.periodo = rec.periodo;
    } catch (e) {
      toast('No se pudo leer la decisión', true);
    }
  }
}

async function save() {
  if (!current) return;
  const texto = F.texto.value.trim();
  if (!texto) { toast('Escribe la decisión tomada', true); return; }
  let slot = current.slot;
  if (current.id == null) {
    slot = allocSlot();                                   // rama libre elegida por el árbol
    if (slot < 0) { toast('El árbol ya está completo', true); return; }
  }
  btnSave.disabled = true;
  try {
    const now = Date.now();
    const rec = { texto, fecha: F.fecha.value, slot, periodo: current.periodo, createdAt: current.createdAt || now, updatedAt: now };
    if (current.id != null) rec.id = current.id;
    const id = await saveDecision(rec);                   // con autoincremento devuelve el id nuevo
    rec.id = id;
    current.id = id; current.slot = slot; current.createdAt = rec.createdAt;
    dirty = false;
    toast('Guardado exitoso ✓');
    onSavedCb(rec);
    setTimeout(() => { if (isDecModalOpen()) closeDecision(); }, 650);   // se cierra para ver crecer el nodo
  } catch (e) {
    toast('No se pudo guardar. Revisa el espacio del navegador.', true);
  } finally {
    btnSave.disabled = false;
  }
}

async function remove() {
  if (!current || current.id == null) return;
  if (!window.confirm('¿Eliminar esta decisión? Su nodo desaparecerá del árbol.')) return;
  const id = current.id;
  try {
    await deleteDecision(id);
    dirty = false;
    onDeletedCb(id);
    closeDecision();
  } catch (e) {
    toast('No se pudo eliminar', true);
  }
}

function requestClose() {
  if (dirty && !window.confirm('Hay cambios sin guardar. ¿Cerrar de todas formas?')) return;
  closeDecision();
}

export function closeDecision() {
  if (!isDecModalOpen()) return;
  openToken++;
  root.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  setTimeout(() => { if (!root.classList.contains('is-open')) root.hidden = true; }, 320);
  current = null;
  dirty = false;
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  onCloseCb();
}
