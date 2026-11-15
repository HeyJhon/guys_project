// Texto a voz local. Motores (en este orden):
//   1) Piper (offline, voz neuronal en español) si está instalado: `npm run voz:instalar`
//   2) Voz de Windows (System.Speech) como respaldo.
// El audio se sirve al overlay para que suene DENTRO de la fuente de navegador (así OBS lo captura).
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TTS } from './config.js';
import { findPiper, PiperEngine } from './piper.js';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tts.ps1');
const isWindows = process.platform === 'win32';

// PowerShell 7 (pwsh) ve también las voces "OneCore" que se instalan desde Configuración de Windows
// (p. ej. Sabina/Raúl en español). Windows PowerShell 5.1 sólo ve las voces "Desktop".
let shell = null;
async function pickShell() {
  if (shell) return shell;
  for (const candidate of ['pwsh.exe', 'powershell.exe']) {
    const ok = await new Promise((r) => execFile(candidate, ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true, timeout: 10_000 }, (e) => r(!e)));
    if (ok) return (shell = candidate);
  }
  throw new Error('No se encontró PowerShell');
}

async function ps(args) {
  const exe = await pickShell();
  return new Promise((resolve, reject) => {
    // execFile sin shell: el texto va en base64 como argumento, no se interpreta.
    execFile(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args],
      { timeout: 15_000, windowsHide: true },
      (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout)));
  });
}

/** Convierte "@dev_ana99" en algo pronunciable: "dev ana 99". */
export function speakableName(name) {
  const s = String(name ?? '')
    .replace(/^@/, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
  return s || 'amigo';
}

export async function createTts({ onStatus = () => {} } = {}) {
  const state = { enabled: TTS.enabled && isWindows, voice: '', note: '', engine: 'windows' };
  let piper = null;
  let piperFailures = 0;

  // 1) Piper, si está instalado y no se pidió expresamente la voz de Windows
  const piperPaths = TTS.enabled && TTS.engine !== 'windows' ? findPiper() : null;
  if (piperPaths) {
    // rate -10..10 -> length_scale (más alto = más lento)
    const lengthScale = Math.min(2, Math.max(0.5, 1 - TTS.rate * 0.05));
    piper = new PiperEngine(piperPaths, { lengthScale });
    state.enabled = true;
    state.engine = 'piper';
    state.voice = piperPaths.name;
    state.note = `Voz: Piper · ${piperPaths.name}`;
  }
  const clips = new Map(); // id -> Buffer (wav)
  const cache = new Map(); // texto -> id
  const queue = [];
  let busy = false;
  let seq = 0;

  // 2) Voz de Windows (respaldo)
  async function initWindows() {
    state.engine = 'windows';
    state.enabled = TTS.enabled && isWindows;
    if (!state.enabled) {
      state.note = isWindows ? 'Voz desactivada en config' : 'Voz sólo disponible en Windows (o instala Piper)';
      return;
    }
    try {
      const voices = (await ps(['-List'])).trim().split(/\r?\n/).filter(Boolean).map((l) => {
        const [name, culture] = l.split('|');
        return { name, culture };
      });
      const preferred = TTS.voice ? voices.find((v) => v.name === TTS.voice) : undefined;
      const spanish = voices.find((v) => /^es(-|$)/i.test(v.culture));
      const chosen = preferred || spanish || voices[0];
      state.voice = chosen?.name ?? '';
      state.note = spanish || preferred
        ? `Voz: ${state.voice}`
        : `⚠ No hay voz en español en Windows; usando ${state.voice || 'la predeterminada'}. Instala Piper: npm run voz:instalar`;
    } catch (e) {
      state.enabled = false;
      state.note = 'No se pudo iniciar la voz de Windows: ' + e.message.slice(0, 120);
    }
  }
  if (!piper) await initWindows();
  onStatus(state);
  console.log('[voz]', state.note);

  async function synth(text) {
    if (piper) {
      try {
        const buf = await piper.synth(text);
        piperFailures = 0;
        return buf;
      } catch (e) {
        piperFailures += 1;
        console.error('[voz] Piper falló:', e.message);
        if (piperFailures >= 2) {
          // Dos fallos seguidos: pasamos a la voz de Windows para no quedarnos mudos en pleno live.
          piper.stop();
          piper = null;
          await initWindows();
          state.note = '⚠ Piper falló; usando voz de Windows. ' + state.note;
          console.error('[voz]', state.note);
          onStatus(state);
        }
        if (piper || !state.enabled) throw e;
      }
    }
    const tmp = path.join(os.tmpdir(), `gdl-tts-${process.pid}-${Date.now()}.wav`);
    const args = ['-TextB64', Buffer.from(text, 'utf8').toString('base64'), '-Out', tmp, '-Rate', String(TTS.rate)];
    if (state.voice) args.push('-Voice', state.voice);
    await ps(args);
    const buf = await fs.readFile(tmp);
    fs.unlink(tmp).catch(() => {});
    return buf;
  }

  async function pump() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const { text, resolve } = queue.shift();
      try {
        let id = cache.get(text);
        if (!id || !clips.has(id)) {
          id = String(++seq);
          clips.set(id, await synth(text));
          cache.set(text, id);
          // Límite de memoria: guardamos los últimos 40 clips.
          while (clips.size > 40) {
            const oldest = clips.keys().next().value;
            clips.delete(oldest);
          }
        }
        resolve(id);
      } catch (e) {
        console.error('[voz] error:', e.message);
        resolve(null);
      }
    }
    busy = false;
  }

  return {
    state,
    get: (id) => clips.get(id),
    /** Duración del clip en ms (cabecera WAV: byteRate en el byte 28, datos tras 44 bytes). */
    durationMs(id) {
      const b = clips.get(id);
      if (!b || b.length < 44) return 0;
      const byteRate = b.readUInt32LE(28);
      return byteRate ? ((b.length - 44) / byteRate) * 1000 : 0;
    },
    /** Hay frases esperando a generarse. */
    get pending() { return busy || queue.length > 0; },
    /** Devuelve el id del clip, o null si la voz está desactivada o la cola está llena. */
    say(text) {
      if (!state.enabled) return Promise.resolve(null);
      if (queue.length >= TTS.maxQueue) return Promise.resolve(null);
      return new Promise((resolve) => { queue.push({ text, resolve }); pump(); });
    },
  };
}
