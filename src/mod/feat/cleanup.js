'use strict';

/** Limpeza e controle de canais: apagar sozinho, limpeza agendada, fechar canais e modo lento por pessoa. */
const { PermissionFlagsBits: P } = require('discord.js');
const K = require('./core');
const C = require('../cases');
const M = require('../../messages');
const ui = require('../../ui');
const WL = require('../../whitelist');
const { slash, plain } = require('./entry');
const { BOT_NAME } = require('../../util');

const { f } = K;
const DAY = 864e5;
const FILTERS = [['all', 'Todas'], ['links', 'Com link'], ['nolinks', 'Sem link'], ['invites', 'Com convite'], ['noinvites', 'Sem convite'], ['images', 'Com imagem'], ['noimages', 'Sem imagem'], ['embeds', 'Com quadro'], ['bots', 'De bots'], ['humans', 'De pessoas'], ['has', 'Contém o texto'], ['hasnot', 'Não contém o texto'], ['exact', 'É exatamente o texto'], ['starts', 'Começa com o texto'], ['notstarts', 'Não começa com o texto'], ['ends', 'Termina com o texto'], ['number', 'Só números'], ['role', 'De quem tem o cargo'], ['norole', 'De quem não tem o cargo']];
const isImage = (a) => /^image\//.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || '');
const image = (m) => [...(m.attachments?.values?.() || [])].some(isImage) || Boolean(m.embeds?.some((e) => e.image || e.thumbnail || e.data?.type === 'image'));
function filterHit(x, m) {
  const t = plain(m.content).trim(); const q = plain(x.text).trim(); const raw = m.content || '';
  switch (x.type) {
    case 'all': return true;
    case 'links': return /https?:\/\//i.test(raw); case 'nolinks': return !/https?:\/\//i.test(raw);
    case 'invites': return /(?:discord\.gg|discord(?:app)?\.com\/invite)\//i.test(raw); case 'noinvites': return !/(?:discord\.gg|discord(?:app)?\.com\/invite)\//i.test(raw);
    case 'images': return image(m); case 'noimages': return !image(m);
    case 'embeds': return Boolean(m.embeds?.length); case 'bots': return Boolean(m.author?.bot); case 'humans': return !m.author?.bot;
    case 'has': return t.includes(q); case 'hasnot': return !t.includes(q); case 'exact': return t === q; case 'starts': return t.startsWith(q); case 'notstarts': return !t.startsWith(q); case 'ends': return t.endsWith(q);
    case 'number': return /^[\d\s.,]+$/.test(raw);
    case 'role': return Boolean(m.member?.roles?.cache?.has(x.role)); case 'norole': return Boolean(m.member) && !m.member.roles.cache.has(x.role);
    default: return false;
  }
}
const filterFields = [f.choice('type', 'Mensagens', FILTERS), f.text('text', 'Texto', 100, { required: true, show: { key: 'type', is: ['has', 'hasnot', 'exact', 'starts', 'notstarts', 'ends'] } }), f.role('role', 'Cargo', { required: true, show: { key: 'type', is: ['role', 'norole'] } })];
const filterText = (l) => l.map((x) => `${FILTERS.find(([k]) => k === x.type)[1]}${x.text ? ` "${x.text}"` : ''}`).join(', ');

// mensagens esperando a hora de sair, por canal (apagadas juntas)
const pending = new Map();
function later(m, sec) {
  const k = m.channelId; const q = pending.get(k) || { ch: m.channel, list: [], timer: null };
  q.list.push({ id: m.id, at: Date.now() + sec * 1000 }); if (q.list.length > 500) q.list.shift(); pending.set(k, q);
  q.timer ??= setTimeout(() => sweep(k), Math.max(800, sec * 1000)); q.timer.unref?.();
}
async function sweep(k) {
  const q = pending.get(k); if (!q) return; q.timer = null;
  const now = Date.now(); const ids = q.list.filter((x) => x.at <= now + 500).map((x) => x.id).slice(0, 100);
  q.list = q.list.filter((x) => !ids.includes(x.id));
  if (ids.length === 1) await q.ch.messages.delete(ids[0]).catch(() => {}); else if (ids.length) await q.ch.bulkDelete(ids, true).catch(() => {});
  if (q.list.length) { q.timer ??= setTimeout(() => sweep(k), Math.max(1000, q.list[0].at - Date.now())); q.timer.unref?.(); } else pending.delete(k);
}
K.add({
  id: 'autodelete', group: 'moderacao', name: 'Apagar mensagens sozinho', desc: 'Apaga na hora, ou depois de um tempo, as mensagens que você escolher num canal.', icon: 'undo',
  fields: [f.bool('staff', 'Também apagar mensagens da equipe')],
  list: {
    name: 'canal', plural: 'canais', max: 25, title: (r) => r.name, sub: (r) => `${filterText(r.filters)}${r.sec ? ` · depois de ${r.sec}s` : ''}`,
    fields: [f.text('name', 'Nome', 60, { required: true }), f.channel('channel', 'Canal', { required: true }), f.choice('match', 'Apagar quando', [['all', 'Todas as condições valem'], ['any', 'Qualquer condição vale']]), f.list('filters', 'Condições', 3, filterFields, { min: 1, def: [{ type: 'nolinks' }] }), f.int('sec', 'Esperar (0 = na hora)', 0, 300, 0, { unit: 'sec' }), f.bool('bots', 'Incluir mensagens de bots', true)],
    check: (g, r, old, others) => { if (others.some((x) => x.channel === r.channel)) throw new Error('Este canal já está na lista.'); },
  },
  on: {
    anyMessage(ctx, m) {
      const r = ctx.items.find((x) => x.on && x.channel === m.channelId);
      if (!r || m.pinned || WL.has(ctx.guild, m.author.id) || (m.author.bot && !r.bots) || m.author.id === ctx.guild.client.user.id || (!ctx.cfg.staff && m.member?.permissions?.has?.(P.ManageMessages))) return;
      if (r.filters[r.match === 'any' ? 'some' : 'every']((x) => filterHit(x, m))) later(m, r.sec);
    },
  },
});

// ------------------------------------------------------------------ limpeza agendada
async function purge(ctx, it) {
  const ch = await K.channelOf(ctx.guild, it.channel);
  if (!ch?.messages) throw new Error('O canal não existe mais.');
  const cut = Date.now() - 13.9 * DAY; let before; let n = 0; let seen = 0;
  for (let page = 0; page < 10; page++) {
    const got = [...(await ch.messages.fetch({ limit: 100, ...(before ? { before } : {}) })).values()];
    if (!got.length) break;
    before = got[got.length - 1].id;
    const pick = got.filter((m) => { seen++; return seen > it.keep && !m.pinned && !WL.has(ctx.guild, m.author?.id) && m.createdTimestamp > cut && it.filters.every((x) => filterHit(x, m)); });
    if (pick.length === 1) { await ch.messages.delete(pick[0].id).catch(() => {}); n++; } else if (pick.length) n += (await ch.bulkDelete(pick.map((m) => m.id), true)).size;
    if (got.length < 100 || got[got.length - 1].createdTimestamp < cut) break;
  }
  if (ctx.cfg.log && n) await K.send(ctx.guild, ctx.cfg.log, { embeds: [ui.mod('Limpeza').setTitle(it.name).setDescription(`**${n}** mensagem(ns) apagada(s) em <#${it.channel}>.`)] });
  return n;
}
K.add({
  id: 'limpeza', group: 'moderacao', name: 'Limpeza agendada', desc: 'Limpa um canal de tempos em tempos, com filtros. Fixadas e com mais de 14 dias ficam.', icon: 'archive',
  fields: [f.channel('log', 'Avisar a equipe em')],
  list: {
    name: 'limpeza', plural: 'limpezas', fem: true, max: 25, title: (r) => r.name, sub: (r) => `A cada ${r.hours}h · ${filterText(r.filters)}`,
    fields: [f.text('name', 'Nome', 60, { required: true }), f.channel('channel', 'Canal', { required: true }), f.int('hours', 'A cada', 1, 168, 24, { unit: 'hour' }), f.list('filters', 'O que apagar (todas as condições valem)', 3, filterFields, { min: 1, def: [{ type: 'all' }] }), f.int('keep', 'Deixar quantas das mais recentes', 0, 100, 0)],
    saved: (ctx, it) => { (ctx.data().next ??= {})[it.id] = Date.now() + it.hours * 36e5; ctx.save(); },
    removed: (ctx, it) => { if (ctx.data().next) delete ctx.data().next[it.id]; ctx.save(); },
    actions: [{ id: 'now', label: 'Limpar agora', danger: true, confirm: 'As mensagens apagadas não voltam.', run: async (ctx, it) => ({ message: `${await purge(ctx, it)} mensagem(ns) apagada(s).` }) }],
  },
  async tick(ctx, now) {
    const next = (ctx.data().next ??= {});
    for (const it of ctx.items) {
      if (!it.on || (next[it.id] || 0) > now) continue;
      const first = !next[it.id]; next[it.id] = now + it.hours * 36e5; ctx.save(); // a primeira vez só marca o horário
      if (!first) await purge(ctx, it).catch(() => {});
    }
  },
});

// ------------------------------------------------------------------ fechar canais
async function lockAll(ctx, close, reason) {
  const was = (ctx.data().was ??= {}); let n = 0;
  const targets = ctx.cfg.roles.length ? ctx.cfg.roles : [ctx.guild.id];
  // ao abrir, valem também os canais que saíram da lista depois de fechados
  const ids = close ? ctx.cfg.channels : [...new Set([...ctx.cfg.channels, ...Object.keys(was).map((k) => k.split(':')[0])])];
  for (const id of ids) {
    const ch = await K.channelOf(ctx.guild, id); if (!ch?.permissionOverwrites) continue;
    try {
      const keys = close ? targets.map((t) => `${id}:${t}`) : Object.keys(was).filter((k) => k.startsWith(`${id}:`));
      for (const k of keys) {
        const t = k.split(':')[1]; const ow = ch.permissionOverwrites.cache.get(t);
        // guarda como estava, para reabrir sem soltar o que já era fechado
        if (close && !(k in was)) was[k] = ow?.deny?.has?.(P.SendMessages) ? false : ow?.allow?.has?.(P.SendMessages) ? true : null;
        await ch.permissionOverwrites.edit(t, { SendMessages: close ? false : was[k] }, { reason: `${BOT_NAME}: ${close ? 'fechar' : 'abrir'} canais` });
        if (!close) delete was[k];
      }
      if (!keys.length) continue;
      n++;
      const body = close ? ctx.cfg.closed : ctx.cfg.opened;
      if (body) await ch.send(M.payload(ctx.guild, body, M.varsOf(ctx.guild, null, { reason: reason || '' }))).catch(() => {});
    } catch { /* sem permissão neste canal */ }
  }
  ctx.save(); return n;
}
K.add({
  id: 'fechar', group: 'moderacao', name: 'Fechar canais', desc: 'Um comando fecha e reabre de uma vez os canais que você escolher.', icon: 'lock',
  fields: [f.channels('channels', 'Canais que fecham', { required: true }), f.roles('roles', 'Cargos que perdem a fala (vazio = @everyone)'), f.body('closed', 'Mensagem ao fechar', { server: 'servidor', reason: 'motivo' }), f.body('opened', 'Mensagem ao abrir', { server: 'servidor' })],
  commandNames: ['lockchannels'],
  commands: () => [slash('lockchannels', 'Fechar ou abrir os canais escolhidos no site', P.ManageChannels).addStringOption((o) => o.setName('acao').setDescription('O que fazer').setRequired(true).addChoices({ name: 'Fechar', value: 'close' }, { name: 'Abrir', value: 'open' })).addStringOption((o) => o.setName('motivo').setDescription('Motivo').setMaxLength(300))],
  async command(ctx, i) {
    await i.deferReply(K.EPH);
    const close = i.options.getString('acao') === 'close';
    const n = await lockAll(ctx, close, i.options.getString('motivo') || 'Sem motivo informado');
    return i.editReply({ embeds: [ui.success(close ? 'Canais fechados' : 'Canais abertos', `${n} canal(is).`)] });
  },
  actions: [{ id: 'close', label: 'Fechar agora', danger: true, confirm: 'Só a equipe vai poder falar nos canais escolhidos.', run: async (ctx) => ({ message: `${await lockAll(ctx, true, 'Pelo site')} canal(is) fechado(s).` }) }, { id: 'open', label: 'Abrir agora', run: async (ctx) => ({ message: `${await lockAll(ctx, false)} canal(is) aberto(s).` }) }],
});

// ------------------------------------------------------------------ modo lento por pessoa
const lastMsg = new Map();
K.add({
  id: 'lento', group: 'moderacao', name: 'Modo lento', desc: 'Espera entre mensagens por pessoa ou pelo canal inteiro, com cargos livres.', icon: 'pulse',
  fields: [f.roles('free', 'Cargos que não esperam'), f.bool('notice', 'Avisar a pessoa por alguns segundos', true)],
  list: {
    name: 'canal', plural: 'canais', max: 25, title: (r) => r.name, sub: (r) => `${C.fmtDuration(r.sec * 1000)} ${r.mode === 'user' ? 'por pessoa' : 'no canal todo'}`,
    fields: [f.text('name', 'Nome', 60, { required: true }), f.channel('channel', 'Canal', { required: true }), f.choice('mode', 'Contar', [['user', 'Por pessoa'], ['channel', 'Pelo canal inteiro']]), f.int('sec', 'Uma mensagem a cada', 1, 86_400, 30, { unit: 'sec' })],
    check: (g, r, old, others) => { if (others.some((x) => x.channel === r.channel)) throw new Error('Este canal já está na lista.'); },
  },
  on: {
    async message(ctx, m) {
      const r = ctx.items.find((x) => x.on && x.channel === m.channelId);
      if (!r || WL.has(ctx.guild, m.author.id) || m.member.permissions?.has?.(P.ManageMessages) || K.hasAny(m.member, ctx.cfg.free)) return false;
      const k = `${m.channelId}:${r.mode === 'user' ? m.author.id : ''}`; const now = Date.now(); const last = lastMsg.get(k) || 0;
      if (now - last >= r.sec * 1000) { if (lastMsg.size > 20_000) lastMsg.clear(); lastMsg.set(k, now); return false; }
      await m.delete().catch(() => {});
      if (ctx.cfg.notice) m.channel.send({ content: `<@${m.author.id}>, espere mais ${C.fmtDuration(r.sec * 1000 - (now - last))}.`, allowedMentions: { users: [m.author.id] } }).then((x) => setTimeout(() => x.delete().catch(() => {}), 4000).unref?.()).catch(() => {});
      return true;
    },
  },
});

module.exports = { filterHit, purge, lockAll, isImage };
