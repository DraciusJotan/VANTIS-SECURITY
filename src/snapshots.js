'use strict';

/**
 * Cópia de segurança dos dados do bot (vendas, assinaturas, keys, configurações e histórico), uma vez por dia.
 * Guarda as 14 mais recentes. Os backups da estrutura dos servidores ficam de fora: eles já têm histórico próprio.
 * Para voltar uma cópia: scripts/restore-snapshot.js, com o bot desligado.
 */
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const storage = require('./storage');

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const DAY = 86_400_000;
const KEEP = 14;
const SKIP = new Set(['__status__', '__sessions__']);
const VALID = /^snap-\d{13}$/;

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
let running = null;

async function create(now = Date.now()) {
  if (running) return running;
  running = (async () => {
    const states = Object.fromEntries(storage.allStates().filter(([id]) => !SKIP.has(id)));
    const data = await gzip(JSON.stringify({ version: 1, createdAt: now, states }));
    const meta = { id: `snap-${now}`, createdAt: now, size: data.length, sha: sha(data) };
    await storage.snapshots().save(meta, data);
    // confere lendo de volta: uma cópia que não abre não serve
    const back = await storage.snapshots().load(meta.id);
    if (!back || sha(back) !== meta.sha) {
      await storage.snapshots().remove(meta.id).catch(() => {});
      throw new Error('a cópia gravada não confere com a original');
    }
    const all = await list();
    for (const old of all.slice(KEEP)) await storage.snapshots().remove(old.id);
    return meta;
  })().finally(() => { running = null; });
  return running;
}

/** Da mais nova para a mais antiga. */
async function list() {
  return (await storage.snapshots().list()).sort((a, b) => b.createdAt - a.createdAt);
}

async function load(id) {
  return VALID.test(id || '') ? storage.snapshots().load(id) : null;
}

/** Conteúdo de uma cópia, conferido. */
async function open(id) {
  const meta = (await list()).find((m) => m.id === id);
  const data = meta && (await load(id));
  if (!data) throw new Error('Cópia não encontrada.');
  if (sha(data) !== meta.sha) throw new Error('A cópia está danificada.');
  const parsed = JSON.parse((await gunzip(data)).toString('utf8'));
  if (parsed.version !== 1 || typeof parsed.states !== 'object') throw new Error('Formato de cópia desconhecido.');
  return parsed;
}

let lastTry = 0;
/** Cria a cópia do dia, se ainda não existe. Se falhar, tenta de novo em 1 hora. */
async function daily(now = Date.now()) {
  if (now - lastTry < 3_600_000) return null;
  lastTry = now;
  const [last] = await list();
  if (last && now - last.createdAt < DAY) return null;
  return create(now);
}

module.exports = { create, list, load, open, daily, KEEP };
