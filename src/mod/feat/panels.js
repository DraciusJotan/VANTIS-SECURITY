'use strict';

/** Painéis de cargos, mensagens prontas, mensagens programadas, formulários e enquetes. */
const { ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits: P } = require('discord.js');
const K = require('./core');
const M = require('../../messages');
const ui = require('../../ui');
const C = require('../cases');
const { STYLES, btn } = require('./tickets');
const { slash, bad } = require('./entry');
const { truncate, ts, BOT_NAME } = require('../../util');

const { f } = K;
const key = (e) => (e?.id ? e.id : e?.name || '').replace(/️/g, '');
const keyOf = (text) => { const m = /:(\d{17,20})>$/.exec(text || ''); return m ? m[1] : String(text || '').replace(/️/g, ''); };
const shuffle = (l) => l.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

// ------------------------------------------------------------------ painéis de cargos
async function applyRole(ctx, it, member, o, want = null) {
  if (it.need.length && !K.hasAny(member, it.need)) return 'Você não tem o cargo necessário.';
  const had = member.roles.cache.has(o.role);
  const on = want ?? (it.mode === 'add' ? true : it.mode === 'remove' ? false : !had);
  if (it.mode === 'add' && had && want === null) return `Você já tem <@&${o.role}>.`;
  if (it.mode === 'add' && !on) return null;
  if (it.mode === 'remove' && on) return null;
  if (on && it.max && !had && it.options.filter((x) => member.roles.cache.has(x.role)).length >= it.max && !it.single) return `Você já tem o máximo de ${it.max} cargo(s) daqui.`;
  if (on && it.single) for (const x of it.options) if (x.role !== o.role && member.roles.cache.has(x.role)) await K.giveRole(member, x.role, false);
  const ok = await K.giveRole(member, o.role, on, `${BOT_NAME}: painel ${it.name}`);
  return !ok ? 'Não consegui. Avise a equipe: o cargo do VANTIS precisa estar acima deste.' : on ? `Você recebeu <@&${o.role}>.` : `Você largou <@&${o.role}>.`;
}
async function publishRoles(ctx, it) {
  const ch = await K.channelOf(ctx.guild, it.channel);
  if (!ch?.isTextBased?.()) throw new Error('O canal não existe mais.');
  const opts = it.shuffle ? shuffle(it.options) : it.options;
  const label = (o) => o.label || ctx.guild.roles.cache.get(o.role)?.name || 'Cargo';
  const idx = (o) => it.options.indexOf(o);
  let components = [];
  if (it.kind === 'buttons') for (let n = 0; n < opts.length; n += 5) components.push(new ActionRowBuilder().addComponents(opts.slice(n, n + 5).map((o) => btn(`vm|cargos|b|${it.id}|${o.role}`, label(o), o.style, o.emoji))));
  if (it.kind === 'menu') components = [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`vm|cargos|m|${it.id}`).setPlaceholder(truncate(it.placeholder || 'Escolha', 100)).setMinValues(0).setMaxValues(it.single ? 1 : Math.min(opts.length, it.max || opts.length)).addOptions(opts.map((o) => ({ label: truncate(label(o), 100), value: String(idx(o)), ...(o.desc ? { description: truncate(o.desc, 100) } : {}), ...(o.emoji ? { emoji: o.emoji } : {}) }))))];
  const listed = it.options.map((o) => `${o.emoji ? `${o.emoji} ` : ''}<@&${o.role}>${o.desc ? `  ${o.desc}` : ''}`).join('\n');
  const body = it.message ? M.payload(ctx.guild, it.message, M.varsOf(ctx.guild, null)) : { embeds: [M.restyle(ctx.guild, ui.base('Cargos').setTitle(it.name).setDescription(listed))] };
  let msg;
  if (it.useMsg) {
    msg = await ch.messages.fetch(it.useMsg).catch(() => null);
    if (!msg) throw new Error('Não achei essa mensagem no canal escolhido.');
    if (msg.author.id === ctx.guild.client.user.id) await msg.edit({ components });
    else if (it.kind !== 'reactions') throw new Error('Numa mensagem que não é do VANTIS só dá para usar reações.');
  } else {
    const old = it.msgId && it.msgChannel === ch.id ? await ch.messages.fetch(it.msgId).catch(() => null) : null;
    msg = old ? await old.edit({ ...body, components, allowedMentions: { parse: [] } }) : await ch.send({ ...body, components, allowedMentions: { parse: [] } });
  }
  K.patchItem(ctx.guild, 'cargos', it.id, { msgId: msg.id, msgChannel: ch.id });
  if (it.kind === 'reactions') for (const o of opts) await msg.react(o.emoji.replace(/^<a?:/, '').replace(/>$/, '')).catch(() => {});
  return { message: 'Painel publicado.' };
}
const uses = (ctx, member) => { const d = ctx.data(() => ({ uses: {} })); const k = new Date().toISOString().slice(0, 10); (d.uses ??= {})[k] = (d.uses[k] || 0) + 1; const days = Object.keys(d.uses); if (days.length > 100) delete d.uses[days.sort()[0]]; ctx.save(); return member; };
async function onReaction(ctx, r, user, on) {
  if (user.bot) return;
  const it = ctx.items.find((x) => x.on && x.kind === 'reactions' && x.msgId === r.message.id);
  const o = it?.options.find((x) => keyOf(x.emoji) === key(r.emoji));
  if (!o) return;
  const member = await ctx.guild.members.fetch(user.id).catch(() => null);
  if (!member) return;
  uses(ctx);
  if (it.keepOne) { if (on) { await applyRole(ctx, it, member, o); await r.users.remove(user.id).catch(() => {}); } return; }
  await applyRole(ctx, it, member, o, it.mode === 'remove' ? !on : on);
}
K.add({
  id: 'cargos', group: 'utilidades', name: 'Painéis de cargos', desc: 'Pessoas escolhem cargos por botão, menu ou reação.', icon: 'key', panel: true,
  fields: [],
  list: {
    name: 'painel', plural: 'painéis', max: 40, title: (r) => r.name, sub: (r) => `${r.options.length} cargo(s) · ${{ buttons: 'botões', menu: 'menu', reactions: 'reações' }[r.kind]}${r.msgId ? ' · publicado' : ' · ainda não publicado'}`,
    fields: [
      f.text('name', 'Nome', 60, { required: true }), f.channel('channel', 'Canal', { required: true }), f.choice('kind', 'Tipo', [['buttons', 'Botões'], ['menu', 'Menu'], ['reactions', 'Reações']]), f.body('message', 'Mensagem (vazio = lista dos cargos)', { server: 'servidor' }), f.text('useMsg', 'Usar uma mensagem que já existe (ID)', 20),
      f.list('options', 'Cargos', 20, [f.role('role', 'Cargo', { give: true, required: true }), f.text('label', 'Texto', 80), f.emoji('emoji', 'Emoji'), f.text('desc', 'Explicação', 100), f.choice('style', 'Cor do botão', STYLES)], { min: 1 }),
      f.choice('mode', 'Como funciona', [['toggle', 'Pega e larga'], ['add', 'Só pega'], ['remove', 'Só larga']]), f.bool('single', 'Só um cargo por vez'), f.int('max', 'Máximo de cargos por pessoa (0 = sem limite)', 0, 20, 0), f.roles('need', 'Só quem tem um destes cargos'),
      f.bool('shuffle', 'Embaralhar a ordem'), f.bool('keepOne', 'Manter a contagem das reações em 1', false, { show: { key: 'kind', is: ['reactions'] } }), f.text('placeholder', 'Texto do menu', 100, { show: { key: 'kind', is: ['menu'] } }),
    ],
    check: (g, r) => {
      const seen = new Set(r.options.map((o) => o.role)); if (seen.size !== r.options.length) throw new Error('O mesmo cargo aparece duas vezes.');
      if (r.kind === 'reactions') { if (r.options.some((o) => !o.emoji)) throw new Error('Com reações, cada cargo precisa de um emoji.'); if (new Set(r.options.map((o) => keyOf(o.emoji))).size !== r.options.length) throw new Error('Dois cargos com o mesmo emoji.'); }
      if (r.useMsg && !/^\d{17,20}$/.test(r.useMsg)) throw new Error('O ID da mensagem é só números.');
    },
    actions: [{ id: 'publish', label: 'Publicar', run: publishRoles }],
  },
  async component(ctx, i, [kind, id, arg]) {
    const it = ctx.items.find((x) => x.id === id);
    if (!it?.on) return K.say(i, 'Este painel está desligado.');
    await i.deferReply(K.EPH); uses(ctx);
    if (kind === 'b') { const o = it.options.find((x) => x.role === arg); return K.say(i, o ? (await applyRole(ctx, it, i.member, o)) || 'Nada mudou.' : 'Este cargo saiu do painel.'); }
    const picked = new Set(i.values.map(Number)); const out = [];
    for (const [n, o] of it.options.entries()) {
      const had = i.member.roles.cache.has(o.role);
      if (it.mode === 'remove') { if (picked.has(n) && had) out.push(await applyRole(ctx, it, i.member, o, false)); } else if (picked.has(n) && !had) out.push(await applyRole(ctx, it, i.member, o, true)); else if (!picked.has(n) && had && it.mode === 'toggle') out.push(await applyRole(ctx, it, i.member, o, false));
    }
    return K.say(i, out.filter(Boolean).join('\n') || 'Nada mudou.');
  },
  on: { reactionAdd: (ctx, r, u) => onReaction(ctx, r, u, true), reactionRemove: (ctx, r, u) => onReaction(ctx, r, u, false) },
  panel: (ctx) => ({ uses: ctx.data(() => ({ uses: {} })).uses || {} }),
});

// ------------------------------------------------------------------ mensagens prontas
K.add({
  id: 'mensagens', group: 'utilidades', name: 'Criador de mensagens', desc: 'Monte mensagens com quadro, publique pelo VANTIS e edite quando quiser.', icon: 'msg',
  fields: [],
  list: {
    name: 'mensagem', plural: 'mensagens', fem: true, max: 100, noToggle: true, title: (r) => r.name, sub: (r) => (r.msgId ? 'Publicada' : 'Rascunho'),
    fields: [f.text('name', 'Nome', 60, { required: true }), f.channel('channel', 'Canal', { required: true }), f.body('body', 'Mensagem', { server: 'servidor', count: 'membros' }, { required: true }), f.roles('mention', 'Marcar estes cargos'), f.list('links', 'Botões com link', 5, [f.text('label', 'Texto', 80, { required: true }), f.text('url', 'Link', 500, { required: true, url: true }), f.emoji('emoji', 'Emoji')])],
    actions: [
      { id: 'publish', label: 'Publicar ou atualizar', run: async (ctx, it) => {
        const ch = await K.channelOf(ctx.guild, it.channel); if (!ch?.isTextBased?.()) throw new Error('O canal não existe mais.');
        const payload = await filled(ctx, it);
        const old = it.msgId && it.msgChannel === ch.id ? await ch.messages.fetch(it.msgId).catch(() => null) : null;
        const msg = old ? await old.edit(payload) : await ch.send(payload);
        K.patchItem(ctx.guild, 'mensagens', it.id, { msgId: msg.id, msgChannel: ch.id });
        return { message: old ? 'Mensagem atualizada no canal.' : 'Mensagem publicada.' };
      } },
      { id: 'again', label: 'Publicar outra vez', run: async (ctx, it) => { const ch = await K.channelOf(ctx.guild, it.channel); if (!ch) throw new Error('O canal não existe mais.'); await ch.send(await filled(ctx, it)); return { message: 'Publicada de novo.' }; } },
    ],
  },
});
async function filled(ctx, it, vars = {}) {
  const { ButtonBuilder, ButtonStyle } = require('discord.js');
  const p = M.payload(ctx.guild, it.body, M.varsOf(ctx.guild, null, vars)); const roles = (it.mention || []).filter((r) => ctx.guild.roles.cache.has(r));
  if (roles.length) { p.content = `${roles.map((r) => `<@&${r}>`).join(' ')} ${p.content || ''}`.trim().slice(0, 2000); p.allowedMentions = { roles }; }
  if (it.links?.length) p.components = [new ActionRowBuilder().addComponents(it.links.map((l) => { const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(l.label).setURL(l.url); if (l.emoji) b.setEmoji(l.emoji); return b; }))];
  return p;
}

// ------------------------------------------------------------------ mensagens programadas
K.add({
  id: 'programadas', group: 'utilidades', name: 'Mensagens programadas', desc: 'Mensagens que saem numa data ou se repetem sozinhas.', icon: 'pulse',
  fields: [],
  list: {
    name: 'mensagem', plural: 'mensagens', fem: true, max: 50, title: (r) => r.name, sub: (r) => (r.mode === 'once' ? 'Uma vez' : `A cada ${C.fmtDuration(r.min * 6e4)}`),
    fields: [f.text('name', 'Nome', 60, { required: true }), f.channel('channel', 'Canal', { required: true }), f.choice('mode', 'Quando', [['repeat', 'Repetir'], ['once', 'Uma vez']]), f.date('first', 'Primeira vez'), f.int('min', 'Repetir a cada', 5, 525_600, 1440, { unit: 'min', show: { key: 'mode', is: ['repeat'] } }), f.body('body', 'Mensagem', { server: 'servidor', count: 'membros' }, { required: true }), f.roles('mention', 'Marcar estes cargos'), f.bool('replace', 'Apagar a anterior'), f.bool('onlyActive', 'Só se alguém falou depois da última')],
    check: (g, r) => { if (r.mode === 'once' && !r.first) throw new Error('Escolha a data e a hora.'); },
    saved: (ctx, it, how) => {
      const n = (ctx.data().next ??= {}); const now = Date.now();
      if (how === 'toggle' && n[it.id]) return;
      if (it.mode === 'once') n[it.id] = it.first; else if (it.first && it.first > now) n[it.id] = it.first; else n[it.id] = it.first ? it.first + Math.ceil((now - it.first) / (it.min * 6e4)) * it.min * 6e4 : now + it.min * 6e4;
      ctx.save();
    },
    removed: (ctx, it) => { if (ctx.data().next) delete ctx.data().next[it.id]; ctx.save(); },
    actions: [{ id: 'test', label: 'Enviar agora', run: async (ctx, it) => { const m = await K.send(ctx.guild, it.channel, await filled(ctx, it)); if (!m) throw new Error('Não consegui enviar nesse canal.'); return { message: 'Enviada.' }; } }],
  },
  async tick(ctx, now) {
    const d = ctx.data(); const next = (d.next ??= {}); const last = (d.last ??= {});
    for (const it of ctx.items) {
      if (!it.on || !next[it.id] || next[it.id] > now) continue;
      // perdeu a hora por mais de 1 dia (bot fora do ar): a de uma vez só não sai atrasada
      const late = it.mode === 'once' && now - next[it.id] > 864e5;
      if (it.mode === 'once') { delete next[it.id]; K.patchItem(ctx.guild, 'programadas', it.id, { on: false }); } else { while (next[it.id] <= now) next[it.id] += it.min * 6e4; }
      ctx.save();
      if (late) continue;
      const ch = await K.channelOf(ctx.guild, it.channel); if (!ch) continue;
      if (it.onlyActive && last[it.id] && ch.lastMessageId === last[it.id]) continue;
      if (it.replace && last[it.id]) await ch.messages.delete(last[it.id]).catch(() => {});
      const m = await K.send(ctx.guild, it.channel, await filled(ctx, it)); if (m) { last[it.id] = m.id; ctx.save(); }
    }
  },
});

// ------------------------------------------------------------------ formulários
const subs = (ctx) => ctx.data(() => ({ seq: 0, list: [] }));
async function publishForm(ctx, it) {
  const ch = await K.channelOf(ctx.guild, it.channel); if (!ch?.isTextBased?.()) throw new Error('O canal não existe mais.');
  const body = it.message ? M.payload(ctx.guild, it.message, M.varsOf(ctx.guild, null)) : { embeds: [M.restyle(ctx.guild, ui.base('Formulário').setTitle(it.name).setDescription(it.desc || 'Clique para responder.'))] };
  const payload = { ...body, components: [new ActionRowBuilder().addComponents(btn(`vm|forms|start|${it.id}`, it.button || 'Responder', 'primary'))], allowedMentions: { parse: [] } };
  const old = it.msgId && it.msgChannel === ch.id ? await ch.messages.fetch(it.msgId).catch(() => null) : null;
  const msg = old ? await old.edit(payload) : await ch.send(payload);
  K.patchItem(ctx.guild, 'forms', it.id, { msgId: msg.id, msgChannel: ch.id });
  return { message: 'Formulário publicado.' };
}
function formBlocked(ctx, it, member) {
  if (!it?.on) return 'Este formulário está fechado.';
  if (!K.allowed(member, null, it)) return 'Seu cargo não pode responder.';
  const mine = subs(ctx).list.filter((s) => s.form === it.id && s.user === member.id);
  if (it.once && mine.length) return 'Você já respondeu.';
  const last = Math.max(0, ...mine.map((s) => s.at)); const wait = last + it.cooldown * 6e4 - Date.now();
  return wait > 0 ? `Espere mais ${C.fmtDuration(wait)} para responder de novo.` : null;
}
const drafts = new Map(); // respostas de escolha, antes das de texto
const choiceQ = (it) => it.questions.map((q, n) => [q, n]).filter(([q]) => q.kind === 'one' || q.kind === 'many');
const textQ = (it) => it.questions.map((q, n) => [q, n]).filter(([q]) => q.kind === 'short' || q.kind === 'long');
const optsOf = (q) => q.options.slice(0, 25);
function choiceStep(it, n) {
  const [q, idx] = choiceQ(it)[n];
  return { content: `**${q.label}**`, components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`vm|forms|opt|${it.id}|${n}`).setPlaceholder('Escolha').setMinValues(q.required ? 1 : 0).setMaxValues(q.kind === 'many' ? Math.max(1, optsOf(q).length) : 1).addOptions(optsOf(q).map((o, k) => ({ label: truncate(o, 100), value: String(k) }))))], idx };
}
function textModal(it) {
  const m = new ModalBuilder().setCustomId(`vm|forms|text|${it.id}`).setTitle(truncate(it.name, 45));
  for (const [q, n] of textQ(it).slice(0, 5)) m.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(`q${n}`).setLabel(truncate(q.label, 45)).setStyle(q.kind === 'long' ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(q.required).setMaxLength(q.kind === 'long' ? 1000 : 200)));
  return m;
}
async function submit(ctx, i, it) {
  const dk = `${ctx.guild.id}:${i.user.id}:${it.id}`; const draft = drafts.get(dk)?.a || {}; drafts.delete(dk);
  if (choiceQ(it).some(([q, n]) => q.required && !draft[n])) return K.say(i, 'O formulário foi interrompido. Comece de novo pelo botão.', { components: [] });
  const why = formBlocked(ctx, it, i.member); if (why) return K.say(i, why, { components: [] });
  const answers = it.questions.map((q, n) => { let v = draft[n] || ''; if (['short', 'long'].includes(q.kind)) try { v = i.fields.getTextInputValue(`q${n}`); } catch { v = ''; } return [q.label, v]; });
  const d = subs(ctx); const s = { id: ++d.seq, form: it.id, user: i.user.id, at: Date.now(), answers, status: 'open' };
  d.list = [s, ...d.list].slice(0, 1000); ctx.save();
  const e = ui.base('Formulário').setTitle(`${it.name}  ·  #${s.id}`).setDescription(it.anon ? 'Resposta anônima' : `De <@${i.user.id}>`).addFields(answers.map(([a, b]) => ui.field(a, truncate(b, 1000) || '—')));
  const row = it.review ? [new ActionRowBuilder().addComponents(btn(`vm|forms|ok|${s.id}`, 'Aprovar', 'success'), btn(`vm|forms|no|${s.id}`, 'Recusar', 'danger'))] : [];
  const ment = it.mention.filter((r) => ctx.guild.roles.cache.has(r));
  const msg = await K.send(ctx.guild, it.to, { content: ment.map((r) => `<@&${r}>`).join(' ') || undefined, embeds: [e], components: row, allowedMentions: { roles: ment } });
  if (msg) { s.msg = msg.id; if (it.thread) await msg.startThread?.({ name: truncate(`${it.name} #${s.id}`, 90) }).catch(() => {}); for (const r of it.reacts) await msg.react(r.replace(/^<a?:/, '').replace(/>$/, '')).catch(() => {}); }
  for (const r of it.give) await K.giveRole(i.member, r, true); for (const r of it.take) await K.giveRole(i.member, r, false);
  return K.say(i, it.thanks || 'Resposta enviada. Obrigado!', { components: [] });
}
async function decide(ctx, i, yes, sid) {
  const s = subs(ctx).list.find((x) => x.id === Number(sid)); const it = s && ctx.items.find((x) => x.id === s.form);
  if (!it) return K.say(i, 'Esta resposta não existe mais.');
  if (!K.hasAny(i.member, it.managers) && !i.member.permissions.has(P.ManageGuild)) return K.say(i, 'Só a equipe deste formulário decide.');
  if (s.status !== 'open') return K.say(i, 'Já foi decidida.');
  s.status = yes ? 'ok' : 'no'; s.by = i.user.id; ctx.save();
  await i.update({ components: [], content: `${yes ? 'Aprovada' : 'Recusada'} por <@${i.user.id}>`, allowedMentions: { parse: [] } });
  const m = await ctx.guild.members.fetch(s.user).catch(() => null);
  if (!m) return null;
  for (const r of yes ? it.okGive : []) await K.giveRole(m, r, true);
  for (const r of yes ? it.okTake : []) await K.giveRole(m, r, false);
  const body = yes ? it.okMsg : it.noMsg;
  if (body) await m.send(M.payload(ctx.guild, body, M.varsOf(ctx.guild, m))).catch(() => {});
  return null;
}
const QK = [['short', 'Texto curto'], ['long', 'Texto longo'], ['one', 'Escolher uma'], ['many', 'Escolher várias']];
const q = (label, kind = 'short', options = []) => ({ label, kind, required: true, options });
K.add({
  id: 'forms', group: 'utilidades', name: 'Formulários', desc: 'Inscrições, denúncias e pedidos, com aprovação da equipe e cargos.', icon: 'archive', panel: true,
  fields: [],
  list: {
    name: 'formulário', plural: 'formulários', max: 25, title: (r) => r.name, sub: (r) => `${r.questions.length} pergunta(s)${r.msgId ? ' · publicado' : ''}`,
    fields: [
      f.text('name', 'Nome', 45, { required: true }), f.text('desc', 'Explicação', 300), f.channel('channel', 'Canal do botão', { required: true }), f.body('message', 'Mensagem do botão', { server: 'servidor' }), f.text('button', 'Texto do botão', 80),
      f.list('questions', 'Perguntas', 10, [f.text('label', 'Pergunta', 45, { required: true }), f.choice('kind', 'Tipo', QK), f.bool('required', 'Obrigatória', true), f.lines('options', 'Opções, uma por linha', 25, { required: true, show: { key: 'kind', is: ['one', 'many'] } })], { min: 1, help: 'Até 5 perguntas de texto e 5 de escolher.' }),
      f.channel('to', 'Canal das respostas', { required: true }), f.bool('review', 'A equipe aprova ou recusa', true), f.roles('managers', 'Quem decide', { show: { key: 'review' } }), f.roles('mention', 'Marcar estes cargos'), f.bool('thread', 'Abrir um tópico em cada resposta'), f.lines('reacts', 'Reações automáticas (um emoji por linha)', 5, { each: 60 }),
      f.bool('anon', 'Resposta anônima'), f.bool('once', 'Uma resposta por pessoa'), f.int('cooldown', 'Espera para responder de novo', 0, 525_600, 0, { unit: 'min' }), f.roles('roles', 'Só estes cargos (vazio = todos)'), f.roles('denyRoles', 'Menos estes cargos'),
      f.roles('give', 'Dar ao enviar', { give: true }), f.roles('take', 'Tirar ao enviar', { give: true }), f.roles('okGive', 'Dar se aprovar', { give: true }), f.roles('okTake', 'Tirar se aprovar', { give: true }), f.text('thanks', 'Agradecimento', 300), f.body('okMsg', 'Mensagem privada se aprovar', { username: 'nome', server: 'servidor' }), f.body('noMsg', 'Mensagem privada se recusar', { username: 'nome', server: 'servidor' }),
    ],
    check: (g, r) => { for (const e of r.reacts) if (!K.EMOJI_OK(e)) throw new Error(`"${e}" não é um emoji.`); if (r.questions.filter((x) => ['short', 'long'].includes(x.kind)).length > 5) throw new Error('No máximo 5 perguntas de texto.'); if (r.questions.filter((x) => ['one', 'many'].includes(x.kind)).length > 5) throw new Error('No máximo 5 perguntas de escolher.'); },
    templates: [
      { name: 'Entrar para a equipe', button: 'Quero participar', questions: [q('Qual a sua idade?'), q('Que experiência você tem?', 'long'), q('Por que quer entrar?', 'long'), q('Quando você pode ajudar?', 'many', ['Manhã', 'Tarde', 'Noite'])], once: true },
      { name: 'Denúncia', button: 'Denunciar', questions: [q('Quem você quer denunciar?'), q('O que aconteceu?', 'long'), q('Tem provas? Cole os links', 'long')], anon: false },
      { name: 'Sugestão', button: 'Sugerir', questions: [q('Qual é a sua ideia?', 'long')] },
      { name: 'Parceria', button: 'Pedir parceria', questions: [q('Nome do servidor'), q('Link do convite'), q('Quantos membros?')] },
    ],
    actions: [{ id: 'publish', label: 'Publicar', run: publishForm }],
  },
  async component(ctx, i, [act, id, n]) {
    if (act === 'ok' || act === 'no') return decide(ctx, i, act === 'ok', id);
    const it = ctx.items.find((x) => x.id === id); const dk = `${ctx.guild.id}:${i.user.id}:${id}`;
    if (!it) return K.say(i, 'Este formulário não existe mais.');
    if (act === 'start') {
      const why = formBlocked(ctx, it, i.member); if (why) return K.say(i, why);
      if (drafts.size > 2000) drafts.clear(); drafts.set(dk, { a: {} });
      if (!choiceQ(it).length) return i.showModal(textModal(it));
      const { idx: _i, ...step } = choiceStep(it, 0); return i.reply({ ...step, ...K.EPH });
    }
    if (act === 'opt') {
      const [qq, idx] = choiceQ(it)[Number(n)] || []; if (!qq) return K.say(i, 'O formulário mudou. Comece de novo.');
      const dr = drafts.get(dk) || { a: {} }; dr.a[idx] = i.values.map((v) => optsOf(qq)[Number(v)]).join(', '); drafts.set(dk, dr);
      const next = Number(n) + 1;
      if (choiceQ(it)[next]) { const { idx: _i, ...step } = choiceStep(it, next); return i.update(step); }
      if (textQ(it).length) return i.showModal(textModal(it));
      await i.deferUpdate(); return submit(ctx, i, it);
    }
    if (act === 'text') { await i.deferReply(K.EPH); return submit(ctx, i, it); }
    return null;
  },
  panel: (ctx) => ({ subs: subs(ctx).list.slice(0, 100).map((s) => { const it = ctx.items.find((x) => x.id === s.form); return { ...s, user: it?.anon ? null : s.user, name: it?.name || 'Formulário apagado' }; }) }),
});

// ------------------------------------------------------------------ enquetes
const polls = (ctx) => ctx.data(() => ({ seq: 0, open: {} }));
const pollView = (p, ended) => {
  const total = Object.keys(p.votes).length; const count = p.options.map((_, n) => Object.values(p.votes).filter((v) => v.includes(n)).length);
  const bar = (n) => { const pc = total ? Math.round((n / total) * 100) : 0; return `${'█'.repeat(Math.round(pc / 10))}${'░'.repeat(10 - Math.round(pc / 10))} ${pc}% (${n})`; };
  return ui.base('Enquete').setTitle(truncate(p.q, 250)).setDescription(`${p.options.map((o, n) => `**${o}**\n${bar(count[n])}`).join('\n')}\n\n${total} voto(s)${ended ? '  ·  encerrada' : p.until ? `  ·  acaba ${ts(p.until, 'R')}` : ''}`);
};
const pollRows = (p) => { const rows = []; for (let n = 0; n < p.options.length; n += 5) rows.push(new ActionRowBuilder().addComponents(p.options.slice(n, n + 5).map((o, k) => btn(`vm|enquetes|v|${p.id}|${n + k}`, o, 'secondary')))); return rows; };
async function endPoll(ctx, p) { delete polls(ctx).open[p.id]; ctx.save(); const ch = await K.channelOf(ctx.guild, p.ch); const m = await ch?.messages.fetch(p.msg).catch(() => null); if (m) await m.edit({ embeds: [M.restyle(ctx.guild, pollView(p, true))], components: [] }).catch(() => {}); }
K.add({
  id: 'enquetes', group: 'comunidade', name: 'Enquetes', desc: 'Votação com botões e barra de resultado, com /poll.', icon: 'pulse',
  fields: [f.roles('roles', 'Quem pode criar (vazio = quem gerencia mensagens)')],
  commandNames: ['poll'],
  commands: () => [slash('poll', 'Criar ou encerrar uma enquete').addSubcommand((s) => s.setName('criar').setDescription('Criar').addStringOption((o) => o.setName('pergunta').setDescription('Pergunta').setRequired(true).setMaxLength(200)).addStringOption((o) => o.setName('opcoes').setDescription('Separe com | (até 10)').setRequired(true).setMaxLength(900)).addStringOption((o) => o.setName('tempo').setDescription('Ex.: 1h, 2d')).addBooleanOption((o) => o.setName('varias').setDescription('Pode votar em mais de uma'))).addSubcommand((s) => s.setName('encerrar').setDescription('Encerrar a última que você criou'))],
  async command(ctx, i) {
    const d = polls(ctx);
    if (!(ctx.cfg.roles.length ? K.hasAny(i.member, ctx.cfg.roles) : false) && !i.member.permissions.has(P.ManageMessages)) return bad(i, 'Sem permissão', 'Você não pode criar enquetes aqui.');
    if (i.options.getSubcommand() === 'encerrar') { const p = Object.values(d.open).filter((x) => x.by === i.user.id).sort((a, b) => b.at - a.at)[0]; if (!p) return bad(i, 'Nenhuma enquete', 'Você não tem enquete aberta.'); await endPoll(ctx, p); return K.say(i, 'Enquete encerrada.'); }
    const options = [...new Set(i.options.getString('opcoes').split('|').map((x) => truncate(x.trim(), 78)).filter(Boolean))]; const time = i.options.getString('tempo'); const ms = time ? C.parseDuration(time) : null;
    if (options.length < 2 || options.length > 10) return bad(i, 'Opções demais ou de menos', 'Use de 2 a 10, separadas por |');
    if (time && !ms) return bad(i, 'Tempo inválido', 'Use, por exemplo, `1h` ou `2d`.');
    if (Object.keys(d.open).length >= 50) return bad(i, 'Muitas enquetes', 'Encerre alguma antes.');
    const p = { id: `p${++d.seq}`, q: i.options.getString('pergunta'), options, many: i.options.getBoolean('varias') === true, until: ms ? Date.now() + ms : null, at: Date.now(), by: i.user.id, ch: i.channelId, votes: {} };
    const m = await i.reply({ embeds: [M.restyle(ctx.guild, pollView(p))], components: pollRows(p), fetchReply: true });
    p.msg = m.id; d.open[p.id] = p; ctx.save();
    return null;
  },
  async component(ctx, i, [, id, n]) {
    const p = polls(ctx).open[id]; if (!p) return K.say(i, 'Esta enquete acabou.');
    const k = Number(n); const mine = p.votes[i.user.id] || [];
    p.votes[i.user.id] = mine.includes(k) ? mine.filter((x) => x !== k) : p.many ? [...mine, k] : [k];
    if (!p.votes[i.user.id].length) delete p.votes[i.user.id];
    ctx.save();
    return i.update({ embeds: [M.restyle(ctx.guild, pollView(p))] });
  },
  async tick(ctx, now) { for (const p of Object.values(polls(ctx).open)) if (p.until && p.until <= now) await endPoll(ctx, p); },
});

module.exports = { keyOf, key };
