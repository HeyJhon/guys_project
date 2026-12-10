// Decide CUÁNDO hablar para bienvenidas y recordatorios (la voz en sí la genera tts.js).
// - Bienvenida al entrar al live: "{name} se unió".
// - Recordatorio si no hay interacción (cada 30 s), alternando frases.
// - Con mucha interacción no se dice nada de esto.
// - Prioridad baja: sólo habla si la voz está libre (los agradecimientos de regalos van primero).
import { VOICE } from './config.js';

export class Announcer {
  /**
   * @param {object} o
   * @param {() => number} o.now
   * @param {(kind: 'welcome'|'idle', arg?: string|number) => void} o.speak  dice la frase
   *        (welcome -> arg = nombre; idle -> arg = nº de recordatorio, para alternar frases)
   * @param {() => boolean} o.voiceFree  true si no hay nada sonando ni en cola
   * @param {() => {welcomeVoice: boolean, idleVoice: boolean}} o.settings
   */
  constructor({ now = () => Date.now(), speak, voiceFree = () => true, settings }) {
    this.now = now;
    this.speak = speak;
    this.voiceFree = voiceFree;
    this.settings = settings;
    this.recent = [];                 // marcas de tiempo de interacciones recientes
    this.recentMembers = [];          // marcas de tiempo de las últimas entradas al live
    this.lastInteractionAt = now();   // al arrancar, cuenta como "acaba de haber actividad"
    this.lastPromptAt = 0;
    this.lastWelcomeAt = -Infinity;
    this.idleCount = 0;               // recordatorios dichos (para alternar frases)
    this.pendingWelcomes = [];        // [{ name, at }] bienvenidas esperando su turno (orden de llegada)
  }

  #prune() {
    const cutoff = this.now() - VOICE.busyWindowMs;
    while (this.recent.length && this.recent[0] < cutoff) this.recent.shift();
  }

  /** Mucha interacción reciente -> silencio. */
  busy() {
    this.#prune();
    return this.recent.length >= VOICE.busyThreshold;
  }

  /** Avalancha de entradas: saludar a cada uno sólo estorbaría al juego. */
  crowded() {
    const cutoff = this.now() - VOICE.busyWindowMs;
    while (this.recentMembers.length && this.recentMembers[0] < cutoff) this.recentMembers.shift();
    return this.recentMembers.length >= VOICE.welcomeCrowd;
  }

  /** Comentario, like, follow, share o regalo. */
  onInteraction() {
    const t = this.now();
    this.lastInteractionAt = t;
    this.recent.push(t);
    if (this.recent.length > 500) this.#prune();
  }

  /**
   * Alguien entró al live. Devuelve true si se le dio la bienvenida al momento.
   * Si no es su turno, queda en cola (máx. VOICE.welcomeQueueMax, cada uno hasta VOICE.welcomeMaxWaitMs).
   */
  onMember(name) {
    if (!this.settings().welcomeVoice) return false;
    this.recentMembers.push(this.now());
    if (this.recentMembers.length > 200) this.recentMembers.shift();
    if (this.busy() || this.crowded()) { this.pendingWelcomes = []; return false; }
    if (this.pendingWelcomes.some((p) => p.name === name)) return false; // ya está esperando
    this.pendingWelcomes.push({ name, at: this.now() });
    while (this.pendingWelcomes.length > VOICE.welcomeQueueMax) this.pendingWelcomes.shift();
    return this.#tryWelcome();
  }

  #tryWelcome() {
    const t = this.now();
    if (this.busy() || this.crowded() || !this.settings().welcomeVoice) {
      this.pendingWelcomes = []; // ya hay mucha actividad o una avalancha (o se desactivó): no se saluda
      return false;
    }
    // Quitamos los que llevan demasiado esperando
    this.pendingWelcomes = this.pendingWelcomes.filter((p) => t - p.at <= VOICE.welcomeMaxWaitMs);
    const p = this.pendingWelcomes[0];
    if (!p) return false;
    // Espera su turno: hueco entre bienvenidas, 3 s de calma y la voz libre
    if (t - this.lastWelcomeAt < VOICE.welcomeMinGapMs) return false;
    if (t - this.lastInteractionAt < VOICE.welcomeQuietMs) return false;
    if (!this.voiceFree()) return false;
    this.pendingWelcomes.shift();
    this.lastWelcomeAt = t;
    this.speak('welcome', p.name);
    return true;
  }

  /** Llamar periódicamente (p. ej. cada 250 ms). Devuelve true si lanzó un recordatorio. */
  tick() {
    // Las bienvenidas pendientes van antes que el recordatorio
    if (this.#tryWelcome() || this.pendingWelcomes.length) return false;
    if (!this.settings().idleVoice) return false;
    const t = this.now();
    const promptedSinceLastInteraction = this.lastPromptAt > this.lastInteractionAt;
    const due = promptedSinceLastInteraction
      ? t - this.lastPromptAt >= VOICE.idleRepeatMs        // ya avisamos y sigue sin haber nada: se repite
      : t - this.lastInteractionAt >= VOICE.idleFirstMs;   // primer aviso tras el silencio inicial
    if (!due || this.busy() || !this.voiceFree()) return false;
    this.lastPromptAt = t;
    this.speak('idle', this.idleCount++);
    return true;
  }
}
