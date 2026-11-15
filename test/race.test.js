import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Race, seeded, STATE } from '../src/race.js';
import { MAPS, floorAt, rollersAt, platformsAt } from '../public/shared/maps.js';

function run(map, n = 20, seconds = 100, seed = 1) {
  const race = new Race({ map, random: seeded(seed) });
  for (let i = 0; i < n; i++) race.add(i);
  const events = [];
  for (let k = 0; k < seconds * 20 && race.finishOrder.length < n; k++) events.push(...race.step(0.05));
  return { race, events };
}

for (const map of MAPS) {
  test(`${map.name}: los frijolitos avanzan y al menos el 40 % llega a la meta`, () => {
    const { race } = run(map, 20);
    assert.ok(race.finishOrder.length >= 8, `llegaron ${race.finishOrder.length}`);
  });
}

test('la misma semilla da exactamente la misma carrera (física determinista)', () => {
  const a = run(MAPS[0], 12, 40, 7).race.standings().map((b) => b.n);
  const b = run(MAPS[0], 12, 40, 7).race.standings().map((b) => b.n);
  assert.deepEqual(a, b);
});

test('quien cae al vacío reaparece en su último checkpoint', () => {
  const race = new Race({ map: MAPS[0], random: seeded(3) });
  const b = race.add(1);
  b.x = 50; b.z = 30; b.cp = 0;
  const events = [];
  for (let k = 0; k < 60 && !events.some((e) => e.kind === 'respawn'); k++) events.push(...race.step(0.05));
  assert.ok(events.some((e) => e.kind === 'fall'));
  assert.ok(events.some((e) => e.kind === 'respawn'));
  assert.ok(Math.abs(b.x) < 8 && b.z >= 0 && b.z < 4, `x=${b.x} z=${b.z}`); // de vuelta en la salida (checkpoint 0)
});

test('el orden de llegada se registra una sola vez por frijolito', () => {
  const { race } = run(MAPS[2], 10);
  assert.equal(new Set(race.finishOrder).size, race.finishOrder.length);
  for (const b of race.beans.values()) if (b.rank) assert.equal(b.state, STATE.finished);
});

test('los obstáculos son funciones del tiempo (servidor y navegador ven lo mismo)', () => {
  const o = MAPS[0].obstacles.find((x) => x.type === 'rollers');
  assert.deepEqual(rollersAt(o, 12.3), rollersAt(o, 12.3));
  const g = MAPS[0].obstacles.find((x) => x.type === 'gap');
  const p = platformsAt(g, 1.1)[0];
  assert.ok(floorAt(MAPS[0], p.x, (g.z0 + g.z1) / 2, 1.1));
  assert.equal(floorAt(MAPS[0], 0, -100, 0), null);
});
