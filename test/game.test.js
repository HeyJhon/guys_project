import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, cleanComment, cosmeticFor, safeName } from '../src/game.js';
import { seeded } from '../src/race.js';
import { RACE, BOTS, BUBBLES, COMMENT_BOOST, COSMETICS, LIKES } from '../src/config.js';

function setup(opts = {}) {
  let t = 1_000_000;
  const effects = [];
  const game = new Game({ now: () => t, random: seeded(opts.seed ?? 5), onEffect: (e) => effects.push(e), ...opts });
  const advance = (ms) => { for (let i = 0; i < ms; i += 50) { t += 50; game.tick(); } };
  const kinds = (k) => effects.filter((e) => e.kind === k);
  return { game, effects, advance, kinds };
}
const u = (i) => ({ id: 'u' + i, name: '@user' + i });

test('entrar al live = tu frijolito aparece en la salida', () => {
  const { game, kinds } = setup();
  game.handle({ type: 'member', user: u(1) });
  assert.equal(game.race.beans.size, 1);
  assert.equal(kinds('join').length, 1);
  game.handle({ type: 'member', user: u(1) });
  assert.equal(game.race.beans.size, 1); // no se duplica
});

test('interactuar por primera vez también te mete a la carrera', () => {
  const { game } = setup();
  game.handle({ type: 'like', user: u(2), count: 3 });
  assert.equal(game.race.beans.size, 1);
});

test('lobby -> carrera -> podio -> siguiente pista', () => {
  const { game, kinds, advance } = setup();
  for (let i = 0; i < 6; i++) game.handle({ type: 'member', user: u(i) });
  advance(RACE.lobbyMs + 100);
  assert.equal(game.phase, 'race');
  for (let i = 0; i < 2100 && game.phase === 'race'; i++) advance(50);
  assert.equal(game.phase, 'results');
  assert.equal(kinds('results')[0].podium.length, 3);
  const map = game.mapIndex;
  advance(RACE.resultsMs + 100);
  assert.equal(game.phase, 'lobby');
  assert.notEqual(game.mapIndex, map);
  assert.equal(game.race.beans.size, 6); // todos vuelven a correr
});

test('REGLA DE ORO: likes, compartidos, follows y regalos NO cambian la carrera (y comentar tampoco si el acelerón está apagado)', () => {
  const play = (spam) => {
    const { game, advance } = setup({ seed: 11, settings: { commentBoost: false } });
    for (let i = 0; i < 10; i++) game.handle({ type: 'member', user: u(i) });
    advance(RACE.lobbyMs + 100);
    for (let s = 0; s < 400; s++) {
      if (spam) {
        game.handle({ type: 'like', user: u(3), count: 50 });
        game.handle({ type: 'chat', user: u(3), text: 'vamos!' });
        game.handle({ type: 'gift', user: u(3), diamonds: 1000 });
        game.handle({ type: 'share', user: u(3) });
        game.handle({ type: 'follow', user: u(3) });
      }
      advance(100);
    }
    return [...game.race.beans.values()].map((b) => [b.n, b.x.toFixed(4), b.z.toFixed(4), b.rank]);
  };
  assert.deepEqual(play(true), play(false));
});

test('comentar da un acelerón pequeño, con límite por persona', () => {
  const run = (comments) => {
    const { game, advance, kinds } = setup({ seed: 11 });
    for (let i = 0; i < 6; i++) game.handle({ type: 'member', user: u(i) });
    advance(RACE.lobbyMs + 100);
    for (let s = 0; s < 100; s++) { // 10 s de carrera
      if (comments) game.handle({ type: 'chat', user: u(2), text: 'vamos' }); // spam cada 0,1 s
      advance(100);
    }
    return { z: game.race.beans.get(game.players.get('u2').n).z, boosts: kinds('boost').length };
  };
  const base = run(false), boosted = run(true);
  assert.equal(boosted.boosts, Math.ceil(10_000 / COMMENT_BOOST.cooldownMs)); // el spam no da más acelerones
  const gain = boosted.z - base.z;
  assert.ok(gain > 0.5, `debería avanzar algo más (ganó ${gain.toFixed(2)})`);
  assert.ok(gain < 4, `pero no mucho (ganó ${gain.toFixed(2)})`);
});

test('fuera de la carrera o siendo bot, comentar no acelera', () => {
  const { game, kinds } = setup({ settings: { bots: true, botLevel: 'low' } });
  game.handle({ type: 'chat', user: u(1), text: 'hola' }); // en la salida
  assert.equal(kinds('boost').length, 0);
});

test('el comentario aparece en un globito (limpio y corto) sobre su frijolito', () => {
  const { game, kinds } = setup();
  game.handle({ type: 'chat', user: u(1), text: 'hola   mira www.spam.com <b>x</b>' });
  const c = kinds('chat')[0];
  assert.equal(c.n, game.players.get('u1').n);
  assert.ok(!c.text.includes('spam.com'));
  assert.ok(c.text.includes('<b>')); // el overlay lo pinta como texto, nunca como HTML
  game.handle({ type: 'chat', user: u(1), text: 'otro' }); // dentro del cooldown
  assert.equal(kinds('chat').length, 1);
});

test('cleanComment recorta y tapa palabras bloqueadas', () => {
  assert.ok([...cleanComment('a'.repeat(200))].length <= BUBBLES.maxChars);
  BUBBLES.blocklist.push('feo');
  assert.equal(cleanComment('qué FEO juego'), 'qué *** juego');
  BUBBLES.blocklist.pop();
});

test('los regalos dan un efecto cosmético según los diamantes', () => {
  assert.equal(cosmeticFor(1).id, 'sparkle');
  assert.equal(cosmeticFor(10).id, 'giant');
  assert.equal(cosmeticFor(5000).id, 'crown');
  const { game, kinds } = setup();
  game.handle({ type: 'gift', user: u(1), diamonds: 30 });
  assert.equal(kinds('gift')[0].cosmetic, 'balloon');
  assert.equal(game.playersInfo().find((p) => p.name === '@user1').cosmetic.id, 'balloon');
});

test('10 likes = Gigante (acumulados, sin pisar un regalo y ajustable)', () => {
  const { game, kinds } = setup();
  const info = (name) => game.playersInfo().find((p) => p.name === name);
  game.handle({ type: 'like', user: u(1), count: 6 });
  assert.equal(info('@user1').cosmetic, null);
  game.handle({ type: 'like', user: u(1), count: 7 }); // 13 likes: gigante y sobran 3
  assert.equal(info('@user1').cosmetic.id, 'giant');
  assert.equal(kinds('likeGiant').length, 1);
  game.handle({ type: 'like', user: u(1), count: 6 }); // 9: todavía no
  assert.equal(kinds('likeGiant').length, 1);

  game.handle({ type: 'gift', user: u(2), diamonds: 100 }); // corona
  game.handle({ type: 'like', user: u(2), count: 10 });
  assert.equal(info('@user2').cosmetic.id, 'crown');       // el regalo no se pierde

  game.setSettings({ likeGiant: 0 });
  game.handle({ type: 'like', user: u(3), count: 50 });
  assert.equal(info('@user3').cosmetic, null);
});

test('likes: sólo se anima el primer corazón; en suspenso hasta completar los del Gigante', () => {
  const { game, kinds, advance } = setup({ settings: { likeGiant: 30 } });
  game.handle({ type: 'like', user: u(1), count: 5 });
  assert.equal(kinds('like').length, 1);                    // primer like: corazón
  for (let i = 0; i < 4; i++) game.handle({ type: 'like', user: u(1), count: 5 }); // 25: nada que animar
  assert.equal(kinds('like').length, 1);
  assert.equal(kinds('likeGiant').length, 0);
  game.handle({ type: 'like', user: u(1), count: 5 });      // 30: corazón + Gigante
  assert.equal(kinds('likeGiant').length, 1);
  for (let i = 0; i < 5; i++) game.handle({ type: 'like', user: u(1), count: 5 }); // otra vez en suspenso
  assert.equal(kinds('like').length, 1);
  game.handle({ type: 'like', user: u(1), count: 5 });      // 30 de nuevo
  assert.equal(kinds('likeGiant').length, 2);
  assert.equal(game.snapshot().likes, 60);                  // el contador sí suma todos

  // Con un regalo activo no se hace Gigante, pero el corazón sale al completar los likes
  game.handle({ type: 'gift', user: u(2), diamonds: 100 });
  game.handle({ type: 'like', user: u(2), count: 30 });
  assert.equal(kinds('like').filter((e) => e.n === 2).length, 1);
  assert.equal(kinds('likeGiant').length, 2);

  // Gigante apagado: como mucho un corazón cada LIKES.heartEveryMs por frijolito
  game.setSettings({ likeGiant: 0 });
  for (let i = 0; i < 10; i++) game.handle({ type: 'like', user: u(3), count: 5 });
  assert.equal(kinds('like').filter((e) => e.n === 3).length, 1);
  advance(LIKES.heartEveryMs);
  game.handle({ type: 'like', user: u(3), count: 5 });
  assert.equal(kinds('like').filter((e) => e.n === 3).length, 2);
});

test('regalos ajustables: se pueden quitar efectos y cambiar su coste', () => {
  const { game, kinds } = setup({ settings: { gifts: { balloon: { on: false }, sparkle: { min: 3 } } } });
  game.handle({ type: 'gift', user: u(1), diamonds: 30 });
  assert.equal(kinds('gift')[0].cosmetic, 'giant'); // el globo está quitado: cae al siguiente
  game.handle({ type: 'gift', user: u(2), diamonds: 1 });
  assert.equal(kinds('gift')[1].cosmetic, null);    // no llega al más barato: se agradece sin efecto
  assert.equal(game.playersInfo().find((p) => p.name === '@user2').cosmetic, null);

  // Cambios parciales: sólo tocan el efecto indicado
  game.setSettings({ gifts: { crown: { min: 20 } } });
  assert.equal(game.settings.gifts.balloon.on, false);
  assert.equal(game.settings.gifts.sparkle.min, 3);
  game.handle({ type: 'gift', user: u(3), diamonds: 25 });
  assert.equal(kinds('gift')[2].cosmetic, 'crown');

  // Valores inválidos vuelven al de por defecto
  game.setSettings({ gifts: { rocket: { min: -4 } } });
  assert.equal(game.settings.gifts.rocket.min, 5);
});

test('bots: rellenan la pista y se van cuando hay suficiente gente real', () => {
  const { game, advance } = setup({ settings: { bots: true, botLevel: 'low' } });
  assert.equal(game.race.beans.size, BOTS.levels.low.bots);
  assert.ok(game.botAct());
  for (let i = 0; i < BOTS.enoughUsers; i++) game.handle({ type: 'member', user: u(i) });
  game.syncBots();
  advance(100);
  assert.equal([...game.players.values()].filter((p) => p.bot).length, 0);
  assert.equal(game.race.beans.size, BOTS.enoughUsers);
});

test('los bots nunca regalan ni ganan coronas', () => {
  const { game, kinds } = setup({ settings: { bots: true } });
  game.handle({ type: 'gift', user: { id: 'bot-0', name: '🤖gomita', bot: true }, diamonds: 100 });
  assert.equal(kinds('gift').length, 0);
});

test('máximo de corredores: los demás esperan a la siguiente carrera', () => {
  const { game } = setup();
  for (let i = 0; i < RACE.maxRunners + 5; i++) game.handle({ type: 'member', user: u(i) });
  assert.equal(game.race.beans.size, RACE.maxRunners);
  assert.equal(game.snapshot().waiting, 5);
});

test('en pausa la carrera no avanza', () => {
  const { game, advance } = setup();
  game.handle({ type: 'member', user: u(1) });
  advance(RACE.lobbyMs + 100);
  game.setPaused(true);
  const t = game.race.t;
  advance(2000);
  assert.equal(game.race.t, t);
});

test('nombres limpios', () => {
  assert.equal(safeName(''), 'anónimo');
  assert.ok(safeName('x'.repeat(40)).length <= 18);
});

// ---------- Quién sigue en el live ----------

test('quien sólo entra y no interactúa desaparece a los visitorMin minutos', () => {
  const { game, kinds, advance } = setup({ settings: { visitorMin: 1 } });
  game.handle({ type: 'member', user: u(1) });            // curioso
  game.handle({ type: 'member', user: u(2) });
  game.handle({ type: 'like', user: u(2), count: 1 });     // éste interactúa
  advance(61_000);
  assert.equal(game.players.has('u1'), false);
  assert.equal(game.players.has('u2'), true);
  assert.equal(kinds('leave').find((e) => e.reason === 'visitor')?.user, '@user1');
});

test('si el curioso vuelve e interactúa, reaparece con el mismo aspecto', () => {
  const { game, advance } = setup({ settings: { visitorMin: 1 } });
  game.handle({ type: 'member', user: u(1) });
  const color = game.players.get('u1').color;
  advance(61_000);
  game.handle({ type: 'chat', user: u(1), text: 'hola' });
  assert.equal(game.players.get('u1').color, color);
  assert.equal(game.players.get('u1').interacted, true);
});

test('quien interactuó se queda hasta idleMin sin señales', () => {
  const { game, advance } = setup({ settings: { visitorMin: 1, idleMin: 5 } });
  game.handle({ type: 'like', user: u(1), count: 3 });
  advance(4 * 60_000);
  assert.equal(game.players.has('u1'), true);
  advance(61_000 + 100);
  assert.equal(game.players.has('u1'), false);
});

test('"Nunca" desactiva la limpieza por tiempo', () => {
  const { game, advance } = setup({ settings: { visitorMin: 0, idleMin: 0 } });
  game.handle({ type: 'member', user: u(1) });
  advance(10 * 60_000);
  assert.equal(game.players.has('u1'), true);
});

test('más frijolitos que espectadores: se quitan primero los curiosos más antiguos, nunca los del top', () => {
  const { game, advance } = setup({ settings: { visitorMin: 0, idleMin: 0 } });
  game.handle({ type: 'member', user: u(1) });   // curioso antiguo (pero en el top)
  advance(1000);
  game.handle({ type: 'member', user: u(2) });   // curioso antiguo
  advance(1000);
  game.handle({ type: 'member', user: u(3) });   // curioso reciente
  game.handle({ type: 'like', user: u(4) });     // interactúa
  game.handle({ type: 'member', user: u(5) });   // acaba de entrar: el recuento aún no lo incluye
  advance(15_000);
  game.handle({ type: 'member', user: u(5) });   // (sigue recién llegado)
  game.setViewers(3, ['u1']); // 5 reales y 3 espectadores: sobran 2 (los curiosos u2 y u3)
  advance(1100);
  assert.deepEqual([...game.players.keys()].sort(), ['u1', 'u4', 'u5']);
});

test('el tope por espectadores no cuenta bots ni actúa con datos viejos', () => {
  const { game, advance } = setup({ settings: { bots: true, botLevel: 'low', visitorMin: 0, idleMin: 0 } });
  for (let i = 0; i < 3; i++) game.handle({ type: 'member', user: u(i) });
  game.setViewers(3);
  advance(16_000);
  game.setViewers(3);
  advance(1100);
  assert.equal([...game.players.values()].filter((p) => !p.bot).length, 3);
  assert.ok([...game.players.values()].some((p) => p.bot));
  advance(61_000);                     // el dato de espectadores caduca…
  game.handle({ type: 'member', user: u(9) });
  advance(1100);
  assert.equal(game.players.has('u9'), true); // …y ya no se aplica el tope
});

test('durante el podio no se quita a nadie (los ganadores celebran)', () => {
  const { game, advance } = setup({ settings: { visitorMin: 0, idleMin: 0 } });
  for (let i = 0; i < 4; i++) game.handle({ type: 'member', user: u(i) });
  game.skip(); game.skip();
  assert.equal(game.phase, 'results');
  game.setViewers(1);
  advance(1100);
  assert.equal(game.players.size, 4);
});

test('premios del podio: corona al 1.º, globo al 2.º y destellos al 3.º (con la duración de regalo)', () => {
  const { game, advance } = setup({ seed: 5 });
  for (let i = 0; i < 5; i++) game.handle({ type: 'member', user: u(i) });
  advance(RACE.lobbyMs + 100);
  for (let s = 0; s < 1200 && game.phase === 'race'; s++) advance(100);
  assert.equal(game.phase, 'results');
  const want = ['crown', 'balloon', 'sparkle'];
  game.podium.forEach((pl, i) => {
    if (!pl.finished) return;
    const info = game.playersInfo().find((p) => p.n === pl.n);
    assert.equal(info.cosmetic.id, want[i]);
    assert.equal(info.cosmetic.leftMs, COSMETICS.find((c) => c.id === want[i]).ms);
    assert.equal(pl.reward.id, want[i]);
  });
  assert.ok(game.podium[0].finished);
});

test('premios del podio: no quitan un efecto mejor y se pueden apagar', () => {
  const play = (settings, gift) => {
    const { game, advance } = setup({ seed: 5, settings });
    for (let i = 0; i < 5; i++) game.handle({ type: 'member', user: u(i) });
    advance(RACE.lobbyMs + 100);
    for (let s = 0; s < 1200 && game.phase === 'race'; s++) {
      if (gift && s % 100 === 0) for (let i = 0; i < 5; i++) game.handle({ type: 'gift', user: u(i), diamonds: 100 }); // corona a todos, renovada
      advance(100);
    }
    return game;
  };
  const g1 = play({}, true);
  const third = g1.podium[2];
  assert.equal(g1.playersInfo().find((p) => p.n === third.n).cosmetic.id, 'crown'); // conserva su corona
  const g2 = play({ podiumRewards: false }, false);
  assert.ok(g2.podium.every((pl) => g2.playersInfo().find((p) => p.n === pl.n).cosmetic === null));
});

test('calm: sólo en pausa, podio o salida sin cuenta atrás cercana (el servidor envía menos estado)', () => {
  const { game, advance } = setup();
  assert.equal(game.calm, true);                      // salida vacía
  game.handle({ type: 'member', user: u(1) });
  assert.equal(game.calm, true);                      // falta mucho para la cuenta atrás
  advance(RACE.lobbyMs - 3000);
  assert.equal(game.calm, false);                     // 3, 2, 1…
  advance(3100);
  assert.equal(game.phase, 'race');
  assert.equal(game.calm, false);
  game.setPaused(true);
  assert.equal(game.calm, true);
  game.setPaused(false);
  game.skip();
  assert.equal(game.phase, 'results');
  assert.equal(game.calm, true);
});

test('nextRaceMs: cuenta atrás de la salida (el aviso no sale en carrera ni en el podio)', () => {
  const { game, advance } = setup();
  assert.equal(game.snapshot().nextRaceMs, null);            // salida sin corredores: no corre la cuenta atrás
  game.handle({ type: 'member', user: u(1) });
  advance(2000);
  assert.equal(game.snapshot().nextRaceMs, RACE.lobbyMs - 2000);
  advance(RACE.lobbyMs);
  assert.equal(game.phase, 'race');
  assert.equal(game.snapshot().nextRaceMs, null);            // en carrera no hay aviso
  game.skip();                                               // fin de carrera -> podio
  assert.equal(game.phase, 'results');
  assert.equal(game.snapshot().nextRaceMs, null);            // premiando a los 3 primeros: sin aviso
  advance(RACE.resultsMs + 100);
  assert.equal(game.phase, 'lobby');                         // la salida de la siguiente carrera
  assert.ok(game.snapshot().nextRaceMs > RACE.lobbyMs - 500);
});

test('showRanking: activo por defecto y se puede cambiar', () => {
  const { game } = setup();
  assert.equal(game.settings.showRanking, true);
  assert.equal(game.setSettings({ showRanking: false }).showRanking, false);
  assert.equal(game.setSettings({ showRanking: true }).showRanking, true);
});

test('topWinners: los 5 que más han ganado, de más a menos (empates por nombre)', () => {
  const crowns = { '@f': 1, '@b': 5, '@c': 5, '@a': 9, '@e': 2, '@d': 3, '@cero': 0 };
  const { game } = setup({ stats: { races: 30, crowns } });
  assert.deepEqual(game.topWinners(5), [
    { name: '@a', wins: 9 }, { name: '@b', wins: 5 }, { name: '@c', wins: 5 }, { name: '@d', wins: 3 }, { name: '@e', wins: 2 },
  ]);
  assert.equal(game.topWinners(2).length, 2);
  game.resetStats();
  assert.deepEqual(game.topWinners(5), []);
});
