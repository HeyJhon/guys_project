// Ritmo de los bots de apoyo: cada cierto tiempo uno de ellos da likes o comenta (sólo efectos).
// Cuántos bots corren y cuándo se retiran lo decide Game.syncBots().
import { BOTS } from './config.js';

/**
 * @param {object} o
 * @param {() => {bots: boolean, botLevel: string}} o.settings
 * @param {() => boolean} o.act  hace que un bot actúe (devuelve false si no hay bots en pista)
 */
export function createBotTicker({ settings, act, now = () => Date.now(), random = Math.random }) {
  let nextAt = 0;
  return {
    tick() {
      const s = settings();
      if (!s.bots) { nextAt = 0; return false; }
      const level = BOTS.levels[s.botLevel] ?? BOTS.levels.medium;
      const t = now();
      if (t < nextAt) return false;
      nextAt = t + level.everyMs * (0.5 + random()); // ritmo irregular, más natural
      return act();
    },
  };
}
