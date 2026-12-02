'use strict';

/**
 * Página pública de status. A marca de "estou vivo" é gravada a cada 30 min (pouco, para o banco gratuito poder dormir)
 * e ao desligar. Um intervalo maior que o esperado entre marcas vira uma queda no histórico.
 * A página roda no mesmo serviço do bot: se ele cair, ela também fica fora do ar.
 */
const storage = require('./storage');
const store = require('./store');

const ID = '__status__';
const BEAT_MS = 30 * 60_000;
const DAY = 86_400_000;
const KEEP_DAYS = 90;
const MIN_OUTAGE = 5 * 60_000; // reinício de atualização (menos de 5 min) não conta como queda
const DISCORD_GRACE = 2 * 60_000;

function data() {
  const s = storage.getGuildState(ID);
  if (!s.status) s.status = { since: Date.now(), lastBeat: 0, clean: false, outages: [] };
  return s.status;
}
const save = () => storage.saveGuildState(ID);

function prune(s, now) {
  s.outages = s.outages.filter((o) => o.to > now - KEEP_DAYS * DAY).slice(-500);
}

/** Ao ligar: descobre se houve queda desde a última marca. */
function boot(now = Date.now()) {
  const s = data();
  if (s.lastBeat) {
    const gap = now - s.lastBeat;
    // Desligou avisando: a marca é exata. Sem aviso: pode ter vivido até 30 min depois dela.
    if (gap > (s.clean ? MIN_OUTAGE : BEAT_MS + MIN_OUTAGE)) s.outages.push({ from: s.lastBeat, to: now, kind: 'offline', approx: !s.clean });
  }
  s.lastBeat = now;
  s.clean = false;
  prune(s, now);
  save();
}

function beat(now = Date.now()) {
  const s = data();
  if (now - s.lastBeat < BEAT_MS) return;
  s.lastBeat = now;
  prune(s, now);
  save();
}

function shutdown(now = Date.now()) {
  closeDiscord(now);
  Object.assign(data(), { lastBeat: now, clean: true });
  save();
}

let discordDown = null;
function closeDiscord(now) {
  if (discordDown && now - discordDown >= DISCORD_GRACE) {
    data().outages.push({ from: discordDown, to: now, kind: 'discord', approx: false });
    save();
  }
  discordDown = null;
}
/** Chamado de tempos em tempos com o estado da conexão. */
function discord(ready, now = Date.now()) {
  if (ready) closeDiscord(now);
  else discordDown ??= now;
}

function report(client, now = Date.now()) {
  const s = data();
  const ready = client.isReady();
  const db = storage.health();
  const start = Math.max(s.since, now - KEEP_DAYS * DAY);
  const key = (ms) => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10); // dia em Brasília
  const down = {};
  let downMs = 0;
  for (const o of s.outages) {
    let t = Math.max(o.from, start);
    downMs += Math.max(0, o.to - t);
    while (t < o.to) { // reparte a queda pelos dias
      const next = Math.min(o.to, Math.floor((t - 3 * 3_600_000) / DAY) * DAY + DAY + 3 * 3_600_000);
      down[key(t)] = (down[key(t)] || 0) + (next - t);
      t = next;
    }
  }
  const days = [];
  for (let i = KEEP_DAYS - 1; i >= 0; i--) {
    const k = key(now - i * DAY);
    days.push({ day: k, known: k >= key(s.since), downMin: Math.ceil((down[k] || 0) / 60_000) });
  }
  const total = Math.max(1, now - start);
  return {
    ok: ready && db.ok,
    parts: [
      { name: 'Bot no Discord', ok: ready, text: ready ? 'Conectado' : 'Reconectando' },
      { name: 'Site e Hub', ok: true, text: 'No ar' },
      { name: 'Banco de dados', ok: db.ok, text: db.ok ? 'Gravando normalmente' : 'Com problema para gravar' },
      { name: 'Loja', ok: store.enabled(), text: store.enabled() ? 'Recebendo pedidos' : 'Pagamento desligado' },
    ],
    uptime: Math.round((1 - Math.min(downMs, total) / total) * 10_000) / 100,
    since: start,
    days,
    outages: [...s.outages].reverse().slice(0, 10),
  };
}

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

function html(client) {
  const r = report(client);
  const dur = (o) => { const m = Math.max(1, Math.round((o.to - o.from) / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
  const label = (d) => (!d.known ? 'sem dados' : d.downMin ? `${d.downMin} min fora` : 'sem quedas');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="60">
<title>Status · VANTIS</title><link rel="icon" href="/vantis.webp"><link rel="stylesheet" href="/vantis-base.css"><link rel="stylesheet" href="/styles.css"></head>
<body><header class="topbar"><a class="brand" href="/"><img class="brand-mark" src="/vantis.webp" alt="">VANTIS<span class="brand-tag">STATUS</span></a></header>
<main class="page status-page">
<h1>${r.ok ? 'Tudo funcionando' : 'Estamos com um problema'}</h1>
<ul class="status-list">${r.parts.map((p) => `<li class="${p.ok ? 'ok' : 'bad'}"><b>${esc(p.name)}</b><span>${esc(p.text)}</span></li>`).join('')}</ul>
<h2>Últimos 90 dias</h2>
<p class="muted">${String(r.uptime).replace('.', ',')}% do tempo no ar desde ${esc(when(r.since))}. Cada barra é um dia.</p>
<div class="status-days" role="img" aria-label="${String(r.uptime).replace('.', ',')}% do tempo no ar">${r.days.map((d) => `<i class="${!d.known ? 'none' : d.downMin >= 60 ? 'bad' : d.downMin ? 'warn' : 'ok'}" title="${esc(d.day.split('-').reverse().join('/'))}: ${label(d)}"></i>`).join('')}</div>
<h2>Quedas recentes</h2>
${r.outages.length ? `<ul class="status-outages">${r.outages.map((o) => `<li><b>${o.kind === 'discord' ? 'Sem conexão com o Discord' : 'Serviço fora do ar'}</b><span>${esc(when(o.from))} · ${o.approx ? 'até ' : ''}${dur(o)}</span></li>`).join('')}</ul>` : '<p class="muted">Nenhuma queda registrada.</p>'}
<p class="muted">Esta página roda no mesmo serviço do bot e atualiza sozinha a cada minuto. Reinícios de menos de 5 minutos não contam.</p>
<p><a class="btn ghost" href="/">Voltar ao início</a></p>
</main></body></html>`;
}

module.exports = { boot, beat, shutdown, discord, report, html, BEAT_MS };
