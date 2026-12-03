'use strict';

/** Quem entra e que cargos recebe: bloqueio de entrada, cargos automáticos, por comando, com prazo e que voltam. */
const { SlashCommandBuilder, PermissionFlagsBits: P } = require('discord.js');
const K = require('./core');
const C = require('../cases');
const M = require('../../messages');
const rules = require('../rules');
const ui = require('../../ui');
const WL = require('../../whitelist');
const { roleProblem } = require('../invites');
const { ts, errMsg, BOT_NAME } = require('../../util');

const { f } = K;
const DAY = 864e5;
const slash = (name, desc, perm) => { const b = new SlashCommandBuilder().setName(name).setDescription(desc).setDMPermission(false); if (perm) b.setDefaultMemberPermissions(perm); return b; };
const userOpt = (o) => o.setName('membro').setDescription('Membro').setRequired(true);
const ok = (i, title, text) => i.reply({ embeds: [ui.success(title, text)], ...K.EPH, allowedMentions: { parse: [] } });
const bad = (i, title, text) => i.reply({ embeds: [ui.error(title, text)], ...K.EPH });
const plain = (t) => String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ------------------------------------------------------------------ bloqueio de entrada
const ENTRY = [['age', 'Conta nova demais'], ['name', 'Nome com certas palavras'], ['invite', 'Convite ou link no nome'], ['avatar', 'Sem foto de perfil'], ['bot', 'É um bot']];
const DO = { log: 'avisar', role: 'dar cargo', timeout: 'castigar', kick: 'expulsar', ban: 'banir' };
function entryHit(r, m, now = Date.now()) {
  const names = [m.user.username, m.user.globalName, m.displayName].filter(Boolean);
  if (r.kind === 'age') return now - m.user.createdTimestamp < r.hours * 36e5;
  if (r.kind === 'name') return names.some((n) => r.words.some((w) => (w.includes('*') ? rules.wild(plain(n), plain(w)) : plain(n).includes(plain(w)))));
  if (r.kind === 'invite') return names.some((n) => /discord\.gg|discord\.com\/invite|https?:\/\/|\.gg\//i.test(n));
  if (r.kind === 'avatar') return !m.user.avatar;
  return Boolean(m.user.bot);
}
K.add({
  id: 'bloqueio', group: 'moderacao', name: 'Bloqueio de entrada', desc: 'Barra contas novas, nomes suspeitos, contas sem foto e bots assim que entram.', icon: 'door',
  help: 'Vale a primeira regra que combinar. Comece com "Só avisar a equipe" para conferir antes de expulsar ou banir.',
  fields: [f.channel('log', 'Canal de avisos da equipe', { required: true }), f.lines('allow', 'Pessoas liberadas (ID, um por linha)', 200, { each: 20 })],
  list: {
    name: 'regra', plural: 'regras', fem: true, max: 30, title: (r) => r.name, sub: (r) => `${ENTRY.find(([k]) => k === r.kind)?.[1]} → ${DO[r.action]}`,
    fields: [f.text('name', 'Nome da regra', 60, { required: true }), f.choice('kind', 'Quando', ENTRY), f.int('hours', 'Conta criada há menos de', 1, 8760, 72, { unit: 'hour', show: { key: 'kind', is: ['age'] } }),
      f.lines('words', 'Palavras, uma por linha (aceita *)', 100, { each: 60, required: true, show: { key: 'kind', is: ['name'] } }),
      f.choice('action', 'O que fazer', [['log', 'Só avisar a equipe'], ['role', 'Dar um cargo (quarentena)'], ['timeout', 'Castigar'], ['kick', 'Expulsar'], ['ban', 'Banir']]),
      f.role('role', 'Cargo', { give: true, required: true, show: { key: 'action', is: ['role'] } }), f.int('min', 'Castigo de', 1, 40_320, 60, { unit: 'min', show: { key: 'action', is: ['timeout'] } }),
      f.body('dm', 'Mensagem privada antes (opcional)', { username: 'nome', server: 'servidor' })],
    check: (g, r) => { if (r.kind === 'name') for (const w of r.words) if (w.replace(/[*\s]/g, '').length < 2) throw new Error(`"${w}" é curto demais.`); },
  },
  on: {
    async memberAdd(ctx, m) {
      if (ctx.cfg.allow.includes(m.id) || WL.has(ctx.guild, m.id)) return false;
      const r = ctx.items.find((x) => x.on && (!m.user.bot || x.kind === 'bot') && entryHit(x, m));
      if (!r) return false;
      const why = `Bloqueio de entrada: ${r.name}`;
      if (r.dm && !m.user.bot) await m.send(M.payload(ctx.guild, r.dm, M.varsOf(ctx.guild, m))).catch(() => {});
      let done = 'Só avisado'; let gone = false;
      try {
        if (r.action === 'role') done = (await K.giveRole(m, r.role, true, why)) ? 'Recebeu o cargo' : 'Não consegui dar o cargo';
        if (['timeout', 'kick', 'ban'].includes(r.action)) {
          await C.punish(ctx.guild, { kind: r.action, member: m, user: m.user, modId: ctx.guild.client.user.id, reason: why, durationMs: r.action === 'timeout' ? r.min * 6e4 : null, auto: true });
          done = { timeout: 'Castigado', kick: 'Expulso', ban: 'Banido' }[r.action]; gone = r.action !== 'timeout';
        }
      } catch (e) { done = errMsg(e); }
      await K.send(ctx.guild, ctx.cfg.log, { embeds: [ui.mod('Entrada').setTitle(r.name).addFields(...ui.row(ui.field('Pessoa', `<@${m.id}>\n-# \`${m.id}\``), ui.field('Conta criada', ts(m.user.createdTimestamp, 'R')), ui.field('Resultado', done)))] });
      return gone;
    },
  },
});

// ------------------------------------------------------------------ cargos automáticos
async function queueRoles(ctx, m) {
  const d = ctx.data();
  for (const it of ctx.items) {
    if (!it.on || (it.mode !== 'add' && WL.has(ctx.guild, m.id)) || (it.who === 'humans' && m.user.bot) || (it.who === 'bots' && !m.user.bot)) continue;
    if (!it.min) await K.giveRole(m, it.role, it.mode === 'add', `${BOT_NAME}: cargo automático`);
    else { d.wait = [...(d.wait || []), { user: m.id, item: it.id, at: Date.now() + it.min * 6e4 }].slice(-5000); ctx.save(); }
  }
}
K.add({
  id: 'autocargos', group: 'utilidades', name: 'Cargos automáticos', desc: 'Dá ou tira cargos de quem entra, na hora ou depois de um tempo.', icon: 'key',
  fields: [f.bool('waitScreen', 'Esperar a pessoa aceitar as regras do Discord', true)],
  list: {
    name: 'cargo automático', plural: 'cargos automáticos', max: 30, title: (r) => r.name, sub: (r) => `${r.mode === 'add' ? 'Dá' : 'Tira'} ${r.min ? `depois de ${C.fmtDuration(r.min * 6e4)}` : 'na hora'}${r.who !== 'all' ? ` · só ${r.who === 'bots' ? 'bots' : 'pessoas'}` : ''}`,
    fields: [f.text('name', 'Nome', 60, { required: true }), f.role('role', 'Cargo', { give: true, required: true }), f.choice('mode', 'Fazer o quê', [['add', 'Dar o cargo'], ['remove', 'Tirar o cargo']]), f.int('min', 'Depois de (0 = na hora)', 0, 525_600, 0, { unit: 'min' }), f.choice('who', 'Para quem', [['humans', 'Só pessoas'], ['bots', 'Só bots'], ['all', 'Todos']])],
    removed: (ctx, it) => { const d = ctx.data(); d.wait = (d.wait || []).filter((w) => w.item !== it.id); ctx.save(); },
  },
  on: {
    async memberAdd(ctx, m) { if (!(ctx.cfg.waitScreen && m.pending)) await queueRoles(ctx, m); },
    async memberUpdate(ctx, before, after) { if (ctx.cfg.waitScreen && before.pending && !after.pending) await queueRoles(ctx, after); },
  },
  async tick(ctx, now) {
    const d = ctx.data(); const due = (d.wait || []).filter((w) => w.at <= now).slice(0, 50);
    if (!due.length) return;
    d.wait = d.wait.filter((w) => !due.includes(w)); ctx.save();
    for (const w of due) { const it = ctx.items.find((x) => x.id === w.item && x.on); const m = it && (await ctx.guild.members.fetch(w.user).catch(() => null)); if (m && (it.mode === 'add' || !WL.has(ctx.guild, m.id))) await K.giveRole(m, it.role, it.mode === 'add', `${BOT_NAME}: cargo automático`); }
  },
});

// ------------------------------------------------------------------ cargos por comando
K.add({
  id: 'ranks', group: 'utilidades', name: 'Cargos por comando', desc: 'Cargos que a própria pessoa pega e larga com /rank.', icon: 'key',
  fields: [f.bool('one', 'Só um cargo por vez')],
  list: { name: 'cargo', plural: 'cargos', max: 25, title: (r) => r.name, sub: (r) => r.desc, fields: [f.text('name', 'Nome na lista', 60, { required: true }), f.role('role', 'Cargo', { give: true, required: true }), f.text('desc', 'Explicação curta', 90)] },
  commandNames: ['rank'],
  commands: () => [slash('rank', 'Pegar ou largar um cargo').addStringOption((o) => o.setName('cargo').setDescription('Qual (vazio = ver a lista)').setAutocomplete(true))],
  autocomplete: (ctx, i, q) => ctx.items.filter((r) => r.on && r.name.toLowerCase().includes(q)).map((r) => ({ name: r.name, value: r.id })),
  async command(ctx, i) {
    const l = ctx.items.filter((r) => r.on); const v = i.options.getString('cargo');
    if (!v) return i.reply({ embeds: [ui.base('Cargos').setTitle('Cargos disponíveis').setDescription(l.length ? l.map((r) => `<@&${r.role}>${r.desc ? `  ${r.desc}` : ''}`).join('\n') : 'Nenhum por enquanto.')], ...K.EPH });
    const it = l.find((r) => r.id === v || r.name.toLowerCase() === v.toLowerCase());
    if (!it) return bad(i, 'Cargo não encontrado', 'Escolha um da lista.');
    const had = i.member.roles.cache.has(it.role);
    if (!had && ctx.cfg.one) for (const o of l) if (o !== it && i.member.roles.cache.has(o.role)) await K.giveRole(i.member, o.role, false);
    if (!(await K.giveRole(i.member, it.role, !had, `${BOT_NAME}: /rank`))) return bad(i, 'Não consegui', 'O cargo do VANTIS precisa estar acima deste.');
    return ok(i, had ? 'Cargo largado' : 'Cargo recebido', `<@&${it.role}>`);
  },
});

// ------------------------------------------------------------------ cargo com prazo e cargo que volta
K.add({
  id: 'cargostemp', group: 'moderacao', name: 'Cargos com prazo e que voltam', desc: '/temprole dá um cargo por um tempo. /rolepersist devolve o cargo a quem sair e voltar.', icon: 'restore',
  fields: [f.bool('persistAll', 'Devolver todos os cargos comuns a quem sair e voltar'), f.roles('persist', 'Devolver sempre estes cargos', { give: true, help: 'Útil para um cargo de "silenciado": sair e voltar não livra a pessoa.' })],
  commandNames: ['temprole', 'rolepersist'],
  commands: () => [
    slash('temprole', 'Dar um cargo por um tempo', P.ManageRoles).addUserOption(userOpt).addRoleOption((o) => o.setName('cargo').setDescription('Cargo').setRequired(true)).addStringOption((o) => o.setName('tempo').setDescription('Ex.: 30m, 12h, 7d').setRequired(true)),
    slash('rolepersist', 'Fazer um cargo voltar se a pessoa sair e entrar de novo', P.ManageRoles).addUserOption(userOpt).addRoleOption((o) => o.setName('cargo').setDescription('Cargo').setRequired(true)),
  ],
  async command(ctx, i) {
    const m = i.options.getMember('membro'); const role = i.options.getRole('cargo', true); const d = ctx.data();
    if (!m) return bad(i, 'Membro não encontrado', 'Essa pessoa não está no servidor.');
    const why = roleProblem(ctx.guild, role) || (i.user.id !== ctx.guild.ownerId && role.position >= i.member.roles.highest.position ? 'Esse cargo é igual ou acima do seu.' : null);
    if (why) return bad(i, 'Não é possível', why);
    if (i.commandName === 'temprole') {
      const ms = C.parseDuration(i.options.getString('tempo', true));
      if (!ms || ms > 365 * DAY) return bad(i, 'Tempo inválido', 'Use, por exemplo, `30m`, `12h` ou `7d` (até 365d).');
      if (!(await K.giveRole(m, role.id, true, `${BOT_NAME}: /temprole por ${i.user.username}`))) return bad(i, 'Não consegui dar o cargo', 'Confira as permissões do VANTIS.');
      d.temp = [...(d.temp || []).filter((t) => !(t.user === m.id && t.role === role.id)), { user: m.id, role: role.id, at: Date.now() + ms }]; ctx.save();
      return ok(i, 'Cargo temporário', `<@${m.id}> fica com <@&${role.id}> por **${C.fmtDuration(ms)}**.`);
    }
    const l = ((d.keep ??= {})[m.id] ??= []); const at = l.indexOf(role.id);
    if (at >= 0) l.splice(at, 1); else { l.push(role.id); await K.giveRole(m, role.id, true, `${BOT_NAME}: /rolepersist`); }
    if (!l.length) delete d.keep[m.id];
    ctx.save();
    return ok(i, at >= 0 ? 'Não volta mais' : 'Cargo fixado', at >= 0 ? `<@&${role.id}> não será devolvido a <@${m.id}>.` : `<@${m.id}> recebe <@&${role.id}> de volta se sair e voltar.`);
  },
  on: {
    memberRemove(ctx, m) {
      const ids = [...(m.roles?.cache?.keys?.() || [])].filter((id) => id !== ctx.guild.id && (ctx.cfg.persistAll || ctx.cfg.persist.includes(id)) && !roleProblem(ctx.guild, ctx.guild.roles.cache.get(id)));
      const left = (ctx.data().left ??= {});
      if (!ids.length && !left[m.id]) return;
      if (ids.length) left[m.id] = { ids, at: Date.now() }; else delete left[m.id];
      const keys = Object.keys(left); if (keys.length > 5000) delete left[keys.sort((a, b) => left[a].at - left[b].at)[0]];
      ctx.save();
    },
    async memberAdd(ctx, m) {
      const d = ctx.data(); const ids = new Set([...(d.left?.[m.id]?.ids || []), ...(d.keep?.[m.id] || [])]);
      for (const id of ids) await K.giveRole(m, id, true, `${BOT_NAME}: cargo devolvido`);
      if (d.left?.[m.id]) { delete d.left[m.id]; ctx.save(); }
    },
  },
  async tick(ctx, now) {
    const d = ctx.data(); const due = (d.temp || []).filter((t) => t.at <= now).slice(0, 50);
    for (const t of due) {
      const m = await ctx.guild.members.fetch(t.user).catch(() => null);
      const done = !m || !ctx.guild.roles.cache.has(t.role) || now - t.at > DAY || (await K.giveRole(m, t.role, false, `${BOT_NAME}: fim do cargo temporário`));
      if (done) d.temp = d.temp.filter((x) => x !== t);
    }
    if (due.length) ctx.save();
  },
});

module.exports = { entryHit, slash, userOpt, ok, bad, plain };
