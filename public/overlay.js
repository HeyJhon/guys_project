// Overlay "Gomi Rush": recibe el estado del servidor y dibuja la carrera en 3D (Three.js).
// Parámetros de URL: ?top=0 (sin el top 5 de ganadores)  ?bg=transparent  ?names=0 (sin etiquetas)  ?bubbles=0  ?acts=0 (laterales)  ?gifts=0 (barra de regalos)  ?sound=0  ?quality=low
//                    ?fps=60 (por defecto 30)  ?scale=0.75 (resolución del 3D, 0.5-1)
import * as THREE from 'three';
import { MAPS } from '/shared/maps.js';
import { World } from '/world.js';
import { makeBean, setCosmetic, animateBean, likeReact, disposeBean } from '/beans.js';
import { Particles } from '/particles.js';
import { play, speak, setVolume, setEnabled, isBlocked, unlock } from '/sounds.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const showNames = params.get('names') !== '0';
const showBubbles = params.get('bubbles') !== '0';
const lowQuality = params.get('quality') === 'low';
// TikTok emite a 30 fps: dibujar a 60 gasta el doble de GPU sin que se vea en el live.
const fpsCap = Math.max(10, Math.min(60, Number(params.get('fps')) || 30));
// Resolución interna del 3D (el HUD siempre va a 1080x1920): 0.75 = 44 % menos píxeles.
const renderScale = Math.max(0.5, Math.min(1, Number(params.get('scale')) || 1));
if (params.get('acts') === '0' || params.get('howto') === '0') { $('#left').classList.add('hidden'); $('#right').classList.add('hidden'); }
if (params.get('gifts') === '0') $('#giftbar').classList.add('hidden');
const showRanking = params.get('top') !== '0';
const transparent = params.get('bg') === 'transparent';
if (transparent) document.body.classList.add('transparent');

// ---------- Escalado 1080x1920 ----------
const stage = $('#stage');
function fit() { stage.style.transform = `translate(-50%, -50%) scale(${Math.min(innerWidth / 1080, innerHeight / 1920)})`; }
addEventListener('resize', fit);
fit();

// ---------- Sonido ----------
setEnabled(params.get('sound') !== '0');
function checkAudio() { if (params.get('sound') !== '0') $('#audio-hint').classList.toggle('hidden', !isBlocked()); }
addEventListener('pointerdown', () => unlock().then(checkAudio));
setTimeout(checkAudio, 500);

// ---------- Three.js ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: !lowQuality, alpha: transparent });
renderer.setPixelRatio(1);
renderer.setSize(Math.round(1080 * renderScale), Math.round(1920 * renderScale), false); // el CSS lo estira a 1080x1920
renderer.shadowMap.enabled = !lowQuality;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1080 / 1920, 0.5, 400);
scene.add(new THREE.HemisphereLight('#fff4fb', '#ffd0e4', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); // 4 veces menos píxeles de sombra que 2048 (con PCF apenas se nota)
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const world = new World(scene);
const particles = new Particles(scene, renderScale);
const W = (z) => -z;

// ---------- Estado ----------
let S = null;            // último estado
let stateAt = 0;         // cuándo llegó (performance.now)
let mapIndex = -1;
let cosmeticsCfg = [];
let likeGiantCfg = 0; // likes para ser Gigante (0 = desactivado)
const players = new Map(); // n -> info
const beans = new Map();   // n -> { mesh, prev, cur, state, tag, bubble }
const focus = new THREE.Vector3(0, 0, 0);
const camPos = new THREE.Vector3(0, 14, 16);
const now = () => performance.now() / 1000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const restartAnim = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

// El estado llega 20 veces por segundo, pero el HUD casi nunca cambia: sólo se toca el DOM si el valor es otro.
// (Estos elementos se escriben únicamente a través de estas funciones, así la caché siempre es fiel.)
const els = new Map();
const el$ = (s) => { let e = els.get(s); if (!e) { e = $(s); els.set(s, e); } return e; };
const domLast = new Map();
const changed = (key, v) => { if (domLast.get(key) === v) return false; domLast.set(key, v); return true; };
const setText = (s, v) => { if (changed(s + '|t', v)) el$(s).textContent = v; };
const setHtml = (s, v) => { if (changed(s + '|h', v)) el$(s).innerHTML = v; };
const setStyle = (s, prop, v) => { if (changed(s + '|s|' + prop, v)) el$(s).style[prop] = v; };
const setClass = (s, cls, on) => { if (changed(s + '|c|' + cls, on)) el$(s).classList.toggle(cls, on); };

// ---------- Frijolitos ----------
function beanFor(n) {
  let b = beans.get(n);
  if (b) return b;
  const info = players.get(n);
  if (!info) return null;
  const mesh = makeBean(info);
  scene.add(mesh);
  b = { n, mesh, prev: null, cur: null, state: 0, tag: null, bubble: null, lastY: 0, born: now() };
  beans.set(n, b);
  if (showNames) {
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.innerHTML = `<div class="name${info.bot ? ' bot' : ''}"><i style="background:${info.color}"></i><span></span></div>`;
    tag.querySelector('span').textContent = info.name;
    $('#tags').appendChild(tag);
    b.tag = tag;
  }
  return b;
}

function removeBean(n, poof = true) {
  const b = beans.get(n);
  if (!b) return;
  if (poof && b.cur) particles.spawn(b.cur.x, b.cur.y + 1, W(b.cur.z), { n: 20, colors: ['#ffffff', '#ffd6e8'], speed: 3, up: 1, gravity: 0 });
  scene.remove(b.mesh);
  disposeBean(b.mesh);
  b.tag?.remove();
  beans.delete(n);
}

function showBubble(n, text, ms) {
  const b = beanFor(n);
  if (!b?.tag || !showBubbles) return;
  b.bubble?.remove();
  const el = document.createElement('div');
  el.className = 'bubble';
  el.textContent = text; // siempre como texto, nunca HTML
  b.tag.prepend(el);
  b.bubble = el;
  setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.remove(); if (b.bubble === el) b.bubble = null; }, 400); }, ms);
}

// ---------- HUD ----------
function toast(icon, title, sub = '', cls = '', ms = 3800) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + cls;
  el.innerHTML = `<div class="ic">${icon}</div><div class="tx"><span></span>${sub ? '<small></small>' : ''}</div>`;
  el.querySelector('span').textContent = title;
  if (sub) el.querySelector('small').textContent = sub;
  box.prepend(el);
  while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 500); }, ms);
}

const MEDALS = ['🥇', '🥈', '🥉', '4', '5'];
function renderRanking(list, show = true) {
  const rows = showRanking && show ? list.slice(0, 5) : []; // ?top=0 lo quita siempre; el panel lo muestra u oculta
  setClass('#ranking', 'hidden', !rows.length);
  setHtml('#rk-list', rows.map((r, i) => `<div class="rk${i === 0 ? ' first' : ''}"><div class="rk-nm">${MEDALS[i]} ${esc(r.name)}</div><div class="rk-w">👑 ${r.wins}</div></div>`).join(''));
}

function renderGiftCards() {
  const card = (c) => `<div class="gift" data-c="${c.id}"><div class="cost"><i>🎁</i>${c.min}</div><div class="icon">${c.icon}</div>${esc(c.name)}</div>`;
  // Tarjeta de likes: "❤️ 30 = Gigante"
  const likeCard = likeGiantCfg ? `<div class="gift like-card" data-c="likeGiant"><div class="cost"><i>❤️</i>${likeGiantCfg}</div><div class="icon">🫧</div>Gigante</div>` : '';
  $('#gifts').innerHTML = likeCard + cosmeticsCfg.map(card).join('');
  $('#giftbar').classList.toggle('empty', !cosmeticsCfg.length && !likeGiantCfg); // sin efectos activos, sin barra
}

function renderLeaders(st) {
  setHtml('#leaders', st.top.map((n, i) => {
    const p = players.get(n);
    return `<div class="leader"><div class="pos">${i + 1}</div><div class="col" style="background:${p?.color ?? '#ccc'}"></div><div class="nm">${esc(p?.name ?? '…')}</div></div>`;
  }).join(''));
}

let lastCount = null;
function renderHud(st) {
  const map = MAPS[st.mapIndex];
  setText('#map-name', map.name);
  setText('#map-sub', st.phase === 'race' || st.phase === 'results'
    ? `${st.finished} / ${st.quota} en la meta`
    : `${st.runners} corredor${st.runners === 1 ? '' : 'es'} en la salida`);
  const pct = `${(Math.max(0, Math.min(1, st.leaderZ / map.length)) * 100).toFixed(1)}%`;
  setStyle('#bar-fill', 'width', pct);
  setStyle('#bar-head', 'left', pct);
  setStyle('#bar-head', 'background', players.get(st.top[0])?.color ?? '#c7b8ff');
  setText('#runners', `👥 ${st.runners}${st.waiting ? ` · ⏳ ${st.waiting}` : ''}`);
  setClass('#paused', 'hidden', !st.paused);
  setClass('#pause', 'on', !!st.paused);
  if (typeof st.likes === 'number' && st.likes !== counts.like) bump('like', st.likes - counts.like);
  renderLeaders(st);

  // Centro: presentación de la pista, cuenta atrás, ¡YA!
  if (st.phase === 'lobby') {
    setClass('#center', 'hidden', false);
    setText('#center-title', map.name);
    if (!st.runners) {
      setText('#center-sub', 'Esperando corredores… ¡entra al live para correr!');
      setText('#center-count', '');
    } else {
      const secs = Math.ceil(st.countdownMs / 1000);
      setText('#center-sub', secs > 3 ? '¡Entra al live y tu frijolito sale a correr!' : '¡Preparados!');
      const txt = secs <= 3 ? String(secs) : '';
      if (txt !== lastCount) {
        lastCount = txt;
        setText('#center-count', txt);
        if (txt) { restartAnim(el$('#center-count'), 'pop'); play('countdown'); }
      }
    }
  } else if (st.phase === 'race' && st.t < 1.2) {
    setClass('#center', 'hidden', false);
    setText('#center-sub', '');
    if (lastCount !== 'go') { lastCount = 'go'; setText('#center-count', '¡YA!'); restartAnim(el$('#center-count'), 'pop'); }
  } else {
    setClass('#center', 'hidden', true);
    lastCount = null;
  }
  // Aviso de la próxima carrera: sólo mientras se forma la salida (no durante el podio), hasta que la cuenta atrás de 3 s toma el centro
  const nr = st.nextRaceMs;
  const showNext = typeof nr === 'number' && nr > 3000 && st.phase === 'lobby';
  setClass('#next-race', 'hidden', !showNext);
  if (showNext) {
    const secs = Math.ceil(nr / 1000);
    setText('#nr-unit', secs === 1 ? 'segundo' : 'segundos');
    if (changed('#nr-secs|n', secs)) { el$('#nr-secs').textContent = secs; restartAnim(el$('#nr-secs'), 'tick'); }
  } else domLast.delete('#nr-secs|n');
  // Podio
  setClass('#podium', 'hidden', st.phase !== 'results');
  if (st.phase === 'results') {
    renderPodium(st.podium ?? [], map.name); // también si el overlay se recarga en el podio
    const secs = st.resultsLeftMs !== null ? Math.ceil(st.resultsLeftMs / 1000) : null;
    setText('#pod-next', secs !== null ? `Siguiente pista: ${MAPS[(st.mapIndex + 1) % MAPS.length].name}` : 'Esperando al streamer…'); // los segundos van en el aviso grande
  }
}

function renderPodium(podium, mapName) {
  setText('#pod-map', mapName);
  const win = podium[0];
  setText('#pod-win', win ? `¡Ganó ${win.name}!` : '¡Carrera terminada!');
  setHtml('#pod-list', podium.map((p, i) => `<div class="pl"><b>${['🥇', '🥈', '🥉'][i]}</b><i style="background:${players.get(p.n)?.color ?? '#ccc'}"></i><span>${esc(p.name)}</span>${p.reward ? `<em title="${esc(p.reward.name)}">${p.reward.icon}</em>` : ''}</div>`).join(''));
}

// ---------- Tarjetas de interacción (laterales) ----------
const counts = { join: 0, like: 0, chat: 0, share: 0 };
function bump(kind, by = 1) {
  counts[kind] += by;
  const el = $('#n-' + kind);
  if (el) el.textContent = counts[kind] >= 10000 ? Math.round(counts[kind] / 1000) + 'k' : counts[kind];
  const card = $('#act-' + kind);
  if (card && throttle('card-' + kind, 250)) restartAnim(card, 'flash');
}

/** Centro de un elemento del HUD en coordenadas del escenario (1080x1920), aunque esté escalado. */
function stagePoint(el) {
  const r = el.getBoundingClientRect(), s = stage.getBoundingClientRect();
  const k = s.width / 1080;
  return { x: (r.left + r.width / 2 - s.left) / k, y: (r.top + r.height / 2 - s.top) / k };
}

// Corazones que salen del botón de likes y vuelan hasta el frijolito: al llegar, salta.
let hearts = [];
const MAX_HEARTS = 30;
const heartPool = []; // elementos ❤️ ya creados, listos para volver a usarse
let heartFrom = null; // posición del botón de likes (sólo cambia si cambia el tamaño de la ventana)
addEventListener('resize', () => { heartFrom = null; });
function freeHeart(h) { h.el.style.opacity = '0'; heartPool.push(h.el); }
function sendHearts(n, count, shots = 1) {
  const b = beans.get(n);
  if (!b) return;
  const likeIc = $('#act-like .ic');
  if (hearts.length >= MAX_HEARTS || $('#left').classList.contains('hidden') || !likeIc) { heartArrive(n, count); return; } // demasiados: reacción directa
  const from = heartFrom ?? (heartFrom = stagePoint(likeIc));
  for (let i = 0; i < shots; i++) {
    let el = heartPool.pop();
    if (!el) {
      el = document.createElement('div');
      el.className = 'fly-heart';
      el.textContent = '❤️';
      el.style.opacity = '0';
      el$('#fx').appendChild(el);
    }
    hearts.push({ el, n, count: i === shots - 1 ? count : 0, from, start: now() + i * 0.12, dur: 0.7 + Math.random() * 0.15, bend: (Math.random() - 0.5) * 300, last: null });
  }
}
function heartArrive(n, count) {
  const b = beans.get(n);
  if (!b?.cur) return;
  likeReact(b.mesh, Math.max(1, count));
  const p = b.mesh.position;
  particles.spawn(p.x, p.y + 1.4, p.z, { n: Math.min(16, 5 + count), colors: ['#ff5d8f', '#ffb3d1', '#ffffff'], speed: 3, up: 3, size: 0.35, life: 0.8, gravity: 2 });
  if (throttle('like', 120)) play('boing');
}
function updateHearts() {
  if (!hearts.length) return;
  const t = now();
  hearts = hearts.filter((h) => {
    const b = beans.get(h.n);
    let target = h.last;
    if (b?.cur) {
      tmp.copy(b.mesh.position); tmp.y += 1.3;
      tmp.project(camera);
      if (tmp.z < 1) target = { x: (tmp.x * 0.5 + 0.5) * 1080, y: (-tmp.y * 0.5 + 0.5) * 1920 };
    }
    if (!target) { freeHeart(h); return false; }
    h.last = target;
    const k = (t - h.start) / h.dur;
    if (k < 0) return true; // aún no sale (sigue oculto)
    if (k >= 1) {
      freeHeart(h);
      if (h.count) heartArrive(h.n, h.count);
      else { const bb = beans.get(h.n); if (bb) likeReact(bb.mesh, 1); }
      return false;
    }
    // Curva: sale del botón, sube un poco y entra al juego hasta la cabeza del frijolito
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const cx = (h.from.x + target.x) / 2 + h.bend, cy = Math.min(h.from.y, target.y) - 220;
    const x = (1 - e) * (1 - e) * h.from.x + 2 * (1 - e) * e * cx + e * e * target.x;
    const y = (1 - e) * (1 - e) * h.from.y + 2 * (1 - e) * e * cy + e * e * target.y;
    const sc = 1.3 - 0.6 * k + Math.sin(k * Math.PI) * 0.3;
    h.el.style.opacity = '1';
    h.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${sc}) rotate(${Math.sin(k * 12) * 12}deg)`;
    return true;
  });
}

// ---------- Mensajes del servidor ----------
function onPlayers(list) {
  const seen = new Set();
  for (const p of list) {
    seen.add(p.n);
    const old = players.get(p.n);
    players.set(p.n, p);
    const b = beans.get(p.n);
    if (b) {
      if (old && old.name !== p.name && b.tag) b.tag.querySelector('span').textContent = p.name;
      setCosmetic(b.mesh, p.cosmetic, p.color);
      b.tag?.querySelector('.name').classList.toggle('me-gift', !!p.cosmetic);
    }
  }
  for (const n of [...players.keys()]) if (!seen.has(n)) players.delete(n);
}

function onState(st) {
  if (st.mapIndex !== mapIndex) {
    mapIndex = st.mapIndex;
    world.build(MAPS[mapIndex]);
  }
  const present = new Set();
  const a = st.beans;
  for (let i = 0; i < a.length; i += 5) {
    const n = a[i];
    present.add(n);
    const b = beanFor(n);
    if (!b) continue;
    const cur = { x: a[i + 1] / 100, y: a[i + 2] / 100, z: a[i + 3] / 100 };
    // Saltos grandes (reaparición, nueva carrera): sin interpolar
    const jump = !b.cur || Math.abs(cur.z - b.cur.z) > 5 || Math.abs(cur.x - b.cur.x) > 5;
    b.prev = jump ? cur : renderPos(b);
    b.cur = cur;
    b.state = a[i + 4];
    if (!b.cosmeticSet) { const p = players.get(n); setCosmetic(b.mesh, p?.cosmetic, p?.color); b.cosmeticSet = true; }
  }
  for (const n of [...beans.keys()]) if (!present.has(n)) removeBean(n, true);
  S = st;
  stateAt = performance.now();
  renderHud(st);
}

function renderPos(b) {
  if (!b.cur) return { x: 0, y: 0, z: 0 };
  if (!b.prev) return b.cur;
  const k = Math.min(1, (performance.now() - stateAt) / 50);
  return { x: b.prev.x + (b.cur.x - b.prev.x) * k, y: b.prev.y + (b.cur.y - b.prev.y) * k, z: b.prev.z + (b.cur.z - b.prev.z) * k };
}

const lastPlayed = {};
const throttle = (k, ms) => { const t = performance.now(); if (lastPlayed[k] && t - lastPlayed[k] < ms) return false; lastPlayed[k] = t; return true; };

function onEffect(e) {
  const b = e.n !== undefined ? beanFor(e.n) : null;
  const at = b?.cur ? [b.cur.x, b.cur.y, W(b.cur.z)] : null;
  switch (e.kind) {
    case 'join':
      if (at) particles.spawn(at[0], at[1] + 1, at[2], { n: 18, colors: [players.get(e.n)?.color ?? '#fff', '#ffffff'], speed: 4, up: 3 });
      if (!e.bot && throttle('joinToast', 1500)) toast('👋', `${e.user} entró a la carrera`, '', 'join', 2600);
      if (!e.bot) { play('pop'); bump('join'); }
      break;
    case 'leave': removeBean(e.n, true); break;
    case 'like':
      // Llega sólo el primer like de cada persona (o uno cada pocos segundos): el resto va en st.likes
      if (b) sendHearts(e.n, e.count); // el frijolito salta cuando le llega el corazón
      break;
    case 'boost':
      // Acelerón por comentar: soplo de aire y estela de velocidad mientras dura
      if (b) b.boostUntil = now() + e.ms / 1000;
      if (at) particles.spawn(at[0], at[1] + 0.4, at[2] + 0.8, { n: 16, colors: ['#ffffff', '#bfe9ff', '#62b6ff'], speed: 3, up: 1, size: 0.4, life: 0.6, gravity: 0 });
      break;
    case 'chat':
      bump('chat');
      showBubble(e.n, e.text, e.ms);
      if (!e.bot && throttle('chat', 150)) play('bubble');
      break;
    case 'gift': {
      toast(e.icon, e.user, e.cosmeticName, '', 4500);
      if (at) {
        particles.spawn(at[0], at[1] + 1, at[2], { n: 90, colors: ['#ffd34d', '#ff7aa8', '#62b6ff', '#8be08b', '#ffffff', '#d58cff'], speed: 7, up: 5, size: 0.45, life: 1.6, gravity: 4 });
        likeReact(b.mesh, 10);
      }
      const card = e.cosmetic && document.querySelector(`.gift[data-c="${e.cosmetic}"]`);
      if (card) restartAnim(card, 'flash');
      play('sparkle');
      setTimeout(() => play('applause'), 250);
      break;
    }
    case 'likeGiant': {
      const lc = document.querySelector('.gift[data-c="likeGiant"]');
      if (lc) restartAnim(lc, 'flash');
      toast(e.icon, e.user, `¡${e.likes} likes! ${e.cosmeticName}`, '', 3500);
      if (b) sendHearts(e.n, e.likes, 3); // vuelve el corazón al completar los likes
      if (at) {
        particles.spawn(at[0], at[1] + 1, at[2], { n: 60, colors: ['#ff5d8f', '#ffb3d1', '#ffffff', '#62b6ff'], speed: 6, up: 5, size: 0.45, life: 1.4, gravity: 4 });
        likeReact(b.mesh, 10);
      }
      play('sparkle');
      break;
    }
    case 'share':
      bump('share');
      toast('🔗', e.user, 'compartió el live', '', 3000);
      if (at) particles.spawn(at[0], at[1] + 1.5, at[2], { n: 50, colors: ['#ff7aa8', '#ffd34d', '#62b6ff', '#8be08b', '#d58cff'], speed: 6, up: 6, size: 0.35, life: 1.8, gravity: 7 });
      play('share');
      break;
    case 'follow':
      toast('💖', e.user, 'ahora te sigue', '', 3000);
      if (at) particles.spawn(at[0], at[1] + 1.5, at[2], { n: 30, colors: ['#ff5d8f', '#ff9fd6'], speed: 3, up: 4, size: 0.4, life: 1.4, gravity: 1 });
      play('follow');
      break;
    case 'hit':
      if (b) particles.spawn(e.x, e.y + 1, W(e.z), { n: 10, colors: ['#ffffff', '#ffe066'], speed: 5, up: 2, size: 0.3, life: 0.5, gravity: 3 });
      if (throttle('bonk', 90)) play('bonk');
      break;
    case 'respawn':
      if (at) particles.spawn(at[0], at[1] + 1, at[2], { n: 12, colors: ['#ffffff'], speed: 2, up: 1, gravity: 0 });
      break;
    case 'finish':
      if (at) particles.spawn(at[0], 2, at[2], { n: 40, colors: ['#ffd34d', '#ffffff', '#ff7aa8'], speed: 6, up: 6, size: 0.4, life: 1.5, gravity: 6 });
      play('finish');
      if (e.rank === 1) toast('🏁', `¡${e.user} llegó primero!`, '', '', 3500);
      break;
    case 'lobby': lastCount = null; break;
    case 'go': play('go'); break;
    case 'results':
      renderPodium(e.podium, e.mapName);
      play('win');
      break;
    case 'idlePrompt': toast('💡', e.text, '', 'join', 4500); break;
  }
}

// ---------- Bucle de dibujo ----------
// Opciones de las estelas: objetos fijos para no crear basura en cada frame.
const TRAIL = {
  sparkle: { n: 1, colors: ['#ffffff', '#ffe066'], speed: 0.4, up: 0.6, size: 0.35, life: 0.7, gravity: 0 },
  rocket: { n: 2, colors: ['#ffb43a', '#ff5d3a', '#fff4b0'], speed: 1, up: 0.3, size: 0.3, life: 0.45, gravity: -1 },
  boost: { n: 1, colors: ['#ffffff', '#bfe9ff', '#62b6ff'], speed: 0.2, up: 0, size: 0.3, life: 0.4, gravity: 0 },
  rainbow: ['#ff5d8f', '#ffb43a', '#ffe066', '#8be08b', '#62b6ff', '#9a7dff'].map((c) => ({ n: 1, colors: [c], speed: 0.3, up: 0.2, size: 0.7, life: 1.2, gravity: 0 })),
  crown: { n: 1, colors: ['#fff4b0', '#ffd34d', '#ffffff'], speed: 0.5, up: 0.8, size: 0.4, life: 0.8, gravity: 0 },
};
let frameN = 0;
const tmp = new THREE.Vector3();
let lastT = now();
const frameMs = 1000 / fpsCap;
let lastFrame = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  if (fpsCap < 60) {
    const elapsed = ts - lastFrame;
    if (elapsed < frameMs - 1) return; // todavía no toca: no se dibuja nada
    lastFrame = elapsed > frameMs * 4 ? ts : ts - (elapsed % frameMs);
  }
  try { draw(); } catch (e) { console.error(e); } // un error de dibujo nunca congela el overlay
}
function draw() {
  const clock = now();
  const dt = Math.min(0.05, clock - lastT);
  lastT = clock;
  const rate = Math.min(2, dt * 60); // 1 a 60 fps, 2 a 30 fps
  frameN += 1;
  if (!S) { renderer.render(scene, camera); return; }
  const map = MAPS[S.mapIndex];
  const live = S.phase === 'race' && !S.paused;
  const raceT = S.t + (live ? (performance.now() - stateAt) / 1000 : 0);
  world.update(raceT, clock);

  // Frijolitos
  let sumZ = 0, sumX = 0, cnt = 0;
  const order = [];
  for (const b of beans.values()) {
    if (!b.cur) continue;
    let p = renderPos(b);
    // En el podio, los 3 primeros suben a sus bloques (sólo visual: la carrera ya terminó)
    const place = S.phase === 'results' && S.podium ? S.podium.findIndex((x) => x.n === b.n) : -1;
    if (place >= 0 && world.podiumSpots) {
      const spot = world.podiumSpots[place];
      b.pod = b.pod ?? { ...p };
      b.pod.x += (spot.x - b.pod.x) * Math.min(1, dt * 4);
      b.pod.y += (spot.y - b.pod.y) * Math.min(1, dt * 4);
      b.pod.z += (spot.z - b.pod.z) * Math.min(1, dt * 4);
      if (Math.abs(b.pod.z - spot.z) > 30) Object.assign(b.pod, spot);
      p = b.pod;
    } else b.pod = null;
    b.mesh.position.set(p.x, p.y, W(p.z));
    // La cara mira hacia la meta: la cámara de salida y podio está delante, la de carrera detrás.
    // Los que ya llegaron se dan la vuelta para celebrar mirando a la cámara.
    const face = S.phase === 'race' && b.state === 4 ? Math.PI : 0;
    b.mesh.rotation.y += (face - b.mesh.rotation.y) * Math.min(1, dt * 6);
    animateBean(b.mesh, { state: b.state, dt, clock, lobby: S.phase === 'lobby', results: S.phase === 'results' });
    // Salpicadura al caer al mar
    if (b.lastY > -5.4 && p.y <= -5.4) {
      particles.spawn(p.x, -5.8, W(p.z), { n: 26, colors: [map.theme.sea, '#ffffff'], speed: 4, up: 6, size: 0.4, life: 0.9, gravity: 14 });
      if (throttle('splash', 120)) play('splash');
    }
    b.lastY = p.y;
    // Rastros de los efectos de regalo
    const c = b.mesh.userData.cosmetic?.id;
    // (las probabilidades son por frame: `rate` las ajusta para emitir lo mismo por segundo a 30 que a 60 fps)
    if (c === 'sparkle' && Math.random() < 0.5 * rate) particles.spawn(p.x + (Math.random() - 0.5) * 1.4, p.y + 0.4 + Math.random() * 1.6, W(p.z) + (Math.random() - 0.5), TRAIL.sparkle);
    if (c === 'rocket' && Math.random() < 0.8 * rate) particles.spawn(p.x, p.y + 0.05, W(p.z) + 0.4, TRAIL.rocket);
    if (b.boostUntil > clock && Math.random() < 0.8 * rate) particles.spawn(p.x + (Math.random() - 0.5) * 0.8, p.y + 0.3 + Math.random() * 0.9, W(p.z) + 0.7, TRAIL.boost);
    if (c === 'crown') {
      // Estela arcoíris gruesa y chispas doradas alrededor de la corona
      for (let i = 0; i < 2; i++) if (Math.random() < rate) particles.spawn(p.x + (i - 0.5) * 0.5, p.y + 0.6 + Math.random() * 0.5, W(p.z) + 0.6, TRAIL.rainbow[Math.floor(clock * 10 + i * 3) % 6]);
      if (Math.random() < 0.6 * rate) particles.spawn(p.x + (Math.random() - 0.5) * 1.6, p.y + 1.9 + Math.random() * 0.8, W(p.z) + (Math.random() - 0.5) * 1.2, TRAIL.crown);
    }
    if (b.state !== 3 && p.y > -2) {
      order.push({ b, z: p.z });
      if (b.state !== 4) { sumZ += p.z; sumX += p.x; cnt += 1; }
    }
  }

  // Cámara: sigue al grupo de cabeza (media del pelotón delantero)
  // Salida y podio: cámara DELANTE de los frijolitos, mirándolos de cara. Carrera: detrás y en alto.
  let fz, fx = 0, height = 19, back = 12, look = -7, front = false, lookY = 1.3;
  if (S.phase === 'lobby') { fz = -4; height = 7; back = -19; look = 0; front = true; }
  else if (S.phase === 'results') { fz = map.length + 9; height = 6; back = -17; look = 0; front = true; lookY = 3.6; }
  else {
    order.sort((x, y) => y.z - x.z);
    const head = order.slice(0, Math.max(3, Math.ceil(order.length * 0.4)));
    fz = head.length ? head.reduce((s, o) => s + o.z, 0) / head.length : (S.leaderZ || 0);
    fz = Math.min(map.length + 2, Math.max(0, fz));
    fx = head.length ? head.reduce((s, o) => s + o.b.mesh.position.x, 0) / head.length * 0.3 : 0;
  }
  tmp.set(fx, 0, W(fz));
  const snap = Math.abs(tmp.z - focus.z) > 25; // cambio de fase o de pista: corte directo, sin viaje largo
  focus.lerp(tmp, snap ? 1 : Math.min(1, dt * 2.2));
  camPos.lerp(tmp.set(focus.x * 0.6, height, focus.z + back), snap ? 1 : Math.min(1, dt * 2.2));
  camera.position.copy(camPos);
  camera.lookAt(focus.x, front ? lookY : 0.5, focus.z + look);
  sun.position.set(focus.x + 12, 30, focus.z + 10);
  sun.target.position.set(focus.x, 0, focus.z - 6);

  particles.update(dt);
  renderer.render(scene, camera);

  updateHearts();

  // Etiquetas y globitos sobre cada frijolito
  // Como mucho 30 veces por segundo (a 60 fps, un frame sí y otro no) y sólo si el valor cambió.
  if (showNames && (fpsCap <= 30 || frameN % 2 === 0)) {
    for (const b of beans.values()) {
      if (!b.tag || !b.cur) continue;
      const cid = b.mesh.userData.cosmetic?.id;
      const giant = cid === 'giant' ? 1.8 : 1;
      tmp.copy(b.mesh.position); tmp.y += 1.9 * giant + 0.3 + (cid === 'crown' ? 1.3 : 0); // con corona, el nombre va por encima
      const dist = tmp.distanceTo(camera.position);
      tmp.project(camera);
      const visible = tmp.z < 1 && tmp.x > -1.1 && tmp.x < 1.1 && tmp.y > -1.1 && tmp.y < 1.1 && b.mesh.position.y > -4;
      if (b.tagVisible !== visible) { b.tagVisible = visible; b.tag.style.display = visible ? '' : 'none'; }
      if (!visible) continue;
      const sx = (tmp.x * 0.5 + 0.5) * 1080, sy = (-tmp.y * 0.5 + 0.5) * 1920;
      const scale = Math.max(0.55, Math.min(1.15, 22 / dist));
      const tf = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
      if (b.tagTf !== tf) { b.tagTf = tf; b.tag.style.transform = tf; }
      const zi = 1000 - Math.round(dist * 5) + (b.bubble ? 500 : 0);
      if (b.tagZ !== zi) { b.tagZ = zi; b.tag.style.zIndex = String(zi); }
    }
  }
}
requestAnimationFrame(frame);

$('#pause').onclick = () => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'control', action: 'pause' }));

// ---------- Conexión ----------
let ws;
function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    switch (msg.type) {
      case 'config':
        if (window.__serverId && msg.serverId && msg.serverId !== window.__serverId) { location.reload(); return; }
        window.__serverId = msg.serverId;
        break;
      case 'cosmetics':
        cosmeticsCfg = msg.cosmetics;
        likeGiantCfg = msg.likeGiant ?? 0;
        renderGiftCards();
        break;
      case 'players': onPlayers(msg.players); break;
      case 'ranking': renderRanking(msg.ranking ?? [], msg.show !== false); break;
      case 'state': onState(msg.state); break;
      case 'effect': onEffect(msg.effect); break;
      case 'sound': play(msg.name); break;
      case 'speak': speak(msg.url); break;
      case 'audio': setVolume(msg.volume, msg.muted); break;
    }
  };
  ws.onclose = () => setTimeout(connect, 1500);
}
connect();
