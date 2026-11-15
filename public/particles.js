// Partículas (destellos, confeti, salpicaduras, estrellas) con un único THREE.Points: barato para OBS.
import * as THREE from 'three';

const MAX = 3000;
const colorCache = new Map(); // '#rrggbb' -> THREE.Color (no se crea un objeto por cada emisión)
function colorOf(hex) {
  let c = colorCache.get(hex);
  if (!c) { c = new THREE.Color(hex); colorCache.set(hex, c); }
  return c;
}

export class Particles {
  constructor(scene, renderScale = 1) {
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.size = new Float32Array(MAX);
    this.alpha = new Float32Array(MAX);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.maxLife = new Float32Array(MAX);
    this.base = new Float32Array(MAX);
    this.grav = new Float32Array(MAX);
    this.count = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    const m = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: renderScale } }, // el tamaño en píxeles sigue a la resolución del 3D
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        uniform float uScale;
        varying float vA; varying vec3 vC;
        void main() {
          vA = alpha; vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale * (900.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA; varying vec3 vC;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p);
          float star = smoothstep(0.5, 0.0, d) + smoothstep(0.08, 0.0, min(abs(p.x), abs(p.y))) * smoothstep(0.5, 0.1, d);
          if (star < 0.02) discard;
          gl_FragColor = vec4(vC + star * 0.25, min(1.0, star) * vA);
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(x, y, z, { n = 20, colors = ['#ffffff'], speed = 4, up = 3, size = 0.35, life = 1, gravity = 6 } = {}) {
    const { pos, vel, col } = this;
    for (let k = 0; k < n; k++) {
      const i = this.count < MAX ? this.count++ : Math.floor(Math.random() * MAX);
      const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI - Math.PI / 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      const j = i * 3;
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
      vel[j] = Math.cos(a) * Math.cos(e) * v; vel[j + 1] = Math.abs(Math.sin(e)) * v + up; vel[j + 2] = Math.sin(a) * Math.cos(e) * v;
      const c = colorOf(colors[k % colors.length]);
      col[j] = c.r; col[j + 1] = c.g; col[j + 2] = c.b;
      this.base[i] = size * (0.6 + Math.random() * 0.8);
      this.life[i] = this.maxLife[i] = life * (0.6 + Math.random() * 0.6);
      this.grav[i] = gravity;
    }
  }

  update(dt) {
    if (!this.count) { // nada vivo: ni recorrer ni subir datos a la GPU
      if (this.points.visible) { this.points.visible = false; this.geo.setDrawRange(0, 0); }
      return;
    }
    this.points.visible = true;
    let w = 0;
    for (let i = 0; i < this.count; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) continue;
      // compacta el array (las vivas al principio)
      if (w !== i) {
        for (let k = 0; k < 3; k++) { this.pos[w * 3 + k] = this.pos[i * 3 + k]; this.vel[w * 3 + k] = this.vel[i * 3 + k]; this.col[w * 3 + k] = this.col[i * 3 + k]; }
        this.life[w] = this.life[i]; this.maxLife[w] = this.maxLife[i]; this.base[w] = this.base[i]; this.grav[w] = this.grav[i];
      }
      this.vel[w * 3 + 1] -= this.grav[w] * dt;
      for (let k = 0; k < 3; k++) { this.vel[w * 3 + k] *= 1 - dt * 0.8; this.pos[w * 3 + k] += this.vel[w * 3 + k] * dt; }
      const f = this.life[w] / this.maxLife[w];
      this.alpha[w] = Math.min(1, f * 2);
      this.size[w] = this.base[w] * (0.4 + f * 0.6);
      w++;
    }
    this.count = w;
    this.geo.setDrawRange(0, this.count);
    // Sólo se sube a la GPU el trozo que se usa, no las 3000 plazas
    if (!this.count) return;
    const at = this.geo.attributes;
    for (const a of [at.position, at.color, at.size, at.alpha]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
