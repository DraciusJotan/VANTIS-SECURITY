'use strict';
// Chaves de torneio: toda combinação termina, com um campeão, sem repetir jogo e com as derrotas certas.
const assert = require('node:assert');
const B = require('../src/utility/bracket');
let games = 0;
for (const format of ['single', 'double', 'round', 'swiss']) {
  for (let n = 2; n <= 33; n++) {
    for (let k = 0; k < 6; k++) {
      const t = B.create(format, n, { third: k % 2 === 0 });
      const losses = Array(n).fill(0);
      const met = new Map();
      let guard = 0;
      while (!B.finished(t)) {
        assert.ok(guard++ < 5000, `${format} ${n} travou`);
        const open = B.ready(t);
        assert.ok(open.length, `${format} ${n} sem jogo pronto`);
        const m = open[Math.floor(Math.random() * open.length)];
        assert.ok(m.slots[0] !== m.slots[1]);
        const w = k === 1 ? Math.min(...m.slots) : m.slots[Math.floor(Math.random() * 2)]; // k=1: o melhor sempre vence
        if (m.side !== '3') losses[m.slots.find((x) => x !== w)]++;
        const key = [...m.slots].sort((a, b) => a - b).join();
        met.set(key, (met.get(key) || 0) + 1);
        B.report(t, m.id, w, [2, 1]);
        assert.throws(() => B.report(t, m.id, w));
        games++;
      }
      const p = B.placing(t);
      assert.equal(new Set(p).size, n, `${format} ${n} colocação`); assert.equal(p.length, n);
      if (format === 'single') { assert.equal(losses[p[0]], 0); assert.ok(losses.every((x, i) => i === p[0] || x === 1)); if (k === 1) assert.deepEqual(p.slice(0, 2), [0, 1]); }
      if (format === 'double') { assert.ok(losses[p[0]] <= 1); assert.ok(losses.every((x, i) => i === p[0] || x === 2), `${n} ${losses}`); if (k === 1) assert.deepEqual(p.slice(0, 2), [0, 1]); }
      if (format === 'round') { assert.equal(met.size, (n * (n - 1)) / 2); assert.ok([...met.values()].every((x) => x === 1)); if (k === 1) assert.equal(p[0], 0); }
      if (format === 'swiss' && n >= 6) assert.ok([...met.values()].every((x) => x === 1), `suíço ${n} repetiu`);
    }
  }
}
assert.throws(() => B.create('single', 1));
console.log(`CHAVES OK: ${games} jogos simulados nos 4 formatos`);
