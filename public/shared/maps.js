// Pistas de "Gomi Rush". Módulo COMPARTIDO: lo usa el servidor (física) y el navegador (dibujo),
// así los obstáculos están siempre en el mismo sitio en los dos lados.
//
// Coordenadas: z = avance por la pista (0 = salida) · x = lateral (0 = centro) · y = altura (0 = suelo).
// Todos los obstáculos son funciones del tiempo de carrera t (segundos): deterministas, sin estado.

export const BEAN_R = 0.55;   // radio de un frijolito
export const GRAVITY = 25;

// Tramos de suelo: [z0, z1, ancho, barandillas]. Lo que no está cubierto es vacío (o plataformas móviles).
// Obstáculos:
//   hammer:  martillo-tambor que oscila de lado a lado        { z, amp, period, phase }
//   sweeper: barra giratoria a ras de suelo (hay que saltarla)  { z, x, len, speed, phase }
//   bumper:  seta gigante que rebota                           { x, z, r }
//   rollers: bolas gigantes que bajan rodando                  { z0, z1, every, speed, r, phase }
//   gap:     hueco con plataformas que se deslizan             { z0, z1, count, w, gapW, amp, period }
export const MAPS = [
  {
    id: 'jelly',
    name: 'Colinas de Gelatina',
    theme: { sky: '#ffd6e8', fog: '#ffc4dc', sea: '#ff9ec7', tileA: '#fff2d6', tileB: '#d8ccff', rail: '#9fe3d0', accent: '#ff7aa8', island: '#a8e6a1' },
    length: 132,
    checkpoints: [0, 54, 74, 108],
    floor: [[-12, 24, 16, true], [24, 52, 13, true], [52, 60, 12, true], [70, 106, 14, true], [106, 145, 10, false]],
    obstacles: [
      { type: 'hammer', z: 31, amp: 4.4, period: 2.6, phase: 0 },
      { type: 'hammer', z: 39, amp: 4.4, period: 3.1, phase: 1.7 },
      { type: 'hammer', z: 47, amp: 4.4, period: 2.3, phase: 3.1 },
      { type: 'gap', z0: 60, z1: 70, count: 3, w: 2.8, gapW: 1.6, amp: 1.6, period: 3.2 },
      { type: 'rollers', z0: 72, z1: 104, every: 1.5, speed: 8, r: 1.4, width: 14, phase: 0.3 },
      { type: 'sweeper', z: 116, x: 0, len: 5, speed: 1.7, phase: 0 },
      { type: 'bumper', x: -2.6, z: 124, r: 1.1 },
      { type: 'bumper', x: 2.6, z: 124, r: 1.1 },
    ],
  },
  {
    id: 'marsh',
    name: 'Pista Malvavisco',
    theme: { sky: '#e4dcff', fog: '#d6cbff', sea: '#b9a6ff', tileA: '#fff7fb', tileB: '#ffd3e6', rail: '#ffcf7a', accent: '#9a7dff', island: '#ffd1a8' },
    length: 126,
    checkpoints: [0, 50, 80, 92],
    floor: [[-12, 20, 16, true], [20, 50, 14, true], [50, 80, 14, false], [80, 90, 4.5, false], [90, 140, 12, true]],
    obstacles: [
      { type: 'sweeper', z: 28, x: 0, len: 6.5, speed: 1.3, phase: 0 },
      { type: 'sweeper', z: 42, x: 0, len: 6.5, speed: -1.6, phase: 1 },
      { type: 'bumper', x: -4, z: 57, r: 1.3 }, { type: 'bumper', x: 1, z: 59, r: 1.3 }, { type: 'bumper', x: 4.5, z: 63, r: 1.3 },
      { type: 'bumper', x: -1.5, z: 66, r: 1.3 }, { type: 'bumper', x: 3, z: 71, r: 1.3 }, { type: 'bumper', x: -4.2, z: 73, r: 1.3 },
      { type: 'hammer', z: 85, amp: 2.4, period: 3.4, phase: 0.4 },
      { type: 'hammer', z: 99, amp: 4.2, period: 2.8, phase: 0 },
      { type: 'hammer', z: 107, amp: 4.2, period: 2.2, phase: 2.2 },
      { type: 'hammer', z: 115, amp: 4.2, period: 3.0, phase: 4.0 },
    ],
  },
  {
    id: 'caramel',
    name: 'Cascada de Caramelo',
    theme: { sky: '#d6f5ef', fog: '#c2efe4', sea: '#ffb98a', tileA: '#fffbea', tileB: '#b8f0dc', rail: '#ff9fb8', accent: '#ff9a52', island: '#ffe08a' },
    length: 126,
    checkpoints: [0, 31, 69, 100],
    floor: [[-12, 20, 16, true], [30, 60, 12, true], [68, 100, 14, false], [100, 140, 10, true]],
    obstacles: [
      { type: 'gap', z0: 20, z1: 30, count: 3, w: 3.0, gapW: 1.4, amp: 1.8, period: 3.6 },
      { type: 'rollers', z0: 32, z1: 58, every: 1.3, speed: 9, r: 1.3, width: 12, phase: 0 },
      { type: 'gap', z0: 60, z1: 68, count: 4, w: 2.2, gapW: 1.5, amp: 1.4, period: 2.6 },
      { type: 'sweeper', z: 77, x: 0, len: 6.5, speed: 1.4, phase: 0.5 },
      { type: 'sweeper', z: 91, x: 0, len: 6.5, speed: -1.2, phase: 2 },
      { type: 'hammer', z: 108, amp: 3.6, period: 2.5, phase: 0 },
      { type: 'hammer', z: 116, amp: 3.6, period: 2.9, phase: 1.6 },
    ],
  },
];

const TAU = Math.PI * 2;
const hash = (k) => { // entero pseudoaleatorio estable a partir de k
  let h = (k * 2654435761) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
  return h >>> 0;
};

/** Martillos: centro del tambor, su velocidad lateral y radio. */
export function hammerAt(o, t) {
  const w = TAU / o.period;
  return { x: o.amp * Math.sin(w * t + o.phase), vx: o.amp * w * Math.cos(w * t + o.phase), y: 1.3, z: o.z, r: 1.35, len: 2.2 };
}

/** Barra giratoria: ángulo actual (radianes, en el plano x-z). */
export const sweeperAngle = (o, t) => o.speed * t + o.phase;

/** Plataformas de un hueco: [{ x, vx, w }] (todas se mueven juntas, dejando agujeros entre ellas). */
export function platformsAt(o, t) {
  const w = TAU / o.period;
  const off = o.amp * Math.sin(w * t), voff = o.amp * w * Math.cos(w * t);
  const step = o.w + o.gapW;
  const first = -((o.count - 1) * step) / 2;
  return Array.from({ length: o.count }, (_, i) => ({ x: first + i * step + off, vx: voff, w: o.w }));
}

/** Bolas rodantes vivas en el instante t: [{ id, x, z, r }]. Deterministas: misma t, mismas bolas. */
export function rollersAt(o, t) {
  const life = (o.z1 - o.z0) / o.speed;
  const out = [];
  const kMin = Math.max(0, Math.floor((t - o.phase - life) / o.every));
  const kMax = Math.floor((t - o.phase) / o.every);
  const lanes = 5;
  for (let k = kMin; k <= kMax; k++) {
    const spawn = k * o.every + o.phase;
    const age = t - spawn;
    if (age < 0 || age > life) continue;
    const lane = hash(k + o.z0 * 31) % lanes;
    const half = o.width / 2 - o.r - 0.3;
    out.push({ id: k, x: -half + (lane / (lanes - 1)) * half * 2, z: o.z1 - age * o.speed, r: o.r, roll: age * o.speed / o.r });
  }
  return out;
}

/** Tramo de suelo bajo (x, z), o null. */
export function segmentAt(map, z) {
  for (const s of map.floor) if (z >= s[0] && z < s[1]) return s;
  return null;
}

/**
 * ¿Hay suelo en (x, z) en el instante t? Devuelve { vx } (velocidad del suelo, para plataformas) o null.
 */
export function floorAt(map, x, z, t) {
  const s = segmentAt(map, z);
  if (s) return Math.abs(x) <= s[2] / 2 + 0.15 ? { vx: 0 } : null;
  for (const o of map.obstacles) {
    if (o.type !== 'gap' || z < o.z0 || z >= o.z1) continue;
    for (const p of platformsAt(o, t)) if (Math.abs(x - p.x) <= p.w / 2 + 0.1) return { vx: p.vx };
  }
  return null;
}

/** Hueco que hay justo delante (para que los frijolitos apunten a una plataforma). */
export function gapAhead(map, z, range = 7) {
  for (const o of map.obstacles) if (o.type === 'gap' && z < o.z1 && z > o.z0 - range) return o;
  return null;
}
