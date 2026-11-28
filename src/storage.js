'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_CONFIG } = require('./config');

const DATA_DIR = path.resolve(process.env.VANTIS_BOT_DATA_DIR || path.join(__dirname, '..', 'data'));
const MAX_INCIDENTS = 300;

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    // Arquivo corrompido: guarda uma cópia e segue com o padrão, em vez de derrubar o bot.
    console.error(`[storage] Falha ao ler ${file}: ${e.message}`);
    try { fs.copyFileSync(file, `${file}.corrompido-${Date.now()}`); } catch { /* ignora */ }
    return fallback;
  }
}

/** Escrita atômica: grava num temporário e renomeia. */
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const guildFile = (guildId) => path.join(DATA_DIR, 'guilds', `${guildId}.json`);
const backupDir = (guildId) => path.join(DATA_DIR, 'backups', guildId);

const states = new Map();

function getGuildState(guildId) {
  if (!states.has(guildId)) {
    const raw = readJson(guildFile(guildId), {});
    states.set(guildId, {
      config: { ...DEFAULT_CONFIG, ...(raw.config || {}) },
      lockdown: raw.lockdown || null,
      incidents: raw.incidents || [],
      lastBackupAt: raw.lastBackupAt || null,
    });
  }
  return states.get(guildId);
}

function saveGuildState(guildId) {
  const state = states.get(guildId);
  if (!state) return;
  if (state.incidents.length > MAX_INCIDENTS) state.incidents.length = MAX_INCIDENTS;
  writeJson(guildFile(guildId), state);
}

const VALID_ID = /^[\w-]{1,64}$/;

function saveBackup(guildId, backup) {
  writeJson(path.join(backupDir(guildId), `${backup.id}.json`), backup);
}

function loadBackup(guildId, id) {
  if (!VALID_ID.test(id)) return null;
  return readJson(path.join(backupDir(guildId), `${id}.json`), null);
}

function deleteBackup(guildId, id) {
  if (!VALID_ID.test(id)) return false;
  try {
    fs.unlinkSync(path.join(backupDir(guildId), `${id}.json`));
    return true;
  } catch {
    return false;
  }
}

/** Metadados dos backups do servidor, do mais novo para o mais antigo. */
function listBackups(guildId) {
  let files = [];
  try {
    files = fs.readdirSync(backupDir(guildId)).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  return files
    .map((f) => readJson(path.join(backupDir(guildId), f), null))
    .filter(Boolean)
    .map((b) => ({ id: b.id, name: b.name, auto: b.auto, createdAt: b.createdAt, createdById: b.createdById, counts: b.counts }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

module.exports = {
  DATA_DIR,
  getGuildState,
  saveGuildState,
  saveBackup,
  loadBackup,
  deleteBackup,
  listBackups,
};
