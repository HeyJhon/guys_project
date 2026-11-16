// Física de una carrera de obstáculos. Lógica pura: sin red, sin chat, sin tiempo real.
// Esta clase NO sabe nada de likes, comentarios ni regalos. Lo único que se le puede pedir desde fuera
// es un acelerón corto (boost), que el juego sólo usa para los comentarios.
import { BEAN_R, GRAVITY, floorAt, segmentAt, gapAhead, hammerAt, sweeperAngle, platformsAt, rollersAt } from '../public/shared/maps.js';
import { PHYSICS } from './config.js';

export const STATE = { run: 0, air: 1, stun: 2, fall: 3, finished: 4 };
const LOOK_AHEAD = [0, 2, 4, 6]; // metros hacia delante que miran para medir el ancho de la pista

/** Generador pseudoaleatorio con semilla (carreras reproducibles en los tests). */
export function seeded(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const byZ = (a, b) => a.z - b.z;

export class Race {
  /**
   * @param {object} o
   * @param {object} o.map   pista de shared/maps.js
   * @param {() => number} o.random
   */
  constructor({ map, random = Math.random }) {
    this.map = map;
    this.random = random;
    this.t = 0;
    this.beans = new Map(); // n -> bean
    this.finishOrder = [];
  }

  /** Coloca un frijolito en la salida (también vale a mitad de carrera: sale desde atrás). */
  add(n) {
    if (this.beans.has(n)) return this.beans.get(n);
    const r = this.random;
    const count = this.beans.size;
    const b = {
      n,
      x: (r() - 0.5) * 12,
      y: 0,
      z: -1 - (count % 6) * 0.9 - r() * 1.5,
      vx: 0, vy: 0, vz: 0,
      state: STATE.run,
      stunUntil: 0,
      cp: 0,
      speed: PHYSICS.speedMin + r() * (PHYSICS.speedMax - PHYSICS.speedMin), // sorteo por carrera
      skill: 0.55 + r() * 0.4,           // reflejos (saltos y plataformas), también sorteados
      targetX: (r() - 0.5) * 8,
      nextWander: r() * 2,
      rank: 0,
      finishT: 0,
      falls: 0,
      hits: 0,
      jumpChecked: -1,
      boostUntil: 0,
      boostMul: 1,
    };
    this.beans.set(n, b);
    return b;
  }

  remove(n) { this.beans.delete(n); }

  /** Acelerón: corre a speed × mul durante `secs` (no se acumula, sólo se renueva). */
  boost(n, mul, secs) {
    const b = this.beans.get(n);
    if (!b || b.state === STATE.finished) return false;
    b.boostMul = mul;
    b.boostUntil = this.t + secs;
    return true;
  }

  /** Avanza la simulación dt segundos. Devuelve los sucesos: [{ kind: 'hit'|'fall'|'respawn'|'finish', n, ... }] */
  step(dt) {
    this.t += dt;
    const t = this.t, map = this.map, r = this.random;
    const events = [];
    const obstacles = map.obstacles;

    for (const b of this.beans.values()) {
      const floorNow = floorAt(map, b.x, b.z, t); // se consulta una vez: hasta la integración no se mueve
      const grounded = b.y <= 0.001 && b.state !== STATE.fall && floorNow;

      // ---------- Control automático (correr, esquivar, saltar) ----------
      if (b.state === STATE.finished) {
        // Tras la meta: caminan despacio hasta la zona de celebración
        b.vz += ((b.z < map.length + 4 ? 2 : 0) - b.vz) * Math.min(1, dt * 4);
        b.vx += (0 - b.vx) * Math.min(1, dt * 4);
      } else if (grounded && t >= b.stunUntil) {
        b.state = STATE.run;
        // Ancho útil: el menor entre el tramo actual y el que viene (miran un poco hacia delante)
        let half = 99;
        for (const look of LOOK_AHEAD) {
          const s = segmentAt(map, b.z + look);
          if (s) half = Math.min(half, s[2] / 2 - 0.9);
        }
        if (half === 99) half = 4;
        if (t >= b.nextWander) {
          b.targetX = (r() * 2 - 1) * half * 0.85;
          b.nextWander = t + 1.5 + r() * 2.5;
        }
        b.targetX = Math.max(-half, Math.min(half, b.targetX));
        // Huecos con plataformas: apuntan a la plataforma más cercana (con más o menos tino)
        const gap = gapAhead(map, b.z, 6);
        if (gap) {
          const eta = Math.max(0, (gap.z0 - b.z) / Math.max(1, b.vz));
          const plats = platformsAt(gap, t + eta);
          let best = plats[0];
          for (const p of plats) if (Math.abs(p.x - b.x) < Math.abs(best.x - b.x)) best = p;
          const err = (1 - b.skill) * 2.6 * Math.sin(b.n * 12.9898 + Math.floor(t * 2));
          b.targetX = best.x + err;
        }
        const desiredVx = Math.max(-4, Math.min(4, (b.targetX - b.x) * 1.6));
        const floorVx = grounded.vx ?? 0;
        b.vx += (desiredVx + floorVx - b.vx) * Math.min(1, dt * PHYSICS.accel * 0.6);
        const target = t < b.boostUntil ? b.speed * b.boostMul : b.speed;
        b.vz += (target - b.vz) * Math.min(1, dt * PHYSICS.accel * 0.35);

        // Salto automático ante una barra giratoria que se acerca (según reflejos)
        for (const o of obstacles) {
          if (o.type !== 'sweeper' || Math.abs(b.z - o.z) > o.len + 0.5) continue;
          const dx = b.x - o.x, dz = b.z - o.z;
          if (Math.hypot(dx, dz) > o.len + BEAN_R) continue;
          const phi = Math.atan2(dz, dx);
          const ang = sweeperAngle(o, t);
          let delta = ((o.speed > 0 ? phi - ang : ang - phi) % Math.PI + Math.PI) % Math.PI;
          const tHit = delta / Math.abs(o.speed);
          const slot = Math.floor(t * 4);
          if (tHit < 0.3 && b.jumpChecked !== slot) {
            b.jumpChecked = slot;
            if (r() < b.skill) { b.vy = PHYSICS.jump; b.state = STATE.air; }
          }
        }
      } else if (grounded) {
        // Aturdido: se frena por el rozamiento
        b.vx *= Math.max(0, 1 - dt * 3);
        b.vz *= Math.max(0, 1 - dt * 3);
      }

      // ---------- Integración ----------
      if (b.y > 0.001 || b.vy > 0 || !floorNow || b.state === STATE.fall) {
        b.vy -= GRAVITY * dt;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      // Suelo
      if (b.state !== STATE.fall) {
        const under = floorAt(map, b.x, b.z, t);
        if (under && b.y <= 0 && b.y > -0.6) {
          b.y = 0;
          if (b.vy < 0) b.vy = 0;
          if (b.state === STATE.air) b.state = STATE.run;
        } else if (!under && b.y < -0.3) {
          b.state = STATE.fall;
          b.falls += 1;
          events.push({ kind: 'fall', n: b.n, x: b.x, z: b.z });
        }
      }
      // Barandillas
      const seg = segmentAt(map, b.z);
      if (seg && seg[3] && b.y > -0.3 && Math.abs(b.x) < seg[2] / 2 + 1) { // sólo si está sobre la pista
        const lim = seg[2] / 2 - BEAN_R;
        if (b.x > lim) { b.x = lim; if (b.vx > 0) b.vx *= -0.3; }
        if (b.x < -lim) { b.x = -lim; if (b.vx < 0) b.vx *= -0.3; }
      }

      // Checkpoints y meta
      for (const cp of map.checkpoints) if (b.z >= cp && cp > b.cp && b.state !== STATE.fall) b.cp = cp;
      if (b.state !== STATE.finished && b.state !== STATE.fall && b.z >= map.length) {
        b.state = STATE.finished;
        this.finishOrder.push(b.n);
        b.rank = this.finishOrder.length;
        b.finishT = t;
        events.push({ kind: 'finish', n: b.n, rank: b.rank });
      }

      // Caída al vacío -> reaparece en el último checkpoint
      if (b.y < PHYSICS.fallLimit) {
        b.z = b.cp + 1 + r() * 2;
        const spot = segmentAt(this.map, b.z);
        b.x = (r() - 0.5) * Math.min(6, (spot ? spot[2] : 6) - 1.6);
        b.y = PHYSICS.respawnDrop;
        b.vx = 0; b.vy = 0; b.vz = 0;
        b.state = STATE.air;
        b.stunUntil = t + 0.4;
        events.push({ kind: 'respawn', n: b.n, cp: b.cp });
      }
    }

    this.#obstacleHits(events);
    this.#separate();
    return events;
  }

  #sepList = [];

  #knock(b, vx, vy, vz, events, by) {
    if (b.state === STATE.finished || b.state === STATE.fall || this.t < b.stunUntil - 0.5) return;
    b.vx = vx; b.vy = vy; b.vz = vz;
    b.state = STATE.stun;
    b.stunUntil = this.t + PHYSICS.stunMs / 1000;
    b.hits += 1;
    events.push({ kind: 'hit', n: b.n, by, x: b.x, y: b.y, z: b.z });
  }

  #obstacleHits(events) {
    const t = this.t, r = this.random;
    for (const o of this.map.obstacles) {
      if (o.type === 'hammer') {
        const h = hammerAt(o, t);
        for (const b of this.beans.values()) {
          if (Math.abs(b.z - h.z) > h.len / 2 + BEAN_R || b.y > 2.6) continue;
          const dx = b.x - h.x;
          if (Math.abs(dx) < h.r + BEAN_R) this.#knock(b, Math.sign(dx || h.vx) * 5.5 + h.vx * 0.35, 5, -1.5 - r() * 2, events, 'hammer');
        }
      } else if (o.type === 'sweeper') {
        const a = sweeperAngle(o, t);
        const ux = Math.cos(a), uz = Math.sin(a);
        for (const b of this.beans.values()) {
          if (b.y > 0.9 || Math.abs(b.z - o.z) > o.len + 1) continue;
          const dx = b.x - o.x, dz = b.z - o.z;
          const along = dx * ux + dz * uz;
          if (Math.abs(along) > o.len) continue;
          const perp = -dx * uz + dz * ux;
          if (Math.abs(perp) < 0.35 + BEAN_R) {
            // Empujón en la dirección en que gira la barra
            const dir = Math.sign(o.speed) * Math.sign(along || 1);
            this.#knock(b, -uz * dir * 9, 7, ux * dir * 9, events, 'sweeper');
          }
        }
      } else if (o.type === 'bumper') {
        for (const b of this.beans.values()) {
          if (b.y > 1.8) continue;
          const dx = b.x - o.x, dz = b.z - o.z;
          const d = Math.hypot(dx, dz);
          if (d < o.r + BEAN_R && d > 0.0001) {
            const nx = dx / d, nz = dz / d;
            b.x = o.x + nx * (o.r + BEAN_R); b.z = o.z + nz * (o.r + BEAN_R);
            this.#knock(b, nx * 9, 5, nz * 7, events, 'bumper');
          }
        }
      } else if (o.type === 'rollers') {
        for (const ball of rollersAt(o, t)) {
          for (const b of this.beans.values()) {
            const dx = b.x - ball.x, dz = b.z - ball.z;
            if (Math.abs(dz) > ball.r + BEAN_R || b.y > ball.r * 1.6) continue;
            if (Math.hypot(dx, dz) < ball.r + BEAN_R) this.#knock(b, Math.sign(dx || 1) * 4, 6, -o.speed * 1.1, events, 'roller');
          }
        }
      }
    }
  }

  /** Los frijolitos se empujan entre ellos (no se atraviesan). */
  #separate() {
    const list = this.#sepList; // lista reutilizada: no se crean arrays nuevos 20 veces por segundo
    list.length = 0;
    for (const b of this.beans.values()) if (b.state !== STATE.fall) list.push(b);
    list.sort(byZ);
    const min = BEAN_R * 2;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.z - a.z >= min) break;
        if (Math.abs(a.y - b.y) > 1) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-6) continue;
        const push = (min - d) / 2;
        const nx = dx / d, nz = dz / d;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
      }
    }
  }

  /** Clasificación: primero los que llegaron (por orden), luego por avance. */
  standings() {
    return [...this.beans.values()].sort((a, b) => {
      if (a.rank && b.rank) return a.rank - b.rank;
      if (a.rank) return -1;
      if (b.rank) return 1;
      return b.z - a.z;
    });
  }
}
