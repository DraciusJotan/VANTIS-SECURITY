'use strict';

/**
 * Armazenamento do bot: configuração, incidentes e backups de cada servidor.
 *
 * Dois modos, com a mesma interface:
 *  - DATABASE_URL definida  → Postgres (hospedagem: o disco do Render grátis é apagado a cada reinício).
 *  - sem DATABASE_URL        → arquivos JSON na pasta data/ (uso local).
 *
 * O estado de cada servidor e a lista de backups ficam em memória (leitura síncrona e rápida);
 * as gravações vão para o disco/banco em seguida. Só o conteúdo completo de um backup é lido sob demanda.
 */
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_CONFIG, migrateConfig } = require('./config');

const DATA_DIR = path.resolve(process.env.VANTIS_BOT_DATA_DIR || path.join(__dirname, '..', 'data'));
const DATABASE_URL = process.env.DATABASE_URL?.trim() || null;
const MAX_INCIDENTS = 300;
const VALID_ID = /^[\w-]{1,64}$/;

const states = new Map(); // guildId -> estado
const backupIndex = new Map(); // guildId -> [meta, ...] (mais novo primeiro)
let driver = null;

function normalizeState(raw = {}) {
  return {
    // Mantém TODOS os campos salvos (assinaturas das contas, Mod, casos...): só normaliza os conhecidos abaixo.
    // Antes, campos fora desta lista (ex.: userLicenses) sumiam a cada reinício.
    ...raw,
    config: migrateConfig({ ...DEFAULT_CONFIG, ...(raw.config || {}) }),
    lockdown: raw.lockdown || null,
    incidents: raw.incidents || [],
    lastBackupAt: raw.lastBackupAt || null,
    license: raw.license || null, // assinatura do servidor (veja licensing.js)
    // Só no registro global ("__global__"): keys, configurações de venda e keys grátis já pegas.
    ...(raw.keys ? { keys: raw.keys } : {}),
    ...(raw.settings ? { settings: raw.settings } : {}),
    ...(raw.freeClaims ? { freeClaims: raw.freeClaims } : {}),
    ...(raw.orders ? { orders: raw.orders } : {}),
  };
}

const metaOf = (b) => ({ id: b.id, name: b.name, auto: Boolean(b.auto), safety: Boolean(b.safety), createdAt: b.createdAt, createdById: b.createdById || null, counts: b.counts || {} });

// ---------------------------------------------------------------------------
// Driver: arquivos
// ---------------------------------------------------------------------------
function fileDriver() {
  const guildFile = (id) => path.join(DATA_DIR, 'guilds', `${id}.json`);
  const backupDir = (id) => path.join(DATA_DIR, 'backups', id);

  function readJson(file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return fallback;
      console.error(`[storage] Falha ao ler ${file}: ${e.message}`);
      try { fs.copyFileSync(file, `${file}.corrompido-${Date.now()}`); } catch { /* ignora */ }
      return fallback;
    }
  }
  function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }
  const list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

  return {
    name: `arquivos em ${DATA_DIR}`,
    async load() {
      for (const f of list(path.join(DATA_DIR, 'guilds')).filter((x) => x.endsWith('.json'))) {
        states.set(f.slice(0, -5), normalizeState(readJson(path.join(DATA_DIR, 'guilds', f), {})));
      }
      for (const gid of list(path.join(DATA_DIR, 'backups'))) {
        const metas = list(backupDir(gid))
          .filter((f) => f.endsWith('.json'))
          .map((f) => readJson(path.join(backupDir(gid), f), null))
          .filter(Boolean)
          .map(metaOf);
        backupIndex.set(gid, metas);
      }
    },
    async saveState(id, state) { writeJson(guildFile(id), state); try { sizes.set(id, fs.statSync(guildFile(id)).size); } catch { /* ignora */ } },
    async saveBackup(gid, b) { writeJson(path.join(backupDir(gid), `${b.id}.json`), b); },
    async loadBackup(gid, id) { return readJson(path.join(backupDir(gid), `${id}.json`), null); },
    async deleteBackup(gid, id) { try { fs.unlinkSync(path.join(backupDir(gid), `${id}.json`)); } catch { /* já não existe */ } },
    snapshots: {
      file: (id) => path.join(DATA_DIR, 'snapshots', `${id}.json.gz`),
      async save(meta, data) { fs.mkdirSync(path.join(DATA_DIR, 'snapshots'), { recursive: true }); fs.writeFileSync(this.file(meta.id), data); writeJson(this.file(meta.id).replace('.json.gz', '.meta.json'), meta); },
      async list() { return list(path.join(DATA_DIR, 'snapshots')).filter((f) => f.endsWith('.meta.json')).map((f) => readJson(path.join(DATA_DIR, 'snapshots', f), null)).filter(Boolean); },
      async load(id) { try { return fs.readFileSync(this.file(id)); } catch { return null; } },
      async remove(id) { for (const f of [this.file(id), this.file(id).replace('.json.gz', '.meta.json')]) fs.rmSync(f, { force: true }); },
    },
    async close() {},
  };
}

// ---------------------------------------------------------------------------
// Driver: Postgres
// ---------------------------------------------------------------------------
function pgDriver() {
  const { Pool } = require('pg');
  // O Neon entrega "sslmode=require"; o driver pg já trata isso como verify-full (valida o certificado)
  // e avisa que vai mudar. Deixamos explícito o modo mais seguro, que também cala o aviso.
  const connectionString = DATABASE_URL.replace(/([?&])sslmode=(require|prefer|verify-ca)(?=&|$)/, '$1sslmode=verify-full');
  const pool = new Pool({ connectionString, max: 4, idleTimeoutMillis: 30_000 });
  pool.on('error', (e) => console.error('[storage] Erro na conexão com o banco:', e.message));

  return {
    name: 'Postgres (DATABASE_URL)',
    async load() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS vs_guild_state (
          guild_id   text PRIMARY KEY,
          data       jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS vs_backups (
          guild_id   text   NOT NULL,
          id         text   NOT NULL,
          name       text   NOT NULL,
          auto       boolean NOT NULL,
          created_at bigint NOT NULL,
          created_by text,
          counts     jsonb  NOT NULL,
          data       jsonb  NOT NULL,
          PRIMARY KEY (guild_id, id)
        );
        ALTER TABLE vs_backups ADD COLUMN IF NOT EXISTS safety boolean NOT NULL DEFAULT false;
        CREATE TABLE IF NOT EXISTS vs_snapshots (
          id         text PRIMARY KEY,
          created_at bigint NOT NULL,
          size       integer NOT NULL,
          sha        text NOT NULL,
          data       bytea NOT NULL
        );`);
      const st = await pool.query('SELECT guild_id, data FROM vs_guild_state');
      for (const r of st.rows) states.set(r.guild_id, normalizeState(r.data));
      const bk = await pool.query('SELECT guild_id, id, name, auto, safety, created_at, created_by, counts FROM vs_backups ORDER BY created_at DESC');
      for (const r of bk.rows) {
        if (!backupIndex.has(r.guild_id)) backupIndex.set(r.guild_id, []);
        backupIndex.get(r.guild_id).push({ id: r.id, name: r.name, auto: r.auto, safety: r.safety, createdAt: Number(r.created_at), createdById: r.created_by, counts: r.counts });
      }
    },
    async saveState(id, state) {
      const text = JSON.stringify(state);
      sizes.set(id, text.length);
      await pool.query(
        `INSERT INTO vs_guild_state (guild_id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (guild_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [id, text],
      );
    },
    async saveBackup(gid, b) {
      await pool.query(
        `INSERT INTO vs_backups (guild_id, id, name, auto, created_at, created_by, counts, data, safety)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (guild_id, id) DO UPDATE SET data = EXCLUDED.data, name = EXCLUDED.name, counts = EXCLUDED.counts`,
        [gid, b.id, b.name, Boolean(b.auto), b.createdAt, b.createdById || null, JSON.stringify(b.counts || {}), JSON.stringify(b), Boolean(b.safety)],
      );
    },
    async loadBackup(gid, id) {
      const r = await pool.query('SELECT data FROM vs_backups WHERE guild_id = $1 AND id = $2', [gid, id]);
      return r.rows[0]?.data || null;
    },
    async deleteBackup(gid, id) {
      await pool.query('DELETE FROM vs_backups WHERE guild_id = $1 AND id = $2', [gid, id]);
    },
    snapshots: {
      async save(m, data) { await pool.query('INSERT INTO vs_snapshots (id, created_at, size, sha, data) VALUES ($1, $2, $3, $4, $5)', [m.id, m.createdAt, m.size, m.sha, data]); },
      async list() { return (await pool.query('SELECT id, created_at, size, sha FROM vs_snapshots')).rows.map((r) => ({ id: r.id, createdAt: Number(r.created_at), size: r.size, sha: r.sha })); },
      async load(id) { return (await pool.query('SELECT data FROM vs_snapshots WHERE id = $1', [id])).rows[0]?.data || null; },
      async remove(id) { await pool.query('DELETE FROM vs_snapshots WHERE id = $1', [id]); },
    },
    async close() { await pool.end(); },
  };
}

// ---------------------------------------------------------------------------
// Interface pública
// ---------------------------------------------------------------------------

/** Conecta e carrega tudo para a memória. Chamar uma vez, antes de usar o resto. */
async function init() {
  driver = DATABASE_URL ? pgDriver() : fileDriver();
  await driver.load();
  for (const list of backupIndex.values()) list.sort((a, b) => b.createdAt - a.createdAt);
  return driver.name;
}

function getGuildState(guildId) {
  if (!states.has(guildId)) states.set(guildId, normalizeState());
  return states.get(guildId);
}

// Gravações do estado agrupadas por servidor (várias mudanças seguidas = 1 escrita).
const pendingSaves = new Map();
const sizes = new Map(); // tamanho da última gravação
/** Registro pequeno grava em 0,25s. Registro grande espera mais, para juntar várias mudanças numa escrita só. */
const saveDelay = (id) => { const n = sizes.get(id) || 0; return id.startsWith('__') || n < 100_000 ? 250 : n < 1_000_000 ? 2000 : 5000; };
let saveFailedAt = null; // a última gravação falhou?
function saveGuildState(guildId) {
  const state = states.get(guildId);
  if (!state) return;
  if (state.incidents.length > MAX_INCIDENTS) state.incidents.length = MAX_INCIDENTS;
  if (pendingSaves.has(guildId)) return;
  pendingSaves.set(guildId, setTimeout(() => flushOne(guildId), saveDelay(guildId)));
}
async function flushOne(guildId) {
  clearTimeout(pendingSaves.get(guildId));
  pendingSaves.delete(guildId);
  const state = states.get(guildId);
  if (!state || !driver) return;
  try {
    await driver.saveState(guildId, state);
    saveFailedAt = null;
  } catch (e) {
    saveFailedAt = Date.now();
    console.error(`[storage] Falha ao salvar o servidor ${guildId}: ${e.message} — nova tentativa em 10s`);
    if (!pendingSaves.has(guildId)) pendingSaves.set(guildId, setTimeout(() => flushOne(guildId), 10_000));
  }
}

/** Grava tudo o que está pendente (usar antes de desligar). */
async function flush() {
  await Promise.all([...pendingSaves.keys()].map(flushOne));
}

async function close() {
  await flush();
  await driver?.close();
}

async function saveBackup(guildId, backup) {
  await driver.saveBackup(guildId, backup);
  const list = (backupIndex.get(guildId) || []).filter((b) => b.id !== backup.id);
  list.unshift(metaOf(backup));
  list.sort((a, b) => b.createdAt - a.createdAt);
  backupIndex.set(guildId, list);
}

async function loadBackup(guildId, id) {
  if (!VALID_ID.test(id || '')) return null;
  return driver.loadBackup(guildId, id);
}

async function deleteBackup(guildId, id) {
  if (!VALID_ID.test(id || '')) return false;
  const list = backupIndex.get(guildId) || [];
  if (!list.some((b) => b.id === id)) return false;
  await driver.deleteBackup(guildId, id);
  backupIndex.set(guildId, list.filter((b) => b.id !== id));
  return true;
}

/** Metadados dos backups do servidor, do mais novo para o mais antigo. */
function listBackups(guildId) {
  return [...(backupIndex.get(guildId) || [])];
}

/** Todos os registros em memória: [[id, estado], ...]. */
const allStates = () => [...states.entries()];

/** Substitui registros inteiros (usado só para voltar uma cópia de segurança, com o bot desligado). */
async function importStates(map) {
  for (const [id, raw] of Object.entries(map)) {
    const state = normalizeState(raw);
    states.set(id, state);
    await driver.saveState(id, state);
  }
}

module.exports = {
  allStates,
  importStates,
  snapshots: () => driver.snapshots,
  health: () => ({ ok: !saveFailedAt }),
  DATA_DIR,
  init,
  flush,
  close,
  getGuildState,
  saveGuildState,
  saveBackup,
  loadBackup,
  deleteBackup,
  listBackups,
};
