'use strict';
// Testa a fila de música (src/music/queue.js) — lógica pura, sem Discord nem áudio.
const assert = require('node:assert');
const path = require('node:path');
const { Queue, LOOP_MODES } = require(path.resolve(__dirname, '..', 'src/music/queue'));

let n = 0;
const ok = (m) => console.log(`  ok ${String(++n).padStart(2, '0')}  ${m}`);
const mk = (id) => ({ title: `t${id}`, url: `u${id}`, durationSec: 10, requestedBy: 'x', source: 'youtube' });

try {
  // começa vazia
  let q = new Queue();
  assert.equal(q.isEmpty, true, 'fila nova é vazia');
  assert.equal(q.loop, 'off');

  // add / addMany / front
  q.addMany([mk(1), mk(2), mk(3)]);
  assert.equal(q.size, 3, 'addMany enfileira tudo');
  assert.ok(q.add(mk(4), { front: true }) && q.tracks[0].url === 'u4', 'front coloca na frente');
  q.remove(1); // tira a u4
  ok('add/addMany/front');

  // next normal: atual sai da fila, anteriores vão para o histórico
  assert.equal(q.next().url, 'u1', 'primeira faixa');
  assert.equal(q.current.url, 'u1');
  assert.equal(q.next().url, 'u2', 'segue para a próxima');
  assert.equal(q.history.at(-1).url, 'u1', 'a anterior foi para o histórico');
  ok('next + histórico');

  // loop 'track': next repete a mesma; skip fura a repetição
  q.setLoop('track');
  assert.equal(q.next().url, 'u2', 'loop faixa repete a atual');
  assert.equal(q.next().url, 'u2', 'continua repetindo');
  assert.equal(q.skip().url, 'u3', 'skip fura o loop de faixa');
  ok('loop faixa');

  // loop 'queue': a faixa tocada volta para o fim
  q = new Queue();
  q.addMany([mk(1), mk(2)]);
  q.setLoop('queue');
  assert.equal(q.next().url, 'u1');
  assert.equal(q.next().url, 'u2');
  assert.equal(q.tracks[0].url, 'u1', 'loop fila recicla a faixa');
  ok('loop fila');

  // off: ao fim da fila, para
  q = new Queue();
  q.add(mk(1));
  q.next();
  assert.equal(q.next(), null, 'sem loop, acaba em null');
  ok('fim sem loop');

  // back: volta a anterior e devolve a atual para a frente
  q = new Queue();
  q.addMany([mk(1), mk(2), mk(3)]);
  q.next(); q.next();
  assert.equal(q.back().url, 'u1', 'back volta para u1');
  assert.equal(q.tracks[0].url, 'u2', 'a que tocava voltou para a frente');
  assert.equal(q.back(), null, 'sem histórico, back é null');
  ok('back');

  // jump / move / remove / clear
  q = new Queue();
  q.addMany([mk(1), mk(2), mk(3), mk(4)]);
  assert.equal(q.jump(3).url, 'u3', 'jump vai para a 3ª');
  q = new Queue();
  q.addMany([mk(1), mk(2), mk(3)]);
  assert.ok(q.move(3, 1) && q.tracks[0].url === 'u3', 'move leva a 3ª para a 1ª');
  assert.equal(q.remove(2).url, 'u1', 'remove tira pela posição'); // sobra [u3, u2]
  assert.equal(q.clear(), 2, 'clear esvazia e conta');
  assert.equal(q.move(1, 2), false, 'move inválido falha');
  assert.equal(q.remove(9), null, 'remove fora do alcance é null');
  ok('jump/move/remove/clear');

  // shuffle determinístico (rng com semente): mesma semente, mesma ordem, sem perder faixa
  const seeded = () => { let s = 42; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; };
  const q1 = new Queue(); q1.addMany([mk(1), mk(2), mk(3), mk(4), mk(5)]); q1.shuffle(seeded());
  const q2 = new Queue(); q2.addMany([mk(1), mk(2), mk(3), mk(4), mk(5)]); q2.shuffle(seeded());
  assert.deepEqual(q1.tracks.map((t) => t.url), q2.tracks.map((t) => t.url), 'shuffle com mesma semente dá a mesma ordem');
  assert.equal(q1.tracks.length, 5, 'shuffle não perde faixa');
  ok('shuffle');

  // loop / volume / duração
  q = new Queue();
  assert.equal(q.cycleLoop(), 'track'); assert.equal(q.cycleLoop(), 'queue'); assert.equal(q.cycleLoop(), 'off');
  assert.equal(q.setLoop('nada'), false, 'modo inválido recusado');
  assert.equal(q.setVolume(250), 100, 'volume limita em 100');
  assert.equal(q.setVolume(-5), 0, 'volume não fica negativo');
  q.addMany([mk(1), mk(2)]); q.next();
  assert.equal(q.totalDurationSec(), 20, 'duração total soma atual + fila');
  assert.deepEqual(LOOP_MODES, ['off', 'track', 'queue']);
  ok('loop/volume/duração');

  console.log(`\nMÚSICA: ${n} VERIFICAÇÕES OK`);
  process.exit(0);
} catch (e) {
  console.error('\nFALHOU:', e);
  process.exit(1);
}
