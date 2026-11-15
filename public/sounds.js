// Efectos de sonido sintetizados con Web Audio API (sin archivos, sin copyright).
import { generateApplause, generateRoomImpulse } from '/applause.js';
// Estilo "fiesta pastel": pops, boings, burbujas y fanfarrias.

let ctx = null;
let master = null;
let volume = 0.7;
let muted = false;
let enabled = true;
const lastPlayed = {};

function ensure() {
  if (ctx) return ctx;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  master = ctx.createGain();
  master.gain.value = muted ? 0 : volume;
  master.connect(comp).connect(ctx.destination);
  loadCustomApplause();
  return ctx;
}

/** Los navegadores bloquean el audio hasta que hay interacción. OBS no. */
export function isBlocked() {
  return ensure().state !== 'running';
}
export function unlock() {
  return ensure().resume();
}

export function setEnabled(v) { enabled = v; }
export function setVolume(v, m) {
  volume = Math.max(0, Math.min(1, Number(v)));
  muted = !!m;
  if (master) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05);
}

// ---------- Primitivas ----------

function tone(freq, { at = 0, dur = 0.12, type = 'square', gain = 0.25, to = null, attack = 0.005 } = {}) {
  const t0 = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

let noiseBuf = null;
function noise({ at = 0, dur = 0.3, gain = 0.2, from = 400, to = 4000, q = 1.5 } = {}) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t0);
  f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

// Aplausos. Prioridad:
//   1) public/sounds/claps1.mp3, claps2.mp3, … -> se usan EN ORDEN y al llegar al último se vuelve al 1.
//   2) public/sounds/applause.mp3 (o .wav/.ogg) -> un único archivo.
//   3) Si no hay archivos, se sintetizan (ver applause.js).
const applauseVariants = [];
const clapFiles = [];     // AudioBuffers de claps1..N, en orden
let customApplause = null;
let reverb = null;
let currentApplause = null;
const CLAP_INDEX_KEY = 'gomi-clap-index';

async function fetchAudio(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  return ctx.decodeAudioData(await res.arrayBuffer());
}

async function loadCustomApplause() {
  // claps1..N: se cargan uno a uno en orden y se para en el primer número que no existe.
  for (let i = 1; i <= 50; i++) {
    let buf = null;
    try { buf = await fetchAudio(`/sounds/claps${i}.mp3`); } catch (e) { console.warn(`claps${i}.mp3 no se pudo decodificar`, e); }
    if (!buf) break;
    clapFiles.push(buf);
  }
  if (clapFiles.length) return;
  for (const ext of ['mp3', 'wav', 'ogg']) {
    try {
      customApplause = await fetchAudio(`/sounds/applause.${ext}`);
      if (customApplause) return;
    } catch {}
  }
}

/** Siguiente archivo de la rotación 1→2→…→N→1. El índice se recuerda aunque recargues el overlay. */
function nextClap() {
  let i = Number(localStorage.getItem(CLAP_INDEX_KEY)) || 0;
  if (i >= clapFiles.length) i = 0;
  localStorage.setItem(CLAP_INDEX_KEY, String((i + 1) % clapFiles.length));
  return clapFiles[i];
}

function toBuffer(left, right) {
  const buf = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buf.copyToChannel(left, 0);
  buf.copyToChannel(right, 1);
  return buf;
}

function applause(gain = 0.6) {
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  g.gain.value = gain;

  // Si aún suena un aplauso anterior (algunos archivos son largos), se apaga suavemente
  // para que no se acumulen varios a la vez cuando llegan muchos regalos.
  if (currentApplause) {
    const { src: prevSrc, g: prevG } = currentApplause;
    prevG.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
    try { prevSrc.stop(ctx.currentTime + 0.8); } catch {}
  }
  currentApplause = { src, g };
  src.onended = () => { if (currentApplause?.src === src) currentApplause = null; };

  if (clapFiles.length || customApplause) {
    src.buffer = clapFiles.length ? nextClap() : customApplause;
    src.connect(g).connect(master);
  } else {
    if (applauseVariants.length < 3) {
      const { left, right } = generateApplause(ctx.sampleRate);
      applauseVariants.push(toBuffer(left, right));
    }
    if (!reverb) {
      reverb = ctx.createConvolver();
      const [l, r] = generateRoomImpulse(ctx.sampleRate);
      reverb.buffer = toBuffer(l, r);
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      reverb.connect(wet).connect(master);
    }
    src.buffer = applauseVariants[Math.floor(Math.random() * applauseVariants.length)];
    src.connect(g);
    g.connect(master);
    g.connect(reverb);
  }
  src.start();
}

// ---------- Voz (clips WAV generados por el servidor) ----------
const voiceQueue = [];
let voiceBusy = false;

export function speak(url) {
  if (!enabled) return;
  ensure();
  if (ctx.state !== 'running') return;
  voiceQueue.push(url);
  if (voiceQueue.length > 5) voiceQueue.shift();
  pumpVoice();
}

async function pumpVoice() {
  if (voiceBusy) return;
  voiceBusy = true;
  while (voiceQueue.length) {
    const url = voiceQueue.shift();
    try {
      const data = await (await fetch(url)).arrayBuffer();
      const buf = await ctx.decodeAudioData(data);
      await new Promise((resolve) => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const g = ctx.createGain();
        g.gain.value = 1.4; // la voz de Windows sale baja comparada con los efectos
        src.connect(g).connect(master);
        src.onended = resolve;
        src.start();
      });
      await new Promise((r) => setTimeout(r, 250));
    } catch (e) {
      console.warn('No se pudo reproducir la voz', e);
    }
  }
  voiceBusy = false;
}


const N = (semi) => 440 * Math.pow(2, (semi - 9) / 12); // semitonos desde C4 aprox.

const SOUNDS = {
  // Alguien entra a la carrera: "pop" de burbuja
  pop() {
    tone(N(19), { dur: 0.08, type: 'sine', gain: 0.25, to: N(31) });
    tone(N(31), { at: 0.06, dur: 0.1, type: 'sine', gain: 0.15 });
  },
  // Like: "boing" elástico
  boing() {
    tone(N(12 + Math.floor(Math.random() * 5)), { dur: 0.22, type: 'sine', gain: 0.16, to: N(24) });
  },
  // Comentario: burbujita
  bubble() {
    tone(N(26), { dur: 0.06, type: 'triangle', gain: 0.14, to: N(33) });
    tone(N(31), { at: 0.05, dur: 0.06, type: 'triangle', gain: 0.1, to: N(36) });
  },
  // Regalo: cascada de destellos
  sparkle() {
    [24, 28, 31, 36, 40, 43, 48].forEach((s, k) => tone(N(s), { at: k * 0.05, dur: 0.3, type: 'triangle', gain: 0.14 }));
    noise({ at: 0.05, dur: 0.6, gain: 0.08, from: 5000, to: 10000, q: 3 });
  },
  share() {
    noise({ dur: 0.35, gain: 0.2, from: 300, to: 6000 });
    tone(N(24), { at: 0.2, dur: 0.18, type: 'triangle', gain: 0.2 });
  },
  follow() {
    [0, 4, 7, 12].forEach((s, k) => tone(N(19 + s), { at: k * 0.07, dur: 0.14, type: 'triangle', gain: 0.24 }));
  },
  // Golpe de un obstáculo: "bonk" de goma
  bonk() {
    tone(N(-2), { dur: 0.16, type: 'sine', gain: 0.3, to: N(-14) });
    noise({ dur: 0.06, gain: 0.12, from: 1500, to: 400, q: 1 });
  },
  // Caída al mar de gelatina
  splash() {
    noise({ dur: 0.45, gain: 0.22, from: 1200, to: 300, q: 0.7 });
    tone(N(7), { dur: 0.25, type: 'sine', gain: 0.1, to: N(-5) });
  },
  // Cruza la meta
  finish() {
    tone(N(31), { dur: 0.12, type: 'triangle', gain: 0.18 });
    tone(N(36), { at: 0.1, dur: 0.25, type: 'triangle', gain: 0.18 });
  },
  countdown() {
    tone(N(19), { dur: 0.16, type: 'square', gain: 0.12 });
    tone(N(7), { dur: 0.16, type: 'triangle', gain: 0.12 });
  },
  // ¡YA!: silbato
  go() {
    tone(N(38), { dur: 0.5, type: 'sine', gain: 0.22, attack: 0.01 });
    tone(N(38.5), { dur: 0.5, type: 'sine', gain: 0.12 });
    for (let k = 0; k < 8; k++) tone(N(36 + (k % 2) * 2), { at: k * 0.05, dur: 0.05, type: 'sine', gain: 0.05 });
  },
  whistle() { SOUNDS.go(); },
  // Ganador: fanfarria + aplausos
  win() {
    const seq = [0, 4, 7, 12, 7, 12, 16];
    seq.forEach((s, k) => tone(N(12 + s), { at: k * 0.11, dur: 0.16, type: 'triangle', gain: 0.2 }));
    const end = seq.length * 0.11;
    [0, 4, 7, 12].forEach((s) => tone(N(12 + s), { at: end, dur: 1.4, type: 'triangle', gain: 0.16, attack: 0.02 }));
    applause(0.5);
  },
  applause() { applause(); },
};

// Mínimo de ms entre repeticiones del mismo sonido (evita saturar cuando hay mucho chat).
const THROTTLE = { pop: 120, boing: 100, bubble: 120, bonk: 80, splash: 120, finish: 100, sparkle: 600, applause: 1500, share: 300, follow: 300 };

export function play(name, arg) {
  if (!enabled || !SOUNDS[name]) return;
  ensure();
  if (ctx.state !== 'running') return;
  const now = performance.now();
  if (lastPlayed[name] !== undefined && now - lastPlayed[name] < (THROTTLE[name] ?? 0)) return;
  lastPlayed[name] = now;
  SOUNDS[name](arg);
}

export const SOUND_NAMES = Object.keys(SOUNDS);
