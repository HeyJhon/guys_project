// Simulador de espectadores para probar el overlay sin estar en vivo.
// Imita un live real: gente que se queda e interactúa, y muchos curiosos que entran y se van enseguida.
// Cada 3 s envía el nº de espectadores presentes, como hace TikTok.
const NAMES = ['luna_x', 'emma.rose', 'mia.plays', 'kai_live', 'BeanQueen', 'Candy.K', 'ava.mp4', 'noah77', 'finn',
  'dev_ana', 'pixel_pau', 'gomita_fan', 'sofi.uwu', 'nico_ballesta', 'reina_pixel', 'tim_plays', 'lola_ok', 'max.exe',
  'juanito23', 'vale_mx', 'dani.gg', 'marta_xd', 'leo_lion', 'ari_star'];
const TEXT = ['vamos!!', 'jajaja', 'corre corre', 'nooo me caí', 'hola desde México 🇲🇽', 'qué buen live', '🔥🔥', 'a la meta!', 'uyy casi', 'soy el rosa', 'gg', 'xd'];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function startSimulator({ onEvent, intensity = 1 }) {
  const viewers = NAMES.map((n, i) => ({ id: 'sim-' + i, name: '@' + n, joined: false }));
  const passersby = new Map(); // id -> se va en (ms)
  let visitN = 0;

  const timer = setInterval(() => {
    const t = Date.now();
    // Los curiosos se van solos al rato (sin avisar, como en TikTok)
    for (const [id, leaveAt] of passersby) if (t >= leaveAt) passersby.delete(id);
    // Curiosos de paso: entran y se van a los 3-15 s sin interactuar
    if (Math.random() < 0.12) {
      visitN += 1;
      const id = 'sim-visit-' + visitN;
      passersby.set(id, t + 3000 + Math.random() * 12000);
      onEvent({ type: 'member', user: { id, name: '@curioso_' + visitN } });
      return;
    }
    // Los habituales van entrando poco a poco
    const pending = viewers.filter((v) => !v.joined);
    if (pending.length && Math.random() < 0.18) {
      const v = pending[0];
      v.joined = true;
      onEvent({ type: 'member', user: { id: v.id, name: v.name } });
      return;
    }
    const joined = viewers.filter((v) => v.joined);
    if (!joined.length) return;
    const v = pick(joined);
    const user = { id: v.id, name: v.name };
    const r = Math.random();
    if (r < 0.35) onEvent({ type: 'chat', user, text: pick(TEXT) });
    else if (r < 0.85) onEvent({ type: 'like', user, count: 1 + Math.floor(Math.random() * 15) });
    else if (r < 0.92) onEvent({ type: 'share', user });
    else if (r < 0.96) onEvent({ type: 'follow', user });
    else {
      const diamonds = pick([1, 1, 5, 10, 30, 100]);
      onEvent({ type: 'gift', user, diamonds, giftName: diamonds > 5 ? 'Gift Box' : 'Rose' });
    }
  }, Math.max(60, 500 / intensity));

  // Nº de espectadores presentes (habituales + curiosos que aún no se han ido)
  const viewersTimer = setInterval(() => {
    const present = viewers.filter((v) => v.joined).length + passersby.size;
    onEvent({ type: 'viewers', count: present, top: viewers.filter((v) => v.joined).slice(0, 3).map((v) => v.id) });
  }, 3000);

  return { stop: () => { clearInterval(timer); clearInterval(viewersTimer); } };
}
