'use strict';

/**
 * Fila de música de um servidor — SEM nada do Discord, para dar para testar sozinha.
 * O player (player.js) é quem liga isto ao áudio de verdade.
 *
 * Faixa: { title, url, durationSec, thumbnail, requestedBy, source }
 * Loop:  'off' | 'track' (repete a faixa atual) | 'queue' (a faixa volta para o fim)
 */
const LOOP_MODES = ['off', 'track', 'queue'];
const MAX_TRACKS = 500;

class Queue {
  constructor() {
    this.tracks = [];      // próximas a tocar
    this.current = null;   // tocando agora
    this.history = [];     // já tocadas (para /back)
    this.loop = 'off';
    this.volume = 100;     // 0–100
  }

  get size() { return this.tracks.length; }
  get isEmpty() { return !this.current && this.tracks.length === 0; }

  /** Espaço que ainda cabe na fila (não deixa passar de MAX_TRACKS). */
  get room() { return Math.max(0, MAX_TRACKS - this.tracks.length - (this.current ? 1 : 0)); }

  add(track, { front = false } = {}) {
    if (this.room <= 0) return false;
    if (front) this.tracks.unshift(track); else this.tracks.push(track);
    return true;
  }

  /** Adiciona várias; devolve quantas entraram (corta no limite). */
  addMany(list, opts = {}) {
    let n = 0;
    for (const t of list) { if (!this.add(t, opts)) break; n++; }
    return n;
  }

  /**
   * Decide a próxima faixa e move a atual para o histórico.
   * Respeita o loop. Devolve a nova faixa atual (ou null se acabou).
   * `skip` = true quando veio de /skip (no loop 'track', pular ignora a repetição).
   */
  next({ skip = false } = {}) {
    const prev = this.current;
    if (prev && this.loop === 'track' && !skip) return prev; // repete a mesma
    if (prev) {
      this.history.push(prev);
      if (this.history.length > 100) this.history.shift();
      if (this.loop === 'queue') this.tracks.push(prev); // volta para o fim
    }
    this.current = this.tracks.shift() || null;
    return this.current;
  }

  /** Volta para a faixa anterior; a atual volta para o começo da fila. Devolve a nova atual ou null. */
  back() {
    const prev = this.history.pop();
    if (!prev) return null;
    if (this.current) this.tracks.unshift(this.current);
    this.current = prev;
    return prev;
  }

  /** Pula N faixas: devolve a primeira delas que vai tocar (via next). */
  skip(n = 1) {
    for (let i = 1; i < n; i++) this.tracks.shift();
    return this.next({ skip: true });
  }

  /** Vai direto para a posição `pos` (1 = próxima da fila), descartando as da frente. */
  jump(pos) {
    const i = Math.floor(pos) - 1;
    if (i < 0 || i >= this.tracks.length) return null;
    this.tracks.splice(0, i);
    return this.next({ skip: true });
  }

  remove(pos) {
    const i = Math.floor(pos) - 1;
    if (i < 0 || i >= this.tracks.length) return null;
    return this.tracks.splice(i, 1)[0];
  }

  move(from, to) {
    const a = Math.floor(from) - 1;
    let b = Math.floor(to) - 1;
    if (a < 0 || a >= this.tracks.length || b < 0 || b >= this.tracks.length) return false;
    const [t] = this.tracks.splice(a, 1);
    this.tracks.splice(b, 0, t);
    return true;
  }

  clear() { const n = this.tracks.length; this.tracks = []; return n; }

  /** Embaralha a fila (Fisher–Yates). `rng` dá para injetar nos testes. */
  shuffle(rng = Math.random) {
    for (let i = this.tracks.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [this.tracks[i], this.tracks[j]] = [this.tracks[j], this.tracks[i]];
    }
    return this.tracks.length;
  }

  setLoop(mode) {
    if (!LOOP_MODES.includes(mode)) return false;
    this.loop = mode;
    return true;
  }

  cycleLoop() {
    this.loop = LOOP_MODES[(LOOP_MODES.indexOf(this.loop) + 1) % LOOP_MODES.length];
    return this.loop;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(100, Math.round(v)));
    return this.volume;
  }

  /** Duração total do que ainda falta tocar, em segundos (0 se algo for ao vivo/sem duração). */
  totalDurationSec() {
    const all = [this.current, ...this.tracks].filter(Boolean);
    return all.reduce((t, x) => t + (x.durationSec || 0), 0);
  }
}

module.exports = { Queue, LOOP_MODES, MAX_TRACKS };
