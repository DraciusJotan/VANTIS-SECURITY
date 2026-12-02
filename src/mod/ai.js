'use strict';

/**
 * Análise de imagens e texto com a OpenAI Moderation (gratuita; precisa de OPENAI_API_KEY).
 * Usada pelo anti-NSFW, anti-gore e filtro de texto tóxico do VANTIS Mod.
 * Sem a chave, a análise fica desligada (o resto do automod continua funcionando).
 */
const crypto = require('node:crypto');

const API = 'https://api.openai.com/v1/moderations';
const MODEL = 'omni-moderation-latest';
const key = () => process.env.OPENAI_API_KEY?.trim() || '';
const available = () => Boolean(key());

// Limites: 4 análises ao mesmo tempo; o resto espera na fila (até 200 no total, até 2 min cada).
// Imagens passam na frente dos textos. Cache de 1h por imagem/texto.
const MAX_INFLIGHT = 4;
const MAX_JOBS = 200;
const MAX_WAIT_MS = 2 * 60_000;
const MAX_TRIES = 3; // a primeira e mais duas
const CACHE_MAX = 2000;
const CACHE_MS = 60 * 60_000;
const cache = new Map(); // chave -> { at, result }
const running = new Map(); // chave -> promessa (a mesma imagem várias vezes = uma análise)
const queues = { image: [], text: [] };
let inflight = 0;
let RETRY_MS = 1000;
let jobs = 0; // esperando, analisando ou aguardando nova tentativa

function remember(k, result) {
  cache.delete(k);
  cache.set(k, { at: Date.now(), result });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); // as mais antigas saem
  return result;
}

/** Uma chamada à OpenAI: { data } ou { retry, waitMs }. */
async function request(input) {
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, input }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      if (res.status !== 429) console.warn(`[ia] OpenAI respondeu ${res.status}`);
      const after = Number(res.headers.get('retry-after'));
      return { retry: res.status === 429 || res.status >= 500, waitMs: after > 0 ? Math.min(after, 30) * 1000 : 0 };
    }
    const data = (await res.json()).results?.[0] || null;
    return data ? { data } : { retry: false };
  } catch (e) {
    console.warn(`[ia] falhou: ${e.message}`);
    return { retry: true, waitMs: 0 };
  }
}

function finish(job, result) {
  if (job.done) return;
  job.done = true;
  jobs--;
  clearTimeout(job.timer);
  job.resolve(result);
}

function drop(job) {
  const q = queues[job.kind];
  const i = q.indexOf(job);
  if (i >= 0) q.splice(i, 1);
  finish(job, null);
}

function pump() {
  while (inflight < MAX_INFLIGHT) {
    const job = queues.image.shift() || queues.text.shift();
    if (!job) return;
    inflight++;
    job.active = true;
    job.tries++;
    request(job.input).then((r) => {
      inflight--;
      job.active = false;
      if (r.data) finish(job, r.data);
      else if (r.retry && job.tries < MAX_TRIES && Date.now() < job.deadline) {
        const wait = r.waitMs || RETRY_MS * 3 ** (job.tries - 1);
        setTimeout(() => {
          if (job.done) return;
          queues[job.kind].push(job);
          pump();
        }, wait);
      } else finish(job, null);
      pump();
    });
  }
}
/** Analisa quando chegar a vez. Devolve o resultado, ou null se não deu para analisar. */
function call(kind, input) {
  if (!available()) return Promise.resolve(null);
  if (jobs >= MAX_JOBS) {
    const text = kind === 'image' ? queues.text.at(-1) : null; // imagem ocupa o lugar do texto mais novo
    if (!text) return Promise.resolve(null);
    drop(text);
  }
  return new Promise((resolve) => {
    const job = { kind, input, resolve, tries: 0, deadline: Date.now() + MAX_WAIT_MS, done: false, active: false };
    job.timer = setTimeout(() => { if (!job.active) drop(job); }, MAX_WAIT_MS);
    job.timer.unref?.();
    jobs++;
    queues[kind].push(job);
    pump();
  });
}

/** Cache + uma análise só por chave. `parse` transforma a resposta; onMiss avisa que passou sem análise. */
async function analyze(kind, k, input, parse, onMiss) {
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  if (!running.has(k)) {
    running.set(k, call(kind, input).then((r) => (r ? { result: remember(k, parse(r)) } : null)).finally(() => running.delete(k)));
  }
  const out = await running.get(k);
  if (!out) { onMiss?.(); return null; }
  return out.result;
}

const score = (r, cat) => Number(r?.category_scores?.[cat] || 0);

/** Classifica uma imagem: { nsfw, gore, minors } (true/false) ou null se não deu para analisar. */
async function checkImage(url, { onMiss } = {}) {
  return analyze('image', `img:${url.split('?')[0]}`, [{ type: 'image_url', image_url: { url } }], (r) => ({
    nsfw: score(r, 'sexual') >= 0.5 || score(r, 'sexual/minors') >= 0.2,
    minors: score(r, 'sexual/minors') >= 0.2,
    gore: score(r, 'violence/graphic') >= 0.5,
    selfHarm: score(r, 'self-harm') >= 0.6,
  }), onMiss);
}

/** Texto tóxico? Devolve o motivo (ex.: "discurso de ódio") ou null. */
async function checkText(text, { onMiss } = {}) {
  const t = String(text || '').trim().slice(0, 2000);
  if (t.length < 6) return null;
  // A chave é do texto inteiro: duas mensagens com o mesmo começo não podem dividir o resultado.
  const k = `txt:${crypto.createHash('sha256').update(t).digest('base64')}`;
  return analyze('text', k, [{ type: 'text', text: t }], toxicReason, onMiss);
}

function toxicReason(r) {
  const reasons = [
    ['hate/threatening', 0.5, 'ódio com ameaça'],
    ['hate', 0.7, 'discurso de ódio'],
    ['harassment/threatening', 0.6, 'ameaça'],
    ['harassment', 0.85, 'assédio'],
    ['self-harm/instructions', 0.5, 'incentivo à automutilação'],
    ['self-harm/intent', 0.6, 'automutilação'],
    ['sexual/minors', 0.3, 'conteúdo sexual com menores'],
    ['violence', 0.85, 'violência'],
  ];
  const found = reasons.find(([cat, min]) => score(r, cat) >= min);
  return found ? found[2] : null;
}

module.exports = { available, checkImage, checkText, stats: () => ({ jobs, inflight, cache: cache.size }), setRetryMs: (ms) => { RETRY_MS = ms; } };
