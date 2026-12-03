'use strict';

/** Atendimento (tickets): painéis com botão ou menu, formulário de abertura, equipe, transcrição e fechamento. */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, PermissionFlagsBits: P, AttachmentBuilder } = require('discord.js');
const K = require('./core');
const M = require('../../messages');
const ui = require('../../ui');
const { slash, userOpt, ok, bad } = require('./entry');
const { ts, truncate, BOT_NAME } = require('../../util');

const { f } = K;
const STYLES = [['primary', 'Azul'], ['secondary', 'Cinza'], ['success', 'Verde'], ['danger', 'Vermelho']];
const STYLE = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };
const VARS = { user: 'marca a pessoa', username: 'nome', server: 'servidor', ticketnumber: 'número', panelName: 'painel', reason: 'assunto', subcategory: 'opção escolhida', staff: 'quem atendeu' };
const btn = (id, label, style, emoji) => { const b = new ButtonBuilder().setCustomId(id).setLabel(truncate(label || 'Abrir', 80)).setStyle(STYLE[style] || ButtonStyle.Secondary); if (emoji) b.setEmoji(emoji); return b; };
const state = (ctx) => ctx.data(() => ({ seq: 0, open: {} })); // canal -> atendimento
const isTeam = (p, member) => K.hasAny(member, p?.staff) || member.permissions.has(P.ManageGuild);
const clean = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
const panelOf = (ctx, id) => ctx.items.find((x) => x.id === id);
const vars = (ctx, p, t, user, extra = {}) => M.varsOf(ctx.guild, user, { ticketnumber: t?.n ?? '', panelName: p.name, reason: t?.subject || '', subcategory: t?.sub || '', ...extra });

// ------------------------------------------------------------------ publicar o painel
async function publish(ctx, p) {
  const ch = await K.channelOf(ctx.guild, p.channel);
  if (!ch?.isTextBased?.()) throw new Error('O canal do painel não existe mais.');
  const group = [p, ...ctx.items.filter((x) => x.on && x.id !== p.id && x.joinWith === p.name)].slice(0, 25);
  const components = p.menu
    ? [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('vm|tickets|pick').setPlaceholder('Escolha o tipo de atendimento').addOptions(group.map((x) => ({ label: truncate(x.label || x.name, 100), value: x.id, ...(x.emoji ? { emoji: x.emoji } : {}) }))))]
    : Array.from({ length: Math.ceil(group.length / 5) }, (_, r) => new ActionRowBuilder().addComponents(group.slice(r * 5, r * 5 + 5).map((x) => btn(`vm|tickets|open|${x.id}`, x.label || x.name, x.style, x.emoji)))).slice(0, 5);
  const payload = { ...(p.message ? M.payload(ctx.guild, p.message, M.varsOf(ctx.guild, null)) : { embeds: [M.restyle(ctx.guild, ui.base('Atendimento').setTitle(p.name).setDescription('Precisa falar com a equipe? Abra um atendimento abaixo.'))] }), components, allowedMentions: { parse: [] } };
  const old = p.msgId && p.msgChannel === ch.id ? await ch.messages.fetch(p.msgId).catch(() => null) : null;
  const msg = old ? await old.edit(payload) : await ch.send(payload);
  K.patchItem(ctx.guild, 'tickets', p.id, { msgId: msg.id, msgChannel: ch.id });
  return { message: old ? 'Painel atualizado.' : 'Painel publicado.' };
}

// ------------------------------------------------------------------ abrir
const needsForm = (p) => p.askSubject || p.askDetails || p.questions.length > 0;
function form(p, sub) {
  const m = new ModalBuilder().setCustomId(`vm|tickets|form|${p.id}|${sub || ''}`).setTitle(truncate(p.formTitle || p.name, 45));
  const add = (id, label, o = {}) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(truncate(label, 45)).setStyle(o.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(o.required !== false).setMaxLength(Math.max(1, Math.min(o.max || (o.long ? 1000 : 100), 4000)));
    if (o.min) t.setMinLength(Math.min(o.min, o.max || 1000)); if (o.ph) t.setPlaceholder(truncate(o.ph, 100));
    m.addComponents(new ActionRowBuilder().addComponents(t));
  };
  if (p.askSubject) add('subject', 'Assunto');
  if (p.askDetails) add('details', 'Conte o que houve', { long: true });
  p.questions.slice(0, 5 - (p.askSubject ? 1 : 0) - (p.askDetails ? 1 : 0)).forEach((q, n) => add(`q${n}`, q.label, { long: q.long, required: q.required, min: q.minLen, max: q.maxLen, ph: q.placeholder }));
  return m;
}
async function start(ctx, i, p, sub) {
  const why = blocked(ctx, p, i.member);
  if (why) return K.say(i, why);
  if (p.options.length && !sub) {
    return i.reply({ content: 'Escolha uma opção:', components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`vm|tickets|sub|${p.id}`).addOptions(p.options.map((o, n) => ({ label: truncate(o, 100), value: String(n) }))))], ...K.EPH });
  }
  if (needsForm(p)) return i.showModal(form(p, sub));
  await i.deferReply(K.EPH);
  return open(ctx, i, p, sub, []);
}
function blocked(ctx, p, member) {
  if (!p || !p.on) return 'Este atendimento está fechado.';
  if (K.hasAny(member, ctx.cfg.blocked)) return 'Você não pode abrir atendimentos.';
  if (!K.allowed(member, null, p)) return 'Seu cargo não pode abrir este atendimento.';
  const mine = Object.values(state(ctx).open).filter((t) => t.user === member.id && !t.closed);
  if (mine.filter((t) => t.panel === p.id).length >= p.max) return `Você já tem um atendimento aberto: <#${mine.find((t) => t.panel === p.id).ch}>`;
  if (mine.length >= ctx.cfg.maxTotal) return 'Você já tem atendimentos abertos demais.';
  return null;
}
const opening = new Set();
async function open(ctx, i, p, subIdx, answers) {
  const { guild } = ctx; const lock = `${guild.id}:${i.user.id}`;
  if (opening.has(lock)) return K.say(i, 'Já estou abrindo um para você.');
  opening.add(lock);
  try {
    const why = blocked(ctx, p, i.member);
    if (why) return await K.say(i, why);
    const d = state(ctx); const n = ++d.seq; ctx.save();
    const t = { n, user: i.user.id, panel: p.id, sub: subIdx !== '' && subIdx !== undefined ? p.options[Number(subIdx)] || null : null, subject: answers.find((a) => a.id === 'subject')?.value || '', at: Date.now() };
    const name = clean(M.fill(p.nameTpl || 'ticket-{ticketnumber}', { ticketnumber: String(n).padStart(4, '0'), panelName: p.name, username: i.user.username, userid: i.user.id, reason: t.subject, subcategory: t.sub || '' })) || `ticket-${n}`;
    const why2 = `${BOT_NAME}: atendimento de ${i.user.username}`;
    let ch;
    if (p.place === 'thread') {
      const base = await K.channelOf(guild, p.threadChannel || p.channel);
      ch = await base.threads.create({ name, type: ChannelType.PrivateThread, invitable: false, reason: why2 });
      await ch.members.add(i.user.id);
    } else {
      const see = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
      ch = await guild.channels.create({ name, type: ChannelType.GuildText, parent: p.catOpen && guild.channels.cache.has(p.catOpen) ? p.catOpen : null, reason: why2, topic: `Atendimento #${n}`,
        permissionOverwrites: [{ id: guild.id, deny: [P.ViewChannel] }, { id: i.user.id, allow: see }, { id: guild.client.user.id, allow: [...see, P.ManageChannels, P.ManageMessages] }, ...p.staff.filter((r) => guild.roles.cache.has(r)).map((id) => ({ id, allow: see }))] });
    }
    t.ch = ch.id; d.open[ch.id] = t; ctx.save();
    const mention = p.mention.filter((r) => guild.roles.cache.has(r));
    const embed = p.welcome ? M.payload(guild, p.welcome, vars(ctx, p, t, i.user)) : { embeds: [M.restyle(guild, ui.base('Atendimento').setTitle(`${p.name}  ·  #${n}`).setDescription('A equipe já foi avisada. Explique com calma o que você precisa.'))] };
    if (answers.length || t.sub) {
      const e = ui.base('Atendimento').setTitle('Respostas');
      if (t.sub) e.addFields(ui.field('Opção', t.sub));
      e.addFields(answers.map((a) => ui.field(a.label, truncate(a.value, 1000) || '—')));
      embed.embeds = [...(embed.embeds || []), e];
    }
    const row = new ActionRowBuilder().addComponents(btn('vm|tickets|close', p.closeLabel || 'Fechar', 'danger', p.closeEmoji), ...(ctx.cfg.claim ? [btn('vm|tickets|claim', 'Atender', 'secondary')] : []), ...(p.resolve ? [btn('vm|tickets|resolve', p.resolveLabel || 'Resolvido', 'success', p.resolveEmoji)] : []));
    await ch.send({ ...embed, content: [`<@${i.user.id}>`, ...mention.map((r) => `<@&${r}>`), embed.content].filter(Boolean).join(' ').slice(0, 2000), components: [row], allowedMentions: { users: [i.user.id], roles: mention } });
    return await K.say(i, `Seu atendimento está em <#${ch.id}>.`, { components: [] });
  } finally { opening.delete(lock); }
}

// ------------------------------------------------------------------ fechar
async function transcript(ch) {
  const all = []; let before;
  for (let k = 0; k < 10; k++) {
    const got = [...(await ch.messages.fetch({ limit: 100, ...(before ? { before } : {}) })).values()];
    all.push(...got); if (got.length < 100) break; before = got[got.length - 1].id;
  }
  return all.reverse().map((m) => `[${new Date(m.createdTimestamp).toISOString().slice(0, 16).replace('T', ' ')}] ${m.author?.username || '?'}: ${m.content || ''}${m.embeds?.length ? ` [quadro: ${m.embeds[0].title || m.embeds[0].description?.slice(0, 80) || ''}]` : ''}${[...(m.attachments?.values?.() || [])].map((a) => ` [arquivo: ${a.name}]`).join('')}`).join('\n');
}
async function finish(ctx, ch, t, byUser, kind, reason) {
  if (t.closed) return;
  t.closed = Date.now(); t.closedBy = byUser.id; ctx.save();
  const p = panelOf(ctx, t.panel) || { name: 'Atendimento', staff: [] };
  const done = kind === 'resolve';
  const log = p.log || ctx.cfg.log;
  if (log) {
    const text = await transcript(ch).catch(() => '');
    const e = ui.base('Atendimento').setTitle(`#${t.n}  ·  ${done ? 'Resolvido' : 'Fechado'}`).addFields(...ui.row(ui.field('Pessoa', `<@${t.user}>`), ui.field('Painel', p.name), ui.field('Por', `<@${byUser.id}>`), ui.field('Aberto', ts(t.at, 'R')), ui.field('Atendido por', t.staff ? `<@${t.staff}>` : '—'), ui.field('Motivo', truncate(reason, 300) || '—')));
    await K.send(ctx.guild, log, { embeds: [e], files: text ? [new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `atendimento-${t.n}.txt` })] : [] });
  }
  const body = done ? p.resolvedMsg : p.closedMsg;
  const user = await ctx.guild.client.users.fetch(t.user).catch(() => null);
  if (body && user) await user.send(M.payload(ctx.guild, body, vars(ctx, p, t, user, { reason: reason || '', staff: byUser.username }))).catch(() => {});
  const cat = done ? p.catResolved || p.catClosed : p.catClosed;
  if (p.place !== 'thread' && p.after === 'keep') {
    await ch.permissionOverwrites?.edit(t.user, { SendMessages: false, ViewChannel: p.seeClosed !== false }).catch(() => {});
    if (cat && ctx.guild.channels.cache.has(cat)) await ch.setParent(cat, { lockPermissions: false }).catch(() => {});
    await ch.send({ content: `Atendimento ${done ? 'resolvido' : 'fechado'} por <@${byUser.id}>.`, components: [new ActionRowBuilder().addComponents(btn('vm|tickets|reopen', 'Reabrir', 'secondary'), btn('vm|tickets|erase', 'Apagar canal', 'danger'))], allowedMentions: { parse: [] } }).catch(() => {});
  } else if (p.place === 'thread') { await ch.send({ content: 'Atendimento encerrado.' }).catch(() => {}); await ch.setLocked?.(true).catch(() => {}); await ch.setArchived?.(true).catch(() => {}); drop(ctx, ch.id); } else {
    await ch.send({ content: 'Este canal será apagado em 5 segundos.' }).catch(() => {});
    setTimeout(() => ch.delete(`${BOT_NAME}: atendimento fechado`).catch(() => {}), 5000).unref?.(); drop(ctx, ch.id);
  }
}
function drop(ctx, id) { const d = state(ctx); delete d.open[id]; ctx.save(); }

async function component(ctx, i, [act, id, sub]) {
  if (act === 'open') return start(ctx, i, panelOf(ctx, id));
  if (act === 'pick') return start(ctx, i, panelOf(ctx, i.values[0]));
  if (act === 'sub') return start(ctx, i, panelOf(ctx, id), i.values[0]);
  if (act === 'form') {
    const p = panelOf(ctx, id); await i.deferReply(K.EPH);
    if (!p) return K.say(i, 'Este painel não existe mais.');
    const ids = [...(p.askSubject ? [['subject', 'Assunto']] : []), ...(p.askDetails ? [['details', 'Detalhes']] : []), ...p.questions.map((q, n) => [`q${n}`, q.label])];
    const ans = ids.map(([k, label]) => { try { return { id: k, label, value: i.fields.getTextInputValue(k) }; } catch { return null; } }).filter(Boolean);
    return open(ctx, i, p, sub, ans);
  }
  const t = state(ctx).open[i.channelId];
  if (!t) return K.say(i, 'Este atendimento já foi encerrado.');
  const p = panelOf(ctx, t.panel); const team = isTeam(p, i.member);
  if (act === 'claim') {
    if (!team) return K.say(i, 'Só a equipe atende.');
    if (t.staff) return K.say(i, `Já está com <@${t.staff}>.`);
    t.staff = i.user.id; ctx.save();
    return i.reply({ content: `<@${i.user.id}> vai te atender.`, allowedMentions: { parse: [] } });
  }
  if (act === 'close' || act === 'resolve') {
    if (!team && !(act === 'close' && i.user.id === t.user && ctx.cfg.userClose)) return K.say(i, 'Só a equipe pode fazer isso.');
    if (team && ctx.cfg.askReason) return i.showModal(new ModalBuilder().setCustomId(`vm|tickets|end|${act}`).setTitle('Encerrar atendimento').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('why').setLabel('Motivo (a pessoa pode ver)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500))));
    await i.deferUpdate(); return finish(ctx, i.channel, t, i.user, act, '');
  }
  if (act === 'end') { if (!team) return K.say(i, 'Só a equipe pode fazer isso.'); await i.deferUpdate().catch(() => i.deferReply(K.EPH)); return finish(ctx, i.channel, t, i.user, id, i.fields.getTextInputValue('why')); }
  if (!team) return K.say(i, 'Só a equipe pode fazer isso.');
  if (act === 'reopen') {
    delete t.closed; ctx.save();
    await i.channel.permissionOverwrites?.edit(t.user, { SendMessages: true, ViewChannel: true }).catch(() => {});
    if (p?.catOpen) await i.channel.setParent(p.catOpen, { lockPermissions: false }).catch(() => {});
    return i.reply({ content: `Reaberto por <@${i.user.id}>.`, allowedMentions: { parse: [] } });
  }
  if (act === 'erase') { drop(ctx, i.channelId); await i.deferUpdate(); return i.channel.delete(`${BOT_NAME}: atendimento apagado por ${i.user.username}`).catch(() => {}); }
  return null;
}

const cat = (key, label) => f.channel(key, label, { kind: 'category', show: { key: 'place', is: ['channel'] } });
K.add({
  id: 'tickets', group: 'utilidades', name: 'Atendimento (tickets)', desc: 'Botão que abre uma conversa privada com a equipe, com formulário e transcrição.', icon: 'msg',
  help: 'Crie um painel, clique em "Publicar" e o botão aparece no canal escolhido.',
  fields: [f.channel('log', 'Canal das transcrições'), f.int('maxTotal', 'Atendimentos abertos por pessoa', 1, 20, 3), f.bool('claim', 'Botão "Atender"', true), f.bool('userClose', 'A própria pessoa pode fechar', true), f.bool('askReason', 'Pedir motivo à equipe ao fechar', true), f.roles('blocked', 'Cargos que não podem abrir')],
  list: {
    name: 'painel', plural: 'painéis', max: 25, title: (p) => p.name, sub: (p) => (p.msgId ? 'Publicado' : 'Ainda não publicado'),
    fields: [
      f.text('name', 'Nome', 60, { required: true }), f.channel('channel', 'Canal do painel', { required: true }), f.body('message', 'Mensagem do painel', { server: 'servidor' }),
      f.text('label', 'Texto do botão', 80), f.choice('style', 'Cor do botão', STYLES), f.emoji('emoji', 'Emoji do botão'), f.bool('menu', 'Usar menu em vez de botões'), f.text('joinWith', 'Aparecer junto do painel chamado', 60, { help: 'Escreva o nome do outro painel para ficarem na mesma mensagem.' }),
      f.roles('staff', 'Equipe que atende', { required: true }), f.roles('mention', 'Marcar estes cargos ao abrir'), f.int('max', 'Abertos por pessoa neste painel', 1, 10, 1),
      f.choice('place', 'Abrir como', [['channel', 'Canal privado'], ['thread', 'Tópico privado']]), cat('catOpen', 'Categoria dos abertos'), cat('catResolved', 'Categoria dos resolvidos'), cat('catClosed', 'Categoria dos fechados'), f.channel('threadChannel', 'Canal dos tópicos', { show: { key: 'place', is: ['thread'] } }),
      f.choice('after', 'Ao fechar', [['delete', 'Apagar o canal'], ['keep', 'Guardar o canal']], { show: { key: 'place', is: ['channel'] } }), f.bool('seeClosed', 'A pessoa continua vendo o canal fechado', true, { show: { key: 'after', is: ['keep'] } }), f.channel('log', 'Transcrições deste painel em outro canal'),
      f.text('nameTpl', 'Nome do canal', 80, { def: 'ticket-{ticketnumber}', help: '{ticketnumber} {username} {panelName} {reason} {subcategory}' }),
      f.lines('options', 'Opções para escolher antes, uma por linha', 25), f.text('formTitle', 'Título do formulário', 45), f.bool('askSubject', 'Perguntar o assunto'), f.bool('askDetails', 'Perguntar os detalhes'),
      f.list('questions', 'Outras perguntas', 3, [f.text('label', 'Pergunta', 45, { required: true }), f.text('placeholder', 'Exemplo dentro do campo', 100), f.bool('long', 'Resposta longa'), f.bool('required', 'Obrigatória', true), f.int('minLen', 'Mínimo de letras', 0, 1000, 0), f.int('maxLen', 'Máximo de letras', 1, 1000, 500)]),
      f.body('welcome', 'Primeira mensagem do atendimento', VARS), f.body('resolvedMsg', 'Mensagem privada ao resolver', VARS), f.body('closedMsg', 'Mensagem privada ao fechar', VARS),
      f.text('closeLabel', 'Texto do botão Fechar', 40), f.emoji('closeEmoji', 'Emoji do botão Fechar'), f.bool('resolve', 'Botão "Resolvido"', true), f.text('resolveLabel', 'Texto do botão Resolvido', 40, { show: { key: 'resolve' } }), f.emoji('resolveEmoji', 'Emoji do botão Resolvido', { show: { key: 'resolve' } }),
      f.roles('roles', 'Só estes cargos podem abrir (vazio = todos)'), f.roles('denyRoles', 'Menos estes cargos'),
    ],
    actions: [{ id: 'publish', label: 'Publicar', run: publish }],
  },
  commandNames: ['ticket'],
  commands: () => [slash('ticket', 'Cuidar do atendimento deste canal').addSubcommand((s) => s.setName('fechar').setDescription('Fechar').addStringOption((o) => o.setName('motivo').setDescription('Motivo').setMaxLength(500))).addSubcommand((s) => s.setName('adicionar').setDescription('Colocar alguém').addUserOption(userOpt)).addSubcommand((s) => s.setName('remover').setDescription('Tirar alguém').addUserOption(userOpt)).addSubcommand((s) => s.setName('renomear').setDescription('Mudar o nome do canal').addStringOption((o) => o.setName('nome').setDescription('Novo nome').setRequired(true).setMaxLength(90)))],
  async command(ctx, i) {
    const t = state(ctx).open[i.channelId]; const sub = i.options.getSubcommand();
    if (!t) return bad(i, 'Não é um atendimento', 'Use dentro do canal de um atendimento.');
    const p = panelOf(ctx, t.panel);
    if (!isTeam(p, i.member)) return bad(i, 'Sem permissão', 'Só a equipe pode fazer isso.');
    if (sub === 'fechar') { await ok(i, 'Fechando', 'O atendimento está sendo encerrado.'); return finish(ctx, i.channel, t, i.user, 'close', i.options.getString('motivo') || ''); }
    if (sub === 'renomear') { await i.channel.setName(clean(i.options.getString('nome')) || `ticket-${t.n}`); return ok(i, 'Nome mudado', 'Pronto.'); }
    const u = i.options.getUser('membro'); const on = sub === 'adicionar';
    if (!on && u.id === t.user) return bad(i, 'Não é possível', 'Essa pessoa abriu o atendimento.');
    if (i.channel.isThread?.()) await (on ? i.channel.members.add(u.id) : i.channel.members.remove(u.id));
    else if (on) await i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }); else await i.channel.permissionOverwrites.delete(u.id);
    return ok(i, on ? 'Adicionado' : 'Removido', `<@${u.id}>`);
  },
  component,
  on: { channelDelete(ctx, ch) { if (state(ctx).open[ch.id]) drop(ctx, ch.id); } },
  panel: (ctx) => ({ open: Object.values(state(ctx).open).filter((t) => !t.closed).sort((a, b) => b.at - a.at).slice(0, 100).map((t) => ({ n: t.n, ch: t.ch, user: t.user, staff: t.staff || null, at: t.at, panel: panelOf(ctx, t.panel)?.name || '' })), total: state(ctx).seq }),
});

module.exports = { STYLES, STYLE, btn };
