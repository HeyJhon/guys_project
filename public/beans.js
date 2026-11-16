// Frijolitos 3D: cuerpo de gominola, ojos grandes, estampado y sombrero según el usuario.
// Animaciones (correr, saltar, aturdido, caer, celebrar) y efectos cosméticos de los regalos.
// Todo es visual: la posición viene del servidor y nada de aquí la modifica.
import * as THREE from 'three';

const R = 0.55;
const texCache = new Map();
const geo = {
  body: new THREE.CapsuleGeometry(R, 0.55, 8, 18),
  hand: new THREE.SphereGeometry(0.15, 10, 8),
  foot: new THREE.SphereGeometry(0.17, 10, 8),
};
const mats = {
  white: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 }),
  blush: new THREE.MeshBasicMaterial({ color: '#ff8fb1', transparent: true, opacity: 0.6 }),
  gold: new THREE.MeshStandardMaterial({ color: '#ffd34d', roughness: 0.25, metalness: 0.4, emissive: '#7a5200', emissiveIntensity: 0.25 }),
  flame: new THREE.MeshBasicMaterial({ color: '#ffb43a', transparent: true, opacity: 0.9 }),
  flameCore: new THREE.MeshBasicMaterial({ color: '#fff4b0' }),
};

function lighten(hex, k) { return '#' + new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), k).getHexString(); }

/** Estampado del cuerpo (lunares, rayas, mitad, corazones). */
function bodyTexture(color, pattern) {
  const key = color + pattern;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = color; x.fillRect(0, 0, 256, 128);
  const alt = lighten(color, 0.55);
  x.fillStyle = alt;
  if (pattern === 'dots') for (let i = 0; i < 14; i++) { x.beginPath(); x.arc((i * 47) % 256, 20 + ((i * 37) % 90), 10, 0, 7); x.fill(); }
  if (pattern === 'stripes') for (let y = 8; y < 128; y += 26) x.fillRect(0, y, 256, 10);
  if (pattern === 'half') x.fillRect(0, 64, 256, 64);
  if (pattern === 'hearts') {
    x.font = '26px sans-serif';
    for (let i = 0; i < 12; i++) x.fillText('♥', (i * 53) % 256, 24 + ((i * 41) % 100));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

// ---------- Geometrías fusionadas ----------
// Cada malla es una llamada de dibujo. Para que 60 frijolitos no sean cientos de llamadas, las piezas
// que no se mueven entre sí (ojos, sombrero, corona…) se funden en UNA geometría con color por vértice,
// y se crean una sola vez: todos los frijolitos comparten las mismas geometrías y materiales.
function part(geometry, color = '#ffffff', [x = 0, y = 0, z = 0] = [], [rx = 0, ry = 0, rz = 0] = [], [sx = 1, sy = 1, sz = 1] = []) {
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  return { geometry, color, matrix };
}
function mergeParts(parts) {
  const pos = [], nor = [], col = [], idx = [];
  let base = 0;
  for (const { geometry, color, matrix } of parts) {
    const g = geometry.applyMatrix4(matrix); // geometría temporal: se puede transformar directamente
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    for (const v of g.attributes.position.array) pos.push(v);
    for (const v of g.attributes.normal.array) nor.push(v);
    for (let i = 0; i < n; i++) col.push(c.r, c.g, c.b);
    if (g.index) for (const v of g.index.array) idx.push(v + base);
    else for (let i = 0; i < n; i++) idx.push(i + base);
    base += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  return out;
}
const merged = new Map(); // clave -> geometría fusionada (se crea la primera vez que hace falta)
function mergedGeo(key, build) {
  let g = merged.get(key);
  if (!g) { g = mergeParts(build()); merged.set(key, g); }
  return g;
}
const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });  // sombreros
const facePaint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }); // ojos y pupilas
const gemPaint = new THREE.MeshBasicMaterial({ vertexColors: true }); // gemas: brillan solas, sin depender de la luz
const colorMats = new Map();
function colorMat(key, make) {
  let m = colorMats.get(key);
  if (!m) { m = make(); colorMats.set(key, m); }
  return m;
}

const eyesGeo = () => mergedGeo('eyes', () => [-1, 1].flatMap((s) => [
  part(new THREE.SphereGeometry(0.17, 14, 10), '#ffffff', [s * 0.17, 0.05, 0], [], [1, 1, 0.6]),
  part(new THREE.SphereGeometry(0.09, 10, 8), '#23182f', [s * 0.17, 0.04, 0.09]),
]));
const blushGeo = () => mergedGeo('blush', () => [-1, 1].map((s) => part(new THREE.CircleGeometry(0.08, 12), '#ffffff', [s * 0.3, -0.15, 0.04])));

const HAT_POS = { cap: [0, -0.12, 0], bow: [0.22, -0.05, 0], antenna: [0, -0.05, 0], flower: [-0.2, -0.02, 0.1], party: [0, -0.08, 0], beanie: [0, -0.14, 0] };
function hatParts(type, color) {
  const half = (r) => new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  if (type === 'cap') return [
    part(half(0.45), '#ff5d8f'),
    part(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 16, 1, false, 0, Math.PI), '#ff5d8f', [0, 0.02, 0.3], [0, Math.PI / 2, 0]),
  ];
  if (type === 'bow') return [
    ...[-1, 1].map((s) => part(new THREE.ConeGeometry(0.2, 0.36, 10), '#ff6fae', [s * 0.18, 0, 0], [0, 0, s * Math.PI / 2])),
    part(new THREE.SphereGeometry(0.1, 8, 6), '#ff6fae'),
  ];
  if (type === 'antenna') return [
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), '#333333', [0, 0.25, 0]),
    part(new THREE.SphereGeometry(0.12, 10, 8), '#ffe066', [0, 0.55, 0]),
  ];
  if (type === 'flower') return [
    ...[0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * Math.PI * 2; return part(new THREE.SphereGeometry(0.1, 8, 6), '#ffffff', [Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13]); }),
    part(new THREE.SphereGeometry(0.08, 8, 6), '#ffd34d'),
  ];
  if (type === 'party') return [
    part(new THREE.ConeGeometry(0.25, 0.6, 14), '#62b6ff', [0, 0.3, 0]),
    part(new THREE.SphereGeometry(0.09, 8, 6), '#ffe066', [0, 0.62, 0]),
  ];
  return [ // beanie
    part(half(0.47), lighten(color, 0.4)),
    part(new THREE.SphereGeometry(0.13, 10, 8), '#ffffff', [0, 0.48, 0]),
  ];
}
function makeHat(type, color) {
  const at = HAT_POS[type];
  if (!at) return new THREE.Group(); // sin sombrero
  const hat = new THREE.Mesh(mergedGeo(type === 'beanie' ? 'beanie' + color : type, () => hatParts(type, color)), paint);
  hat.position.set(at[0], R + 0.55 + at[1], at[2]);
  return hat;
}

// Corona arcoíris: grande, dorada y brillante, con gemas de colores y un halo de luz que late.
const CROWN_GEMS = ['#ff4a6e', '#ffb43a', '#ffe066', '#5ee07a', '#4ab3ff', '#9a7dff'];
const crownGold = new THREE.MeshStandardMaterial({ color: '#ffd34d', roughness: 0.15, metalness: 0.6, emissive: '#ffae00', emissiveIntensity: 0.85 });
let haloMat = null;
function haloMaterial() {
  if (haloMat) return haloMat;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,240,170,0.75)');
  grad.addColorStop(0.3, 'rgba(255,205,70,0.5)');
  grad.addColorStop(0.65, 'rgba(255,150,200,0.18)');
  grad.addColorStop(1, 'rgba(255,150,200,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  haloMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  return haloMat;
}
const ring6 = (f) => [0, 1, 2, 3, 4, 5].flatMap((i) => f(i, (i / 6) * Math.PI * 2));
function makeCrown() {
  const g = new THREE.Group();
  const spin = new THREE.Group(); // la parte que gira
  g.add(spin);
  // Todo el oro en una malla y todas las gemas en otra: 2 llamadas de dibujo en vez de 20.
  const gold = mergedGeo('crownGold', () => [
    part(new THREE.CylinderGeometry(0.68, 0.74, 0.42, 24, 1, true)),
    part(new THREE.TorusGeometry(0.73, 0.07, 8, 28), '#ffffff', [0, -0.2, 0], [Math.PI / 2, 0, 0]),
    ...ring6((i, a) => [part(new THREE.ConeGeometry(0.17, 0.62, 8), '#ffffff', [Math.cos(a) * 0.68, 0.5, Math.sin(a) * 0.68])]),
  ]);
  const gems = mergedGeo('crownGems', () => ring6((i, a) => [
    part(new THREE.SphereGeometry(0.12, 12, 8), CROWN_GEMS[i], [Math.cos(a) * 0.68, 0.86, Math.sin(a) * 0.68]),
    part(new THREE.OctahedronGeometry(0.13), CROWN_GEMS[(i + 3) % 6], [Math.cos(a + Math.PI / 6) * 0.75, 0, Math.sin(a + Math.PI / 6) * 0.75]),
  ]));
  spin.add(new THREE.Mesh(gold, crownGold), new THREE.Mesh(gems, gemPaint));
  const halo = new THREE.Sprite(haloMaterial());
  halo.scale.set(3.4, 3.4, 1);
  halo.position.y = 0.55;
  halo.renderOrder = -1;
  g.add(halo);
  g.userData.spin = spin;
  g.userData.halo = halo;
  g.position.y = R + 0.75;
  return g;
}

const flameGeo = new THREE.ConeGeometry(0.13, 0.5, 10);
const stringGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.3, 4);
function makeBalloon(color) {
  const g = new THREE.Group();
  const geoBall = mergedGeo('balloon', () => [
    part(new THREE.SphereGeometry(0.55, 18, 14), '#ffffff', [0, 2.9, 0], [], [1, 1.15, 1]),
    part(new THREE.ConeGeometry(0.1, 0.16, 8), '#ffffff', [0, 2.25, 0], [Math.PI, 0, 0]),
  ]);
  const mat = colorMat('balloon' + color, () => new THREE.MeshStandardMaterial({ color: lighten(color, 0.15), roughness: 0.2, transparent: true, opacity: 0.95 }));
  const string = new THREE.Mesh(stringGeo, mats.white);
  string.position.y = 1.55;
  g.add(new THREE.Mesh(geoBall, mat), string);
  g.position.set(0.35, 0, 0);
  return g;
}

/** Crea un frijolito (THREE.Group) para un jugador. */
export function makeBean(info) {
  const root = new THREE.Group();     // posición en el mundo
  const pose = new THREE.Group();     // animación (rebote, giro, escala)
  root.add(pose);
  const bodyMat = new THREE.MeshStandardMaterial({ map: bodyTexture(info.color, info.pattern), roughness: 0.35, emissive: new THREE.Color('#000000') });
  const body = new THREE.Mesh(geo.body, bodyMat);
  body.position.y = R + 0.27;
  body.castShadow = true;
  pose.add(body);
  // Cara (mira hacia la cámara de forma natural: hacia +z del mundo = hacia atrás de la pista)
  const face = new THREE.Group();
  face.position.set(0, R + 0.5, -R + 0.08);
  face.rotation.y = Math.PI; // la cara mira hacia donde corren (lejos de la cámara)… pero el overlay la gira a medias
  face.add(new THREE.Mesh(eyesGeo(), facePaint), new THREE.Mesh(blushGeo(), mats.blush)); // 2 mallas en vez de 6
  pose.add(face);
  const hands = [-1, 1].map((s) => { const h = new THREE.Mesh(geo.hand, bodyMat); h.position.set(s * (R + 0.08), R + 0.15, 0); pose.add(h); return h; });
  const feet = [-1, 1].map((s) => { const f = new THREE.Mesh(geo.foot, colorMat('foot' + info.color, () => new THREE.MeshStandardMaterial({ color: lighten(info.color, -0.1) }))); f.position.set(s * 0.22, 0.12, 0); f.scale.set(1, 0.7, 1.3); pose.add(f); return f; });
  const hat = makeHat(info.hat, info.color);
  pose.add(hat);

  root.userData = {
    n: info.n, pose, body, bodyMat, face, hands, feet, hat,
    hop: 0, hopH: 1.3, spin: 0, flash: 0, celebrate: 0,
    cosmetic: null, extras: new THREE.Group(), flames: [], crown: null, balloon: null, phase: Math.random() * 10,
  };
  pose.add(root.userData.extras);
  return root;
}

/** Aplica (o quita) el efecto cosmético de un regalo. */
export function setCosmetic(bean, cosmetic, color) {
  const u = bean.userData;
  if ((u.cosmetic?.id ?? null) === (cosmetic?.id ?? null)) return;
  u.extras.clear();
  u.flames = []; u.crown = null; u.balloon = null;
  u.cosmetic = cosmetic;
  u.hat.visible = true;
  u.bodyMat.emissive.set('#000000');
  if (!cosmetic) return;
  if (cosmetic.id === 'rocket') {
    for (const f of u.feet) {
      const flame = new THREE.Mesh(flameGeo, mats.flame);
      flame.rotation.x = Math.PI;
      flame.position.set(f.position.x, -0.15, 0);
      u.flames.push(flame);
      u.extras.add(flame);
    }
  }
  if (cosmetic.id === 'balloon') u.extras.add(u.balloon = makeBalloon(color));
  if (cosmetic.id === 'crown') { u.hat.visible = false; u.extras.add(u.crown = makeCrown()); }
  if (cosmetic.id === 'sparkle' || cosmetic.id === 'crown') u.bodyMat.emissive.set('#3a2a10');
}

/**
 * Anima el frijolito. state: 0 corre · 1 aire · 2 aturdido · 3 cae · 4 llegó · phase = fase de la partida.
 */
export function animateBean(bean, { state, dt, clock, vz = 6, lobby = false, results = false }) {
  const u = bean.userData;
  const t = clock + u.phase;
  const pose = u.pose;
  // Efectos de interacción (se apagan solos)
  u.hop = Math.max(0, u.hop - dt * 1.7);
  u.spin = Math.max(0, u.spin - dt * 1.8);
  u.flash = Math.max(0, u.flash - dt * 2);
  const hopY = Math.sin(u.hop * Math.PI) * u.hopH * (u.hop > 0 ? 1 : 0);

  let bob = 0, lean = 0, rotZ = 0, squash = 1, footSwing = 0, armUp = 0;
  const running = state === 0 && !lobby && !results;
  if (running) {
    bob = Math.abs(Math.sin(t * 11)) * 0.18;
    lean = -0.18;
    footSwing = Math.sin(t * 11) * 0.35;
    armUp = Math.sin(t * 11) * 0.2;
  } else if (state === 1) {
    squash = 1.08; armUp = 0.6;
  } else if (state === 2) {
    rotZ = Math.sin(t * 18) * 0.4; armUp = 0.9;
  } else if (state === 3) {
    rotZ = t * 6; armUp = 1.2; footSwing = Math.sin(t * 25) * 0.5;
  } else if (state === 4 || results) {
    bob = Math.abs(Math.sin(t * 6)) * 0.6; armUp = 1.3 + Math.sin(t * 12) * 0.3;
  } else if (lobby) {
    bob = Math.abs(Math.sin(t * 3)) * 0.12; armUp = Math.sin(t * 3) * 0.25;
  }
  const giant = u.cosmetic?.id === 'giant' ? 1.8 : 1;
  const s = giant * (1 + u.flash * 0.15);
  pose.scale.set(s / Math.sqrt(squash), s * squash, s / Math.sqrt(squash));
  pose.position.y = bob + hopY;
  pose.rotation.x = lean;
  pose.rotation.z = state === 3 ? rotZ : rotZ * 0.6;
  pose.rotation.y = u.spin * Math.PI * 4;
  u.feet[0].position.z = footSwing * 0.4; u.feet[1].position.z = -footSwing * 0.4;
  u.hands[0].position.y = R + 0.15 + Math.max(0, armUp) * 0.45 * (state === 4 || results ? 1 : 1);
  u.hands[1].position.y = R + 0.15 + Math.max(0, -armUp + (state >= 1 ? armUp * 2 : 0)) * 0.45;
  u.bodyMat.emissiveIntensity = 1;
  if (u.flash > 0) u.bodyMat.emissive.setRGB(u.flash * 0.6, u.flash * 0.6, u.flash * 0.6);
  else if (!u.cosmetic || (u.cosmetic.id !== 'sparkle' && u.cosmetic.id !== 'crown')) u.bodyMat.emissive.set('#000000');
  // Llamas de las botas cohete
  for (const f of u.flames) f.scale.y = 0.8 + Math.random() * 0.6;
  const crown = u.crown;
  if (crown) {
    crown.userData.spin.rotation.y = t * 1.6;
    crown.position.y = R + 0.75 + Math.sin(t * 3) * 0.08;
    const k = 2.8 + Math.sin(t * 5) * 0.4;
    crown.userData.halo.scale.set(k, k, 1);
    crownGold.emissiveIntensity = 0.7 + Math.sin(t * 6) * 0.25;
  }
  if (u.balloon) u.balloon.rotation.z = Math.sin(t * 2) * 0.15;
}

/** Libera lo único que es propio de cada frijolito (el resto de geometrías y materiales se comparte). */
export function disposeBean(bean) {
  bean.userData.bodyMat.dispose();
}

/** Reacción a un like: salto (más alto con más likes), giro y destello. Sólo visual. */
export function likeReact(bean, count = 1) {
  const u = bean.userData;
  const h = 2.2 + Math.min(1.8, (count - 1) * 0.12);
  if (u.hop > 0.3 && u.hop < 0.7) return; // en lo alto del salto: no lo corta
  u.hopH = Math.max(h, u.hop > 0 ? u.hopH : 0);
  u.hop = 1;
  if (count >= 5) u.spin = 1;
  u.flash = 1;
}
