// Motor de voz Piper (offline, MIT). Se instala con `npm run voz:instalar` en tools/piper/.
// Mantiene UN proceso abierto (el modelo se carga una sola vez) y le pasa las frases línea a línea:
//   piper.exe --model voz.onnx --output_dir <tmp>   -> por cada línea de stdin escribe un .wav
//                                                     y imprime su ruta en stdout.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PIPER_DIR = path.join(ROOT, 'tools', 'piper');

/** Rutas de Piper y del modelo, o null si no está instalado. */
export function findPiper() {
  const exe = path.join(PIPER_DIR, 'piper', process.platform === 'win32' ? 'piper.exe' : 'piper');
  if (!fs.existsSync(exe)) return null;
  let model = null;
  try {
    model = JSON.parse(fs.readFileSync(path.join(PIPER_DIR, 'voice.json'), 'utf8')).model;
  } catch {
    model = fs.readdirSync(PIPER_DIR).find((f) => f.endsWith('.onnx')) ?? null;
  }
  if (!model) return null;
  const modelPath = path.join(PIPER_DIR, model);
  if (!fs.existsSync(modelPath) || !fs.existsSync(modelPath + '.json')) return null;
  return { exe, model: modelPath, name: path.basename(model, '.onnx') };
}

export class PiperEngine {
  /** @param {{exe:string, model:string, name:string}} paths  @param {{lengthScale?: number}} opts */
  constructor(paths, { lengthScale = 1 } = {}) {
    this.paths = paths;
    this.lengthScale = lengthScale;
    this.outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdl-piper-'));
    this.proc = null;
    this.waiting = null; // { resolve, reject, timer }
    this.buffer = '';
  }

  #start() {
    const args = ['--model', this.paths.model, '--output_dir', this.outDir, '--length_scale', String(this.lengthScale)];
    // Sin shell: los argumentos no se interpretan.
    this.proc = spawn(this.paths.exe, args, { cwd: path.dirname(this.paths.exe), windowsHide: true });
    this.proc.stdout.on('data', (d) => {
      this.buffer += d.toString('utf8');
      let nl;
      while ((nl = this.buffer.search(/\r?\n/)) >= 0) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1).replace(/^\n/, '');
        if (line && this.waiting) {
          const { resolve, timer } = this.waiting;
          clearTimeout(timer);
          this.waiting = null;
          resolve(line);
        }
      }
    });
    this.proc.stderr.on('data', () => {}); // Piper escribe su log en stderr; lo ignoramos
    const fail = (err) => {
      this.proc = null;
      if (this.waiting) {
        clearTimeout(this.waiting.timer);
        this.waiting.reject(err);
        this.waiting = null;
      }
    };
    this.proc.on('error', fail);
    this.proc.on('exit', (code) => fail(new Error(`Piper terminó (código ${code})`)));
  }

  /** Genera la frase y devuelve el WAV (Buffer). Una frase a la vez (la cola está en tts.js). */
  async synth(text) {
    if (!this.proc) this.#start();
    const line = String(text).replace(/[\r\n]+/g, ' ').trim() + '\n';
    const wavPath = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        reject(new Error('Piper no respondió a tiempo'));
        this.stop(); // se reinicia en la próxima frase
      }, 20_000);
      this.waiting = { resolve, reject, timer };
      this.proc.stdin.write(Buffer.from(line, 'utf8'));
    });
    const buf = await fs.promises.readFile(wavPath);
    fs.promises.unlink(wavPath).catch(() => {});
    return buf;
  }

  stop() {
    try { this.proc?.kill(); } catch {}
    this.proc = null;
  }
}
