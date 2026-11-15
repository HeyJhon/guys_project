// Generador de aplausos por síntesis física simplificada (sin archivos de audio).
// Cada "persona" tiene su propia resonancia de manos, ritmo, volumen y posición estéreo.
// Cada palmada = 3 micro-golpes casi pegados + una cola corta, filtrados por esa resonancia.
// Módulo puro (sin window): se puede usar en el navegador y en Node.

function rng(seed) {
  // mulberry32: aleatorio reproducible si se pasa semilla
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Filtro paso-banda RBJ (ganancia 0 dB en el pico) aplicado in-place. */
function bandpass(x, sr, freq, q) {
  const w0 = (2 * Math.PI * freq) / sr;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0, b2 = -alpha / a0, a1 = (-2 * Math.cos(w0)) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const y = b0 * xi + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

/** Una palmada (mono). */
function clap(sr, rand, freq, q) {
  const n = Math.floor(sr * 0.045);
  const ex = new Float32Array(n);
  const noise = () => rand() * 2 - 1;
  // 3 micro-golpes: las manos no chocan en un solo punto a la vez.
  let at = 0;
  const bursts = [1, 0.75 + rand() * 0.2, 0.5 + rand() * 0.25];
  for (const amp of bursts) {
    const start = Math.floor(at * sr);
    const tau = sr * 0.00035;
    for (let i = 0; i < sr * 0.003 && start + i < n; i++) ex[start + i] += noise() * amp * Math.exp(-i / tau);
    at += 0.0008 + rand() * 0.0009;
  }
  // Cola corta (el "aire" que sale de las manos)
  const tailStart = Math.floor(at * sr);
  const tailTau = sr * (0.003 + rand() * 0.003);
  for (let i = tailStart; i < n; i++) ex[i] += noise() * 0.45 * Math.exp(-(i - tailStart) / tailTau);

  const body = bandpass(Float32Array.from(ex), sr, freq, q);
  const snap = bandpass(Float32Array.from(ex), sr, Math.min(sr * 0.4, freq * 2.6), 0.9);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = body[i] * 1.6 + snap[i] * 0.45;
  return out;
}

/**
 * Genera aplausos estéreo.
 * @returns {{ left: Float32Array, right: Float32Array, sampleRate: number }}
 */
export function generateApplause(sampleRate = 48000, { people = 16, duration = 3.2, seed = (Math.random() * 2 ** 32) >>> 0 } = {}) {
  const rand = rng(seed);
  const sr = sampleRate;
  const len = Math.floor(sr * duration);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  for (let p = 0; p < people; p++) {
    const freq = 850 + rand() * 1400;          // resonancia de las manos de esta persona
    const q = 2.2 + rand() * 2.8;
    const gain = 0.45 + rand() * 0.55;          // cercanía al micrófono
    const pan = 0.15 + rand() * 0.7;
    const period = 0.17 + rand() * 0.11;        // ~3.5 a 6 palmadas por segundo
    const start = Math.pow(rand(), 1.8) * 0.35; // la mayoría empieza casi a la vez
    const stop = 1.3 + rand() * (duration - 1.6); // cada uno para cuando quiere
    // Pre-generamos 4 variantes de palmada por persona (suenan parecidas, no idénticas).
    const variants = Array.from({ length: 4 }, () => clap(sr, rand, freq * (0.93 + rand() * 0.14), q));

    for (let t = start; t < stop; t += period * (0.88 + rand() * 0.24)) {
      if (rand() < 0.05) continue;
      const progress = (t - start) / (stop - start);
      // Arranque algo más suave, final que se apaga
      const env = (progress < 0.12 ? 0.7 + progress * 2.5 : 1) * (progress > 0.7 ? 1 - (progress - 0.7) / 0.3 * 0.75 : 1);
      const amp = gain * env * (0.75 + rand() * 0.25);
      const c = variants[Math.floor(rand() * variants.length)];
      const s0 = Math.floor(t * sr);
      for (let i = 0; i < c.length && s0 + i < len; i++) {
        left[s0 + i] += c[i] * amp * (1 - pan);
        right[s0 + i] += c[i] * amp * pan;
      }
    }
  }

  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const k = peak ? 0.9 / peak : 1;
  for (let i = 0; i < len; i++) { left[i] *= k; right[i] *= k; }
  return { left, right, sampleRate: sr };
}

/** Respuesta de impulso de una sala pequeña, para dar "espacio" a los aplausos. */
export function generateRoomImpulse(sampleRate = 48000, seconds = 0.7, seed = 7) {
  const rand = rng(seed);
  const len = Math.floor(sampleRate * seconds);
  const ch = [new Float32Array(len), new Float32Array(len)];
  for (const c of ch) {
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const decay = Math.exp(-i / (sampleRate * 0.16));
      lp += ((rand() * 2 - 1) - lp) * 0.35; // pierde agudos como una sala real
      c[i] = lp * decay;
    }
  }
  return ch;
}
