// Servidor local: conecta la fuente de eventos (TikTok o simulador) con el overlay vía WebSocket.
//   node src/server.js <usuario_tiktok>   -> modo live
//   node src/server.js --sim              -> sólo simulador
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game, safeName, activeCosmetics } from './game.js';
import { Announcer } from './announcer.js';
import { RACE, COSMETICS, GIFT_MAX_COST, PRESENCE, TTS, VOICE } from './config.js';
import { MAPS } from '../public/shared/maps.js';
import { createBotTicker } from './bots.js';
import { createTts, speakableName } from './tts.js';
import { startSimulator } from './simulator.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const THREE_DIR = path.join(ROOT, 'node_modules', 'three', 'build'); // Three.js servido en local (sin CDN)
const DATA_DIR = path.join(ROOT, 'data');
const STATS_FILE = path.join(DATA_DIR, process.argv.includes('--sim') ? 'stats-sim.json' : 'stats.json'); // el simulador no ensucia tu historial real
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; } };
function writeJson(file, data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1'; // sólo accesible desde tu PC

const args = process.argv.slice(2);
const simOnly = args.includes('--sim');
const username = args.find((a) => !a.startsWith('--'))?.replace(/^@/, '');

if (!simOnly && !username) {
  console.log('Uso:\n  npm start -- <tu_usuario_tiktok>\n  npm run sim');
  process.exit(1);
}

// ---------- Estadísticas persistentes ----------
let statsDirty = false;
function saveStats() {
  if (!statsDirty) return;
  statsDirty = false;
  const s = game.stats;
  const crowns = Object.fromEntries(Object.entries(s.crowns).sort((a, b) => b[1] - a[1]).slice(0, 200));
  writeJson(STATS_FILE, { ...s, crowns });
}

// ---------- Voz ----------
const tts = await createTts();
let voiceBusyUntil = 0;
let lowPriorityPending = false;
function speakText(text) {
  return tts.say(text).then((id) => {
    if (!id) return false;
    voiceBusyUntil = Math.max(Date.now(), voiceBusyUntil) + tts.durationMs(id) + 400;
    broadcast({ type: 'speak', url: `/tts/${id}.wav`, text });
    return true;
  });
}
const voiceFree = () => !lowPriorityPending && !tts.pending && Date.now() >= voiceBusyUntil;
const fill = (phrase, vars) => phrase.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

function thank(name) { speakText(fill(TTS.giftPhrase, { name: speakableName(name) })); }

const announcer = new Announcer({
  voiceFree,
  settings: () => game.settings,
  speak: (kind, arg) => {
    lowPriorityPending = true;
    const variant = kind === 'idle' ? arg % VOICE.idlePhrases.length : null;
    const text = kind === 'welcome' ? fill(VOICE.welcomePhrase, { name: speakableName(arg) }) : VOICE.idlePhrases[variant];
    speakText(text).finally(() => { lowPriorityPending = false; });
    if (kind === 'idle') broadcast({ type: 'effect', effect: { kind: 'idlePrompt', variant, text } });
  },
});

// ---------- Juego ----------
const sockets = new Set();
// Cada mensaje va sólo a quien lo usa: el panel no necesita efectos ni posiciones, y el overlay no necesita ajustes.
const ROUTE = { status: 'control', settings: 'control', players: 'overlay', effect: 'overlay', sound: 'overlay', speak: 'overlay', ranking: 'overlay' };
function broadcast(msg, only = ROUTE[msg.type]) {
  let raw = null; // sólo se serializa si hay alguien que lo reciba
  for (const ws of sockets) {
    if (ws.readyState !== 1 || (only && ws.role !== only)) continue;
    ws.send(raw ??= JSON.stringify(msg));
  }
}
function connected(role) {
  for (const ws of sockets) if (ws.role === role && ws.readyState === 1) return true;
  return false;
}

function onGameEffect(effect) {
  const voice = game?.settings.eventVoice;
  switch (effect.kind) {
    case 'gift': thank(effect.user); break;
    case 'results': {
      statsDirty = true;
      sendRanking(broadcast); // el top 5 de ganadores ya incluye esta carrera
      const w = effect.podium?.[0];
      if (voice && w) speakText(fill(VOICE.winPhrase, { name: speakableName(w.name), map: effect.mapName }));
      break;
    }
    case 'lobby': if (voice && game) speakText(fill(VOICE.mapPhrase, { map: effect.mapName })); break;
  }
  broadcast({ type: 'effect', effect });
}

let game = null;
game = new Game({ stats: readJson(STATS_FILE), settings: readJson(SETTINGS_FILE), onEffect: (e) => onGameEffect(e) });

let source = { mode: simOnly ? 'sim' : 'live', status: simOnly ? 'sim' : 'starting', detail: '' };
const onEvent = (ev) => {
  if (ev.type === 'viewers') { game.setViewers(ev.count, ev.top); return; } // no es una interacción
  if (ev.type === 'member') {
    const name = safeName(ev.user?.name);
    if (name !== 'anónimo') announcer.onMember(name); // nombres bloqueados no se dicen en voz alta
  } else {
    announcer.onInteraction();
  }
  game.handle(ev); // entrar al live o interactuar = tu frijolito entra a la carrera
};

// ---------- Bots ----------
const botTicker = createBotTicker({ settings: () => game.settings, act: () => game.botAct() });

const statusMsg = () => ({ type: 'status', source, sim: !!sim, voice: tts.state.note, real: game.realRunners(), runners: game.race.beans.size, viewers: game.viewerCount() });
const setStatus = (s) => {
  source = { ...source, ...s };
  console.log(`[tiktok] ${s.status}: ${s.detail ?? ''}`);
  broadcast(statusMsg());
};

let sim = null;
function setSim(on) {
  if (on && !sim) sim = startSimulator({ onEvent });
  if (!on && sim) { sim.stop(); sim = null; }
  broadcast(statusMsg());
}

let live = null;
if (simOnly) {
  setSim(true);
} else {
  const { startTikTok } = await import('./tiktok.js');
  live = startTikTok(username, { onEvent, onStatus: setStatus });
}

const sendPlayers = (target = broadcast) => target({ type: 'players', players: game.playersInfo() });
// El juego avanza a 20 Hz. El estado se envía:
//  · al overlay, a 20 Hz mientras algo se mueve; si todo está quieto (salida, podio, pausa), a 5 Hz
//    o en cuanto cambia algo (fase, pausa, pista, entra o sale un frijolito);
//  · al panel de control, 4 veces por segundo y sin posiciones (no las usa);
//  · a nadie si no hay nadie conectado (ni siquiera se construye).
const CALM_STATE_MS = 200;
const CONTROL_STATE_MS = 250;
let lastOverlayAt = 0, lastControlAt = 0, lastKey = '';
setInterval(() => {
  game.tick();
  const overlay = connected('overlay');
  const dirty = game.playersDirty;
  if (dirty && overlay) sendPlayers();
  const control = connected('control');
  if (!overlay && !control) return;
  const now = Date.now();
  const key = `${game.phase}|${game.paused}|${game.mapIndex}|${game.race.beans.size}`;
  const changed = key !== lastKey;
  lastKey = key;
  const toOverlay = overlay && (!game.calm || changed || dirty || now - lastOverlayAt >= CALM_STATE_MS);
  const toControl = control && (changed || now - lastControlAt >= CONTROL_STATE_MS);
  if (!toOverlay && !toControl) return;
  const state = game.snapshot();
  if (toOverlay) { lastOverlayAt = now; broadcast({ type: 'state', state }, 'overlay'); }
  if (toControl) {
    lastControlAt = now;
    const { beans, top, podium, ...light } = state;
    broadcast({ type: 'state', state: light }, 'control');
  }
}, 50);
setInterval(() => announcer.tick(), 250);
setInterval(() => botTicker.tick(), 100);
setInterval(() => game.syncBots(), 1000);
setInterval(() => broadcast(statusMsg()), 2000);
setInterval(saveStats, 10_000);

// ---------- HTTP estático ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  const clip = p.match(/^\/tts\/(\d+)\.wav$/);
  if (clip) {
    const buf = tts.get(clip[1]);
    if (!buf) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
    res.end(buf);
    return;
  }
  if (p === '/') p = '/overlay.html';
  if (p === '/control') p = '/control.html';
  let base = PUBLIC;
  if (p.startsWith('/vendor/three/')) { base = THREE_DIR; p = p.slice('/vendor/three'.length); }
  const file = path.join(base, path.normalize(p));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('No encontrado'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': base === THREE_DIR ? 'max-age=86400' : 'no-store' });
    res.end(buf);
  });
});

// Si cambia (servidor reiniciado), el overlay y el panel se recargan solos.
const SERVER_ID = `${process.pid}-${Date.now()}`;

// ---------- WebSocket ----------
let audio = { volume: 0.7, muted: false };
const SOUND_NAMES = new Set(['pop', 'boing', 'bubble', 'sparkle', 'share', 'follow', 'bonk', 'splash', 'finish', 'countdown', 'go', 'win', 'whistle', 'applause']);

const allowedOrigins = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
const wss = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient: ({ origin }) => !origin || allowedOrigins.has(origin), // evita que otras webs controlen el juego
});

const sendSettings = (target) => target({
  type: 'settings', settings: game.settings, maps: MAPS.map((m) => m.name),
  presence: { visitorOptions: PRESENCE.visitorOptions, idleOptions: PRESENCE.idleOptions },
  catalog: COSMETICS.map(({ id, name, icon, ms, min, on }) => ({ id, name, icon, ms, defaultMin: min, defaultOn: on !== false })), giftMaxCost: GIFT_MAX_COST,
});
// Efectos de regalo activos (con su coste ajustado) para la barra del overlay y los botones de prueba.
const sendRanking = (target) => target({ type: 'ranking', ranking: game.topWinners(5), show: game.settings.showRanking });
const sendCosmetics = (target) => target({ type: 'cosmetics', cosmetics: activeCosmetics(game.settings.gifts), likeGiant: game.settings.likeGiant });

wss.on('connection', (ws, req) => {
  // El panel se conecta a /ws?role=control; cualquier otro cliente es un overlay.
  ws.role = new URL(req.url, 'http://localhost').searchParams.get('role') === 'control' ? 'control' : 'overlay';
  sockets.add(ws);
  lastKey = ''; // el siguiente tick envía el estado al momento
  const send = (m) => ws.send(JSON.stringify(m));
  send({ type: 'config', race: RACE, serverId: SERVER_ID });
  send({ type: 'audio', ...audio });
  sendCosmetics(send);
  if (ws.role === 'control') { send(statusMsg()); sendSettings(send); }
  else { sendPlayers(send); sendRanking(send); }
  ws.on('close', () => sockets.delete(ws));
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type !== 'control') return;
    switch (msg.action) {
      case 'pause': game.setPaused(msg.on ?? !game.paused); break;
      case 'skip': game.skip(); break;
      case 'map': game.selectMap(Number(msg.index)); break;
      case 'settings': {
        const s = game.setSettings({
          autoRestart: msg.autoRestart, bubbles: msg.bubbles, joinOnEnter: msg.joinOnEnter,
          welcomeVoice: msg.welcomeVoice, idleVoice: msg.idleVoice, eventVoice: msg.eventVoice,
          bots: msg.bots, botLevel: msg.botLevel,
          visitorMin: msg.visitorMin, idleMin: msg.idleMin, viewerCap: msg.viewerCap,
          gifts: msg.gifts, likeGiant: msg.likeGiant, commentBoost: msg.commentBoost, podiumRewards: msg.podiumRewards, showRanking: msg.showRanking,
        });
        writeJson(SETTINGS_FILE, s);
        console.log(`[partida] reinicio: ${s.autoRestart ? 'automático' : 'manual'} · globitos: ${s.bubbles ? 'sí' : 'no'} · bots: ${s.bots ? s.botLevel : 'no'}`);
        sendSettings(broadcast);
        if (msg.gifts || msg.likeGiant !== undefined) sendCosmetics(broadcast);
        if (msg.showRanking !== undefined) sendRanking(broadcast); // el overlay lo muestra u oculta al momento
        broadcast(statusMsg());
        break;
      }
      case 'sim': setSim(!!msg.on); break;
      case 'audio':
        audio = {
          volume: Math.max(0, Math.min(1, Number(msg.volume ?? audio.volume))),
          muted: msg.muted ?? audio.muted,
        };
        broadcast({ type: 'audio', ...audio });
        break;
      case 'testVoice': thank(String(msg.user || 'tester').slice(0, 30)); break;
      case 'testSound':
        if (SOUND_NAMES.has(msg.name)) broadcast({ type: 'sound', name: msg.name });
        break;
      case 'resetStats': game.resetStats(); statsDirty = true; sendRanking(broadcast); break;
      case 'inject': {
        // Evento manual desde el panel para pruebas.
        const name = String(msg.user || 'tester').slice(0, 30);
        const base = { user: { id: 'manual-' + name, name: '@' + name.replace(/^@/, '') } };
        if (msg.event === 'member') onEvent({ ...base, type: 'member' });
        if (msg.event === 'chat') onEvent({ ...base, type: 'chat', text: String(msg.text ?? '').slice(0, 200) });
        if (msg.event === 'like') onEvent({ ...base, type: 'like', count: 15 });
        if (msg.event === 'follow') onEvent({ ...base, type: 'follow' });
        if (msg.event === 'share') onEvent({ ...base, type: 'share' });
        if (msg.event === 'gift') {
          const d = Math.round(Number(msg.diamonds));
          const diamonds = Number.isFinite(d) ? Math.max(0, Math.min(GIFT_MAX_COST, d)) : 1;
          onEvent({ ...base, type: 'gift', diamonds, giftName: 'Regalo de prueba' });
        }
        break;
      }
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`\n  🫘 Gomi Rush`);
  console.log(`  Overlay (OBS / LIVE Studio): http://localhost:${PORT}/`);
  console.log(`  Panel de control:            http://localhost:${PORT}/control`);
  console.log(`  Modo: ${simOnly ? 'simulador' : 'live @' + username}\n`);
});

function shutdown() {
  statsDirty = true;
  try { saveStats(); } catch (e) { console.error(e); }
  live?.stop();
  sim?.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
