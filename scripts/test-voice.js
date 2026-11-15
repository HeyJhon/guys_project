// Prueba la voz sin arrancar el juego:
//   npm run voz:probar
//   npm run voz:probar -- "dev ana golpeó al bug"
// Genera data/voz-prueba.wav (ábrelo para escucharlo) e indica qué motor se usó.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTts } from '../src/tts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = process.argv.slice(2).join(' ') || 'dev ana golpeó al bug. Escribe debug para atacar.';

const tts = await createTts();
console.log('Motor:', tts.state.engine, '·', tts.state.note);
const t0 = Date.now();
const id = await tts.say(text);
if (!id) {
  console.error('✖ No se pudo generar la voz. Revisa los mensajes de arriba.');
  process.exit(1);
}
const out = path.join(ROOT, 'data', 'voz-prueba.wav');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, tts.get(id));
console.log(`✔ "${text}"`);
console.log(`  ${(tts.durationMs(id) / 1000).toFixed(1)} s de audio, generado en ${Date.now() - t0} ms`);
console.log(`  Archivo: ${out}`);
process.exit(0);
