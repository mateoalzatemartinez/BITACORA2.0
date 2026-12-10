/* =========================================================
   Sección inferior: Software y herramientas
   · Gráfica radial (pentágono) por herramienta
   · Visor flotante de la presentación completa
   ========================================================= */
import { SOFTWARE } from './datos-bitacora.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

/* ---------- Radar tipo FIFA (5 ejes, 0–100) ---------- */
function drawRadar(host, id) {
  const sw = SOFTWARE[id];
  const W = 330, H = 300, cx = W / 2, cy = 152, R = 94;
  const n = sw.ejes.length;
  const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i, r) => [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Habilidades en ${sw.nombre}: ` + sw.ejes.map((e) => `${e.k} ${e.v}`).join(', ') });
  const defs = el('defs', {}, svg);
  const g = el('linearGradient', { id: `rd-grad-${id}`, x1: '0', y1: '0', x2: '1', y2: '1' }, defs);
  el('stop', { offset: '0', 'stop-color': '#ffffff', 'stop-opacity': '0.85' }, g);
  el('stop', { offset: '0.55', 'stop-color': '#9fc6f5', 'stop-opacity': '0.55' }, g);
  el('stop', { offset: '1', 'stop-color': '#4f86d6', 'stop-opacity': '0.5' }, g);

  [0.2, 0.4, 0.6, 0.8, 1].forEach((f) => {
    const pts = sw.ejes.map((_, i) => pt(i, R * f).join(',')).join(' ');
    el('polygon', { points: pts, class: 'rd-ring' + (f === 1 ? ' is-out' : '') }, svg);
  });
  sw.ejes.forEach((_, i) => { const [x, y] = pt(i, R); el('line', { x1: cx, y1: cy, x2: x, y2: y, class: 'rd-axis' }, svg); });

  const shape = el('g', { class: 'rd-shape' }, svg);
  const dpts = sw.ejes.map((e, i) => pt(i, (R * e.v) / 100));
  const poly = dpts.map((p) => p.join(',')).join(' ');
  const fill = el('polygon', { points: poly, class: 'rd-fill' }, shape);
  fill.setAttribute('style', `fill:url(#rd-grad-${id})`);
  el('polygon', { points: poly, class: 'rd-line' }, shape);
  dpts.forEach(([x, y], i) => {
    const c = el('circle', { cx: x, cy: y, r: 5, class: 'rd-dot', tabindex: '0' }, shape);
    const t = el('title', {}, c); t.textContent = `${sw.ejes[i].k}: ${sw.ejes[i].v}/100 — ${sw.ejes[i].ev}`;
  });

  sw.ejes.forEach((e, i) => {
    const [x, y] = pt(i, R + 22);
    const anchor = Math.abs(x - cx) < 6 ? 'middle' : x < cx ? 'end' : 'start';
    const dy = y < cy - 4 ? -10 : y > cy + 4 ? 8 : 0;
    const lab = el('text', { x, y: y + dy, 'text-anchor': anchor, class: 'rd-label' }, svg);
    // etiqueta en dos líneas si es larga
    const words = e.k.split(' ');
    if (words.length > 1 && e.k.length > 13) {
      const half = Math.ceil(words.length / 2);
      const a = el('tspan', { x, dy: '0' }, lab); a.textContent = words.slice(0, half).join(' ');
      const b = el('tspan', { x, dy: '1.1em' }, lab); b.textContent = words.slice(half).join(' ');
    } else lab.textContent = e.k;
    const v = el('text', { x, y: y + dy + (words.length > 1 && e.k.length > 13 ? 28 : 17), 'text-anchor': anchor, class: 'rd-val' }, svg);
    v.textContent = e.v;
  });

  host.appendChild(svg);

  const det = document.createElement('details');
  const sum = document.createElement('summary'); sum.textContent = 'De dónde salen estos valores';
  det.appendChild(sum);
  const ul = document.createElement('ul');
  sw.ejes.forEach((e) => { const li = document.createElement('li'); li.textContent = `${e.k} (${e.v}): ${e.ev}`; ul.appendChild(li); });
  det.appendChild(ul);
  host.appendChild(det);
}

document.querySelectorAll('[data-radar]').forEach((h) => drawRadar(h, h.dataset.radar));
document.querySelectorAll('[data-lema]').forEach((p) => { p.textContent = SOFTWARE[p.dataset.lema].lema; });

// el pentágono se "infla" cuando entra en pantalla
const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
}, { threshold: 0.35 }) : null;
document.querySelectorAll('.sw-radar').forEach((r) => (io ? io.observe(r) : r.classList.add('is-in')));

/* ---------- Visor ---------- */
const V = { id: null, i: 0, n: 0, trigger: null };
const pageUrl = (id, i) => `${SOFTWARE[id].carpeta}/p-${String(i + 1).padStart(2, '0')}.jpg`;

function show(i) {
  V.i = Math.max(0, Math.min(V.n - 1, i));
  const img = $('v-img');
  img.src = pageUrl(V.id, V.i);
  img.alt = `${SOFTWARE[V.id].nombre}, página ${V.i + 1} de ${V.n}`;
  $('v-count').textContent = `${V.i + 1} / ${V.n}`;
  $('v-prev').disabled = V.i === 0;
  $('v-next').disabled = V.i === V.n - 1;
  document.querySelectorAll('#v-thumbs button').forEach((b, k) => {
    b.setAttribute('aria-selected', String(k === V.i));
    if (k === V.i) b.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  // precarga de la siguiente
  if (V.i + 1 < V.n) new Image().src = pageUrl(V.id, V.i + 1);
}

function openViewer(id, trigger) {
  const sw = SOFTWARE[id];
  V.id = id; V.n = sw.paginas; V.trigger = trigger;
  $('v-title').textContent = sw.nombre;
  const th = $('v-thumbs'); th.textContent = '';
  for (let k = 0; k < V.n; k++) {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', `Página ${k + 1}`);
    const im = document.createElement('img'); im.loading = 'lazy'; im.alt = ''; im.src = pageUrl(id, k);
    b.appendChild(im); b.addEventListener('click', () => show(k)); th.appendChild(b);
  }
  const m = $('viewer');
  m.hidden = false;
  requestAnimationFrame(() => m.classList.add('is-open'));
  document.body.classList.add('modal-open');
  show(0);
  setTimeout(() => $('v-close').focus({ preventScroll: true }), 60);
}
function closeViewer() {
  const m = $('viewer');
  if (!m.classList.contains('is-open')) return;
  m.classList.remove('is-open');
  setTimeout(() => { if (!m.classList.contains('is-open')) m.hidden = true; }, 320);
  document.body.classList.remove('modal-open');
  $('v-img').removeAttribute('src');
  if (V.trigger && V.trigger.focus) V.trigger.focus({ preventScroll: true });
}

document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openViewer(b.dataset.open, b)));
$('v-close').addEventListener('click', closeViewer);
$('v-prev').addEventListener('click', () => show(V.i - 1));
$('v-next').addEventListener('click', () => show(V.i + 1));
$('viewer').querySelector('.modal-blur').addEventListener('click', closeViewer);
document.addEventListener('keydown', (e) => {
  if (!$('viewer').classList.contains('is-open')) return;
  if (e.key === 'Escape') { e.preventDefault(); closeViewer(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); show(V.i + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); show(V.i - 1); }
  else if (e.key === 'Tab') {
    const f = [...$('viewer').querySelectorAll('button:not(:disabled)')].filter((x) => x.offsetParent !== null && x.closest('#v-thumbs') === null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
// deslizar con el dedo en pantallas táctiles
let sx = null;
$('v-img').addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
$('v-img').addEventListener('touchend', (e) => {
  if (sx === null) return;
  const dx = e.changedTouches[0].clientX - sx; sx = null;
  if (Math.abs(dx) > 50) show(V.i + (dx < 0 ? 1 : -1));
}, { passive: true });
