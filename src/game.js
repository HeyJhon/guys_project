// Lógica del juego "Gomi Rush". Sin red ni disco: fácil de testear.
//
//  · Quien entra al live (o interactúa por primera vez) aparece como un frijolito en la salida.
//  · Los frijolitos corren solos: la carrera la deciden la física y la suerte.
//  · Likes, compartidos, follows y regalos SÓLO cambian cómo se ve tu frijolito.
//  · Comentar da un acelerón pequeño durante la carrera (COMMENT_BOOST), con límite por persona.
//  · Fases: lobby (cuenta atrás) -> race -> results (podio) -> siguiente pista.
import { MAPS } from '../public/shared/maps.js';
import { RACE, COSMETICS, GIFT_MAX_COST, LIKES, COMMENT_BOOST, PODIUM_REWARDS, BUBBLES, BOTS, PRESENCE, NAME_BLOCKLIST } from './config.js';
import { Race, STATE } from './race.js';

export const BOT_LEVELS = ['low', 'medium', 'high'];

// Paleta pastel y adornos: cada usuario tiene siempre el mismo aspecto (sale de su id)
export const COLORS = ['#ff7aa8', '#ffb35c', '#ffe066', '#8be08b', '#5fd4c4', '#62b6ff', '#9a7dff', '#d58cff', '#ff8f8f', '#7fdcff', '#c4e86b', '#ff9fd6'];
export const PATTERNS = ['solid', 'solid', 'dots', 'stripes', 'half', 'hearts'];
export const HATS = ['none', 'none', 'cap', 'bow', 'antenna', 'flower', 'party', 'beanie'];

export function hashStr(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}

/** Limpia el nombre para mostrarlo en pantalla. */
export function safeName(raw) {
  let name = String(raw ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, '').trim();
  if (!name) return 'anónimo';
  const lower = name.toLowerCase();
  if (NAME_BLOCKLIST.some((w) => w && lower.includes(w.toLowerCase()))) return 'anónimo';
  if (name.length > 18) name = name.slice(0, 17) + '…';
  return name;
}

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Texto del comentario para el globito: sin enlaces, sin palabras bloqueadas, corto. */
export function cleanComment(raw) {
  let text = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, '')
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '🔗')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (BUBBLES.blocklist.length) {
    text = text.split(' ').map((w) => (BUBBLES.blocklist.some((b) => b && fold(w).includes(fold(b))) ? '***' : w)).join(' ');
  }
  if ([...text].length > BUBBLES.maxChars) text = [...text].slice(0, BUBBLES.maxChars - 1).join('') + '…';
  return text;
}

/** Ajustes de regalos: { [id]: { on, min } } para cada efecto de COSMETICS. */
export function normalizeGifts(raw = {}) {
  return Object.fromEntries(COSMETICS.map((c) => {
    const r = raw?.[c.id] ?? {};
    const min = Math.round(Number(r.min));
    return [c.id, {
      on: typeof r.on === 'boolean' ? r.on : c.on !== false,
      min: Number.isFinite(min) && min >= 1 ? Math.min(min, GIFT_MAX_COST) : c.min,
    }];
  }));
}

function normalizeLikeGiant(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, LIKES.giantMax) : LIKES.giantEvery;
}

/** Efectos activos con su coste ajustado, de más barato a más caro. */
export function activeCosmetics(gifts = normalizeGifts()) {
  return COSMETICS
    .filter((c) => gifts[c.id]?.on)
    .map((c) => ({ ...c, min: gifts[c.id].min }))
    .sort((a, b) => a.min - b.min);
}

/** Efecto cosmético de un regalo según sus diamantes (null si no llega a ninguno activo). */
export function cosmeticFor(diamonds, list = activeCosmetics()) {
  let best = null;
  for (const c of list) if (diamonds >= c.min && (!best || c.min >= best.min)) best = c;
  return best;
}

export function normalizeSettings(raw = {}) {
  return {
    autoRestart: raw.autoRestart !== false,
    bubbles: raw.bubbles !== false,          // globitos con el texto de los comentarios
    joinOnEnter: raw.joinOnEnter !== false,  // entrar al live = entrar a la carrera
    welcomeVoice: raw.welcomeVoice !== false,
    idleVoice: raw.idleVoice !== false,
    eventVoice: raw.eventVoice !== false,
    bots: raw.bots === true,
    botLevel: BOT_LEVELS.includes(raw.botLevel) ? raw.botLevel : 'medium',
    visitorMin: PRESENCE.visitorOptions.includes(Number(raw.visitorMin)) ? Number(raw.visitorMin) : PRESENCE.visitorDefault,
    idleMin: PRESENCE.idleOptions.includes(Number(raw.idleMin)) ? Number(raw.idleMin) : PRESENCE.idleDefault,
    viewerCap: raw.viewerCap !== false,      // quitar frijolitos si hay más que espectadores reales en el live
    commentBoost: raw.commentBoost !== false, // comentar = acelerón pequeño
    podiumRewards: raw.podiumRewards !== false, // corona / globo / destellos para el podio
    showRanking: raw.showRanking !== false,  // mostrar en el overlay el top 5 histórico de ganadores
    gifts: normalizeGifts(raw.gifts),        // efectos de regalo: activo y coste en diamantes
    likeGiant: normalizeLikeGiant(raw.likeGiant), // likes para volverse Gigante (0 = nunca)
  };
}

export class Game {
  constructor({ now = () => Date.now(), random = Math.random, stats, settings, onEffect = () => {} } = {}) {
    this.now = now;
    this.random = random;
    this.onEffect = onEffect;
    this.settings = normalizeSettings(settings);
    this.stats = { races: 0, crowns: {}, ...(stats ?? {}) };
    this.players = new Map(); // id -> jugador
    this.byN = new Map();     // n (número corto) -> jugador
    this.nextN = 1;
    this.mapIndex = (this.stats.races ?? 0) % MAPS.length;
    this.paused = false;
    this.lastNow = now();
    this.playersDirty = true;
    this.likeTotal = 0; // likes recibidos desde que arrancó el servidor
    this.#enterLobby();
  }

  get map() { return MAPS[this.mapIndex]; }

  // ---------- Jugadores ----------

  /** Busca o crea el jugador. Los nuevos se apuntan a la carrera actual (o a la siguiente). */
  #player(rawUser) {
    let p = this.players.get(rawUser.id);
    const t = this.now();
    if (!p) {
      const h = hashStr(rawUser.id);
      p = {
        id: rawUser.id, n: this.nextN++, name: safeName(rawUser.name), bot: !!rawUser.bot,
        color: COLORS[h % COLORS.length], pattern: PATTERNS[(h >>> 4) % PATTERNS.length], hat: HATS[(h >>> 8) % HATS.length],
        lastSeen: t, joinedAt: t, interacted: false, cosmetic: null, lastBubbleAt: -Infinity,
      };
      this.players.set(p.id, p);
      this.byN.set(p.n, p);
      this.playersDirty = true;
      this.onEffect({ kind: 'join', n: p.n, user: p.name, bot: p.bot });
      this.#enlist(p);
    } else {
      if (rawUser.name && safeName(rawUser.name) !== p.name) { p.name = safeName(rawUser.name); this.playersDirty = true; }
      p.lastSeen = t;
      if (!this.race.beans.has(p.n)) this.#enlist(p);
    }
    return p;
  }

  /** Mete al jugador en la pista si hay sitio (en lobby o en plena carrera, desde la salida). */
  #enlist(p) {
    if (this.phase === 'results' || this.race.beans.has(p.n)) return;
    if (this.race.beans.size >= RACE.maxRunners) {
      if (p.bot) return;
      // Un real echa a un bot si la pista está llena
      const bot = [...this.race.beans.keys()].map((n) => this.byN.get(n)).find((x) => x?.bot);
      if (!bot) return;
      this.#removePlayer(bot);
    }
    this.race.add(p.n);
  }

  /** Quita al jugador y su frijolito (bot retirado o espectador que ya no está). */
  #removePlayer(p, reason = 'bot') {
    this.race.remove(p.n);
    this.players.delete(p.id);
    this.byN.delete(p.n);
    this.playersDirty = true;
    this.onEffect({ kind: 'leave', n: p.n, user: p.name, bot: p.bot, reason });
  }

  // ---------- Quién sigue en el live ----------

  /** Nº de espectadores que envía TikTok (y los ids de la lista de top, que seguro están). */
  setViewers(count, topIds = []) {
    const n = Number(count);
    if (!Number.isFinite(n) || n < 0) return;
    this.viewers = { count: n, top: new Set(topIds.map(String)), at: this.now() };
  }

  /**
   * Quita los frijolitos de quien probablemente ya se fue. Devuelve cuántos quitó.
   * No toca a nadie durante el podio (para no borrar a los ganadores mientras celebran).
   */
  prune() {
    if (this.phase === 'results') return 0;
    const t = this.now();
    const s = this.settings;
    let removed = 0;
    // 1) Tiempo sin señales
    for (const p of [...this.players.values()]) {
      if (p.bot) continue;
      const min = p.interacted ? s.idleMin : s.visitorMin;
      if (min && t - p.lastSeen > min * 60_000) { this.#removePlayer(p, p.interacted ? 'idle' : 'visitor'); removed += 1; }
    }
    // 2) Más frijolitos reales que espectadores en el live: sobran los menos probables de seguir ahí
    const v = this.viewers;
    if (s.viewerCap && v && v.count > 0 && t - v.at <= PRESENCE.viewersFreshMs) {
      const real = [...this.players.values()].filter((p) => !p.bot);
      let extra = real.length - v.count;
      if (extra > 0) {
        const candidates = real
          .filter((p) => !v.top.has(String(p.id)) && t - p.lastSeen > PRESENCE.graceMs)
          .sort((a, b) => (a.interacted - b.interacted) || (a.lastSeen - b.lastSeen)); // visitantes y más antiguos primero
        for (const p of candidates) {
          if (extra <= 0) break;
          this.#removePlayer(p, 'gone');
          removed += 1;
          extra -= 1;
        }
      }
    }
    return removed;
  }

  /**
   * Cuánto falta para que EMPIECE la siguiente carrera, para el aviso "Próxima carrera en N segundos".
   * Sólo mientras se forma la salida (no durante el podio): es la cuenta atrás de la salida.
   * null si no corre (podio, carrera, o salida sin corredores).
   */
  nextRaceMs() {
    if (this.phase !== 'lobby' || !this.race.beans.size) return null;
    return Math.max(0, RACE.lobbyMs - (this.now() - this.phaseAt));
  }

  /** Nº de espectadores que reportó TikTok (null si el dato es viejo o aún no ha llegado). */
  viewerCount() {
    const v = this.viewers;
    return v && this.now() - v.at <= PRESENCE.viewersFreshMs ? v.count : null;
  }

  /**
   * true si los frijolitos están quietos (pausa, podio, salida sin cuenta atrás cercana):
   * el servidor aprovecha para enviar el estado mucho menos a menudo.
   */
  get calm() {
    if (this.paused || this.phase === 'results') return true;
    if (this.phase !== 'lobby') return false;
    return !this.race.beans.size || RACE.lobbyMs - (this.now() - this.phaseAt) > 4_000;
  }

  realRunners() {
    let n = 0;
    for (const k of this.race.beans.keys()) if (!this.byN.get(k)?.bot) n += 1;
    return n;
  }

  // ---------- Bots ----------

  /** Ajusta los bots: llena la pista hasta el nivel elegido y se retiran si ya hay bastante gente. */
  syncBots() {
    const level = BOTS.levels[this.settings.botLevel] ?? BOTS.levels.medium;
    const enough = this.realRunners() >= BOTS.enoughUsers;
    const want = this.settings.bots && !enough ? level.bots : 0;
    const bots = [...this.players.values()].filter((p) => p.bot);
    if (bots.length > want) {
      for (const p of bots.slice(want)) this.#removePlayer(p);
    } else if (bots.length < want && this.phase !== 'results') {
      const used = new Set(bots.map((b) => b.id));
      for (let i = 0; bots.length < want && i < 60; i++) {
        const id = `bot-${i}`;
        if (used.has(id)) continue;
        const name = `🤖${BOTS.names[i % BOTS.names.length]}${i >= BOTS.names.length ? i : ''}`;
        bots.push(this.#player({ id, name, bot: true }));
      }
    }
  }

  /** Un bot al azar da likes o comenta (sólo efectos, como cualquiera). */
  botAct() {
    const bots = [...this.players.values()].filter((p) => p.bot && this.race.beans.has(p.n));
    if (!bots.length) return false;
    const b = bots[Math.floor(this.random() * bots.length)];
    const user = { id: b.id, name: b.name, bot: true };
    if (this.random() < BOTS.likeChance) this.handle({ type: 'like', user, count: 1 + Math.floor(this.random() * 8) });
    else this.handle({ type: 'chat', user, text: BOTS.phrases[Math.floor(this.random() * BOTS.phrases.length)] });
    return true;
  }

  // ---------- Eventos del live: SÓLO efectos visuales ----------

  handle(ev) {
    if (!ev?.user?.id) return;
    if (ev.type === 'member' && !this.settings.joinOnEnter) return;
    const p = this.#player(ev.user);
    const t = this.now();
    if (ev.type !== 'member') p.interacted = true; // interactuar = sigue aquí de verdad
    switch (ev.type) {
      case 'like': {
        const count = Math.max(1, Math.min(500, Number(ev.count) || 1));
        this.likeTotal += count; // el contador del overlay viaja en el estado, no en un efecto por like
        const every = this.settings.likeGiant;
        if (!every || p.bot) {
          // Sin Gigante por likes: como mucho un corazón cada cierto tiempo por frijolito
          if (t - (p.lastHeartAt ?? -Infinity) >= LIKES.heartEveryMs) {
            p.lastHeartAt = t;
            this.onEffect({ kind: 'like', n: p.n, count, bot: p.bot });
          }
          break;
        }
        p.likes = (p.likes ?? 0) + count;
        if (p.likes < every) {
          // Sólo se anima el primer like; después queda en suspenso hasta juntar los del Gigante
          if (!p.likeShown) { p.likeShown = true; this.onEffect({ kind: 'like', n: p.n, count, bot: p.bot }); }
          break;
        }
        p.likes %= every;
        p.likeShown = true;
        // No pisa un efecto de regalo que siga activo (sí alarga un Gigante): sólo el corazón.
        if (p.cosmetic && p.cosmetic.id !== 'giant') { this.onEffect({ kind: 'like', n: p.n, count: every, bot: p.bot }); break; }
        const giant = COSMETICS.find((c) => c.id === 'giant');
        p.cosmetic = { id: 'giant', until: Math.max(p.cosmetic?.until ?? 0, t + LIKES.giantMs) };
        this.playersDirty = true;
        this.onEffect({ kind: 'likeGiant', n: p.n, user: p.name, likes: every, icon: giant.icon, cosmeticName: giant.name, ms: LIKES.giantMs });
        break;
      }
      case 'chat': {
        // Acelerón por comentar (sólo personas reales, en carrera y con límite de frecuencia)
        if (this.settings.commentBoost && !p.bot && this.phase === 'race' && t - (p.lastBoostAt ?? -Infinity) >= COMMENT_BOOST.cooldownMs
          && this.race.boost(p.n, COMMENT_BOOST.mul, COMMENT_BOOST.ms / 1000)) {
          p.lastBoostAt = t;
          this.onEffect({ kind: 'boost', n: p.n, ms: COMMENT_BOOST.ms });
        }
        if (!this.settings.bubbles || t - p.lastBubbleAt < BUBBLES.cooldownMs) break;
        const text = cleanComment(ev.text);
        if (!text) break;
        p.lastBubbleAt = t;
        this.onEffect({ kind: 'chat', n: p.n, text, ms: BUBBLES.ms, bot: p.bot });
        break;
      }
      case 'share': this.onEffect({ kind: 'share', n: p.n, user: p.name }); break;
      case 'follow': this.onEffect({ kind: 'follow', n: p.n, user: p.name }); break;
      case 'gift': {
        if (p.bot) break; // los bots nunca regalan
        const giftName = String(ev.giftName ?? 'regalo').slice(0, 30);
        const c = cosmeticFor(Number(ev.diamonds) || 0, activeCosmetics(this.settings.gifts));
        if (c) {
          p.cosmetic = { id: c.id, until: t + c.ms };
          this.playersDirty = true;
        }
        // Sin efecto (desactivado o no llega al coste): se agradece igual.
        this.onEffect({ kind: 'gift', n: p.n, user: p.name, cosmetic: c?.id ?? null, cosmeticName: c?.name ?? giftName, icon: c?.icon ?? '🎁', ms: c?.ms ?? 0, giftName });
        break;
      }
    }
  }

  // ---------- Fases ----------

  #enterLobby() {
    this.phase = 'lobby';
    this.phaseAt = this.now();
    this.race = new Race({ map: this.map, random: this.random });
    this.quota = 1;
    this.endAt = null;
    this.podium = null;
    // Se apuntan los que han dado señales recientemente (los más recientes primero, hasta el máximo)
    this.prune(); // fuera quien ya no está antes de alinear la salida
    const list = [...this.players.values()].sort((a, b) => (a.bot - b.bot) || (b.lastSeen - a.lastSeen));
    for (const p of list.slice(0, RACE.maxRunners)) this.race.add(p.n);
    this.syncBots();
    this.onEffect({ kind: 'lobby', map: this.map.id, mapName: this.map.name, mapIndex: this.mapIndex });
  }

  #startRace() {
    this.phase = 'race';
    this.phaseAt = this.now();
    const n = this.race.beans.size;
    this.quota = Math.max(RACE.qualifyMin, Math.min(RACE.qualifyMax, n, Math.ceil(n * RACE.qualifyRatio)));
    this.onEffect({ kind: 'go', quota: this.quota, runners: n });
  }

  #endRace() {
    this.phase = 'results';
    this.phaseAt = this.now();
    const standings = this.race.standings();
    this.podium = standings.slice(0, 3).map((b, i) => {
      const p = this.byN.get(b.n);
      return { n: b.n, name: p?.name ?? '?', bot: !!p?.bot, place: i + 1, finished: !!b.rank };
    });
    if (this.settings.podiumRewards) {
      const t = this.now();
      this.podium.forEach((pl, i) => {
        const p = this.byN.get(pl.n);
        const c = COSMETICS.find((x) => x.id === PODIUM_REWARDS[i]);
        if (!p || p.bot || !pl.finished || !c) return;
        // No quita un efecto mejor (más caro por defecto) que siga activo; uno igual se renueva
        const rank = (id) => COSMETICS.findIndex((x) => x.id === id);
        if (p.cosmetic && p.cosmetic.until > t && rank(p.cosmetic.id) > rank(c.id)) return;
        p.cosmetic = { id: c.id, until: Math.max(t + c.ms, p.cosmetic?.id === c.id ? p.cosmetic.until : 0) };
        pl.reward = { id: c.id, icon: c.icon, name: c.name };
        this.playersDirty = true;
      });
    }
    const winner = this.podium[0];
    this.stats.races = (this.stats.races ?? 0) + 1;
    if (winner && !winner.bot && winner.finished) this.stats.crowns[winner.name] = (this.stats.crowns[winner.name] ?? 0) + 1;
    this.onEffect({ kind: 'results', podium: this.podium, map: this.map.id, mapName: this.map.name, crowns: winner ? this.stats.crowns[winner.name] ?? 0 : 0 });
  }

  nextRace() {
    this.mapIndex = (this.mapIndex + 1) % MAPS.length;
    this.#enterLobby();
  }

  /** Botón del panel: salta a la siguiente fase. */
  skip() {
    if (this.phase === 'lobby') { if (this.race.beans.size) this.#startRace(); }
    else if (this.phase === 'race') this.#endRace();
    else this.nextRace();
  }

  /** Botón del panel: elegir pista (empieza un lobby nuevo en esa pista). */
  selectMap(i) {
    if (!MAPS[i]) return;
    this.mapIndex = i;
    this.#enterLobby();
  }

  setSettings(raw) {
    const changes = Object.fromEntries(Object.entries(raw ?? {}).filter(([, v]) => v !== undefined));
    if (changes.gifts && typeof changes.gifts === 'object') {
      // Cambios parciales: { sparkle: { on: false } } sólo toca ese efecto.
      const merged = { ...this.settings.gifts };
      for (const [id, g] of Object.entries(changes.gifts)) if (merged[id] && g) merged[id] = { ...merged[id], ...g };
      changes.gifts = merged;
    }
    this.settings = normalizeSettings({ ...this.settings, ...changes });
    this.syncBots();
    return this.settings;
  }

  setPaused(on) {
    this.paused = !!on;
    this.onEffect({ kind: 'pause', paused: this.paused });
  }

  resetStats() { this.stats = { races: 0, crowns: {} }; }

  /** Los que más carreras han ganado: [{ name, wins }], de más a menos (empates por nombre). */
  topWinners(n = 5) {
    return Object.entries(this.stats.crowns ?? {})
      .filter(([, wins]) => wins > 0)
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
      .slice(0, n)
      .map(([name, wins]) => ({ name, wins }));
  }

  // ---------- Bucle ----------

  tick() {
    const now = this.now();
    const dt = Math.max(0, Math.min(0.1, (now - this.lastNow) / 1000));
    this.lastNow = now;
    if (this.paused) { this.phaseAt += dt * 1000; if (this.endAt) this.endAt += dt * 1000; return; }

    // Los efectos de regalo caducan
    for (const p of this.players.values()) if (p.cosmetic && p.cosmetic.until <= now) { p.cosmetic = null; this.playersDirty = true; }
    if (now - (this.lastPruneAt ?? 0) >= PRESENCE.checkMs) { this.lastPruneAt = now; this.prune(); }

    if (this.phase === 'lobby') {
      if (!this.race.beans.size) { this.phaseAt = now; return; } // esperando jugadores
      if (now - this.phaseAt >= RACE.lobbyMs) this.#startRace();
      return;
    }
    if (this.phase === 'race') {
      for (const e of this.race.step(dt)) {
        const p = this.byN.get(e.n);
        if (e.kind === 'finish') this.onEffect({ kind: 'finish', n: e.n, rank: e.rank, user: p?.name, bot: p?.bot });
        else this.onEffect({ ...e });
      }
      if (this.race.finishOrder.length >= this.quota && this.endAt === null) this.endAt = now + RACE.endDelayMs;
      if ((this.endAt !== null && now >= this.endAt) || now - this.phaseAt >= RACE.maxRaceMs) this.#endRace();
      return;
    }
    if (this.phase === 'results' && this.settings.autoRestart && now - this.phaseAt >= RACE.resultsMs) this.nextRace();
  }

  // ---------- Estado para el overlay ----------

  #realPlayers() {
    let n = 0;
    for (const p of this.players.values()) if (!p.bot) n += 1;
    return n;
  }

  /** Lista de jugadores (aspecto, nombre, efectos). Se envía sólo cuando cambia. */
  playersInfo() {
    this.playersDirty = false;
    const t = this.now();
    return [...this.players.values()].map((p) => ({
      n: p.n, name: p.name, bot: p.bot, color: p.color, pattern: p.pattern, hat: p.hat,
      cosmetic: p.cosmetic ? { id: p.cosmetic.id, leftMs: p.cosmetic.until - t } : null,
    }));
  }

  snapshot() {
    const now = this.now();
    const standings = this.race.standings();
    const beans = [];
    for (const b of this.race.beans.values()) beans.push(b.n, Math.round(b.x * 100), Math.round(b.y * 100), Math.round(b.z * 100), b.state);
    return {
      phase: this.phase,
      paused: this.paused,
      mapIndex: this.mapIndex,
      mapId: this.map.id,
      t: this.race.t,
      countdownMs: this.phase === 'lobby' && this.race.beans.size ? Math.max(0, RACE.lobbyMs - (now - this.phaseAt)) : null,
      timeLeftMs: this.phase === 'race' ? Math.max(0, RACE.maxRaceMs - (now - this.phaseAt)) : null,
      resultsLeftMs: this.phase === 'results' && this.settings.autoRestart ? Math.max(0, RACE.resultsMs - (now - this.phaseAt)) : null,
      nextRaceMs: this.nextRaceMs(),
      quota: this.quota,
      finished: this.race.finishOrder.length,
      likes: this.likeTotal,
      runners: this.race.beans.size,
      viewers: this.viewerCount(),
      waiting: Math.max(0, this.#realPlayers() - this.realRunners()),
      leaderZ: standings[0] ? Math.min(this.map.length, standings[0].z) : 0,
      top: standings.slice(0, 3).map((b) => b.n),
      beans,
      podium: this.podium,
    };
  }
}

export { STATE };
