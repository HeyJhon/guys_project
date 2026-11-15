// Escenario 3D: cielo, mar de gelatina, islas flotantes, pista y obstáculos.
// Mundo: x = lateral · y = altura · z_mundo = -z_pista (la pista se aleja de la cámara).
import * as THREE from 'three';
import { hammerAt, sweeperAngle, platformsAt, rollersAt } from '/shared/maps.js';

const W = (z) => -z; // pista -> mundo

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...extra });

/** Fondo de cielo con degradado suave. */
function skyTexture(theme) {
  return canvasTex(16, 512, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, theme.sky); g.addColorStop(1, theme.fog);
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
}

/** Mar de gelatina animado (shader sencillo con reflejos que se mueven). */
function makeSea(theme) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(theme.sea) }, uFog: { value: new THREE.Color(theme.fog) } },
    vertexShader: `
      varying vec2 vUv; varying float vDist;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z += sin(p.x * 0.08 + uTime) * 0.6 + cos(p.y * 0.07 + uTime * 0.8) * 0.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vDist;
      uniform float uTime; uniform vec3 uColor; uniform vec3 uFog;
      void main() {
        vec2 q = vUv * 60.0;
        float s1 = sin(q.x * 1.3 + uTime * 1.6 + sin(q.y * 0.7 + uTime));
        float s2 = sin(q.y * 1.7 - uTime * 1.2 + sin(q.x * 0.5));
        float shine = smoothstep(0.82, 1.0, s1 * s2);
        vec3 col = mix(uColor, vec3(1.0), 0.15 + shine * 0.65);
        col = mix(col, uColor * 0.85, smoothstep(0.0, 1.0, sin(q.x * 0.2 + uTime * 0.3) * 0.5 + 0.5) * 0.15);
        float f = smoothstep(40.0, 220.0, vDist);
        gl_FragColor = vec4(mix(col, uFog, f), 1.0);
      }`,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 80, 80), mat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -6;
  return sea;
}

/** Isla flotante: cono invertido con césped y arbolitos de piruleta. */
function makeIsland(theme, rnd) {
  const g = new THREE.Group();
  const r = 3 + rnd() * 5;
  const rock = new THREE.Mesh(new THREE.ConeGeometry(r, r * 1.6, 7), std('#e9c9a4', { flatShading: true }));
  rock.rotation.x = Math.PI;
  rock.position.y = -r * 0.8;
  const grass = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 0.98, 0.7, 14), std(theme.island));
  g.add(rock, grass);
  const trees = 1 + Math.floor(rnd() * 3);
  for (let i = 0; i < trees; i++) {
    const tr = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.6, 6), std('#c49a6c'));
    trunk.position.y = 0.8;
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.7 + rnd() * 0.5, 14, 10), std(['#a8e6a1', '#ffb3d1', '#c7b8ff', '#ffe08a'][Math.floor(rnd() * 4)]));
    top.position.y = 1.9;
    tr.add(trunk, top);
    const a = rnd() * Math.PI * 2, d = rnd() * r * 0.6;
    tr.position.set(Math.cos(a) * d, 0.3, Math.sin(a) * d);
    g.add(tr);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}

/** Textura de baldosas a cuadros para la pista. */
const tileTexture = (theme) => canvasTex(128, 128, (x, w, h) => {
  x.fillStyle = theme.tileA; x.fillRect(0, 0, w, h);
  x.fillStyle = theme.tileB; x.fillRect(0, 0, w / 2, h / 2); x.fillRect(w / 2, h / 2, w / 2, h / 2);
  x.strokeStyle = 'rgba(255,255,255,0.7)'; x.lineWidth = 4; x.strokeRect(2, 2, w - 4, h - 4);
  x.fillStyle = 'rgba(255,255,255,0.35)';
  x.beginPath(); x.moveTo(w * 0.3, h * 0.42); x.lineTo(w * 0.5, h * 0.3); x.lineTo(w * 0.7, h * 0.42); x.lineTo(w * 0.7, h * 0.5); x.lineTo(w * 0.5, h * 0.38); x.lineTo(w * 0.3, h * 0.5); x.fill();
}, true);

const checkerTexture = () => canvasTex(256, 64, (x, w, h) => {
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#2b2440' : '#ffffff'; x.fillRect(i * 16, j * 16, 16, 16); }
});

/** Arco (salida o meta). */
function makeArch(width, color, label) {
  const g = new THREE.Group();
  const mat = std(color);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 7, 16), mat);
    post.position.set(s * (width / 2 + 0.6), 3.5, 0);
    post.castShadow = true;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), std('#ffffff'));
    ball.position.set(s * (width / 2 + 0.6), 7.3, 0);
    g.add(post, ball);
  }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(width + 1.2, 1.6, 0.5), [mat, mat, mat, mat, new THREE.MeshStandardMaterial({ map: label }), mat]);
  banner.position.y = 6.4;
  banner.castShadow = true;
  g.add(banner);
  return g;
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.group = null;
    this.map = null;
    this.rnd = mulberry(7);
  }

  /** Construye la pista entera (se llama al cambiar de mapa). */
  build(map) {
    if (this.group) { this.scene.remove(this.group); disposeTree(this.group); }
    this.map = map;
    const theme = map.theme;
    const g = this.group = new THREE.Group();
    this.scene.background = skyTexture(theme);
    this.scene.fog = new THREE.Fog(theme.fog, 70, 230);

    this.sea = makeSea(theme);
    this.sea.position.z = W(map.length / 2);
    g.add(this.sea);

    // Islas alrededor
    const rnd = mulberry(map.id.length * 97 + 3);
    this.islands = [];
    for (let i = 0; i < 22; i++) {
      const isl = makeIsland(theme, rnd);
      const side = i % 2 ? 1 : -1;
      isl.position.set(side * (18 + rnd() * 45), -2 + rnd() * 9, W(-30 + rnd() * (map.length + 90)));
      isl.userData.bob = rnd() * 6;
      isl.userData.y = isl.position.y;
      g.add(isl);
      this.islands.push(isl);
    }

    // Suelo
    const tiles = tileTexture(theme);
    const sideMat = std(shade(theme.tileB, -0.08));
    for (const [z0, z1, w, rails] of map.floor) {
      const len = z1 - z0;
      const tex = tiles.clone();
      tex.needsUpdate = true;
      tex.repeat.set(w / 2.2, len / 2.2);
      const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, 1.2, len), [sideMat, sideMat, top, sideMat, sideMat, sideMat]);
      box.position.set(0, -0.6, W(z0 + len / 2));
      box.receiveShadow = true;
      g.add(box);
      // Borde de bloques pastel
      const edgeMat = std(theme.rail);
      for (const s of [-1, 1]) {
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, len), edgeMat);
        edge.position.set(s * (w / 2 - 0.25), 0.17, W(z0 + len / 2));
        edge.receiveShadow = true;
        g.add(edge);
        if (rails) {
          const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, len, 8), std('#ffffff'));
          rail.rotation.x = Math.PI / 2;
          rail.position.set(s * (w / 2 - 0.25), 1.15, W(z0 + len / 2));
          g.add(rail);
          for (let z = z0 + 1; z < z1; z += 3) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.0, 6), edgeMat);
            post.position.set(s * (w / 2 - 0.25), 0.7, W(z));
            g.add(post);
          }
        }
      }
    }

    // Arcos de salida y meta
    const startLabel = canvasTex(512, 96, (x, w, h) => { x.fillStyle = theme.accent; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = '900 64px "Arial Rounded MT Bold", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('¡SALIDA!', w / 2, h / 2 + 4); });
    const start = makeArch(16, theme.accent, startLabel);
    start.position.z = W(0.5);
    g.add(start);
    const finishFloor = map.floor.find(([z0, z1]) => map.length >= z0 && map.length < z1);
    const finish = makeArch(finishFloor ? finishFloor[2] : 12, '#ffd34d', checkerTexture());
    finish.position.z = W(map.length);
    g.add(finish);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(finishFloor ? finishFloor[2] : 12, 1.2), new THREE.MeshStandardMaterial({ map: checkerTexture() }));
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.02, W(map.length));
    g.add(line);

    // Podio 3D detrás de la meta (los 3 primeros suben a celebrar)
    const pz = map.length + 9;
    this.podiumSpots = [];
    // La cámara del podio mira hacia atrás: +x queda a la izquierda de la pantalla (2º a la izquierda, 3º a la derecha)
    for (const [place, x, h, color] of [[1, 0, 1.6, '#ffd34d'], [2, 2.5, 1.1, '#c9d2e6'], [3, -2.5, 0.7, '#ffb07a']]) {
      const num = canvasTex(128, 128, (c, w, hh) => { c.fillStyle = color; c.fillRect(0, 0, w, hh); c.fillStyle = '#ffffff'; c.font = '900 96px "Arial Rounded MT Bold", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(place), w / 2, hh / 2 + 6); });
      const m = std(color);
      const block = new THREE.Mesh(new THREE.BoxGeometry(2.3, h, 2.3), [m, m, m, m, m, new THREE.MeshStandardMaterial({ map: num })]);
      block.position.set(x, h / 2, W(pz));
      block.castShadow = true; block.receiveShadow = true;
      g.add(block);
      this.podiumSpots[place - 1] = { x, y: h, z: pz };
    }

    // Obstáculos
    this.dyn = [];
    for (const o of map.obstacles) this.dyn.push(this.#obstacle(o, theme));
    this.scene.add(g);
  }

  #obstacle(o, theme) {
    const g = this.group;
    if (o.type === 'hammer') {
      const top = 9, rod = top - 1.3;
      const frameMat = std('#ffffff');
      const w = o.amp * 2 + 5;
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, top + 0.4, 10), frameMat);
        post.position.set(s * w / 2, top / 2, W(o.z));
        post.castShadow = true;
        g.add(post);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, w, 10), std(theme.rail));
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, top, W(o.z));
      g.add(bar);
      const pivot = new THREE.Group();
      pivot.position.set(0, top, W(o.z));
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, rod, 8), std('#9aa0b5'));
      arm.position.y = -rod / 2;
      const drum = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 2.2, 28), std('#ff8a5c'));
      body.rotation.x = Math.PI / 2;
      const capMat = std('#d9dbe6');
      for (const s of [-1, 1]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.12, 28), capMat);
        cap.rotation.x = Math.PI / 2;
        cap.position.z = s * 1.14;
        drum.add(cap);
      }
      drum.add(body);
      drum.position.y = -rod;
      drum.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      pivot.add(arm, drum);
      g.add(pivot);
      return { o, update: (t) => { const h = hammerAt(o, t); pivot.rotation.z = Math.asin(Math.max(-1, Math.min(1, h.x / rod))); drum.rotation.x = t * 2; } };
    }
    if (o.type === 'sweeper') {
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 1.4, 20), std(theme.accent));
      hub.position.set(o.x, 0.7, W(o.z));
      const rot = new THREE.Group();
      rot.position.set(o.x, 0.6, W(o.z));
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, o.len * 2, 16), std('#ff5d8f'));
      bar.rotation.z = Math.PI / 2;
      bar.castShadow = true;
      // Rayas
      for (let i = -3; i <= 3; i++) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.3, 16), std('#ffffff'));
        ring.rotation.z = Math.PI / 2;
        ring.position.x = (i / 3.5) * o.len;
        rot.add(ring);
      }
      rot.add(bar);
      g.add(hub, rot);
      return { o, update: (t) => { rot.rotation.y = sweeperAngle(o, t); } };
    }
    if (o.type === 'bumper') {
      const m = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(o.r * 0.55, o.r * 0.7, 1.4, 16), std('#fff3e0'));
      stem.position.y = 0.7;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(o.r * 1.15, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), std(theme.accent));
      cap.position.y = 1.3;
      for (let i = 0; i < 6; i++) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), std('#ffffff'));
        const a = (i / 6) * Math.PI * 2;
        dot.position.set(Math.cos(a) * o.r * 0.75, 1.3 + o.r * 0.75, Math.sin(a) * o.r * 0.75);
        m.add(dot);
      }
      m.add(stem, cap);
      m.position.set(o.x, 0, W(o.z));
      m.traverse((x) => { if (x.isMesh) x.castShadow = true; });
      g.add(m);
      return { o, mesh: m, update: (t) => { const k = 1 + Math.sin(t * 4 + o.x) * 0.04; m.scale.set(k, 1 / k, k); } };
    }
    if (o.type === 'rollers') {
      const pool = [];
      const ballTex = canvasTex(256, 128, (x, w, h) => {
        x.fillStyle = '#9a7dff'; x.fillRect(0, 0, w, h);
        x.fillStyle = '#ffffff'; x.fillRect(0, h * 0.38, w, h * 0.24);
        x.fillStyle = '#4a3a8a'; for (const [cx, cy] of [[60, 30], [80, 22], [74, 44]]) { x.beginPath(); x.arc(cx, cy, 8, 0, 7); x.fill(); }
      });
      const mat = new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.3 });
      return {
        o,
        update: (t) => {
          const balls = rollersAt(o, t);
          while (pool.length < balls.length) {
            const m = new THREE.Mesh(new THREE.SphereGeometry(o.r, 28, 18), mat);
            m.castShadow = true;
            g.add(m);
            pool.push(m);
          }
          pool.forEach((m, i) => {
            const b = balls[i];
            m.visible = !!b;
            if (!b) return;
            m.position.set(b.x, b.r, W(b.z));
            m.rotation.x = -b.roll;
          });
        },
      };
    }
    if (o.type === 'gap') {
      const len = o.z1 - o.z0;
      const meshes = platformsAt(o, 0).map((p, i) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.9, len - 0.2), [std('#ffffff'), std('#ffffff'), std(['#ffb3d1', '#b8f0dc', '#c7b8ff', '#ffe08a'][i % 4]), std('#ffffff'), std('#ffffff'), std('#ffffff')]);
        m.receiveShadow = true;
        m.castShadow = true;
        g.add(m);
        return m;
      });
      return { o, update: (t) => platformsAt(o, t).forEach((p, i) => meshes[i].position.set(p.x, -0.45, W((o.z0 + o.z1) / 2))) };
    }
    return { o, update: () => {} };
  }

  /** Mueve obstáculos, mar e islas. t = tiempo de carrera, clock = reloj real (s). */
  update(t, clock) {
    if (!this.group) return;
    this.sea.material.uniforms.uTime.value = clock;
    for (const isl of this.islands) isl.position.y = isl.userData.y + Math.sin(clock * 0.6 + isl.userData.bob) * 0.5;
    for (const d of this.dyn) d.update(t);
  }
}

export function shade(hex, amt) {
  const c = new THREE.Color(hex);
  return amt < 0 ? c.multiplyScalar(1 + amt) : c.lerp(new THREE.Color('#ffffff'), amt);
}

export function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) { m.map?.dispose(); m.dispose(); }
  });
}
