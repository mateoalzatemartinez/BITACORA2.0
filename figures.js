/* Figuras armadas con fichas de 0.8 (largo, eje x) × 0.4 (alto) × 0.4 (fondo).
   Cada ficha: { p: [x, y, z], r: [rx, ry, rz] } en coordenadas locales de la figura. */

const H = 0.4;                       // alto de una ficha
const layerY = (l) => H / 2 + l * H; // centro de la capa l

function house() {
  const t = [];
  const add = (x, l, z, ry = 0) => t.push({ p: [x, layerY(l), z], r: [0, ry, 0] });

  // Paredes (3 capas) con puerta al frente
  for (let l = 0; l < 3; l++) {
    for (const x of [-1.2, -0.4, 0.4, 1.2]) {
      const isDoor = x === 0.4 && l < 2;
      if (!isDoor) add(x, l, 0.6);       // frente
      add(x, l, -0.6);                    // fondo
    }
    add(-1.4, l, 0, Math.PI / 2);         // lateral izquierdo
    add(1.4, l, 0, Math.PI / 2);          // lateral derecho
  }
  // Techo escalonado
  for (const z of [-0.6, -0.2, 0.2, 0.6]) for (const x of [-1.2, -0.4, 0.4, 1.2]) add(x, 3, z);
  for (const z of [-0.2, 0.2]) for (const x of [-1.2, -0.4, 0.4, 1.2]) add(x, 4, z);
  for (const x of [-1.2, -0.4, 0.4, 1.2]) add(x, 5, 0);
  // Chimenea
  add(1.2, 4, 0.6);
  add(1.2, 5, 0.6);

  return { targets: t, position: [0, 0, 0], scale: 1.1, center: [0, 1.25, 0] };
}

function compass() {
  const t = [];
  for (const z of [-0.2, 0.2]) {
    // Mástil (fichas giradas 90° en Z)
    for (const x of [-0.2, 0.2]) for (const y of [-1.2, -0.4, 0.4]) {
      t.push({ p: [x, y, z], r: [0, 0, Math.PI / 2] });
    }
    // Punta de flecha escalonada
    for (const x of [-0.8, 0, 0.8]) t.push({ p: [x, 1.0, z], r: [0, 0, 0] });
    t.push({ p: [0, 1.4, z], r: [0, 0, 0] });
  }
  return { targets: t, position: [0, 2.1, 0], scale: 1, center: [0, 0, 0] };
}

function gear() {
  const t = [];
  const n = 10;
  for (const z of [-0.2, 0.2]) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      // Aro (fichas tangentes)
      t.push({ p: [Math.cos(a) * 1.25, Math.sin(a) * 1.25, z], r: [0, 0, a + Math.PI / 2] });
      // Dientes (fichas radiales)
      t.push({ p: [Math.cos(a) * 1.85, Math.sin(a) * 1.85, z], r: [0, 0, a] });
    }
    // Cruz del centro
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      t.push({ p: [Math.cos(a) * 0.5, Math.sin(a) * 0.5, z], r: [0, 0, a] });
    }
  }
  return { targets: t, position: [0, 2.15, 0], scale: 0.8, center: [0, 0, 0] };
}

export const FIGURES = { house: house(), compass: compass(), gear: gear() };
export const MAX_BRICKS = Math.max(...Object.values(FIGURES).map((f) => f.targets.length)) + 14;
