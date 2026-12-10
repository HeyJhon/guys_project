import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Announcer } from '../src/announcer.js';
import { VOICE } from '../src/config.js';

function setup({ welcomeVoice = true, idleVoice = true } = {}) {
  let t = 1_000_000;
  let free = true;
  const said = [];
  const args = [];
  const a = new Announcer({
    now: () => t,
    speak: (kind, arg) => { said.push(kind === 'welcome' ? `welcome:${arg}` : 'idle'); args.push(arg); },
    voiceFree: () => free,
    settings: () => ({ welcomeVoice, idleVoice }),
  });
  const run = (ms, step = 250) => { for (let x = 0; x < ms; x += step) { t += step; a.tick(); } };
  return { a, said, args, run, advance: (ms) => { t += ms; }, setFree: (v) => { free = v; } };
}

test('recordatorio tras el silencio inicial y luego periódico', () => {
  const { said, run } = setup();
  run(VOICE.idleFirstMs - 250);
  assert.deepEqual(said, []);
  run(250);
  assert.deepEqual(said, ['idle']);
  run(VOICE.idleRepeatMs - 250);
  assert.deepEqual(said, ['idle']);
  run(250);
  assert.deepEqual(said, ['idle', 'idle']);
  run(VOICE.idleRepeatMs * 2);
  assert.equal(said.length, 4);
});

test('los recordatorios se numeran para alternar frases (0, 1, 2, 3…)', () => {
  const { args, run } = setup();
  run(VOICE.idleFirstMs + VOICE.idleRepeatMs * 3);
  assert.deepEqual(args, [0, 1, 2, 3]);
  // las frases se turnan en orden y vuelven a empezar
  assert.deepEqual(args.map((n) => n % VOICE.idlePhrases.length), [0, 1, 2, 3].map((n) => n % VOICE.idlePhrases.length));
});

test('una interacción reinicia el ciclo', () => {
  const { a, said, run } = setup();
  run(VOICE.idleFirstMs);
  assert.equal(said.length, 1);
  a.onInteraction();
  run(VOICE.idleFirstMs - 250);
  assert.equal(said.length, 1);
  run(250);
  assert.equal(said.length, 2);
});

test('con mucha interacción no hay bienvenidas', () => {
  const { a, said } = setup();
  for (let i = 0; i < VOICE.busyThreshold; i++) a.onInteraction();
  assert.equal(a.busy(), true);
  assert.equal(a.onMember('@ana'), false);
  assert.deepEqual(said, []);
});

test('una avalancha de entradas no se saluda (y vuelve a saludarse al calmarse)', () => {
  const { a, said, run, advance } = setup();
  run(VOICE.welcomeQuietMs);
  for (let i = 0; i < VOICE.welcomeCrowd; i++) a.onMember('@u' + i);
  assert.equal(a.crowded(), true);
  assert.equal(a.pendingWelcomes.length, 0);   // la cola se vació: nadie espera turno
  run(VOICE.welcomeMaxWaitMs);
  assert.ok(said.every((s) => s !== 'welcome:@u' + (VOICE.welcomeCrowd - 1)));
  advance(VOICE.busyWindowMs + 1);
  assert.equal(a.crowded(), false);
  said.length = 0;
  run(VOICE.welcomeQuietMs);
  a.onMember('@tranquilo');
  run(VOICE.welcomeMinGapMs + 250);
  assert.deepEqual(said, ['welcome:@tranquilo']);
});

test('la actividad alta caduca tras la ventana', () => {
  const { a, advance } = setup();
  for (let i = 0; i < VOICE.busyThreshold; i++) a.onInteraction();
  advance(VOICE.busyWindowMs + 1);
  assert.equal(a.busy(), false);
});

test('bienvenidas espaciadas: la segunda espera su turno', () => {
  const { a, said, run } = setup();
  run(VOICE.welcomeQuietMs);
  assert.equal(a.onMember('@ana'), true);
  assert.equal(a.onMember('@luis'), false); // demasiado seguido: queda en espera
  run(VOICE.welcomeMinGapMs);
  assert.deepEqual(said, ['welcome:@ana', 'welcome:@luis']);
});

test('con la voz ocupada la bienvenida espera y va antes que el recordatorio', () => {
  const { a, said, run, setFree } = setup();
  run(VOICE.idleFirstMs - 1_000);
  setFree(false);
  assert.equal(a.onMember('@luis'), false);
  run(3_000); // ya tocaría recordatorio, pero la voz sigue ocupada
  assert.deepEqual(said, []);
  setFree(true);
  run(250);
  assert.deepEqual(said, ['welcome:@luis']);
});

test('si la espera supera el máximo, la bienvenida se descarta', () => {
  const { a, said, run, setFree } = setup();
  setFree(false);
  a.onMember('@tarde');
  run(VOICE.welcomeMaxWaitMs + 500);
  setFree(true);
  run(250);
  assert.ok(!said.includes('welcome:@tarde'));
});

test('si entran varios con la voz ocupada, se saludan en orden de llegada', () => {
  const { a, said, run, setFree } = setup();
  run(VOICE.welcomeQuietMs);
  setFree(false);
  a.onMember('@uno');
  a.onMember('@dos');
  setFree(true);
  run(VOICE.welcomeMinGapMs + 250);
  assert.deepEqual(said, ['welcome:@uno', 'welcome:@dos']);
});

test('la cola de bienvenidas tiene un máximo: se descartan las más antiguas', () => {
  const { a, said, run, setFree } = setup();
  run(VOICE.welcomeQuietMs);
  setFree(false);
  for (const n of ['@a', '@b', '@c', '@d', '@e']) a.onMember(n);
  setFree(true);
  run(VOICE.welcomeMinGapMs * 3 + 250);
  assert.deepEqual(said, ['welcome:@c', 'welcome:@d', 'welcome:@e']);
});

test('si la voz está ocupada el recordatorio espera, no se pierde', () => {
  const { said, run, setFree } = setup();
  setFree(false);
  run(VOICE.idleFirstMs + 2_000);
  assert.deepEqual(said, []);
  setFree(true);
  run(250);
  assert.deepEqual(said, ['idle']);
});

test('se pueden desactivar desde la configuración', () => {
  const { a, said, run } = setup({ welcomeVoice: false, idleVoice: false });
  run(30_000);
  assert.equal(a.onMember('@ana'), false);
  assert.deepEqual(said, []);
});

test('la bienvenida espera 3 s sin actividad', () => {
  const { a, said, run } = setup();
  run(VOICE.welcomeQuietMs);
  a.onInteraction();
  assert.equal(a.onMember('@ana'), false); // acaba de haber actividad
  run(VOICE.welcomeQuietMs - 250);
  assert.deepEqual(said, []);
  run(250);
  assert.deepEqual(said, ['welcome:@ana']);
});

test('si la actividad no para, la bienvenida se descarta al pasar la espera máxima', () => {
  const { a, said, run } = setup();
  a.onMember('@ana');
  // 1 interacción por segundo durante más que la espera máxima: nunca hay 3 s de calma
  for (let i = 0; i < VOICE.welcomeMaxWaitMs / 1000 + 2; i++) { run(1_000); a.onInteraction(); }
  run(VOICE.welcomeQuietMs);
  assert.ok(!said.includes('welcome:@ana'));
});

test('dos bienvenidas seguidas se separan 2 s', () => {
  const { a, said, run } = setup();
  run(VOICE.welcomeQuietMs);
  a.onMember('@uno');
  a.onMember('@dos');
  run(VOICE.welcomeMinGapMs - 250);
  assert.deepEqual(said, ['welcome:@uno']);
  run(250);
  assert.deepEqual(said, ['welcome:@uno', 'welcome:@dos']);
});
