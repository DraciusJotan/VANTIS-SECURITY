'use strict';

/**
 * Análise de imagens e texto com a OpenAI Moderation (gratuita; precisa de OPENAI_API_KEY).
 * Usada pelo anti-NSFW, anti-gore e filtro de texto tóxico do VANTIS Mod.
 * Sem a chave, a análise fica desligada (o resto do automod continua funcionando).
 */
const API = 'https://api.openai.com/v1/moderations';
const MODEL = 'omni-moderation-latest';
const key = () => process.env.OPENAI_API_KEY?.trim() || '';
const available = () => Boolean(key());

// Limites: no máximo 4 análises ao mesmo tempo e um cache de 1h por imagem/texto.
const MAX_INFLIGHT = 4;
let inflight = 0;
const cache = new Map(); // chave -> { at, result }
const CACHE_MS = 60 * 60_000;

function remember(k, result) {
  cache.set(k, { at: Date.now(), result });
  if (cache.size > 2000) for (const [ck, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(ck);
  return result;
}

async function call(input) {
  if (!available() || inflight >= MAX_INFLIGHT) return null;
  inflight++;
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, input }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      if (res.status !== 429) console.warn(`[ia] OpenAI respondeu ${res.status}`);
      return null;
    }
    const data = await res.json();
    return data.results?.[0] || null;
  } catch (e) {
    console.warn(`[ia] falhou: ${e.message}`);
    return null;
  } finally {
    inflight--;
  }
}

const score = (r, cat) => Number(r?.category_scores?.[cat] || 0);

/** Classifica uma imagem: { nsfw, gore, minors } (true/false) ou null se não deu para analisar. */
async function checkImage(url) {
  const k = `img:${url.split('?')[0]}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const r = await call([{ type: 'image_url', image_url: { url } }]);
  if (!r) return null;
  return remember(k, {
    nsfw: score(r, 'sexual') >= 0.5 || score(r, 'sexual/minors') >= 0.2,
    minors: score(r, 'sexual/minors') >= 0.2,
    gore: score(r, 'violence/graphic') >= 0.5,
    selfHarm: score(r, 'self-harm') >= 0.6,
  });
}

/** Texto tóxico? Devolve o motivo (ex.: "discurso de ódio") ou null. */
async function checkText(text) {
  const t = String(text || '').trim();
  if (t.length < 6) return null;
  const k = `txt:${t.slice(0, 500)}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const r = await call([{ type: 'text', text: t.slice(0, 2000) }]);
  if (!r) return null;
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
  return remember(k, found ? found[2] : null);
}

module.exports = { available, checkImage, checkText };
