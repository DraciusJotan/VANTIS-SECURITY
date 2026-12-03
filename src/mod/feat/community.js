'use strict';

/** Comunidade: níveis, pontos, sorteios, mural de destaques, avisos de palavras, lembretes e ausência. */
const { ActionRowBuilder, PermissionFlagsBits: P } = require('discord.js');
const crypto = require('node:crypto');
const K = require('./core');
const M = require('../../messages');
const C = require('../cases');
const ui = require('../../ui');
const WL = require('../../whitelist');
const { btn } = require('./tickets');
const { keyOf, key } = require('./panels');
const { slash, bad, ok, plain } = require('./entry');
const { ts, truncate, BOT_NAME } = require('../../util');

const { f } = K;
const optUser = (o) => o.setName('membro').setDescription('Membro (vazio = você)');
const needUser = (o) => o.setName('membro').setDescription('Membro').setRequired(true);

// ------------------------------------------------------------------ níveis
const need = (lv) => 5 * lv * lv + 50 * lv + 100; // XP para sair deste nível
function levelOf(xp) { let lv = 0; let rest = xp; while (rest >= need(lv) && lv < 1000) { rest -= need(lv); lv++; } return { level: lv, rest, next: need(lv) }; }
const xpData = (ctx) => ctx.data(() => ({ xp: {} })).xp;
const ranking = (ctx) => Object.entries(xpData(ctx)).sort((a, b) => b[1] - a[1]);
const lastXp = new Map();
async function levelRoles(ctx, member, level) {
  const l = ctx.items.filter((r) => r.on).sort((a, b) => a.level - b.level); const got = l.filter((r) => r.level <= level);
  const keep = new Set((ctx.cfg.stack ? got : got.slice(-1)).map((r) => r.role));
  for (const r of l) if (keep.has(r.role) || !WL.has(ctx.guild, member.id)) await K.giveRole(member, r.role, keep.has(r.role), `${BOT_NAME}: nível ${level}`);
}
async function addXp(ctx, member, n, channel) {
  const xp = xpData(ctx); const before = levelOf(xp[member.id] || 0).level;
  xp[member.id] = Math.max(0, Math.round((xp[member.id] || 0) + n)); if (!xp[member.id]) delete xp[member.id];
  ctx.save();
  const { level } = levelOf(xp[member.id] || 0);
  if (level === before) return;
  await levelRoles(ctx, member, level);
  if (level < before || ctx.cfg.where === 'none') return;
  const body = ctx.cfg.message || { content: require('../../lang').bit(M.langOf(ctx.guild), 'levelUp') };
  const out = { ...M.payload(ctx.guild, body, M.varsOf(ctx.guild, member, { level, xp: xp[member.id] || 0 })), allowedMentions: { users: ctx.cfg.ping ? [member.id] : [] } };
  if (ctx.cfg.where === 'dm') await member.send(out).catch(() => {}); else if (ctx.cfg.where === 'channel') await K.send(ctx.guild, ctx.cfg.channel, out); else if (channel) await channel.send(out).catch(() => {});
}
function boost(ctx, member, channel) {
  const l = ctx.cfg.boosts.filter((b) => (b.role && member.roles.cache.has(b.role)) || (b.channel && [channel.id, channel.parentId].includes(b.channel))).map((b) => b.percent / 100);
  return !l.length ? 1 : ctx.cfg.boostMode === 'sum' ? 1 + l.reduce((a, b) => a + b, 0) : 1 + Math.max(...l);
}
K.add({
  id: 'niveis', group: 'comunidade', name: 'Níveis', desc: 'Quem conversa ganha XP, sobe de nível e recebe cargos.', icon: 'pulse', panel: true,
  fields: [
    f.int('min', 'XP mínimo por mensagem', 1, 500, 20), f.int('maxXp', 'XP máximo por mensagem', 1, 500, 30), f.int('cooldown', 'Espera entre ganhos', 0, 3600, 60, { unit: 'sec' }), f.int('rate', 'Velocidade do servidor (%)', 0, 500, 100),
    f.choice('where', 'Avisar a subida', [['here', 'No mesmo canal'], ['channel', 'Em um canal'], ['dm', 'Por mensagem privada'], ['none', 'Não avisar']]), f.channel('channel', 'Canal dos avisos', { required: true, show: { key: 'where', is: ['channel'] } }), f.bool('ping', 'Marcar a pessoa no aviso', true), f.body('message', 'Mensagem da subida', { user: 'marca', username: 'nome', server: 'servidor', level: 'nível', xp: 'XP' }),
    f.bool('stack', 'Acumular os cargos dos níveis', true), f.choice('boostMode', 'Quando vários bônus valem', [['max', 'Vale o maior'], ['sum', 'Somam']]), f.list('boosts', 'Bônus de XP', 20, [f.role('role', 'Cargo'), f.channel('channel', 'Canal ou categoria', { kind: 'any' }), f.int('percent', 'Bônus (%)', 1, 900, 50)]), ...K.SCOPE,
  ],
  check: (g, c) => { if (c.min > c.maxXp) throw new Error('O XP mínimo é maior que o máximo.'); },
  list: { name: 'cargo de nível', plural: 'cargos de nível', max: 50, title: (r) => `Nível ${r.level}`, fields: [f.int('level', 'Nível', 1, 1000, 5), f.role('role', 'Cargo', { give: true, required: true })], check: (g, r, old, others) => { if (others.some((x) => x.level === r.level)) throw new Error('Já existe um cargo para este nível.'); } },
  on: { async message(ctx, m) {
    if (!K.allowed(m.member, m.channel, ctx.cfg)) return;
    const k = `${ctx.guild.id}:${m.author.id}`; if (Date.now() - (lastXp.get(k) || 0) < ctx.cfg.cooldown * 1000) return;
    if (lastXp.size > 50_000) lastXp.clear(); lastXp.set(k, Date.now());
    const n = (ctx.cfg.min + Math.random() * (ctx.cfg.maxXp - ctx.cfg.min)) * (ctx.cfg.rate / 100) * boost(ctx, m.member, m.channel);
    if (n >= 0.5) await addXp(ctx, m.member, n, m.channel);
  } },
  commandNames: ['level', 'leaderboard', 'xp'],
  commands: () => [slash('level', 'Ver o nível de alguém').addUserOption(optUser), slash('leaderboard', 'Quem tem mais XP').addIntegerOption((o) => o.setName('pagina').setDescription('Página').setMinValue(1)), slash('xp', 'Equipe: mudar o XP de alguém', P.ManageGuild).addStringOption((o) => o.setName('acao').setDescription('O que fazer').setRequired(true).addChoices({ name: 'Dar', value: 'add' }, { name: 'Tirar', value: 'remove' }, { name: 'Zerar', value: 'reset' })).addUserOption(needUser).addIntegerOption((o) => o.setName('quanto').setDescription('Quantidade').setMinValue(1).setMaxValue(10_000_000))],
  async command(ctx, i) {
    const xp = xpData(ctx);
    if (i.commandName === 'xp') {
      const m = i.options.getMember('membro'); const a = i.options.getString('acao'); const n = i.options.getInteger('quanto') || 0; if (!m) return bad(i, 'Membro não encontrado', 'Essa pessoa não está no servidor.');
      await i.deferReply(K.EPH); await addXp(ctx, m, a === 'reset' ? -(xp[m.id] || 0) : a === 'add' ? n : -n, null); return K.say(i, `<@${m.id}> está com **${xp[m.id] || 0}** de XP (nível ${levelOf(xp[m.id] || 0).level}).`);
    }
    const rank = ranking(ctx);
    if (i.commandName === 'leaderboard') { const pages = Math.max(1, Math.ceil(rank.length / 10)); const pg = Math.min(i.options.getInteger('pagina') || 1, pages); return i.reply({ embeds: [M.restyle(ctx.guild, ui.base('Níveis').setTitle(`Ranking  ·  ${pg}/${pages}`).setDescription(rank.slice((pg - 1) * 10, pg * 10).map(([id, x], n) => `**${(pg - 1) * 10 + n + 1}.** <@${id}>  nível **${levelOf(x).level}**  ·  ${x} XP`).join('\n') || 'Ninguém ainda.'))], allowedMentions: { parse: [] } }); }
    const u = i.options.getUser('membro') || i.user; const l = levelOf(xp[u.id] || 0); const pos = rank.findIndex(([id]) => id === u.id); const n = Math.round((l.rest / l.next) * 12);
    return i.reply({ embeds: [M.restyle(ctx.guild, ui.base('Níveis').setTitle(truncate(u.username, 80)).setThumbnail(u.displayAvatarURL({ size: 128 })).setDescription(`Nível **${l.level}**${pos >= 0 ? `  ·  ${pos + 1}º lugar` : ''}\n${'█'.repeat(n)}${'░'.repeat(12 - n)}\n${l.rest} de ${l.next} XP para o próximo`))], allowedMentions: { parse: [] } });
  },
  panel: (ctx) => ({ ranking: ranking(ctx).slice(0, 50).map(([id, x]) => ({ id, xp: x, level: levelOf(x).level })) }),
  actions: [{ id: 'reset', label: 'Zerar todo o XP', danger: true, confirm: 'Todos voltam ao nível 0. Isso não pode ser desfeito.', run: async (ctx) => { ctx.data(() => ({})).xp = {}; ctx.save(); return { message: 'XP zerado.' }; } }],
});

// ------------------------------------------------------------------ pontos
const ptData = (ctx) => ctx.data(() => ({ pts: {} })).pts;
async function addPts(ctx, member, n) {
  const d = ptData(ctx); d[member.id] = Math.max(-1e9, Math.min(1e9, (d[member.id] || 0) + n)); if (!d[member.id]) delete d[member.id]; ctx.save();
  for (const r of ctx.cfg.rewards) if (r.role) { const on = (d[member.id] || 0) >= r.at; if (on || (ctx.cfg.lose && !WL.has(ctx.guild, member.id))) await K.giveRole(member, r.role, on, `${BOT_NAME}: pontos`); }
}
K.add({
  id: 'pontos', group: 'comunidade', name: 'Pontos', desc: 'A equipe dá pontos, ou eles vêm de palavras. Pontos viram cargos.', icon: 'modules', panel: true,
  fields: [f.text('unit', 'Nome dos pontos', 20, { def: 'pontos' }), f.roles('managers', 'Quem dá pontos (vazio = quem gerencia o servidor)'), f.list('rewards', 'Cargos por pontos', 20, [f.int('at', 'A partir de', 1, 1_000_000, 100), f.role('role', 'Cargo', { give: true, required: true })]), f.bool('lose', 'Perde o cargo se ficar abaixo', true)],
  list: { name: 'gatilho', plural: 'gatilhos', max: 50, title: (r) => r.name, sub: (r) => `${r.points > 0 ? '+' : ''}${r.points} · ${r.words.slice(0, 3).join(', ')}`, fields: [f.text('name', 'Nome', 60, { required: true }), f.lines('words', 'Palavras ou frases, uma por linha', 20, { required: true }), f.int('points', 'Pontos', -1000, 1000, 1), f.choice('who', 'Para quem', [['author', 'Quem escreveu'], ['mention', 'Quem foi marcado']]), f.int('cooldown', 'Espera por pessoa', 0, 86_400, 60, { unit: 'sec' }), ...K.SCOPE], check: (g, r) => { if (!r.points) throw new Error('Os pontos não podem ser 0.'); } },
  on: { async message(ctx, m) {
    const t = plain(m.content); const { waiting } = require('./texts');
    for (const r of ctx.items) {
      if (!r.on || !r.words.some((w) => t.includes(plain(w))) || !K.allowed(m.member, m.channel, r)) continue;
      if (r.cooldown && waiting(`pt:${ctx.guild.id}:${r.id}:${m.author.id}`, r.cooldown)) continue;
      const to = r.who === 'author' ? m.member : [...(m.mentions?.members?.values?.() || [])].find((x) => x.id !== m.author.id && !x.user.bot);
      if (to) await addPts(ctx, to, r.points);
    }
  } },
  commandNames: ['points'],
  commands: () => [slash('points', 'Pontos do servidor').addSubcommand((s) => s.setName('ver').setDescription('Ver os pontos').addUserOption(optUser)).addSubcommand((s) => s.setName('ranking').setDescription('Quem tem mais')).addSubcommand((s) => s.setName('dar').setDescription('Equipe: dar ou tirar').addUserOption(needUser).addIntegerOption((o) => o.setName('quanto').setDescription('Negativo tira').setRequired(true).setMinValue(-100_000).setMaxValue(100_000)))],
  async command(ctx, i) {
    const s = i.options.getSubcommand(); const d = ptData(ctx);
    if (s === 'ranking') return i.reply({ embeds: [M.restyle(ctx.guild, ui.base('Pontos').setTitle('Ranking').setDescription(Object.entries(d).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, n], k) => `**${k + 1}.** <@${id}>  **${n}** ${ctx.cfg.unit}`).join('\n') || 'Ninguém ainda.'))], allowedMentions: { parse: [] } });
    if (s === 'ver') { const u = i.options.getUser('membro') || i.user; return i.reply({ content: `<@${u.id}> tem **${d[u.id] || 0}** ${ctx.cfg.unit}.`, allowedMentions: { parse: [] } }); }
    if (!(K.hasAny(i.member, ctx.cfg.managers) || i.member.permissions.has(P.ManageGuild))) return bad(i, 'Sem permissão', 'Você não pode dar pontos.');
    const m = i.options.getMember('membro'); if (!m) return bad(i, 'Membro não encontrado', 'Essa pessoa não está no servidor.');
    await i.deferReply(K.EPH); await addPts(ctx, m, i.options.getInteger('quanto')); return K.say(i, `<@${m.id}> está com **${d[m.id] || 0}** ${ctx.cfg.unit}.`);
  },
  panel: (ctx) => ({ ranking: Object.entries(ptData(ctx)).sort((a, b) => b[1] - a[1]).slice(0, 50).map(([id, xp]) => ({ id, xp })) }),
  actions: [{ id: 'reset', label: 'Zerar todos os pontos', danger: true, confirm: 'Isso não pode ser desfeito.', run: async (ctx) => { ctx.data(() => ({})).pts = {}; ctx.save(); return { message: 'Pontos zerados.' }; } }],
});

// ------------------------------------------------------------------ sorteios
const gData = (ctx) => ctx.data(() => ({ run: {} })).run; // item -> { msg, ch, entries, winners, ended }
const giveEmbed = (ctx, it, r) => {
  const e = ui.base('Sorteio').setTitle(truncate(it.prize, 250)).setDescription(`${it.desc ? `${it.desc}\n\n` : ''}${r.ended ? (r.winners?.length ? `Ganhou: ${r.winners.map((w) => `<@${w}>`).join(', ')}` : 'Ninguém participou.') : `Acaba ${ts(r.end, 'R')}`}\n**${it.winners}** ganhador(es)  ·  **${Object.keys(r.entries).length}** participante(s)`);
  if (it.image) e.setImage(it.image); if (it.need.length) e.addFields(ui.field('Só para', it.need.map((x) => `<@&${x}>`).join(' '))); if (it.color) e.setColor(it.color);
  return it.color ? e : M.restyle(ctx.guild, e);
};
const joinRow = (it) => new ActionRowBuilder().addComponents(btn(`vm|sorteios|join|${it.id}`, it.button || 'Participar', 'primary', it.emoji));
async function startGive(ctx, it) {
  const cur = gData(ctx)[it.id]; if (cur && !cur.ended) throw new Error('Este sorteio já está no ar.');
  const end = it.end && it.end > Date.now() ? it.end : Date.now() + it.min * 6e4;
  const ch = await K.channelOf(ctx.guild, it.channel); if (!ch?.isTextBased?.()) throw new Error('O canal não existe mais.');
  const r = { ch: ch.id, end, entries: {}, ended: false }; const ment = it.mention.filter((x) => ctx.guild.roles.cache.has(x));
  const m = await ch.send({ content: ment.map((x) => `<@&${x}>`).join(' ') || undefined, embeds: [giveEmbed(ctx, it, r)], components: [joinRow(it)], allowedMentions: { roles: ment } });
  r.msg = m.id; gData(ctx)[it.id] = r; ctx.save();
  return { message: 'Sorteio no ar.' };
}
async function pick(ctx, it, r, n, out = []) {
  const pool = Object.entries(r.entries).filter(([id]) => !out.includes(id)).flatMap(([id, w]) => Array(w).fill(id)); const won = [];
  while (won.length < n && pool.length) {
    const id = pool[crypto.randomInt(pool.length)];
    for (let k = pool.length - 1; k >= 0; k--) if (pool[k] === id) pool.splice(k, 1);
    const m = await ctx.guild.members.fetch(id).catch(() => null); if (m && !K.hasAny(m, it.deny) && (!it.need.length || K.hasAny(m, it.need))) won.push(id);
  }
  return won;
}
async function announce(ctx, it, r, won, again) {
  const ch = await K.channelOf(ctx.guild, r.ch); if (!ch) return;
  const m = await ch.messages.fetch(r.msg).catch(() => null);
  if (m) await m.edit({ embeds: [giveEmbed(ctx, it, r)], components: [] }).catch(() => {});
  const vars = { prize: it.prize, winners: won.map((w) => `<@${w}>`).join(', ') };
  if (won.length) await ch.send({ ...(it.winMsg ? M.payload(ctx.guild, it.winMsg, M.varsOf(ctx.guild, null, vars)) : { content: `Parabéns, ${vars.winners}! Você${won.length > 1 ? 's ganharam' : ' ganhou'} **${it.prize}**${again ? ' (novo sorteio)' : ''}.` }), allowedMentions: { users: won } }).catch(() => {});
  for (const id of won) { const u = await ctx.guild.members.fetch(id).catch(() => null); if (!u) continue; if (it.winRole) await K.giveRole(u, it.winRole, true, `${BOT_NAME}: sorteio`); if (it.dm) await u.send({ content: `Você ganhou **${truncate(it.prize, 200)}** em **${ctx.guild.name}**!` }).catch(() => {}); }
}
async function endGive(ctx, it, r) { if (r.ended) return; r.ended = Date.now(); ctx.save(); r.winners = await pick(ctx, it, r, it.winners); ctx.save(); await announce(ctx, it, r, r.winners); }
const running = (ctx, it) => { const r = gData(ctx)[it.id]; if (!r) throw new Error('Este sorteio ainda não começou.'); return r; };
K.add({
  id: 'sorteios', group: 'comunidade', name: 'Sorteios', desc: 'Sorteios com botão, requisitos, chances extras e novo sorteio.', icon: 'modules', panel: true,
  fields: [f.roles('editors', 'Quem pode encerrar e sortear de novo pelo Discord')],
  list: {
    name: 'sorteio', plural: 'sorteios', max: 50, noToggle: true, title: (r) => r.name, state: (it, g) => { const r = K.data(g, 'sorteios').run?.[it.id]; return !r ? 'Rascunho' : r.ended ? 'Encerrado' : 'No ar'; },
    fields: [
      f.text('name', 'Nome', 60, { required: true }), f.text('prize', 'Prêmio', 200, { required: true }), f.area('desc', 'Explicação', 1000), f.channel('channel', 'Canal', { required: true }), f.int('winners', 'Ganhadores', 1, 50, 1), f.date('end', 'Acaba em (vazio = usa a duração)'), f.int('min', 'Duração', 1, 525_600, 1440, { unit: 'min' }),
      f.text('button', 'Texto do botão', 40), f.emoji('emoji', 'Emoji do botão'), f.color('color', 'Cor'), f.text('image', 'Imagem (link)', 500, { url: true }), f.roles('mention', 'Marcar ao começar'), f.roles('need', 'Só quem tem um destes cargos'), f.roles('deny', 'Quem não participa'), f.list('bonus', 'Chances extras', 10, [f.role('role', 'Cargo', { required: true }), f.int('n', 'Entradas a mais', 1, 50, 1)]), f.int('daily', 'Entradas a mais por dia que voltar (0 = não)', 0, 10, 0), f.int('cap', 'Máximo de entradas por pessoa', 1, 200, 50), f.int('minDays', 'Precisa estar no servidor há', 0, 365, 0, { unit: 'day' }),
      f.bool('dm', 'Avisar quem ganhou por mensagem privada', true), f.role('winRole', 'Cargo para quem ganhar', { give: true }), f.body('winMsg', 'Mensagem do resultado', { winners: 'ganhadores', prize: 'prêmio', server: 'servidor' }),
    ],
    removed: async (ctx, it) => { const r = gData(ctx)[it.id]; if (r && !r.ended) { const ch = await K.channelOf(ctx.guild, r.ch); await ch?.messages.delete(r.msg).catch(() => {}); } delete gData(ctx)[it.id]; ctx.save(); },
    saved: async (ctx, it) => { const r = gData(ctx)[it.id]; if (!r || r.ended) return; if (it.end && it.end > Date.now()) { r.end = it.end; ctx.save(); } const ch = await K.channelOf(ctx.guild, r.ch); const m = await ch?.messages.fetch(r.msg).catch(() => null); await m?.edit({ embeds: [giveEmbed(ctx, it, r)], components: [joinRow(it)] }).catch(() => {}); },
    actions: [{ id: 'start', label: 'Começar', run: startGive }, { id: 'end', label: 'Encerrar agora', confirm: 'Os ganhadores são sorteados na hora.', run: async (ctx, it) => { const r = running(ctx, it); if (r.ended) throw new Error('Já foi encerrado.'); await endGive(ctx, it, r); return { message: 'Sorteio encerrado.' }; } }, { id: 'reroll', label: 'Sortear de novo', confirm: 'Um novo ganhador é escolhido.', run: async (ctx, it) => { const r = running(ctx, it); if (!r.ended) throw new Error('Encerre antes.'); const won = await pick(ctx, it, r, 1, r.winners || []); if (!won.length) throw new Error('Não sobrou ninguém para sortear.'); r.winners = [...(r.winners || []), ...won]; ctx.save(); await announce(ctx, it, r, won, true); return { message: 'Novo ganhador sorteado.' }; } }],
  },
  async component(ctx, i, [, id]) {
    const it = ctx.items.find((x) => x.id === id); const r = it && gData(ctx)[id];
    if (!r || r.ended || r.end <= Date.now()) return K.say(i, 'Este sorteio acabou.');
    if (it.need.length && !K.hasAny(i.member, it.need)) return K.say(i, 'Você não tem o cargo necessário.');
    if (K.hasAny(i.member, it.deny)) return K.say(i, 'Você não pode participar.');
    if (it.minDays && Date.now() - (i.member.joinedTimestamp || Date.now()) < it.minDays * 864e5) return K.say(i, `Precisa estar no servidor há ${it.minDays} dia(s).`);
    const day = new Date().toISOString().slice(0, 10); const days = (r.days ??= {});
    if (r.entries[i.user.id]) {
      if (it.daily && days[i.user.id] !== day) { r.entries[i.user.id] = Math.min(it.cap, r.entries[i.user.id] + it.daily); days[i.user.id] = day; ctx.save(); return K.say(i, `Entrada do dia somada. Agora você tem **${r.entries[i.user.id]}**.`); }
      if (it.daily) return K.say(i, `Você tem **${r.entries[i.user.id]}** entrada(s). Volte amanhã para ganhar mais.`);
      delete r.entries[i.user.id]; ctx.save(); await K.say(i, 'Você saiu do sorteio.');
    } else {
      r.entries[i.user.id] = Math.min(it.cap, 1 + it.bonus.filter((b) => i.member.roles.cache.has(b.role)).reduce((a, b) => a + b.n, 0)); days[i.user.id] = day; ctx.save();
      await K.say(i, `Você está no sorteio com **${r.entries[i.user.id]}** entrada(s). Boa sorte!`);
    }
    // a contagem na mensagem é atualizada no máximo a cada 5 segundos
    if (Date.now() - (r.drawn || 0) > 5000) { r.drawn = Date.now(); await i.message?.edit({ embeds: [giveEmbed(ctx, it, r)] }).catch(() => {}); }
    return null;
  },
  async tick(ctx, now) { for (const [id, r] of Object.entries(gData(ctx))) { if (r.ended || r.end > now) continue; const it = ctx.items.find((x) => x.id === id); if (it) await endGive(ctx, it, r); else { delete gData(ctx)[id]; ctx.save(); } } },
  commandNames: ['giveaway'],
  commands: () => [slash('giveaway', 'Sorteios').addStringOption((o) => o.setName('acao').setDescription('O que fazer').setRequired(true).addChoices({ name: 'Começar', value: 'start' }, { name: 'Encerrar', value: 'end' }, { name: 'Sortear de novo', value: 'reroll' })).addStringOption((o) => o.setName('sorteio').setDescription('Qual').setRequired(true).setAutocomplete(true))],
  autocomplete: (ctx, i, q) => ctx.items.filter((x) => x.name.toLowerCase().includes(q)).map((x) => ({ name: x.name, value: x.id })),
  async command(ctx, i) {
    if (!K.hasAny(i.member, ctx.cfg.editors) && !i.member.permissions.has(P.ManageGuild)) return bad(i, 'Sem permissão', 'Você não pode mexer nos sorteios.');
    await i.deferReply(K.EPH); const r = await K.itemAction(ctx.guild, 'sorteios', i.options.getString('sorteio'), i.options.getString('acao'), i.user); return K.say(i, r.message);
  },
  panel: (ctx) => ({ run: Object.fromEntries(Object.entries(gData(ctx)).map(([id, r]) => [id, { end: r.end, ended: r.ended, n: Object.keys(r.entries).length, winners: r.winners || [] }])) }),
});

// ------------------------------------------------------------------ mural de destaques
const starLock = new Set();
async function onStar(ctx, r) {
  const e = keyOf(ctx.cfg.emoji || '⭐'); if (key(r.emoji) !== e) return;
  const msg = r.message.partial ? await r.message.fetch().catch(() => null) : r.message; if (!msg?.author) return;
  if (!msg.guild || msg.channelId === ctx.cfg.channel || ctx.cfg.ignored.some((c) => [msg.channelId, msg.channel?.parentId].includes(c)) || (msg.author.bot && !ctx.cfg.bots)) return;
  if (msg.channel?.nsfw && !(await K.channelOf(ctx.guild, ctx.cfg.channel))?.nsfw) return;
  const lock = `${ctx.guild.id}:${msg.id}`; if (starLock.has(lock)) return; starLock.add(lock);
  try {
    const users = await r.users.fetch().catch(() => null); let n = users ? users.filter((u) => !u.bot && (ctx.cfg.self || u.id !== msg.author.id)).size : r.count;
    if (!Number.isFinite(n)) n = 0;
    const min = ctx.items.find((x) => x.on && x.channel === msg.channelId)?.count ?? ctx.cfg.count; const d = ctx.data(() => ({ map: {} })).map; const ch = await K.channelOf(ctx.guild, ctx.cfg.channel); if (!ch) return;
    const id = d[msg.id]; const head = `${ctx.cfg.emoji || '⭐'} **${n}**  <#${msg.channelId}>`;
    if (id) { const old = await ch.messages.fetch(id).catch(() => null); if (!old) { delete d[msg.id]; ctx.save(); } else if (n < min && ctx.cfg.remove) { await old.delete().catch(() => {}); delete d[msg.id]; ctx.save(); } else await old.edit({ content: head }).catch(() => {}); return; }
    if (n < min) return;
    const em = ui.base('Destaque').setAuthor({ name: truncate(msg.author.username, 200), iconURL: msg.author.displayAvatarURL({ size: 64 }) }).setDescription(`${truncate(msg.content || '', 3500)}\n\n[Ir para a mensagem](${msg.url})`).setTimestamp(msg.createdTimestamp); if (ctx.cfg.color) em.setColor(ctx.cfg.color);
    const pic = [...msg.attachments.values()].find((a) => /^image\//.test(a.contentType || '')); if (pic) em.setImage(pic.url);
    const out = await ch.send({ content: head, embeds: [em], allowedMentions: { parse: [] } }).catch(() => null);
    if (out) { d[msg.id] = out.id; const ks = Object.keys(d); if (ks.length > 3000) delete d[ks[0]]; ctx.save(); if (ctx.cfg.react) await msg.react((ctx.cfg.emoji || '⭐').replace(/^<a?:/, '').replace(/>$/, '')).catch(() => {}); }
  } finally { starLock.delete(lock); }
}
K.add({
  id: 'mural', group: 'comunidade', name: 'Mural de destaques', desc: 'Mensagens com muitas reações vão para um canal de destaques.', icon: 'modules',
  fields: [f.channel('channel', 'Canal do mural', { required: true }), f.emoji('emoji', 'Emoji', { def: '⭐' }), f.int('count', 'Reações necessárias', 1, 500, 5), f.bool('self', 'Contar a reação do próprio autor'), f.bool('bots', 'Aceitar mensagens de bots'), f.bool('react', 'O VANTIS também reage', true), f.bool('remove', 'Tirar do mural se perder as reações'), f.color('color', 'Cor'), f.channels('ignored', 'Canais que não contam', { kind: 'any' })],
  list: { name: 'canal com outra meta', plural: 'canais com outra meta', max: 25, title: (r) => `${r.count} reações`, fields: [f.channel('channel', 'Canal', { required: true }), f.int('count', 'Reações necessárias', 1, 500, 3)] },
  on: { reactionAdd: (ctx, r) => onStar(ctx, r), reactionRemove: (ctx, r) => onStar(ctx, r) },
});

// ------------------------------------------------------------------ avisos de palavras
const lastHi = new Map(); const spoke = new Map();
K.add({
  id: 'avisos', group: 'comunidade', name: 'Avisos de palavras', desc: 'Cada pessoa escolhe palavras e recebe uma mensagem privada quando alguém usar.', icon: 'mail',
  fields: [f.int('max', 'Palavras por pessoa', 1, 25, 10), f.channels('ignored', 'Canais que não contam', { kind: 'any' })],
  commandNames: ['highlight'],
  commands: () => [slash('highlight', 'Avisar quando alguém disser uma palavra').addSubcommand((s) => s.setName('adicionar').setDescription('Adicionar').addStringOption((o) => o.setName('palavra').setDescription('Palavra').setRequired(true).setMinLength(3).setMaxLength(40))).addSubcommand((s) => s.setName('remover').setDescription('Remover').addStringOption((o) => o.setName('palavra').setDescription('Palavra').setRequired(true).setMaxLength(40))).addSubcommand((s) => s.setName('lista').setDescription('Ver as suas'))],
  async command(ctx, i) {
    const all = ctx.data(() => ({ w: {} })).w; const mine = all[i.user.id] || []; const s = i.options.getSubcommand(); const w = plain(i.options.getString('palavra') || '').trim();
    if (s === 'adicionar') { if (mine.includes(w)) return bad(i, 'Já está na lista', w); if (mine.length >= ctx.cfg.max) return bad(i, 'Lista cheia', `No máximo ${ctx.cfg.max} palavras.`); all[i.user.id] = [...mine, w]; }
    if (s === 'remover') { all[i.user.id] = mine.filter((x) => x !== w); if (!all[i.user.id].length) delete all[i.user.id]; }
    ctx.save(); return ok(i, 'Suas palavras', (all[i.user.id] || []).map((x) => `\`${x}\``).join(' ') || 'Nenhuma.');
  },
  on: { async message(ctx, m) {
    const all = ctx.data(() => ({ w: {} })).w; spoke.set(`${m.channelId}:${m.author.id}`, Date.now()); if (spoke.size > 20_000) spoke.clear();
    if (ctx.cfg.ignored.some((c) => [m.channelId, m.channel?.parentId].includes(c))) return;
    const t = ` ${plain(m.content).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    for (const [id, words] of Object.entries(all)) {
      if (id === m.author.id) continue;
      const w = words.find((x) => t.includes(` ${x.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `)); if (!w) continue;
      const k = `${ctx.guild.id}:${id}`; if (Date.now() - (lastHi.get(k) || 0) < 3e5 || Date.now() - (spoke.get(`${m.channelId}:${id}`) || 0) < 12e4) continue;
      const mem = await ctx.guild.members.fetch(id).catch(() => null); if (!mem) { delete all[id]; ctx.save(); continue; }
      if (!m.channel.permissionsFor(mem)?.has(P.ViewChannel)) continue; // só avisa do que a pessoa já pode ver
      lastHi.set(k, Date.now()); if (lastHi.size > 20_000) lastHi.clear();
      await mem.send({ embeds: [ui.base('Aviso').setTitle(`"${w}" em ${truncate(ctx.guild.name, 100)}`).setDescription(`**${truncate(m.author.username, 60)}**: ${truncate(m.content, 1500)}\n\n[Ir para a mensagem](${m.url})`)] }).catch(() => {});
    }
  } },
});

// ------------------------------------------------------------------ lembretes
const rem = (ctx) => ctx.data(() => ({ seq: 0, list: [] }));
K.add({
  id: 'lembretes', group: 'comunidade', name: 'Lembretes', desc: 'O VANTIS avisa na hora marcada com /remind.', icon: 'pulse',
  fields: [f.int('max', 'Lembretes por pessoa', 1, 50, 10)],
  commandNames: ['remind'],
  commands: () => [slash('remind', 'Lembretes').addSubcommand((s) => s.setName('criar').setDescription('Criar').addStringOption((o) => o.setName('tempo').setDescription('Ex.: 30m, 2h, 7d').setRequired(true)).addStringOption((o) => o.setName('texto').setDescription('Lembrar de quê').setRequired(true).setMaxLength(500)).addBooleanOption((o) => o.setName('aqui').setDescription('Avisar neste canal em vez da DM'))).addSubcommand((s) => s.setName('lista').setDescription('Ver os seus')).addSubcommand((s) => s.setName('apagar').setDescription('Apagar').addIntegerOption((o) => o.setName('numero').setDescription('Número').setRequired(true)))],
  async command(ctx, i) {
    const d = rem(ctx); const s = i.options.getSubcommand(); const mine = d.list.filter((r) => r.user === i.user.id);
    if (s === 'lista') return ok(i, 'Seus lembretes', mine.map((r) => `**#${r.id}** ${ts(r.at, 'R')}  ${truncate(r.text, 100)}`).join('\n') || 'Nenhum.');
    if (s === 'apagar') { const n = i.options.getInteger('numero'); const had = mine.some((r) => r.id === n); d.list = d.list.filter((r) => !(r.id === n && r.user === i.user.id)); ctx.save(); return had ? ok(i, 'Lembrete apagado', `#${n}`) : bad(i, 'Não encontrado', 'Veja os números em `/remind lista`.'); }
    const ms = C.parseDuration(i.options.getString('tempo')); if (!ms || ms > 365 * 864e5) return bad(i, 'Tempo inválido', 'Use, por exemplo, `30m`, `2h` ou `7d` (até 365d).');
    if (mine.length >= ctx.cfg.max || d.list.length >= 5000) return bad(i, 'Muitos lembretes', 'Apague algum antes.');
    const r = { id: ++d.seq, user: i.user.id, at: Date.now() + ms, text: i.options.getString('texto'), ch: i.options.getBoolean('aqui') ? i.channelId : null }; d.list.push(r); ctx.save();
    return ok(i, 'Lembrete marcado', `${ts(r.at, 'R')}: ${truncate(r.text, 300)}`);
  },
  async tick(ctx, now) {
    const d = rem(ctx); const due = d.list.filter((r) => r.at <= now).slice(0, 30); if (!due.length) return;
    d.list = d.list.filter((r) => !due.includes(r)); ctx.save();
    for (const r of due) { const e = ui.base('Lembrete').setDescription(truncate(r.text, 1000)); const u = await ctx.guild.members.fetch(r.user).catch(() => null); if (!u) continue; const sent = r.ch ? await K.send(ctx.guild, r.ch, { content: `<@${r.user}>`, embeds: [e], allowedMentions: { users: [r.user] } }) : null; if (!sent) await u.send({ embeds: [e] }).catch(() => {}); }
  },
});

// ------------------------------------------------------------------ ausência
K.add({
  id: 'ausente', group: 'comunidade', name: 'Ausência', desc: 'Com /afk, quem marcar a pessoa fica sabendo que ela está ausente.', icon: 'lock',
  fields: [f.bool('nick', 'Pôr [AFK] no apelido'), f.channels('ignored', 'Canais que não tiram a ausência', { kind: 'any' })],
  commandNames: ['afk'],
  commands: () => [slash('afk', 'Avisar que você está ausente').addStringOption((o) => o.setName('motivo').setDescription('Motivo').setMaxLength(150))],
  async command(ctx, i) {
    const d = ctx.data(() => ({ who: {} })).who; d[i.user.id] = { why: truncate(i.options.getString('motivo') || '', 150), at: Date.now() }; ctx.save();
    if (ctx.cfg.nick && i.member.manageable) { d[i.user.id].nick = i.member.nickname || null; await i.member.setNickname(`[AFK] ${i.member.displayName}`.slice(0, 32)).catch(() => {}); }
    return ok(i, 'Você está ausente', 'Volta ao normal quando mandar uma mensagem.');
  },
  on: { async message(ctx, m) {
    const d = ctx.data(() => ({ who: {} })).who; const { waiting } = require('./texts');
    const mine = d[m.author.id];
    if (mine && Date.now() - mine.at > 10_000 && !ctx.cfg.ignored.includes(m.channelId)) {
      delete d[m.author.id]; ctx.save();
      if (mine.nick !== undefined && m.member.manageable) await m.member.setNickname(mine.nick).catch(() => {});
      m.channel.send({ content: `Bem-vindo(a) de volta, <@${m.author.id}>.`, allowedMentions: { parse: [] } }).then((x) => setTimeout(() => x.delete().catch(() => {}), 6000).unref?.()).catch(() => {});
    }
    for (const u of [...(m.mentions?.users?.values?.() || [])].slice(0, 3)) { const a = d[u.id]; if (a && u.id !== m.author.id && !waiting(`afk:${m.channelId}:${u.id}`, 30)) await m.reply({ content: `**${truncate(u.username, 60)}** está ausente ${ts(a.at, 'R')}${a.why ? `: ${a.why}` : ''}.`, allowedMentions: { parse: [], repliedUser: false } }).catch(() => {}); }
  } },
});

module.exports = { levelOf };
