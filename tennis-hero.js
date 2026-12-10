import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FIGURES, MAX_BRICKS } from './figures.js';
import { getAllKeys, getAllReflexiones, getAllDecisiones, exportBackup, importBackup } from './db.js';
import { initModal, openSession, closeSession, isModalOpen } from './modal.js';
import { initRefModal, openReflexion, closeReflexion, isRefModalOpen } from './reflexion-modal.js';
import { initDecModal, openDecision, closeDecision, isDecModalOpen } from './decision-modal.js';
import { idsPublicados } from './publicados.js';
import { initInfo, openInfo, closeInfo, isInfoOpen } from './info-modal.js';
import { PERIODOS, SESIONES, SINTESIS, periodoDeFecha } from './datos-bitacora.js';

/* =========================================================
   Constantes
   ========================================================= */
const TAU_N = Math.PI * 2;
const R = 1;                 // radio de la esfera de gel
const GRAVITY = -14;
const BOUNCE_HEIGHT = 2.6;   // altura del rebote fuerte (tras un clic); también ubica el título
const IDLE_HEIGHT = 0.8;     // altura del rebote en reposo: sutil, lejos del título
const CONTACT_TIME = 0.12;   // duración del aplastamiento (s)
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd0 = (a, b) => a + Math.random() * (b - a);

const canvas = document.getElementById('tennis-canvas');
const hero = document.getElementById('hero');

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/* =========================================================
   Texturas del suelo (salar de Uyuni: costra de sal + agua)
   ========================================================= */
function buildSaltMap() {
  const S = 1024, n = 8, cell = S / n;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#EDF4F8';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 60 + Math.random() * 160;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, Math.random() > 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(150,185,210,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  }
  const pts = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    pts.push([(i + 0.5 + (Math.random() - 0.5) * 0.7) * cell, (j + 0.5 + (Math.random() - 0.5) * 0.7) * cell]);
  }
  const P = (i, j) => pts[((j % n) + n) % n * n + ((i % n) + n) % n];
  const seg = (ax, ay, bx, by) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      ctx.beginPath(); ctx.moveTo(ax + ox, ay + oy); ctx.lineTo(bx + ox, by + oy); ctx.stroke();
    }
  };
  for (const [lw, col, off] of [[7, 'rgba(120,160,190,0.22)', 3], [4, 'rgba(255,255,255,0.95)', 0]]) {
    ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.lineCap = 'round';
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = P(i, j);
      const r = [P(i + 1, j)[0] + (i + 1 >= n ? S : 0), P(i + 1, j)[1]];
      const d = [P(i, j + 1)[0], P(i, j + 1)[1] + (j + 1 >= n ? S : 0)];
      seg(p[0] + off, p[1] + off, r[0] + off, r[1] + off);
      seg(p[0] + off, p[1] + off, d[0] + off, d[1] + off);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildWaterNormal() {
  const S = 512;
  const waves = [];
  for (let k = 0; k < 9; k++) {
    waves.push({ kx: (Math.random() * 6 + 1) | 0, ky: (Math.random() * 6 + 1) | 0, ph: Math.random() * TAU_N, a: 1 / (1 + k * 0.6) });
  }
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0;
    for (const w of waves) v += w.a * Math.sin((x / S * w.kx + y / S * w.ky) * TAU_N + w.ph);
    h[y * S + x] = v;
  }
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 6, dy = (at(x, y + 1) - at(x, y - 1)) * 6;
    const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

function buildFadeMap() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.3, '#fff');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  return new THREE.CanvasTexture(c);
}

/* =========================================================
   Escena, cámara, renderer
   ========================================================= */
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 220);
camera.position.set(0, 2.4, 9);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

/* ---------- Cielo con nubes (domo con shader) ----------
   Mitad inferior = reflejo del cielo, como en el espejo del salar. */
const SKY_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const SKY_FRAG = `
  uniform float uTime; uniform float uSun;
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform float uNight;
  varying vec3 vDir;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
    return s;
  }
  void main() {
    vec3 d = normalize(vDir);
    float e = abs(d.y);
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.7, e), 0.75));
    vec2 p = d.xz / (e + 0.16) * 0.5;
    p.x += uTime * 0.012;
    float c = fbm(p + fbm(p * 0.8) * 0.7);
    float cov = smoothstep(0.50, 0.80, c) * smoothstep(0.015, 0.2, e);
    vec3 cloud = mix(vec3(0.78, 0.86, 0.95), vec3(1.0), smoothstep(0.5, 0.95, c));
    cloud = mix(cloud, mix(vec3(0.05, 0.08, 0.18), vec3(0.22, 0.28, 0.46), smoothstep(0.5, 0.95, c)), uNight);
    col = mix(col, cloud, cov * 0.96);
    if (d.y < 0.0) col = mix(col, vec3(0.93, 0.965, 1.0), 0.16 * (1.0 - uNight)) * 0.97;
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += vec3(1.0, 0.96, 0.86) * (pow(s, 700.0) * 4.0 * uSun + pow(s, 10.0) * 0.12);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;
function makeSky(sun, night = 0) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSun: { value: sun },
      uNight: { value: night },
      uZenith: { value: new THREE.Color(night ? '#050b21' : '#4f93d6') },
      uHorizon: { value: new THREE.Color(night ? '#1b2c5e' : '#e6f2fa') },
      uSunDir: { value: new THREE.Vector3(0.45, 0.62, 0.65) }
    },
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, toneMapped: false
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), mat);
  m.frustumCulled = false;
  m.renderOrder = -1000;
  return m;
}
const sky = makeSky(0);
scene.add(sky);

// El mismo cielo, horneado como entorno: da los reflejos del gel, del agua y de las fichas
let envDay, envNight;
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const dayScene = new THREE.Scene(); dayScene.add(makeSky(1));
  const nightScene = new THREE.Scene(); nightScene.add(makeSky(0.3, 1));      // entorno nocturno
  envDay = pmrem.fromScene(dayScene, 0, 0.1, 200).texture;
  envNight = pmrem.fromScene(nightScene, 0, 0.1, 200).texture;
  scene.environment = envDay;
  pmrem.dispose();
}

/* ---------- Luces ---------- */
const ambient = new THREE.AmbientLight(0xf2f6ff, 0.25);
const hemi = new THREE.HemisphereLight(0xffffff, 0xcfe0ee, 0.35);
scene.add(ambient, hemi);

const sun = new THREE.DirectionalLight(0xfff5e8, 2.0);
sun.position.set(3.5, 8, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 24;
sun.shadow.camera.left = -6;
sun.shadow.camera.right = 6;
sun.shadow.camera.top = 6;
sun.shadow.camera.bottom = -6;
sun.shadow.radius = 7;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);

/* ---------- Suelo: lámina de agua sobre salar ---------- */
const mirrorRoot = new THREE.Group();
mirrorRoot.scale.y = -1;
scene.add(mirrorRoot);

const saltTex = buildSaltMap();
saltTex.wrapS = saltTex.wrapT = THREE.RepeatWrapping;
saltTex.repeat.set(4, 4);
saltTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

const waterNormal = buildWaterNormal();
waterNormal.wrapS = waterNormal.wrapT = THREE.RepeatWrapping;
waterNormal.repeat.set(7, 7);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60),
  new THREE.MeshStandardMaterial({
    map: saltTex,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    alphaMap: buildFadeMap(),
    color: 0xeaf2f8,
    transparent: true,
    opacity: 0.42,
    roughness: 0.04,
    metalness: 0,
    envMapIntensity: 1.1,
    depthWrite: false
  })
);
floor.rotation.x = -Math.PI / 2;
floor.renderOrder = 2;
scene.add(floor);

const shadowCatcher = new THREE.Mesh(
  new THREE.PlaneGeometry(40, 40),
  new THREE.ShadowMaterial({ opacity: 0.1 })
);
shadowCatcher.rotation.x = -Math.PI / 2;
shadowCatcher.position.y = 0.003;
shadowCatcher.receiveShadow = true;
shadowCatcher.renderOrder = 3;
scene.add(shadowCatcher);

/* ---------- Esfera de gel: translúcida, no del todo transparente ---------- */
const ball = new THREE.Group();
const gelMat = new THREE.MeshPhysicalMaterial({
  color: 0xe6fbf3,
  transmission: 0.93,
  thickness: 1.7,
  ior: 1.38,
  roughness: 0.07,
  metalness: 0,
  attenuationColor: new THREE.Color('#8fe3c4'),
  attenuationDistance: 1.9,
  clearcoat: 1,
  clearcoatRoughness: 0.04,
  specularIntensity: 1,
  envMapIntensity: 1.25
});
const core = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), gelMat);
core.castShadow = true;
ball.add(core);

// Burbujitas y vetas suspendidas dentro del gel
const bubbles = [];
{
  const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.55 });
  const g = new THREE.SphereGeometry(1, 20, 16);
  for (let i = 0; i < 11; i++) {
    const dir = new THREE.Vector3(rnd0(-1, 1), rnd0(-1, 1), rnd0(-1, 1)).normalize();
    const b = new THREE.Mesh(g, bm);
    b.position.copy(dir.multiplyScalar(rnd0(0.05, 0.62)));
    b.scale.setScalar(rnd0(0.035, 0.1));
    bubbles.push({ m: b, base: b.position.clone(), ph: Math.random() * TAU_N });
    ball.add(b);
  }
}
ball.position.y = R + IDLE_HEIGHT;
scene.add(ball);

// Reflejo barato (el material de transmisión no se puede duplicar bajo el espejo)
const ballMirror = new THREE.Mesh(
  new THREE.SphereGeometry(R, 48, 32),
  new THREE.MeshStandardMaterial({ color: 0xcdf3e4, roughness: 0.12, transparent: true, opacity: 0.8 })
);
mirrorRoot.add(ballMirror);

/* =========================================================
   Controles
   ========================================================= */
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enableZoom = false;
controls.enablePan = false;
controls.target.set(0, 1.5, 0);
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.rotateSpeed = 0.7;
controls.update();
canvas.style.touchAction = 'pan-y';

const mouse = { x: 0, y: 0 };
const lightTarget = new THREE.Vector3(3.5, 8, 4);
window.addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
});

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downX = 0, downY = 0;
canvas.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
const hoverPtr = new THREE.Vector2();
let pointerInside = false, tipX = 0, tipY = 0;
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  hoverPtr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointerInside = true; tipX = e.clientX; tipY = e.clientY;
});
canvas.addEventListener('pointerleave', () => { pointerInside = false; });
canvas.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  if (mode === 'ball' && raycaster.intersectObject(ball, true).length) kick();
  else if (stage === 'section' && sectionName === 'house') pickCube(pointer);
  else if (stage === 'section' && sectionName === 'compass') pickAtom(pointer);
  else if (stage === 'section' && sectionName === 'gear') pickTree(pointer);
});

/* =========================================================
   Agua que salpica: gotas + ondas
   ========================================================= */
const DN = 260;
const dropGeo = new THREE.SphereGeometry(1, 12, 10);
const dropMat = new THREE.MeshStandardMaterial({
  color: 0xf2fbff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.88, envMapIntensity: 1.6
});
const drops = new THREE.InstancedMesh(dropGeo, dropMat, DN);
drops.frustumCulled = false;
drops.renderOrder = 5;
scene.add(drops);
const dropsMirror = new THREE.InstancedMesh(dropGeo, dropMat, DN);
dropsMirror.instanceMatrix = drops.instanceMatrix;
dropsMirror.frustumCulled = false;
mirrorRoot.add(dropsMirror);

const dr = Array.from({ length: DN }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: 0, life: 0 }));
let drCursor = 0;
function spawnDrop(x, z, vx, vy, vz, r) {
  const d = dr[drCursor++ % DN];
  d.p.set(x, 0.03, z); d.v.set(vx, vy, vz); d.r = r; d.life = 1;
}

const RN = 14;
const ringGeo = new THREE.RingGeometry(0.93, 1, 80);
const ripples = Array.from({ length: RN }, () => {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide
  }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.012;
  m.renderOrder = 4;
  m.visible = false;
  scene.add(m);
  return { m, t: 0, delay: 0, max: 1, dur: 1.5, on: false };
});
let rpCursor = 0;
function spawnRipple(x, z, delay, max, dur = 1.6) {
  const r = ripples[rpCursor++ % RN];
  r.m.position.x = x; r.m.position.z = z;
  r.t = -delay; r.max = max; r.dur = dur; r.on = true;
}

function splash(x, z, power) {
  const n = Math.round(16 + power * 30);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU_N;
    const rad = rnd0(0.45, 0.95) * R;
    const out = rnd0(1.0, 3.4) * (0.6 + power * 0.5);
    spawnDrop(x + Math.cos(a) * rad, z + Math.sin(a) * rad,
      Math.cos(a) * out, rnd0(2.8, 7.2) * (0.55 + power * 0.5), Math.sin(a) * out, rnd0(0.022, 0.065));
  }
  for (let i = 0; i < 5; i++) {   // chorros centrales, más grandes
    const a = Math.random() * TAU_N, out = rnd0(0.2, 1.1);
    spawnDrop(x, z, Math.cos(a) * out, rnd0(6, 9.5) * (0.6 + power * 0.45), Math.sin(a) * out, rnd0(0.07, 0.115));
  }
  spawnRipple(x, z, 0, 3.4 * (0.6 + power * 0.5));
  spawnRipple(x, z, 0.14, 2.5 * (0.6 + power * 0.5), 1.5);
  spawnRipple(x, z, 0.3, 1.7 * (0.6 + power * 0.5), 1.3);
}
function splashSmall(x, z) {
  for (let i = 0; i < 5; i++) {
    const a = Math.random() * TAU_N, out = rnd0(0.4, 1.6);
    spawnDrop(x, z, Math.cos(a) * out, rnd0(2, 4.5), Math.sin(a) * out, rnd0(0.02, 0.045));
  }
  if (Math.random() > 0.35) spawnRipple(x, z, 0, rnd0(0.9, 1.5), 1.0);
}

const _dd = new THREE.Object3D();
function updateWater(dt) {
  for (let i = 0; i < DN; i++) {
    const d = dr[i];
    if (d.life > 0) {
      d.v.y -= 17 * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y < 0) { d.life = 0; }
      const st = 1 + Math.min(Math.abs(d.v.y) * 0.1, 1.1);
      _dd.position.copy(d.p);
      _dd.scale.set(d.r, d.r * st, d.r);
    } else {
      _dd.position.set(0, -5, 0);
      _dd.scale.setScalar(0.0001);
    }
    _dd.updateMatrix();
    drops.setMatrixAt(i, _dd.matrix);
  }
  drops.instanceMatrix.needsUpdate = true;

  for (const r of ripples) {
    if (!r.on) continue;
    r.t += dt;
    if (r.t < 0) { r.m.visible = false; continue; }
    const u = r.t / r.dur;
    if (u >= 1) { r.on = false; r.m.visible = false; continue; }
    r.m.visible = true;
    const e = 1 - Math.pow(1 - u, 3);
    r.m.scale.setScalar(Math.max(0.01, r.max * e));
    r.m.material.opacity = 0.75 * Math.pow(1 - u, 1.6);
  }
}

/* =========================================================
   Color del gel: verde → amarillo → rojo → morado → azul → verde
   ========================================================= */
const HUE_KEYS = [140, 55, 0, -80, -145, -220];   // grados, siempre descendiendo
const HUE_PERIOD = 20;                             // segundos por vuelta completa
let hueT = 0;
const _c1 = new THREE.Color();
function hueAt(t) {
  const u = ((t / HUE_PERIOD) % 1) * (HUE_KEYS.length - 1);
  const i = Math.floor(u), f = u - i;
  const e = f * f * (3 - 2 * f);
  return HUE_KEYS[i] + (HUE_KEYS[i + 1] - HUE_KEYS[i]) * e;
}
let currentHue = 140;
function updateGelColor(dt) {
  hueT += dt;
  currentHue = ((hueAt(hueT) % 360) + 360) % 360;
  const h = currentHue / 360;
  gelMat.attenuationColor.setHSL(h, 0.68, 0.66, THREE.SRGBColorSpace);
  gelMat.color.setHSL(h, 0.55, 0.93, THREE.SRGBColorSpace);
  ballMirror.material.color.setHSL(h, 0.5, 0.82, THREE.SRGBColorSpace);
}

/* =========================================================
   Título: cada letra es empujada por la esfera y regresa a su lugar
   ========================================================= */
const titleEl = document.getElementById('hero-title');
const letters = [];
const homeCam = camera.clone();
if (titleEl) {
  const txt = titleEl.getAttribute('aria-label') || titleEl.textContent.trim();
  titleEl.textContent = '';
  for (const chr of txt) {
    const s = document.createElement('span');
    if (chr === ' ') { s.className = 'sp'; s.setAttribute('aria-hidden', 'true'); titleEl.appendChild(s); continue; }
    s.className = 'ch'; s.textContent = chr; s.dataset.t = chr; s.setAttribute('aria-hidden', 'true');
    titleEl.appendChild(s);
    letters.push({ el: s, rx: 0, ry: 0, hw: 20, x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0 });
  }
}
function measureLetters() {
  const hr = hero.getBoundingClientRect();
  for (const l of letters) l.el.style.transform = 'none';
  for (const l of letters) {
    const r = l.el.getBoundingClientRect();
    l.rx = r.left - hr.left + r.width / 2;
    l.ry = r.top - hr.top + r.height / 2;
    l.hw = Math.max(r.width, r.height * 0.7) * 0.5;
  }
}
function layoutTitle() {
  if (!titleEl) return;
  // Se coloca de modo que la esfera, en lo alto de su rebote, alcance las letras
  const hh = hero.clientHeight;
  homeCam.aspect = camera.aspect; homeCam.fov = camera.fov;
  homeCam.position.set(0, 2.4, 9); homeCam.lookAt(0, 1.5, 0);
  homeCam.updateProjectionMatrix(); homeCam.updateMatrixWorld(true);
  const p = new THREE.Vector3(0, R + BOUNCE_HEIGHT + R * 0.8, 0).project(homeCam);
  const yPx = (1 - p.y) / 2 * hh;
  const th = titleEl.offsetHeight || 60;
  titleEl.style.top = Math.max(56, yPx - th / 2) + 'px';
  measureLetters();
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutTitle);

const _bp = new THREE.Vector3(), _bq = new THREE.Vector3();
let prevBX = 0, prevBY = 0, bvx = 0, bvy = 0, firstB = true;
function updateTitle(dt) {
  if (!letters.length) return;
  const w = hero.clientWidth, h = hero.clientHeight;
  _bp.copy(ball.position).project(camera);
  const bx = (_bp.x + 1) / 2 * w, by = (1 - _bp.y) / 2 * h;
  _bq.copy(ball.position).add(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(R * 1.02)).project(camera);
  const rpx = Math.abs((_bq.x + 1) / 2 * w - bx);
  if (firstB) { prevBX = bx; prevBY = by; firstB = false; }
  const k = Math.min(1, dt * 20);
  bvx += ((bx - prevBX) / Math.max(dt, 1e-3) - bvx) * k;
  bvy += ((by - prevBY) / Math.max(dt, 1e-3) - bvy) * k;
  prevBX = bx; prevBY = by;
  const active = mode === 'ball' && !reducedMotion;
  const sub = 2, sdt = dt / sub;
  for (let s = 0; s < sub; s++) for (const l of letters) {
    // resorte de regreso a su lugar
    l.vx += (-70 * l.x - 9 * l.vx) * sdt;
    l.vy += (-70 * l.y - 9 * l.vy) * sdt;
    l.vr += (-60 * l.rot - 7 * l.vr) * sdt;
    l.x += l.vx * sdt; l.y += l.vy * sdt; l.rot += l.vr * sdt;
    if (!active) continue;
    // colisión con la esfera
    const dx = l.rx + l.x - bx, dy = l.ry + l.y - by;
    const dist = Math.hypot(dx, dy) || 0.001;
    const minD = rpx * 0.96 + l.hw * 0.8;
    if (dist < minD) {
      const nx = dx / dist, ny = dy / dist;
      l.x += nx * (minD - dist); l.y += ny * (minD - dist);
      const rel = (l.vx - bvx) * nx + (l.vy - bvy) * ny;       // velocidad relativa sobre la normal
      if (rel < 0) {
        l.vx -= 1.25 * rel * nx; l.vy -= 1.25 * rel * ny;
        l.vr += (nx * 4 + (Math.random() - 0.5) * 2.5) * Math.min(1, Math.abs(rel) / 500) * 3;
      }
      l.vx += nx * 40; l.vy += ny * 40 - 20;
    }
  }
  for (const l of letters) {
    l.el.style.transform = `translate(${l.x.toFixed(2)}px, ${l.y.toFixed(2)}px) rotate(${l.rot.toFixed(3)}rad)`;
  }
}

/* =========================================================
   Física del rebote (con gelatina)
   ========================================================= */
const BASE_SPIN = reducedMotion ? 0.15 : 0.45;
const launchSpeed = Math.sqrt(2 * Math.abs(GRAVITY) * BOUNCE_HEIGHT);   // rebote fuerte
const idleSpeed = Math.sqrt(2 * Math.abs(GRAVITY) * IDLE_HEIGHT);        // rebote en reposo
let energy = 0;   // 1 justo después de un clic; decae rebote a rebote hasta volver al reposo

let y = ball.position.y;
let vy = 0;
let phase = 'air';
let contactT = 0;
let impact = 0;
let kickPending = false;
let spin = BASE_SPIN;
let wob = 0, wobT = 0;      // vibración de gelatina tras el impacto
let ballTime = 0;

function kick() {
  spin = 12;
  energy = 1;
  if (phase === 'contact') kickPending = true;
  else vy = Math.max(vy, 0) + 10;
}

function updateBall(dt) {
  ballTime += dt;
  let sy = 1;

  if (phase === 'air') {
    vy += GRAVITY * dt;
    y += vy * dt;
    sy = 1 + Math.min(Math.abs(vy) * 0.006, 0.06);
    wobT += dt;
    sy += wob * Math.exp(-wobT * 4.2) * Math.sin(wobT * 26);
    if (y <= R && vy < 0) {
      phase = 'contact';
      contactT = 0;
      impact = -vy;
      y = R;
      splash(ball.position.x, ball.position.z, Math.min(impact / 12, 1.3));
    }
  } else {
    contactT += dt;
    const k = Math.sin(Math.PI * Math.min(contactT / CONTACT_TIME, 1));
    sy = 1 - 0.3 * k * Math.min(impact / 12, 1.25);
    y = R * sy;
    if (contactT >= CONTACT_TIME) {
      phase = 'air';
      vy = kickPending ? launchSpeed * 1.35 : idleSpeed + (launchSpeed - idleSpeed) * energy;
      kickPending = false;
      energy *= 0.62; if (energy < 0.03) energy = 0;
      y = R; sy = 1;
      wob = 0.055 * Math.min(impact / 12, 1.25); wobT = 0;
    }
  }

  const sxz = 1 + (1 - sy) * 0.55;
  ball.scale.set(sxz, sy, sxz);
  ball.position.y = y;

  spin += (BASE_SPIN - spin) * Math.min(1, dt * 2.2);
  ball.rotation.y += spin * dt;
  for (const b of bubbles) {
    b.m.position.set(b.base.x, b.base.y + Math.sin(ballTime * 0.9 + b.ph) * 0.04, b.base.z);
  }
  ballMirror.position.copy(ball.position);
  ballMirror.scale.copy(ball.scale);
}

/* =========================================================
   Fichas de lego, explosión y ensamblaje
   ========================================================= */
const TAU = Math.PI * 2;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const BRICK_Y = 0.2;               // altura del centro de una ficha en el suelo
const BRICK_GRAVITY = 22;
const ASSEMBLE_TIME = 2.3;
const rnd = (a, b) => a + Math.random() * (b - a);

let mode = 'ball';                 // 'ball' | 'bricks'

const brickGeo = (() => {
  const parts = [new THREE.BoxGeometry(0.8, 0.4, 0.4)];
  for (const sx of [-0.2, 0.2]) {
    const stud = new THREE.CylinderGeometry(0.1, 0.1, 0.08, 20);
    stud.translate(sx, 0.24, 0);
    parts.push(stud);
  }
  return mergeGeometries(parts);
})();
const brickMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0 });
const N = MAX_BRICKS;

const bricks = new THREE.InstancedMesh(brickGeo, brickMat, N);
bricks.castShadow = true;
bricks.frustumCulled = false;
bricks.visible = false;
scene.add(bricks);

const beige = new THREE.Color();
for (let i = 0; i < N; i++) {
  beige.set('#D9C8A4').offsetHSL(0, 0, rnd(-0.025, 0.025));
  bricks.setColorAt(i, beige);
}
const bricksMirror = new THREE.InstancedMesh(brickGeo, brickMat, N);
bricksMirror.instanceMatrix = bricks.instanceMatrix;   // comparten matrices
bricksMirror.instanceColor = bricks.instanceColor;
bricksMirror.frustumCulled = false;
bricksMirror.visible = false;
mirrorRoot.add(bricksMirror);

const bk = Array.from({ length: N }, () => ({
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), ang: new THREE.Vector3(),
  quat: new THREE.Quaternion(), rest: new THREE.Quaternion(),
  p0: new THREE.Vector3(), q0: new THREE.Quaternion(),
  s: 0, s0: 1, sT: 1, t: 0, state: 'free', landed: false
}));

// Figuras preparadas (vectores y cuaterniones locales)
const prepared = {};
for (const [name, f] of Object.entries(FIGURES)) {
  prepared[name] = {
    ...f,
    local: f.targets.map((t) => ({
      p: new THREE.Vector3(...t.p),
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.r))
    }))
  };
}
let fig = null, figName = null, figT = 0;
const figQ = new THREE.Quaternion();
const figPos = new THREE.Vector3();

function figureFrame() {
  const t = figT;
  if (figName === 'house') figQ.setFromAxisAngle(Y_AXIS, t * 0.4);
  else if (figName === 'compass') figQ.setFromAxisAngle(Z_AXIS, -(t * 1.1 + Math.sin(t * 2.7) * 0.35)); // gira como aguja
  else figQ.setFromAxisAngle(Z_AXIS, t * 0.5);                                                          // engranaje
}
function targetFor(i, outP, outQ) {
  const l = fig.local[i];
  outP.copy(l.p).multiplyScalar(fig.scale * figK).applyQuaternion(figQ).add(figPos);
  outQ.copy(figQ).multiply(l.q);
}

/* ---------- Chispas de la explosión ---------- */
const PN = 150;
const pPos = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3);
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const dotCanvas = makeCanvas(64, 64);
{
  const c = dotCanvas.getContext('2d');
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
}
const pMat = new THREE.PointsMaterial({
  size: 0.24, map: new THREE.CanvasTexture(dotCanvas), vertexColors: true,
  transparent: true, depthWrite: false
});
const sparks = new THREE.Points(pGeo, pMat);
sparks.frustumCulled = false;
sparks.visible = false;
scene.add(sparks);
let sparkLife = 0, shake = 0;

function burst(c) {
  const col = new THREE.Color();
  for (let i = 0; i < PN; i++) {
    const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(2, 8));
    pPos.set([c.x, c.y, c.z], i * 3);
    pVel.set([d.x, d.y, d.z], i * 3);
    if (Math.random() > 0.4) col.setHSL(currentHue / 360, 0.7, 0.75, THREE.SRGBColorSpace); else col.set('#ffffff');
    pCol.set([col.r, col.g, col.b], i * 3);
  }
  sparkLife = 1;
  sparks.visible = true;
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.color.needsUpdate = true;
}

/* ---------- Interfaz ---------- */
const ui = {
  cta: document.getElementById('cta-explode'),
  choices: document.getElementById('choices'),
  reset: document.getElementById('btn-reset'),
  flash: document.getElementById('flash')
};
let choicesTimer = 0;

function explode() {
  if (mode !== 'ball') return;
  mode = 'bricks';
  stage = 'scatter';
  hero.classList.add('is-exploded');
  const c = ball.position.clone();
  ball.visible = ballMirror.visible = false;
  splash(c.x, c.z, 1.3);
  bricks.visible = bricksMirror.visible = true;

  bk.forEach((b) => {
    b.pos.copy(c).add(new THREE.Vector3(rnd(-0.4, 0.4), rnd(-0.4, 0.4), rnd(-0.4, 0.4)));
    const a = rnd(0, TAU), h = rnd(1.0, 3.8) * (Math.sin(a) > 0 ? 0.5 : 1); // menos hacia la cámara
    b.vel.set(Math.cos(a) * h, rnd(6, 11), Math.sin(a) * h);
    b.ang.set(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14));
    b.quat.setFromEuler(new THREE.Euler(rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)));
    b.rest.setFromAxisAngle(Y_AXIS, rnd(0, TAU));
    b.s = 0.2; b.sT = 1; b.state = 'free'; b.landed = false;
  });
  burst(c);
  shake = 1;
  ui.flash.classList.remove('go'); void ui.flash.offsetWidth; ui.flash.classList.add('go');
  ui.cta.classList.add('is-hidden');
  ui.reset.classList.add('is-visible');
  choicesTimer = setTimeout(() => ui.choices.classList.add('is-visible'), 1900);
}

function assemble(name) {
  if (mode !== 'bricks' || stage !== 'scatter') return;
  fig = prepared[name]; figName = name; figT = 0;
  figPos.set(...fig.position); figBase.copy(figPos);
  sectionName = name; stage = 'assembling'; splitT = 0; figK = 1;
  ui.choices.classList.remove('is-visible');
  bk.forEach((b, i) => {
    if (i < fig.local.length) {
      b.s0 = b.s;
      b.p0.copy(b.pos); b.q0.copy(b.quat); b.vel.set(0, 0, 0);
      b.t = -(fig.local[i].p.y * 0.16 + rnd(0, 0.3)); // las capas bajas llegan primero
      b.state = 'assembling';
    } else if (b.state !== 'free') {
      b.state = 'free'; b.landed = false;
      b.vel.set(rnd(-1, 1), rnd(1, 3), rnd(-1, 1));
      b.ang.set(rnd(-4, 4), rnd(-4, 4), rnd(-4, 4));
    }
  });
}

function resetScene() {
  clearTimeout(choicesTimer);
  mode = 'ball'; fig = null; figName = null;
  stage = 'ball'; splitT = 0; figK = 1; sectionName = null;
  resetSectionUI();
  hero.classList.remove('is-exploded');
  bricks.visible = bricksMirror.visible = sparks.visible = false;
  ball.visible = ballMirror.visible = true;
  y = R + IDLE_HEIGHT; vy = 0; phase = 'air'; contactT = 0; kickPending = false; energy = 0;
  ui.cta.classList.remove('is-hidden');
  ui.choices.classList.remove('is-visible');
  ui.reset.classList.remove('is-visible');
  ui.choices.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
}

ui.cta.addEventListener('click', explode);
ui.reset.addEventListener('click', resetScene);
ui.choices.querySelectorAll('button[data-fig]').forEach((btn) => {
  btn.addEventListener('click', () => {
    ui.choices.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    assemble(btn.dataset.fig);
  });
});

/* ---------- Botones liquid crystal: reflejos según el mouse ---------- */
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest && e.target.closest('.liquid');
  if (!el) return;
  const r = el.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
  el.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
  el.style.setProperty('--my', (py * 100).toFixed(1) + '%');
  el.style.setProperty('--rx', ((0.5 - py) * 10).toFixed(2) + 'deg');
  el.style.setProperty('--ry', ((px - 0.5) * 12).toFixed(2) + 'deg');
  el.style.setProperty('--ang', (px * 360).toFixed(0) + 'deg');
});
document.addEventListener('pointerout', (e) => {
  const el = e.target.closest && e.target.closest('.liquid');
  if (!el || el.contains(e.relatedTarget)) return;
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
});

/* ---------- Simulación de fichas ---------- */
const _q = new THREE.Quaternion(), _v = new THREE.Vector3();
const _tp = new THREE.Vector3(), _tq = new THREE.Quaternion();
const dummy = new THREE.Object3D();
const easeInOut = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

function stepFree(b, dt) {
  b.vel.y -= BRICK_GRAVITY * dt;
  b.pos.addScaledVector(b.vel, dt);
  if (b.landed) {
    b.quat.slerp(b.rest, Math.min(1, dt * 10));
  } else {
    const w = b.ang.length();
    if (w > 1e-3) {
      _q.setFromAxisAngle(_v.copy(b.ang).divideScalar(w), w * dt);
      b.quat.premultiply(_q);
    }
  }
  if (b.pos.y <= BRICK_Y) {
    b.pos.y = BRICK_Y;
    if (b.vel.y < -1.5) {
      b.vel.y *= -0.34; b.vel.x *= 0.72; b.vel.z *= 0.72; b.ang.multiplyScalar(0.55);
    } else b.vel.y = 0;
    if (!b.landed) splashSmall(b.pos.x, b.pos.z);
    b.landed = true;
  }
  if (b.pos.y <= BRICK_Y + 0.001) {
    const f = Math.pow(0.02, dt);
    b.vel.x *= f; b.vel.z *= f;
  }
  if (b.landed) b.ang.multiplyScalar(Math.pow(0.001, dt));
  b.s += (b.sT - b.s) * Math.min(1, dt * 12);
}

function updateBricks(dt) {
  figT += dt;
  updateStage(dt);
  if (fig) figureFrame();

  for (let i = 0; i < N; i++) {
    const b = bk[i];
    if (b.state === 'free') {
      stepFree(b, dt);
    } else if (b.state === 'assembling') {
      b.t += dt;
      if (b.t < 0) continue;                       // espera su turno
      const u = Math.min(b.t / ASSEMBLE_TIME, 1), e = easeInOut(u);
      targetFor(i, _tp, _tq);
      const r0 = Math.hypot(b.p0.x, b.p0.z), th0 = Math.atan2(b.p0.z, b.p0.x);
      const r1 = Math.hypot(_tp.x, _tp.z), th1 = Math.atan2(_tp.z, _tp.x);
      const d = ((th1 - th0) % TAU + TAU) % TAU + TAU;   // al menos una vuelta: remolino
      const th = th0 + d * e;
      const r = (r0 + (r1 - r0) * e) * (1 + 0.35 * Math.sin(Math.PI * e));
      const yy = b.p0.y + (_tp.y - b.p0.y) * e + Math.sin(Math.PI * e) * 1.6;
      b.pos.set(Math.cos(th) * r, yy, Math.sin(th) * r);
      b.quat.copy(b.q0).slerp(_tq, e);
      b.s = b.s0 + (fig.scale * figK - b.s0) * e;
      if (u >= 1) b.state = 'locked';
    } else if (b.state === 'locked') {
      targetFor(i, b.pos, b.quat);
      b.s = fig.scale * figK;
    }
  }

  // Separación simple entre fichas apoyadas en el suelo
  for (let i = 0; i < N; i++) {
    const a = bk[i];
    if (a.state !== 'free' || !a.landed || a.pos.y > 0.3) continue;
    for (let j = i + 1; j < N; j++) {
      const c = bk[j];
      if (c.state !== 'free' || !c.landed || c.pos.y > 0.3) continue;
      const dx = c.pos.x - a.pos.x, dz = c.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
      if (d2 < 0.36) {
        const d = Math.sqrt(d2) || 0.001, push = (0.6 - d) / 2;
        const nx = d > 0.002 ? dx / d : 1, nz = d > 0.002 ? dz / d : 0;
        a.pos.x -= nx * push; a.pos.z -= nz * push;
        c.pos.x += nx * push; c.pos.z += nz * push;
      }
    }
  }

  for (let i = 0; i < N; i++) {
    const b = bk[i];
    dummy.position.copy(b.pos);
    dummy.quaternion.copy(b.quat);
    dummy.scale.setScalar(Math.max(b.s, 0.001));
    dummy.updateMatrix();
    bricks.setMatrixAt(i, dummy.matrix);
  }
  bricks.instanceMatrix.needsUpdate = true;
}

function updateSparks(dt) {
  if (sparkLife <= 0) return;
  sparkLife -= dt * 0.9;
  if (sparkLife <= 0) { sparks.visible = false; return; }
  pMat.opacity = Math.min(1, sparkLife * 1.4);
  const damp = Math.max(0, 1 - 1.8 * dt);
  for (let i = 0; i < PN; i++) {
    pVel[i * 3 + 1] -= 5 * dt;
    for (let k = 0; k < 3; k++) {
      pVel[i * 3 + k] *= damp;
      pPos[i * 3 + k] += pVel[i * 3 + k] * dt;
    }
  }
  pGeo.attributes.position.needsUpdate = true;
}

/* =========================================================
   Apartados: pausa, desplazamiento lateral y contenido
   ========================================================= */
const HOLD_TIME = 2.0;      // pausa con la figura en el centro (s)
const SPLIT_TIME = 1.5;     // duración del desplazamiento al tercio izquierdo (s)
const FIG_K_SPLIT = 0.68;   // escala de la figura al pasar a la izquierda

let stage = 'ball';         // ball | scatter | assembling | hold | split | section | unsplit
let sectionName = null;
let splitT = 0, figK = 1, holdT = 0;
let contentActive = false, contentT = 0;
const figBase = new THREE.Vector3();

const $id = (id) => document.getElementById(id);
const sec = {
  back: $id('btn-back'), head: $id('section-head'), title: $id('section-title'),
  sub: $id('section-sub'), soon: $id('section-soon'), backup: $id('backup'),
  tip: $id('cube-tip'), toast: $id('toast'), sintesis: $id('btn-sintesis')
};
const SECTION_INFO = {
  house:   { title: 'Registro Descriptivo', sub: 'Cada cubo es una clase. Elige uno para leer lo que se hizo y agregar tus notas y evidencias.' },
  compass: { title: 'Reflexión Metacognitiva', sub: 'Verde: lo aprendido · ámbar: lo pendiente. Toca una esfera para leerla; el núcleo agrega tu reflexión.' },
  gear:    { title: 'Decisiones y Autoevaluación', sub: 'Cada nodo es una decisión personal. Toca la esfera raíz para sumar la tuya.' }
};

/* ---------- Periodos: 3 vistas cronológicas por apartado ---------- */
let periodo = 0, pendingPeriodo = null, swapK = 1, slideX = 0, swapDir = 1;
const nav = { box: $id('period-nav'), prev: $id('period-prev'), next: $id('period-next'), label: $id('period-label') };
const swapS = () => smooth(Math.max(0, Math.min(1, swapK)));
function updateNavUI() {
  nav.label.textContent = PERIODOS[pendingPeriodo ?? periodo].label;
  nav.prev.disabled = (pendingPeriodo ?? periodo) === 0;
  nav.next.disabled = (pendingPeriodo ?? periodo) === PERIODOS.length - 1;
}
function goPeriod(d) {
  if (stage !== 'section' || !contentActive) return;
  const to = (pendingPeriodo ?? periodo) + d;
  if (to < 0 || to >= PERIODOS.length) return;
  pendingPeriodo = to; swapDir = d;
  updateNavUI();
}
nav.prev.addEventListener('click', () => goPeriod(-1));
nav.next.addEventListener('click', () => goPeriod(1));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (document.body.classList.contains('modal-open') || window.scrollY > 40) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
  goPeriod(e.key === 'ArrowLeft' ? -1 : 1);
});
function rebuildPeriod() {            // reconstruye el modelo del apartado activo con los datos del periodo
  if (sectionName === 'house') refreshSaved();
  else if (sectionName === 'compass') refreshReflexiones();
  else if (sectionName === 'gear') refreshDecisiones();
}
function updatePeriod(dt) {
  const want = contentActive ? 1 : 0;
  if (!contentActive) { swapK = 1; slideX = 0; pendingPeriodo = null; return; }
  if (pendingPeriodo !== null) {
    swapK += (0 - swapK) * Math.min(1, dt * 9);
    slideX += (swapDir * -1.3 - slideX) * Math.min(1, dt * 5);
    if (swapK < 0.04) {                // el modelo anterior ya salió: se carga el nuevo y entra por el lado contrario
      periodo = pendingPeriodo; pendingPeriodo = null;
      slideX = swapDir * 1.3;
      rebuildPeriod();
    }
  } else {
    swapK += (1 - swapK) * Math.min(1, dt * 5);
    slideX += (0 - slideX) * Math.min(1, dt * 6);
  }
}

// Escritorio: figura en el tercio izquierdo y contenido a la derecha. Móvil vertical: figura arriba, contenido abajo.
// Los modelos viven en una "zona segura": bajo el encabezado (arriba) y sobre el pie (abajo),
// con el radio máximo de giro dentro de ese margen, para que ningún letrero los tape.
function splitLayout() {
  return camera.aspect >= 0.95
    ? { fx: -0.667, fy: null, cx: 0.34, cy: -0.06, ty: -0.64, k: 1 }
    : { fx: 0, fy: 0.36, cx: 0, cy: -0.5, ty: -0.78, k: 0.7 };
}
const _ps = new THREE.Vector3();
function ndcPoint(ref, nx, ny, out) {
  camera.updateMatrixWorld();
  _ps.copy(ref).project(camera);
  _ps.x = nx;
  if (ny !== null) _ps.y = ny;
  return out.copy(_ps).unproject(camera);
}

let toastTimer = 0;
function showToast(msg) {
  if (!sec.toast) return;
  sec.toast.textContent = msg;
  sec.toast.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => sec.toast.classList.remove('is-show'), 2600);
}

const _refA = new THREE.Vector3(), _tgtA = new THREE.Vector3(), _offA = new THREE.Vector3();
function updateStage(dt) {
  if (!fig) return;
  if (stage === 'assembling') {
    let done = true;
    for (let i = 0; i < fig.local.length; i++) if (bk[i].state !== 'locked') { done = false; break; }
    if (done) { stage = 'hold'; holdT = 0; }
  } else if (stage === 'hold') {
    holdT += dt;
    if (holdT >= HOLD_TIME) {                       // pasaron 2 s: la figura se va a la izquierda
      stage = 'split';
      for (let i = fig.local.length; i < N; i++) bk[i].sT = 0;   // las fichas sobrantes se desvanecen
    }
  }
  if (stage === 'split' || stage === 'section' || stage === 'unsplit') {
    const dir = stage === 'unsplit' ? -1 : 1;
    splitT = Math.min(1, Math.max(0, splitT + (dir * dt) / SPLIT_TIME));
    if (stage === 'split' && splitT > 0.55 && !contentActive) enterSection();
    if (stage === 'split' && splitT >= 1) stage = 'section';
    if (stage === 'unsplit' && splitT <= 0) { finishBack(); if (!fig) return; }
  }
  const e = easeInOut(splitT);
  figK = 1 + (FIG_K_SPLIT - 1) * e;
  if (e > 0) {
    const L = splitLayout();
    _refA.set(...fig.center).multiplyScalar(fig.scale).add(figBase);
    ndcPoint(_refA, L.fx, L.fy, _tgtA);
    _offA.set(...fig.center).multiplyScalar(fig.scale * figK);
    _tgtA.sub(_offA);
    figPos.lerpVectors(figBase, _tgtA, e);
  } else {
    figPos.copy(figBase);
  }
}

function enterSection() {
  contentActive = true;
  const info = SECTION_INFO[sectionName] || { title: '', sub: '' };
  sec.title.textContent = info.title;
  sec.sub.textContent = info.sub;
  sec.soon.hidden = true;
  sec.head.classList.add('is-visible');
  sec.back.classList.add('is-visible');
  sec.backup.classList.toggle('is-visible', sectionName === 'house' || sectionName === 'compass' || sectionName === 'gear');
  sec.sintesis.hidden = sectionName !== 'gear';
  periodo = 0; pendingPeriodo = null; swapK = 0; slideX = 1.3; swapDir = 1;
  nav.box.classList.add('is-visible'); nav.box.setAttribute('aria-hidden', 'false');
  updateNavUI();
  rebuildPeriod();
}
function leaveSection() {
  contentActive = false;
  sec.head.classList.remove('is-visible');
  sec.back.classList.remove('is-visible');
  sec.backup.classList.remove('is-visible');
  sec.tip.classList.remove('is-show');
  nav.box.classList.remove('is-visible'); nav.box.setAttribute('aria-hidden', 'true');
  pendingPeriodo = null;
}
function resetSectionUI() {
  leaveSection();
  closeSession();
  closeReflexion();
  contentT = 0; hoveredCube = null;
  cubesGroup.visible = cubesMirror.visible = false;
  atomT = 0; hoveredAtom = null;
  atomGroup.visible = atomMirror.visible = false;
  closeDecision(); closeInfo(); hideTree(); clearElectrons();
  canvas.style.cursor = '';
}

// Volver: la figura regresa al centro y se deshace en fichas
function finishBack() {
  const n = fig ? fig.local.length : 0;
  bk.forEach((b, i) => {
    b.state = 'free'; b.landed = false; b.sT = 1;
    b.rest.setFromAxisAngle(Y_AXIS, rnd(0, TAU));
    if (i < n) {
      b.vel.set(rnd(-2.5, 2.5), rnd(2, 5), rnd(-2.5, 2.5));
      b.ang.set(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6));
    } else {
      b.pos.set(rnd(-4, 4), rnd(4, 7), rnd(-3.5, 1));
      b.vel.set(0, 0, 0);
      b.ang.set(rnd(-5, 5), rnd(-5, 5), rnd(-5, 5));
      b.quat.setFromEuler(new THREE.Euler(rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)));
      b.s = 0.1;
    }
  });
  fig = null; figName = null; sectionName = null; splitT = 0; figK = 1;
  stage = 'scatter';
  ui.choices.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  ui.choices.classList.add('is-visible');
}
sec.back.addEventListener('click', () => {
  if (stage !== 'section' && stage !== 'split') return;
  closeSession();
  closeReflexion();
  closeDecision();
  closeInfo();
  leaveSection();
  stage = 'unsplit';
});

/* ---------- Matriz 3 × 3 × 3 de cubos Liquid Glass ---------- */
const CUBE_SIZE = 0.9, CUBE_STEP = 1.22;
const cubesGroup = new THREE.Group();
cubesGroup.visible = false;
scene.add(cubesGroup);
const cubesMirror = new THREE.Group();          // reflejo en el agua
cubesMirror.visible = false;
mirrorRoot.add(cubesMirror);

const cubeGeo = new RoundedBoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE, 5, 0.07);
const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(CUBE_SIZE - 0.03, CUBE_SIZE - 0.03, CUBE_SIZE - 0.03));
const dotGeo = new THREE.SphereGeometry(0.1, 16, 12);
const glassParams = {
  color: 0xffffff, transmission: 1, thickness: 0.9, ior: 1.4,
  roughness: 0.2, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1,
  iridescence: 0.7, iridescenceIOR: 1.25,
  attenuationColor: new THREE.Color('#b9d6f0'), attenuationDistance: 2.5,
  envMapIntensity: 1.4, emissive: new THREE.Color('#dff0ff'), emissiveIntensity: 0
};
const mirrorCubeMat = new THREE.MeshPhysicalMaterial({
  color: 0xdbeaf7, roughness: 0.1, transparent: true, opacity: 0.3, envMapIntensity: 1.2
});

const cubes = [];
// Solo los 26 cubos exteriores: el cubo central de la matriz 3 × 3 × 3 no existe.
// Orden de asignación: capa superior primero, de adelante hacia atrás y de izquierda a derecha.
for (let yy = 3; yy >= 1; yy--) for (let zz = 3; zz >= 1; zz--) for (let xx = 1; xx <= 3; xx++) {
  if (xx === 2 && yy === 2 && zz === 2) continue;
  const mesh = new THREE.Mesh(cubeGeo, new THREE.MeshPhysicalMaterial(glassParams));
  mesh.position.set((xx - 2) * CUBE_STEP, (yy - 2) * CUBE_STEP, (zz - 2) * CUBE_STEP);
  const edges = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  const dot = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xccdf33 }));
  dot.visible = false;
  mesh.add(edges, dot);
  const ghost = new THREE.Mesh(cubeGeo, mirrorCubeMat);
  ghost.position.copy(mesh.position);
  mesh.userData = { id: null, n: 0, ses: null, hov: 0, saved: false, edges, dot, ghost };
  cubesGroup.add(mesh);
  cubesMirror.add(ghost);
  cubes.push(mesh);
}
const regId = (n) => `reg_${n}`;
let savedKeys = new Set();
// Asigna a los cubos las clases del periodo activo; los cubos sobrantes quedan como "fantasma" sin función.
function assignCubes() {
  const list = SESIONES.filter((x) => x.periodo === periodo);
  cubes.forEach((c, i) => {
    const u = c.userData, ses = list[i] || null;
    u.ses = ses; u.n = ses ? ses.n : 0; u.id = ses ? regId(ses.n) : null;
    u.saved = !!ses && savedKeys.has(u.id);
    const m = c.material;
    m.transparent = !ses; m.opacity = ses ? 1 : 0.16; m.transmission = ses ? 1 : 0.3;
    m.needsUpdate = true;
    u.edges.material.opacity = ses ? 0.6 : 0.2;
    u.ghost.visible = true;
    u.ghost.material = ses ? mirrorCubeMat : mirrorGhostMat;
  });
  hoveredCube = null;
}
const mirrorGhostMat = new THREE.MeshPhysicalMaterial({ color: 0xdbeaf7, roughness: 0.1, transparent: true, opacity: 0.08 });
const cubePickables = () => cubes.filter((c) => c.userData.ses);

async function refreshSaved() {
  savedKeys = new Set(await idsPublicados());                       // ediciones publicadas en datos-publicados.json
  try { (await getAllKeys()).forEach((k) => savedKeys.add(k)); }    // + las que guardó este navegador
  catch (e) { console.warn('IndexedDB no disponible', e); }
  assignCubes();
}

let hoveredCube = null, cubeRotY = 0, firstCubePos = true;
const _cubeRef = new THREE.Vector3(0, 2.3, 0), _cp = new THREE.Vector3();
const smooth = (u) => u * u * (3 - 2 * u);

function pickCube(ptr) {
  if (swapS() < 0.7) return;
  raycaster.setFromCamera(ptr, camera);
  cubesGroup.updateMatrixWorld(true);
  const hit = raycaster.intersectObjects(cubePickables(), false)[0];
  if (!hit) return;
  controls.enabled = false;
  const u = hit.object.userData, ses = u.ses;
  openSession({ id: u.id, n: ses.n, base: { titulo: ses.titulo, fecha: ses.fecha, hecho: ses.hecho, imgs: ses.imgs, cap: ses.cap } });
}

function updateCubes(dt) {
  const want = contentActive && sectionName === 'house';
  contentT += ((want ? 1 : 0) - contentT) * Math.min(1, dt * 5);
  if (!want && contentT < 0.01) {
    if (cubesGroup.visible) { cubesGroup.visible = cubesMirror.visible = false; }
    return;
  }
  if (!cubesGroup.visible) { cubesGroup.visible = cubesMirror.visible = true; firstCubePos = true; }

  // Posición: centro del espacio derecho de la pantalla
  const L = splitLayout();
  ndcPoint(_cubeRef, L.cx, L.cy, _cp);
  _cp.x += slideX;
  if (firstCubePos) { cubesGroup.position.copy(_cp); firstCubePos = false; }
  else cubesGroup.position.lerp(_cp, 1 - Math.exp(-8 * dt));
  cubesGroup.scale.setScalar(0.001 + smooth(Math.min(1, contentT)) * swapS() * L.k * 0.7);   // radio de giro ≈ 2.0

  // Rotación lenta + inclinación sutil con el mouse
  cubeRotY += dt * 0.18;
  const k = Math.min(1, dt * 4);
  cubesGroup.rotation.x += (0.28 + mouse.y * 0.2 - cubesGroup.rotation.x) * k;
  cubesGroup.rotation.y += (cubeRotY + mouse.x * 0.3 - cubesGroup.rotation.y) * k;
  cubesGroup.updateMatrixWorld(true);

  // Hover
  hoveredCube = null;
  if (stage === 'section' && pointerInside && !isModalOpen()) {
    raycaster.setFromCamera(hoverPtr, camera);
    const hit = swapS() > 0.7 ? raycaster.intersectObjects(cubePickables(), false)[0] : null;
    if (hit) hoveredCube = hit.object;
  }
  canvas.style.cursor = hoveredCube ? 'pointer' : '';

  const t = performance.now() * 0.003;
  for (const c of cubes) {
    const u = c.userData;
    u.hov += ((c === hoveredCube ? 1 : 0) - u.hov) * Math.min(1, dt * 10);
    c.scale.setScalar(1 + 0.14 * u.hov);
    c.material.emissiveIntensity = 0.55 * u.hov;
    u.edges.material.opacity = (u.ses ? 0.5 : 0.18) + 0.5 * u.hov;
    u.dot.visible = u.saved;
    if (u.saved) u.dot.scale.setScalar(1 + 0.18 * Math.sin(t + u.n));
    u.ghost.scale.copy(c.scale);
  }
  cubesMirror.position.copy(cubesGroup.position);
  cubesMirror.rotation.copy(cubesGroup.rotation);
  cubesMirror.scale.copy(cubesGroup.scale);

  // Etiqueta flotante
  if (hoveredCube) {
    const u = hoveredCube.userData;
    sec.tip.textContent = `${u.ses.titulo}${u.saved ? ' · con notas' : ''}`;
    sec.tip.style.transform = `translate(${tipX + 16}px, ${tipY + 16}px)`;
    sec.tip.classList.add('is-show');
  } else sec.tip.classList.remove('is-show');
}

/* ---------- Átomo: núcleo Liquid Glass + órbitas + un electrón por reflexión ---------- */
const NUC_R = 0.55, EL_R = 0.14;
const atomGroup = new THREE.Group();
atomGroup.visible = false;
scene.add(atomGroup);
const atomMirror = new THREE.Group();            // reflejo en el agua
atomMirror.visible = false;
mirrorRoot.add(atomMirror);

const gelParams = (thick, atten) => ({
  color: 0xe6fbf3, transmission: 0.93, thickness: thick, ior: 1.38, roughness: 0.07, metalness: 0,
  attenuationColor: new THREE.Color('#8fe3c4'), attenuationDistance: atten,
  clearcoat: 1, clearcoatRoughness: 0.04, specularIntensity: 1, envMapIntensity: 1.25,
  emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0
});

// Núcleo (botón "Agregar")
const nucleusMat = new THREE.MeshPhysicalMaterial(gelParams(1.2, 1.4));
const nucleus = new THREE.Mesh(new THREE.SphereGeometry(NUC_R, 64, 48), nucleusMat);
const nucGlow = new THREE.Mesh(
  new THREE.SphereGeometry(NUC_R * 0.5, 32, 24),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false })
);
const plusSprite = (() => {
  const c = makeCanvas(128, 128), g = c.getContext('2d');
  g.shadowColor = 'rgba(20,60,120,0.55)'; g.shadowBlur = 10;
  g.fillStyle = '#ffffff';
  const w = 11, l = 54, r = 5.5;
  const rr = (x, y, ww, hh) => { if (g.roundRect) { g.beginPath(); g.roundRect(x, y, ww, hh, r); g.fill(); } else g.fillRect(x, y, ww, hh); };
  rr(64 - l / 2, 64 - w / 2, l, w);
  rr(64 - w / 2, 64 - l / 2, w, l);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false, toneMapped: false
  }));
  sp.renderOrder = 20;
  return sp;
})();
nucleus.add(nucGlow, plusSprite);
atomGroup.add(nucleus);
const nucGhost = new THREE.Mesh(new THREE.SphereGeometry(NUC_R, 32, 24),
  new THREE.MeshStandardMaterial({ color: 0xcdf3e4, roughness: 0.12, transparent: true, opacity: 0.8 }));
atomMirror.add(nucGhost);

// Órbitas sutiles en distintos ángulos
const RINGS = [
  { r: 1.3,  rot: [1.15, 0.0, 0.35], speed: 0.95 },
  { r: 1.72, rot: [-0.55, 0.25, -1.0], speed: 0.7 },
  { r: 2.14, rot: [0.3, -0.2, 1.1],  speed: 0.5 }
];
const ringLineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false });
const ringGhostMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false });
const ringPivots = [], ringPivotsG = [];
RINGS.forEach((rg) => {
  const geo = new THREE.TorusGeometry(rg.r, 0.012, 8, 180);
  const p = new THREE.Group(), pg = new THREE.Group();
  p.rotation.set(...rg.rot); pg.rotation.set(...rg.rot);
  p.add(new THREE.Mesh(geo, ringLineMat));
  pg.add(new THREE.Mesh(geo, ringGhostMat));
  atomGroup.add(p); atomMirror.add(pg);
  ringPivots.push(p); ringPivotsG.push(pg);
});

// Electrones: uno por reflexión guardada
const elGeo = new THREE.SphereGeometry(EL_R, 32, 24);
const elHitGeo = new THREE.SphereGeometry(EL_R * 2.1, 8, 6);
const elHitMat = new THREE.MeshBasicMaterial({ visible: false });
const elGhostMat = new THREE.MeshStandardMaterial({ color: 0xcdf3e4, roughness: 0.12, transparent: true, opacity: 0.7 });
const electrons = new Map();       // id → { id, titulo, fecha, mesh, hit, ghost, ring, a, speed, hueOff, s, hov }
let hoveredAtom = null;            // 'nucleus' | electrón | null
let atomT = 0, atomRotY = 0, firstAtomPos = true;
const _atomRef = new THREE.Vector3(0, 2.3, 0), _ap = new THREE.Vector3();

const HUE_LEARN = 0.41, HUE_PEND = 0.085;           // aprendido: verde · pendiente: ámbar
function addElectron(rec) {
  const ringCounts = RINGS.map((_, i) => [...electrons.values()].filter((e) => e.ring === i).length);
  const ring = ringCounts.indexOf(Math.min(...ringCounts));      // la órbita menos poblada
  const mesh = new THREE.Mesh(elGeo, new THREE.MeshPhysicalMaterial(gelParams(0.5, 0.8)));
  mesh.material.emissiveIntensity = 0.45;
  const hit = new THREE.Mesh(elHitGeo, elHitMat);
  mesh.add(hit);
  const ghost = new THREE.Mesh(elGeo, elGhostMat);
  const e = {
    id: rec.id, titulo: rec.titulo, fecha: rec.fecha, mesh, hit, ghost, ring,
    base: rec.base || null,            // electrón del documento (aprendido / pendiente de una clase)
    a: Math.random() * TAU_N,
    speed: RINGS[ring].speed * (reducedMotion ? 0.3 : 1) * rnd0(0.85, 1.15) * (Math.random() > 0.2 ? 1 : -1),
    hueOff: rnd0(0, HUE_PERIOD),     // cada electrón va en un punto distinto del mismo degradado
    s: 0, hov: 0
  };
  hit.userData.electron = e;
  mesh.scale.setScalar(0.001);
  ringPivots[ring].add(mesh);
  ringPivotsG[ring].add(ghost);
  electrons.set(rec.id, e);
}
function removeElectron(id) {
  const e = electrons.get(id);
  if (!e) return;
  e.mesh.parent.remove(e.mesh); e.ghost.parent.remove(e.ghost);
  e.mesh.material.dispose();
  electrons.delete(id);
  if (hoveredAtom === e) hoveredAtom = null;
}
function clearElectrons() { for (const id of [...electrons.keys()]) removeElectron(id); }
function syncElectrons(list) {
  const ids = new Set(list.map((r) => r.id));
  for (const id of [...electrons.keys()]) if (!ids.has(id)) removeElectron(id);
  for (const rec of list) {
    const e = electrons.get(rec.id);
    if (e) { e.titulo = rec.titulo; e.fecha = rec.fecha; } else addElectron(rec);
  }
}
async function refreshReflexiones() {
  let mine = [];
  try {
    mine = (await getAllReflexiones()).filter((r) => (r.periodo ?? periodoDeFecha(r.fecha)) === periodo);
    mine.sort((a, b) => a.id - b.id);
  } catch (e) { console.warn('IndexedDB no disponible', e); }
  // Del documento: dos electrones por clase (lo aprendido y lo pendiente)
  const base = [];
  SESIONES.filter((x) => x.periodo === periodo).forEach((ses) => {
    base.push({ id: `b_${ses.n}_a`, titulo: `${ses.titulo} · Aprendido`, fecha: ses.fecha, base: { ses, key: 'aprendido' } });
    base.push({ id: `b_${ses.n}_p`, titulo: `${ses.titulo} · Pendiente`, fecha: ses.fecha, base: { ses, key: 'pendiente' } });
  });
  clearElectrons();
  syncElectrons([...base, ...mine]);
}

function pickAtom(ptr) {
  if (swapS() < 0.7) return;
  raycaster.setFromCamera(ptr, camera);
  atomGroup.updateMatrixWorld(true);
  const hit = raycaster.intersectObjects(atomTargets(), false)[0];
  if (!hit) return;
  controls.enabled = false;
  if (hit.object === nucleus) openReflexion(null, periodo);
  else {
    const e = hit.object.userData.electron;
    if (e.base) {
      const ses = e.base.ses;
      openInfo({
        badge: 'Reflexión', title: ses.titulo, meta: `Periodo: ${PERIODOS[periodo].label}`,
        blocks: [
          { label: 'Lo que se aprendió', text: ses.aprendido, tone: 'learn', hi: e.base.key === 'aprendido' },
          { label: 'Lo que quedó pendiente', text: ses.pendiente, tone: 'pend', hi: e.base.key === 'pendiente' }
        ]
      });
    } else openReflexion(e.id, periodo);
  }
}
const atomTargets = () => [nucleus, ...[...electrons.values()].map((e) => e.hit)];

const _hc = new THREE.Color();
function updateAtom(dt) {
  const want = contentActive && sectionName === 'compass';
  atomT += ((want ? 1 : 0) - atomT) * Math.min(1, dt * 5);
  if (!want && atomT < 0.01) {
    if (atomGroup.visible) { atomGroup.visible = atomMirror.visible = false; sec.tip.classList.remove('is-show'); }
    return;
  }
  if (!atomGroup.visible) { atomGroup.visible = atomMirror.visible = true; firstAtomPos = true; }

  // Posición: centro del espacio derecho
  const L = splitLayout();
  ndcPoint(_atomRef, L.cx, L.cy, _ap);
  _ap.x += slideX;
  if (firstAtomPos) { atomGroup.position.copy(_ap); firstAtomPos = false; }
  else atomGroup.position.lerp(_ap, 1 - Math.exp(-8 * dt));
  atomGroup.scale.setScalar(0.001 + smooth(Math.min(1, atomT)) * swapS() * L.k * 0.8);    // radio ≈ 1.85

  // Giro lento + inclinación sutil con el mouse
  atomRotY += dt * (reducedMotion ? 0.03 : 0.12);
  const k = Math.min(1, dt * 4);
  atomGroup.rotation.x += (0.2 + mouse.y * 0.18 - atomGroup.rotation.x) * k;
  atomGroup.rotation.y += (atomRotY + mouse.x * 0.3 - atomGroup.rotation.y) * k;
  atomGroup.updateMatrixWorld(true);

  // Hover (núcleo o electrón)
  hoveredAtom = null;
  if (stage === 'section' && pointerInside && swapS() > 0.7 && !isModalOpen() && !isRefModalOpen() && !isInfoOpen()) {
    raycaster.setFromCamera(hoverPtr, camera);
    const hit = raycaster.intersectObjects(atomTargets(), false)[0];
    if (hit) hoveredAtom = hit.object === nucleus ? 'nucleus' : hit.object.userData.electron;
  }
  canvas.style.cursor = hoveredAtom ? 'pointer' : '';

  const t = performance.now() * 0.001;
  const h0 = currentHue / 360;

  // Núcleo: mismo gel que la esfera de inicio, con el mismo ciclo de color
  const nh = hoveredAtom === 'nucleus' ? 1 : 0;
  nucleus.userData.hov = (nucleus.userData.hov || 0) + (nh - (nucleus.userData.hov || 0)) * Math.min(1, dt * 10);
  const nv = nucleus.userData.hov;
  nucleus.scale.setScalar(1 + 0.03 * Math.sin(t * 1.6) + 0.16 * nv);
  nucleusMat.attenuationColor.setHSL(h0, 0.68, 0.66, THREE.SRGBColorSpace);
  nucleusMat.color.setHSL(h0, 0.55, 0.93, THREE.SRGBColorSpace);
  nucleusMat.emissive.setHSL(h0, 0.7, 0.6, THREE.SRGBColorSpace);
  nucleusMat.emissiveIntensity = 0.12 + 0.5 * nv;
  nucGlow.material.opacity = 0.35 + 0.45 * nv;
  nucGlow.material.color.setHSL(h0, 0.8, 0.75, THREE.SRGBColorSpace);
  plusSprite.scale.setScalar(0.42 + 0.12 * nv);
  nucGhost.material.color.setHSL(h0, 0.5, 0.82, THREE.SRGBColorSpace);
  nucGhost.scale.copy(nucleus.scale);
  elGhostMat.color.setHSL(h0, 0.5, 0.82, THREE.SRGBColorSpace);

  // Electrones: órbita continua + degradado animado
  for (const e of electrons.values()) {
    e.a += dt * e.speed;
    const R = RINGS[e.ring].r;
    e.mesh.position.set(Math.cos(e.a) * R, Math.sin(e.a) * R, 0);
    e.ghost.position.copy(e.mesh.position);
    e.s += (1 - e.s) * Math.min(1, dt * 4);
    e.hov += ((hoveredAtom === e ? 1 : 0) - e.hov) * Math.min(1, dt * 10);
    const sc = Math.max(0.001, e.s * (1 + 0.55 * e.hov));
    e.mesh.scale.setScalar(sc); e.ghost.scale.setScalar(sc);
    const h = e.base ? (e.base.key === 'aprendido' ? HUE_LEARN : HUE_PEND) : ((((hueAt(hueT + e.hueOff)) % 360) + 360) % 360) / 360;
    const m = e.mesh.material;
    m.attenuationColor.setHSL(h, 0.7, 0.62, THREE.SRGBColorSpace);
    m.color.setHSL(h, 0.55, 0.9, THREE.SRGBColorSpace);
    m.emissive.setHSL(h, 0.85, 0.55, THREE.SRGBColorSpace);
    m.emissiveIntensity = 0.45 + 0.4 * e.hov;
  }

  atomMirror.position.copy(atomGroup.position);
  atomMirror.rotation.copy(atomGroup.rotation);
  atomMirror.scale.copy(atomGroup.scale);

  // Tooltip
  if (hoveredAtom) {
    sec.tip.textContent = hoveredAtom === 'nucleus'
      ? 'Agregar reflexión'
      : (hoveredAtom.base ? hoveredAtom.titulo : [hoveredAtom.titulo.length > 42 ? hoveredAtom.titulo.slice(0, 41) + '…' : hoveredAtom.titulo, hoveredAtom.fecha].filter(Boolean).join(' · '));
    sec.tip.style.transform = `translate(${tipX + 16}px, ${tipY + 16}px)`;
    sec.tip.classList.add('is-show');
  } else if (atomT > 0.5) sec.tip.classList.remove('is-show');
}

/* ---------- Árbol de decisiones: esfera raíz + ramas + un nodo por decisión ---------- */
const TREE_CAP = 63;                                   // 6 niveles de ramas
const TREE_LEN = [1.5, 1.2, 0.98, 0.8, 0.66, 0.55];
const TREE_SPREAD = [0, 0.5, 0.38, 0.3, 0.24, 0.2];
const TREE_H = [2.2, 3.4, 4.4, 5.2, 5.9, 6.5];          // alto aproximado del árbol según su nivel más profundo
const ROOT_R = 0.5, TUBE_SEG = 44, TUBE_RAD = 8;

const treeGroup = new THREE.Group();
treeGroup.visible = false;
scene.add(treeGroup);
const treeMirror = new THREE.Group();                 // reflejo en el agua
treeMirror.visible = false;
mirrorRoot.add(treeMirror);

// Esfera raíz (botón "agregar decisión")
const rootMat = new THREE.MeshPhysicalMaterial(gelParams(1.4, 1.6));
const rootSphere = new THREE.Mesh(new THREE.SphereGeometry(ROOT_R, 64, 48), rootMat);
const rootGlow = new THREE.Mesh(
  new THREE.SphereGeometry(ROOT_R * 0.5, 32, 24),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false })
);
const rootPlus = (() => {
  const c = makeCanvas(128, 128), g = c.getContext('2d');
  g.shadowColor = 'rgba(20,60,120,0.55)'; g.shadowBlur = 10; g.fillStyle = '#ffffff';
  const bar = (x, y, w, h) => { if (g.roundRect) { g.beginPath(); g.roundRect(x, y, w, h, 5.5); g.fill(); } else g.fillRect(x, y, w, h); };
  bar(37, 58.5, 54, 11); bar(58.5, 37, 11, 54);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  sp.renderOrder = 20;
  return sp;
})();
// Pulso suave que invita a interactuar
const pulse = (() => {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 84, 128, 128, 126);
  grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(0.55, 'rgba(255,255,255,0.9)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false, opacity: 0 }));
  sp.renderOrder = 19;
  return sp;
})();
rootSphere.add(rootGlow, rootPlus);
treeGroup.add(rootSphere, pulse);
const rootGhost = new THREE.Mesh(new THREE.SphereGeometry(ROOT_R, 32, 24),
  new THREE.MeshStandardMaterial({ color: 0xcdf3e4, roughness: 0.12, transparent: true, opacity: 0.8 }));
treeMirror.add(rootGhost);

/* Estructura: árbol binario por niveles. Las decisiones ocupan las ramas en orden de "bit-reverso",
   así el árbol se llena alternando izquierda/derecha y abriéndose parejo. */
const seedRand = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const bitrev = (j, bits) => { let r = 0; for (let i = 0; i < bits; i++) r = (r << 1) | ((j >> i) & 1); return r; };
function slotToHeap(i) {
  const k = Math.floor(Math.log2(i + 1));
  return 2 ** k + bitrev(i - (2 ** k - 1), k);
}
const nodeCache = new Map();
function treeNode(h) {
  if (nodeCache.has(h)) return nodeCache.get(h);
  const k = Math.floor(Math.log2(h));
  const r1 = seedRand(h), r2 = seedRand(h + 777), r3 = seedRand(h + 1555);
  let n;
  if (h === 1) {
    n = { h, level: 0, theta: 0, pos: new THREE.Vector3((r1 - 0.5) * 0.12, 0.45 + TREE_LEN[0], 0),
          start: new THREE.Vector3(0, ROOT_R * 0.8, 0), tan: new THREE.Vector3(0, 1, 0) };
  } else {
    const p = treeNode(h >> 1);
    const side = (h & 1) ? 1 : -1;
    const theta = (p.theta + side * (TREE_SPREAD[k] + (r1 - 0.5) * 0.1)) * 0.82;   // tiende a crecer hacia arriba
    const len = TREE_LEN[k] * (0.9 + 0.2 * r2);
    const pos = p.pos.clone().add(new THREE.Vector3(Math.sin(theta) * len, Math.cos(theta) * len, 0));
    pos.z = p.pos.z * 0.6 + (r3 - 0.5) * 0.8;                                         // algo de profundidad
    n = { h, level: k, theta, pos, start: p.pos.clone(), tan: new THREE.Vector3(Math.sin(p.theta), Math.cos(p.theta), 0) };
  }
  nodeCache.set(h, n);
  return n;
}
function branchCurve(n) {
  const a = n.start, b = n.pos, len = a.distanceTo(b);
  const c1 = a.clone().addScaledVector(n.tan, len * 0.4);                              // sale tangente a la rama madre
  const mid = a.clone().lerp(b, 0.62);
  mid.add(new THREE.Vector3(-(b.y - a.y), b.x - a.x, 0).normalize().multiplyScalar((seedRand(n.h + 99) - 0.5) * len * 0.35));
  return new THREE.CatmullRomCurve3([a, c1, mid, b], false, 'catmullrom', 0.5);
}

const branchMat = new THREE.MeshPhysicalMaterial({
  color: 0xdff4ff, transparent: true, opacity: 0.62, roughness: 0.08, metalness: 0,
  clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.9, iridescenceIOR: 1.3,
  envMapIntensity: 1.5, emissive: new THREE.Color('#9fe8ff'), emissiveIntensity: 0.55, depthWrite: false
});
const branchGhostMat = new THREE.MeshStandardMaterial({ color: 0xcdf3e4, roughness: 0.15, transparent: true, opacity: 0.2, depthWrite: false });
const nodeGeos = [];
const nodeGeo = (level) => nodeGeos[level] || (nodeGeos[level] = new THREE.SphereGeometry(0.19 - level * 0.012, 32, 24));
const coreGeo = new THREE.SphereGeometry(1, 16, 12);
const nodeHitGeo = new THREE.SphereGeometry(0.3, 8, 6);
const nodeHitMat = new THREE.MeshBasicMaterial({ visible: false });
const nodeGhostMat = new THREE.MeshStandardMaterial({ color: 0xcdf3e4, roughness: 0.12, transparent: true, opacity: 0.6 });

let treeClock = 0;
const branches = new Map();      // heap → rama (se conserva aunque se borre su decisión)
const decisions = new Map();     // id → decisión con su nodo
let pinnedDec = null, hoveredTree = null;

function ensureBranch(h, delay) {
  if (branches.has(h)) return branches.get(h);
  let startAt = treeClock + delay;
  if (h > 1) startAt = Math.max(startAt, ensureBranch(h >> 1, delay).startAt + 0.7);   // espera a que crezca la rama madre
  const n = treeNode(h);
  const geo = new THREE.TubeGeometry(branchCurve(n), TUBE_SEG, Math.max(0.012, 0.055 * Math.pow(0.7, n.level)), TUBE_RAD, false);
  geo.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geo, branchMat);
  const ghost = new THREE.Mesh(geo, branchGhostMat);
  mesh.renderOrder = 1;
  treeGroup.add(mesh); treeMirror.add(ghost);
  const b = { h, geo, mesh, ghost, grow: 0, startAt, seg: -1 };
  branches.set(h, b);
  return b;
}
function addDecision(rec, delay = 0) {
  const h = slotToHeap(rec.slot), n = treeNode(h), br = ensureBranch(h, delay);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xe6fbf3, transparent: true, opacity: 0.62, roughness: 0.05, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.8, iridescenceIOR: 1.3,
    envMapIntensity: 1.6, emissive: new THREE.Color(), emissiveIntensity: 0.35
  });
  const mesh = new THREE.Mesh(nodeGeo(n.level), mat);
  const core = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
  core.scale.setScalar(0.07);
  const hit = new THREE.Mesh(nodeHitGeo, nodeHitMat);
  mesh.add(core, hit);
  const ghost = new THREE.Mesh(nodeGeo(n.level), nodeGhostMat);
  mesh.scale.setScalar(0.001);
  treeGroup.add(mesh); treeMirror.add(ghost);
  const d = {
    id: rec.id, texto: rec.texto, fecha: rec.fecha, slot: rec.slot, h, level: n.level, base: n.pos, doc: !!rec.doc,
    mesh, core, hit, ghost, branch: br, phase: Math.random() * TAU_N, hueOff: rnd0(0, HUE_PERIOD), s: 0, hov: 0
  };
  hit.userData.dec = d;
  mesh.position.copy(n.pos);
  decisions.set(rec.id, d);
}
function removeDecision(id) {
  const d = decisions.get(id);
  if (!d) return;
  d.mesh.parent.remove(d.mesh); d.ghost.parent.remove(d.ghost);
  d.mesh.material.dispose(); d.core.material.dispose();
  decisions.delete(id);
  if (pinnedDec === d) pinnedDec = null;
  if (hoveredTree === d) hoveredTree = null;
}
function clearTree() {
  for (const id of [...decisions.keys()]) removeDecision(id);
  for (const b of branches.values()) {
    b.mesh.parent && b.mesh.parent.remove(b.mesh); b.ghost.parent && b.ghost.parent.remove(b.ghost);
    b.geo.dispose();
  }
  branches.clear();
  pinnedDec = null; hoveredTree = null;
}
function syncTree(list) {
  const ids = new Set(list.map((r) => r.id));
  for (const id of [...decisions.keys()]) if (!ids.has(id)) removeDecision(id);
  let k = 0;
  for (const rec of list) {
    const d = decisions.get(rec.id);
    if (d) { d.texto = rec.texto; d.fecha = rec.fecha; } else addDecision(rec, k++ * 0.18);   // al cargar, crecen en secuencia
  }
}
async function refreshDecisiones() {
  // Del documento: una decisión personal por clase del periodo (ocupan las primeras ramas)
  const docs = SESIONES.filter((x) => x.periodo === periodo && x.decision)
    .map((ses, i) => ({ id: `b_${ses.n}`, texto: `${ses.titulo}\n${ses.decision}`, fecha: ses.fecha, slot: i, doc: true }));
  let mine = [];
  try {
    mine = (await getAllDecisiones()).filter((r) => (r.periodo ?? periodoDeFecha(r.fecha)) === periodo);
    mine.sort((a, b) => a.slot - b.slot);
  } catch (e) { console.warn('IndexedDB no disponible', e); }
  // Si una decisión propia (guardada antes de existir los periodos) choca con una rama del documento, se reubica en una rama libre
  const used = new Set(docs.map((d) => d.slot));
  const own = mine.map((r) => {
    let slot = r.slot;
    if (used.has(slot)) { slot = 0; while (used.has(slot)) slot++; }
    used.add(slot);
    return slot === r.slot ? r : { ...r, slot };
  });
  clearTree();
  syncTree([...docs, ...own]);
}
function allocSlot() {
  const used = new Set([...decisions.values()].map((d) => d.slot));
  for (let i = 0; i < TREE_CAP; i++) if (!used.has(i)) return i;
  return -1;
}
function hideTree() {
  treeT = 0; hoveredTree = null; pinnedDec = null;
  treeGroup.visible = treeMirror.visible = false;
  decCard.classList.remove('is-show', 'is-pinned');
}

const treeTargets = () => [rootSphere, ...[...decisions.values()].map((d) => d.hit)];
function pickTree(ptr) {
  if (swapS() < 0.7) return;
  raycaster.setFromCamera(ptr, camera);
  treeGroup.updateMatrixWorld(true);
  const hit = raycaster.intersectObjects(treeTargets(), false)[0];
  if (!hit) { pinnedDec = null; return; }
  if (hit.object === rootSphere) { pinnedDec = null; controls.enabled = false; openDecision(null, periodo); return; }
  const d = hit.object.userData.dec;
  pinnedDec = pinnedDec === d ? null : d;                      // clic: fija / suelta la tarjeta
}

// Tarjeta flotante Liquid Glass con el texto de la decisión
const decCard = $id('dec-card');
const decText = $id('dec-text'), decDate = $id('dec-date');
$id('dec-edit').addEventListener('click', () => {
  if (!pinnedDec || pinnedDec.doc) return;
  controls.enabled = false;
  openDecision(pinnedDec.id, periodo);
});
function fmtFecha(f) {
  if (!f) return '';
  const [y, m, d] = f.split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }) : f;
}
const _wp = new THREE.Vector3();
function updateDecCard(d) {
  if (!d) { decCard.classList.remove('is-show', 'is-pinned'); return; }
  if (decText.textContent !== d.texto) decText.textContent = d.texto;
  decDate.textContent = fmtFecha(d.fecha);
  d.mesh.getWorldPosition(_wp).project(camera);
  const r = canvas.getBoundingClientRect();
  const x = r.left + (_wp.x * 0.5 + 0.5) * r.width, y = r.top + (-_wp.y * 0.5 + 0.5) * r.height;
  const w = decCard.offsetWidth || 250, h = decCard.offsetHeight || 100;
  treeGroup.getWorldPosition(_wp).project(camera);
  const rootX = r.left + (_wp.x * 0.5 + 0.5) * r.width;
  let left = x >= rootX ? x + 22 : x - 22 - w;                 // hacia afuera del árbol
  if (left < 12) left = x + 22;
  if (left + w > window.innerWidth - 12) left = x - 22 - w;
  const top = Math.max(12, Math.min(y - 22, window.innerHeight - h - 12));
  decCard.style.transform = `translate(${Math.max(12, left)}px, ${top}px)`;
  decCard.classList.add('is-show');
  decCard.classList.toggle('is-pinned', d === pinnedDec);
  decCard.classList.toggle('is-base', !!d.doc);
}

let treeT = 0, treeScaleNow = 0.8, firstTreePos = true;
const _treeRef = new THREE.Vector3(0, 0.55, 0), _trp = new THREE.Vector3();
const easeBranch = (u) => 1 - Math.pow(1 - u, 2.4);
function updateTree(dt) {
  const want = contentActive && sectionName === 'gear';
  treeT += ((want ? 1 : 0) - treeT) * Math.min(1, dt * 5);
  if (!want && treeT < 0.01) {
    if (treeGroup.visible) { treeGroup.visible = treeMirror.visible = false; sec.tip.classList.remove('is-show'); decCard.classList.remove('is-show', 'is-pinned'); }
    return;
  }
  if (!treeGroup.visible) { treeGroup.visible = treeMirror.visible = true; firstTreePos = true; }
  if (!want) pinnedDec = null;
  treeClock += dt;

  // Posición: raíz abajo y al centro del espacio derecho; el árbol se reduce al crecer
  const L = splitLayout();
  ndcPoint(_treeRef, L.cx, L.ty, _trp);
  _trp.x += slideX;
  _trp.y = Math.max(_trp.y, 0) + ROOT_R * treeScaleNow + 0.32;    // la esfera real flota sobre el agua; el reflejo queda debajo
  if (firstTreePos) { treeGroup.position.copy(_trp); firstTreePos = false; }
  else treeGroup.position.lerp(_trp, 1 - Math.exp(-8 * dt));
  let maxLevel = 0;
  for (const d of decisions.values()) maxLevel = Math.max(maxLevel, d.level);
  const target = L.k * Math.min(0.85, 2.75 / TREE_H[Math.min(maxLevel, 5)]);   // alto del árbol ≤ zona segura
  treeScaleNow += (target - treeScaleNow) * Math.min(1, dt * 3);
  treeGroup.scale.setScalar(0.001 + smooth(Math.min(1, treeT)) * swapS() * treeScaleNow);

  const k = Math.min(1, dt * 4), t = performance.now() * 0.001;
  treeGroup.rotation.x += (0.04 + mouse.y * 0.06 - treeGroup.rotation.x) * k;
  treeGroup.rotation.y += (Math.sin(t * 0.25) * 0.06 + mouse.x * 0.28 - treeGroup.rotation.y) * k;
  treeGroup.updateMatrixWorld(true);

  // Hover (raíz o nodo)
  hoveredTree = null;
  if (stage === 'section' && pointerInside && swapS() > 0.7 && !isModalOpen() && !isRefModalOpen() && !isDecModalOpen() && !isInfoOpen()) {
    raycaster.setFromCamera(hoverPtr, camera);
    const hit = raycaster.intersectObjects(treeTargets(), false)[0];
    if (hit) hoveredTree = hit.object === rootSphere ? 'root' : hit.object.userData.dec;
  }
  canvas.style.cursor = hoveredTree ? 'pointer' : '';

  const h0 = currentHue / 360;

  // Esfera raíz: mismo gel y ciclo de color de la esfera de inicio
  const rv = (rootSphere.userData.hov = (rootSphere.userData.hov || 0) + ((hoveredTree === 'root' ? 1 : 0) - (rootSphere.userData.hov || 0)) * Math.min(1, dt * 10));
  rootSphere.scale.setScalar(1 + 0.03 * Math.sin(t * 1.6) + 0.14 * rv);
  rootMat.attenuationColor.setHSL(h0, 0.68, 0.66, THREE.SRGBColorSpace);
  rootMat.color.setHSL(h0, 0.55, 0.93, THREE.SRGBColorSpace);
  rootMat.emissive.setHSL(h0, 0.7, 0.6, THREE.SRGBColorSpace);
  rootMat.emissiveIntensity = 0.12 + 0.5 * rv;
  rootGlow.material.opacity = 0.35 + 0.45 * rv;
  rootGlow.material.color.setHSL(h0, 0.8, 0.75, THREE.SRGBColorSpace);
  rootPlus.scale.setScalar(0.42 + 0.12 * rv);
  rootGhost.material.color.setHSL(h0, 0.5, 0.82, THREE.SRGBColorSpace);
  rootGhost.scale.copy(rootSphere.scale);
  const pp = (t % 2.8) / 2.8;                                    // pulso: anillo que se expande y se desvanece
  pulse.scale.setScalar(1.3 + pp * 1.5);
  pulse.material.opacity = 0.42 * (1 - pp) * (1 - 0.7 * rv);
  pulse.material.color.setHSL(h0, 0.7, 0.85, THREE.SRGBColorSpace);

  // Ramas luminosas (se trazan poco a poco)
  branchMat.emissive.setHSL(h0, 0.8, 0.62, THREE.SRGBColorSpace);
  branchMat.color.setHSL(h0, 0.5, 0.92, THREE.SRGBColorSpace);
  branchGhostMat.color.setHSL(h0, 0.5, 0.82, THREE.SRGBColorSpace);
  for (const b of branches.values()) {
    if (treeClock >= b.startAt && b.grow < 1) b.grow = Math.min(1, b.grow + dt / 0.95);
    const seg = Math.floor(easeBranch(b.grow) * TUBE_SEG);
    if (seg !== b.seg) { b.seg = seg; b.geo.setDrawRange(0, seg * TUBE_RAD * 6); }
  }

  // Nodos: aparecen al terminar su rama, flotan suavemente, degradado animado
  for (const d of decisions.values()) {
    const grown = d.branch.grow >= 0.82;
    d.s += ((grown ? 1 : 0) - d.s) * Math.min(1, dt * 5);
    d.hov += ((hoveredTree === d || pinnedDec === d ? 1 : 0) - d.hov) * Math.min(1, dt * 10);
    const sc = Math.max(0.001, d.s * (1 + 0.38 * d.hov));
    d.mesh.scale.setScalar(sc); d.ghost.scale.setScalar(sc);
    const fa = reducedMotion ? 0.3 : 1;
    d.mesh.position.set(
      d.base.x + Math.sin(t * 0.8 + d.phase) * 0.03 * fa,
      d.base.y + Math.sin(t * 1.1 + d.phase * 1.7) * 0.05 * fa,
      d.base.z + Math.cos(t * 0.7 + d.phase) * 0.03 * fa);
    d.ghost.position.copy(d.mesh.position);
    const h = ((((hueAt(hueT + d.hueOff)) % 360) + 360) % 360) / 360;
    const m = d.mesh.material;
    m.color.setHSL(h, 0.55, 0.9, THREE.SRGBColorSpace);
    m.emissive.setHSL(h, 0.85, 0.55, THREE.SRGBColorSpace);
    m.emissiveIntensity = 0.4 + 0.45 * d.hov;
    d.core.material.color.setHSL(h, 0.9, 0.7, THREE.SRGBColorSpace);
    d.core.scale.setScalar(0.07 + 0.012 * Math.sin(t * 2 + d.phase));
  }

  treeMirror.position.copy(treeGroup.position);
  treeMirror.rotation.copy(treeGroup.rotation);
  treeMirror.scale.copy(treeGroup.scale);

  // Tarjeta y etiqueta
  const showCard = pinnedDec || (hoveredTree && hoveredTree !== 'root' ? hoveredTree : null);
  updateDecCard(want ? showCard : null);
  if (hoveredTree === 'root') {
    sec.tip.textContent = 'Agregar decisión';
    sec.tip.style.transform = `translate(${tipX + 16}px, ${tipY + 16}px)`;
    sec.tip.classList.add('is-show');
  } else if (treeT > 0.5) sec.tip.classList.remove('is-show');
}

/* ---------- Modal y copia de seguridad ---------- */
initDecModal({
  allocSlot,
  onSaved: (rec) => {
    if ((rec.periodo ?? periodoDeFecha(rec.fecha)) !== periodo) return;
    const d = decisions.get(rec.id);
    if (d) { d.texto = rec.texto; d.fecha = rec.fecha; } else addDecision(rec, 0.15);
  },
  onDeleted: (id) => removeDecision(id),
  onClose: () => { controls.enabled = true; }
});
initRefModal({
  onSaved: (rec) => {
    if ((rec.periodo ?? periodoDeFecha(rec.fecha)) !== periodo) return;
    const e = electrons.get(rec.id);
    if (e) { e.titulo = rec.titulo; e.fecha = rec.fecha; } else addElectron(rec);
  },
  onDeleted: (id) => removeElectron(id),
  onClose: () => { controls.enabled = true; }
});
initModal({
  onSaved: (id) => { savedKeys.add(id); const c = cubes.find((m) => m.userData.id === id); if (c) c.userData.saved = true; },
  onClose: () => { controls.enabled = true; }
});
initInfo({ onClose: () => { controls.enabled = true; } });
sec.sintesis.addEventListener('click', () => {
  controls.enabled = false;
  openInfo({
    badge: 'Decisiones', title: 'Síntesis del semestre', meta: SINTESIS.intro,
    blocks: SINTESIS.ejes.map((e, i) => ({ label: `${i + 1}. ${e.titulo}`, text: e.puntos }))
  });
});
$id('btn-export').addEventListener('click', async () => {
  try { showToast(`Copia exportada (${await exportBackup()} sesiones)`); }
  catch (e) { showToast('No se pudo exportar la copia'); }
});
$id('btn-import').addEventListener('click', () => $id('import-file').click());
$id('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!window.confirm('Importar reemplazará las sesiones que tengan el mismo ID. ¿Continuar?')) return;
  try {
    const n = await importBackup(file);
    await refreshSaved();
    await refreshReflexiones();
    await refreshDecisiones();
    showToast(`Copia importada (${n} sesiones)`);
  } catch (err) { showToast('El archivo no es una copia válida'); }
});

/* ---------- Modo nocturno (cielo estrellado) ---------- */
const NIGHT = {
  zenith: new THREE.Color('#050b21'), horizon: new THREE.Color('#1b2c5e'),
  ambient: new THREE.Color(0x7f95d8), hemiSky: new THREE.Color(0x8aa0e6), hemiGround: new THREE.Color(0x1a2a5a),
  sun: new THREE.Color(0xaec4ff), floor: new THREE.Color(0x8da1cc),
  ambientI: 0.5, hemiI: 0.55, sunI: 0.9, floorEnv: 0.8
};
const DAYV = {
  zenith: sky.material.uniforms.uZenith.value.clone(), horizon: sky.material.uniforms.uHorizon.value.clone(),
  ambient: ambient.color.clone(), hemiSky: hemi.color.clone(), hemiGround: hemi.groundColor.clone(),
  sun: sun.color.clone(), floor: floor.material.color.clone(),
  ambientI: ambient.intensity, hemiI: hemi.intensity, sunI: sun.intensity, floorEnv: floor.material.envMapIntensity
};

// Estrellas: puntos en el domo (y su reflejo en la mitad inferior)
const STAR_N = 700;
const starPos = new Float32Array(STAR_N * 2 * 3), starSize = new Float32Array(STAR_N * 2);
const starPhase = new Float32Array(STAR_N * 2), starBase = new Float32Array(STAR_N * 2);
for (let i = 0; i < STAR_N; i++) {
  let x, y, z, l;
  do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; l = Math.hypot(x, y, z); } while (l > 1 || l < 0.2 || y / l < 0.03);
  x = (x / l) * 92; y = (y / l) * 92; z = (z / l) * 92;
  const size = 1 + Math.pow(Math.random(), 3.2) * 2.6, base = 0.3 + Math.random() * 0.7, ph = Math.random();
  for (let m = 0; m < 2; m++) {
    const j = i * 2 + m;
    starPos.set([x, m ? -y : y, z], j * 3);
    starSize[j] = size; starBase[j] = base; starPhase[j] = ph;
  }
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
starGeo.setAttribute('aBase', new THREE.BufferAttribute(starBase, 1));
const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
  uniforms: { uNight: { value: 0 }, uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
  vertexShader: `
    attribute float aSize; attribute float aPhase; attribute float aBase;
    uniform float uNight; uniform float uTime; uniform float uPR;
    varying float vA;
    void main() {
      float tw = 0.62 + 0.38 * sin(uTime * (0.5 + aPhase * 1.1) + aPhase * 40.0);
      vA = aBase * tw * uNight;
      gl_PointSize = aSize * uPR;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      float a = smoothstep(1.0, 0.0, d);
      gl_FragColor = vec4(vec3(0.86, 0.92, 1.0), a * a * vA);
    }`,
  transparent: true, depthWrite: false, toneMapped: false
}));
stars.frustumCulled = false;
stars.renderOrder = -999;
scene.add(stars);

let nightT = document.documentElement.dataset.theme === 'night' ? 1 : 0;
let nightApplied = -1, nightEnvIsNight = false;
const _nc = new THREE.Color();
function updateNight(dt) {
  const target = document.documentElement.dataset.theme === 'night' ? 1 : 0;
  nightT += (target - nightT) * (1 - Math.exp(-dt * 2.6));
  if (Math.abs(target - nightT) < 0.002) nightT = target;
  stars.material.uniforms.uTime.value += dt;
  if (nightT === nightApplied) return;
  nightApplied = nightT;
  const n = nightT, lerpC = (a, b) => _nc.copy(a).lerp(b, n);
  const su = sky.material.uniforms;
  su.uZenith.value.copy(lerpC(DAYV.zenith, NIGHT.zenith));
  su.uHorizon.value.copy(lerpC(DAYV.horizon, NIGHT.horizon));
  su.uNight.value = n;
  stars.material.uniforms.uNight.value = n;
  ambient.color.copy(lerpC(DAYV.ambient, NIGHT.ambient)); ambient.intensity = DAYV.ambientI + (NIGHT.ambientI - DAYV.ambientI) * n;
  hemi.color.copy(lerpC(DAYV.hemiSky, NIGHT.hemiSky)); hemi.groundColor.copy(lerpC(DAYV.hemiGround, NIGHT.hemiGround));
  hemi.intensity = DAYV.hemiI + (NIGHT.hemiI - DAYV.hemiI) * n;
  sun.color.copy(lerpC(DAYV.sun, NIGHT.sun)); sun.intensity = DAYV.sunI + (NIGHT.sunI - DAYV.sunI) * n;   // luz de luna
  floor.material.color.copy(lerpC(DAYV.floor, NIGHT.floor));
  floor.material.envMapIntensity = DAYV.floorEnv + (NIGHT.floorEnv - DAYV.floorEnv) * n;
  const nightEnv = n > 0.5;
  if (nightEnv !== nightEnvIsNight) { nightEnvIsNight = nightEnv; scene.environment = nightEnv ? envNight : envDay; }
}
updateNight(0);

// Interruptor y estrellas de la página (sección inferior)
const themeBtn = $id('theme-toggle');
function setTheme(isNight) {
  document.documentElement.dataset.theme = isNight ? 'night' : 'day';
  themeBtn.setAttribute('aria-pressed', String(isNight));
  themeBtn.setAttribute('aria-label', isNight ? 'Activar modo diurno' : 'Activar modo nocturno');
  try { localStorage.setItem('bitacora-theme', isNight ? 'night' : 'day'); } catch (e) { /* sin almacenamiento */ }
}
themeBtn.setAttribute('aria-pressed', String(nightT === 1));
themeBtn.setAttribute('aria-label', nightT === 1 ? 'Activar modo diurno' : 'Activar modo nocturno');
themeBtn.addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'night'));
{
  const box = $id('night-stars');
  if (box) {
    for (let i = 0; i < 130; i++) {
      const s = document.createElement('i');
      const size = 1 + Math.pow(Math.random(), 3) * 2.2;
      s.style.cssText = `left:${(Math.random() * 100).toFixed(2)}%;top:${(Math.random() * 100).toFixed(2)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;` +
        `--o:${(0.35 + Math.random() * 0.6).toFixed(2)};--d:${(2.6 + Math.random() * 4).toFixed(1)}s;--dl:-${(Math.random() * 6).toFixed(1)}s`;
      box.appendChild(s);
    }
  }
}

/* =========================================================
   Resize + loop
   ========================================================= */
function resize() {
  const w = hero.clientWidth, h = hero.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 0.8 ? 50 : 35;
  camera.updateProjectionMatrix();
  layoutTitle();
}
window.addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();

function tick() {
  const dt = Math.min(clock.getDelta(), 0.033);

  if (mode === 'ball') {
    updateBall(dt);
  } else {
    updateBricks(dt);
    updateSparks(dt);
  }
  // Temblor breve al explotar
  shake *= Math.exp(-6 * dt);
  if (shake < 0.01) shake = 0;
  scene.position.set((Math.random() - 0.5) * 0.12 * shake, (Math.random() - 0.5) * 0.12 * shake, 0);

  // La luz sigue suavemente al mouse
  lightTarget.set(3.5 + mouse.x * 5, 8 - mouse.y * 1.5, 4 + mouse.y * 3.5);
  sun.position.lerp(lightTarget, 1 - Math.pow(0.001, dt));

  updateWater(dt);
  updateGelColor(dt);
  updateTitle(dt);
  updatePeriod(dt);
  updateCubes(dt);
  updateAtom(dt);
  updateTree(dt);
  updateNight(dt);
  sky.material.uniforms.uTime.value += dt;
  waterNormal.offset.x += dt * 0.006;
  waterNormal.offset.y += dt * 0.004;
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();
