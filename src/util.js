'use strict';

const BOT_NAME = 'V A N T I S - SECURITY';

const COLORS = {
  brand: 0xc02a38,
  ok: 0xc02a38,
  info: 0xc02a38,
  warn: 0xc02a38,
  danger: 0xc02a38,
};

/** Timestamp do Discord (<t:...>) — mostra a data no fuso de quem lê. */
function ts(ms, style = 'f') {
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

/** Executa `fn` sobre `items` com no máximo `limit` chamadas simultâneas. */
async function runPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const idx = next++;
      try {
        results[idx] = { ok: true, value: await fn(items[idx], idx) };
      } catch (error) {
        results[idx] = { ok: false, error, item: items[idx] };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function randomSuffix(len = 3) {
  return Math.random().toString(36).slice(2, 2 + len).padEnd(len, '0');
}

/** ID legível para backups: 20261128-1530-x7k */
function backupId(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}-${randomSuffix()}`;
}

function incidentId() {
  return Date.now().toString(36).slice(-6) + randomSuffix(2);
}

function truncate(text, max) {
  if (!text) return '';
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function errMsg(error) {
  return truncate(error?.message || String(error), 200);
}

module.exports = { BOT_NAME, COLORS, ts, runPool, backupId, incidentId, truncate, errMsg };
