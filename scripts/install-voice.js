// Instala Piper (texto a voz offline, MIT) y una voz en español en tools/piper/.
//   npm run voz:instalar               -> voz por defecto (es_MX-claude-high)
//   npm run voz:instalar -- daniela    -> otra voz (ver lista abajo)
// Escucha las voces antes en https://rhasspy.github.io/piper-samples/
// Si la voz ya está descargada, sólo cambia a ella (no vuelve a bajarla).
// No necesita voces de Windows: sirve aunque tu licencia sólo admita un idioma.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'tools', 'piper');

const PIPER_ZIP = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip';
// Voces en español de rhasspy/piper-voices. Revisa la licencia de cada una en su MODEL_CARD.
const VOICES = {
  claude: 'es/es_MX/claude/high/es_MX-claude-high',          // México · Apache-2.0
  ald: 'es/es_MX/ald/medium/es_MX-ald-medium',               // México · Unlicense
  'ald-x_low': 'es/es_MX/ald/x_low/es_MX-ald-x_low',         // México · más ligera, menos calidad
  daniela: 'es/es_AR/daniela/high/es_AR-daniela-high',       // Argentina
  davefx: 'es/es_ES/davefx/medium/es_ES-davefx-medium',      // España
  sharvard: 'es/es_ES/sharvard/medium/es_ES-sharvard-medium', // España
  carlfm: 'es/es_ES/carlfm/x_low/es_ES-carlfm-x_low',        // España · ligera
  mls_10246: 'es/es_ES/mls_10246/low/es_ES-mls_10246-low',   // España
  mls_9972: 'es/es_ES/mls_9972/low/es_ES-mls_9972-low',      // España
};
const voiceKey = process.argv[2] ?? 'claude';
if (!VOICES[voiceKey]) {
  console.error(`Voz desconocida "${voiceKey}". Opciones: ${Object.keys(VOICES).join(', ')}`);
  process.exit(1);
}
const voiceBase = `https://huggingface.co/rhasspy/piper-voices/resolve/main/${VOICES[voiceKey]}`;
const voiceName = path.basename(VOICES[voiceKey]);

async function download(url, dest, minBytes) {
  if (fs.existsSync(dest) && fs.statSync(dest).size >= minBytes) {
    console.log(`  ✔ ya existe ${path.relative(ROOT, dest)}`);
    return;
  }
  console.log(`  ↓ ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Descarga fallida (${res.status}) ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < minBytes) throw new Error(`Archivo demasiado pequeño (${buf.length} bytes): ${url}`);
  fs.writeFileSync(dest, buf);
  console.log(`  ✔ ${path.relative(ROOT, dest)} (${(buf.length / 1e6).toFixed(1)} MB)`);
}

if (process.platform !== 'win32') {
  console.error('Este instalador descarga el binario de Windows. En otros sistemas instala Piper manualmente en tools/piper/.');
  process.exit(1);
}

fs.mkdirSync(DIR, { recursive: true });
console.log('Instalando Piper en', path.relative(ROOT, DIR));

const exe = path.join(DIR, 'piper', 'piper.exe');
if (!fs.existsSync(exe)) {
  const zip = path.join(DIR, 'piper_windows_amd64.zip');
  await download(PIPER_ZIP, zip, 10_000_000);
  // Expand-Archive viene con Windows; los argumentos van separados (sin shell).
  execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Expand-Archive', '-LiteralPath', zip, '-DestinationPath', DIR, '-Force'], { stdio: 'inherit' });
  fs.unlinkSync(zip);
}
if (!fs.existsSync(exe)) throw new Error('No se encontró piper.exe tras descomprimir');
console.log('  ✔ piper.exe');

await download(`${voiceBase}.onnx`, path.join(DIR, `${voiceName}.onnx`), 10_000_000);
await download(`${voiceBase}.onnx.json`, path.join(DIR, `${voiceName}.onnx.json`), 1_000);

// Recordamos qué voz usar
fs.writeFileSync(path.join(DIR, 'voice.json'), JSON.stringify({ model: `${voiceName}.onnx` }, null, 2));
console.log(`\nListo. Voz: ${voiceName}. Reinicia el servidor para usarla.`);
