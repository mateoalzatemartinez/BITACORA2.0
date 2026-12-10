/* Ventana de lectura Liquid Glass (para el contenido del documento: aprendido, pendiente, decisiones, síntesis) */
const $ = (id) => document.getElementById(id);
let root, lastFocus = null;

export const isInfoOpen = () => !!root && !root.hidden;

export function initInfo({ onClose } = {}) {
  root = $('modal-info');
  if (!root) return;
  $('info-close').addEventListener('click', closeInfo);
  root.querySelector('.modal-blur').addEventListener('click', closeInfo);
  document.addEventListener('keydown', (e) => {
    if (!isInfoOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); closeInfo(); }
    else if (e.key === 'Tab') {
      const f = [...root.querySelectorAll('button')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });
  root._onClose = onClose || (() => {});
}

// blocks: [{ label, text (string | string[]), hi?, tone? 'learn' | 'pend' }]
export function openInfo({ badge = '', title = '', meta = '', blocks = [] }) {
  if (!root || isInfoOpen()) return;
  $('info-badge').textContent = badge;
  $('info-title').textContent = title;
  const mt = $('info-meta'); mt.textContent = meta; mt.hidden = !meta;
  const body = $('info-body'); body.textContent = '';
  for (const b of blocks) {
    const box = document.createElement('section');
    box.className = 'info-block' + (b.hi ? ' is-hi' : '') + (b.tone ? ' tone-' + b.tone : '');
    const h = document.createElement('h4'); h.textContent = b.label; box.appendChild(h);
    for (const t of [].concat(b.text || [])) { const p = document.createElement('p'); p.textContent = t; box.appendChild(p); }
    body.appendChild(box);
  }
  lastFocus = document.activeElement;
  root.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => root.classList.add('is-open'));
  $('info-close').focus({ preventScroll: true });
}

export function closeInfo() {
  if (!isInfoOpen()) return;
  root.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  setTimeout(() => { if (!root.classList.contains('is-open')) root.hidden = true; }, 320);
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  root._onClose();
}
