'use strict';

/** Comandos próprios, textos prontos (/tag), reações automáticas e texto ligado à voz. */
const { PermissionFlagsBits: P } = require('discord.js');
const K = require('./core');
const M = require('../../messages');
const ui = require('../../ui');
const WL = require('../../whitelist');
const { slash, bad, ok } = require('./entry');
const { truncate, BOT_NAME } = require('../../util');

const { f } = K;
const VARS = { user: 'marca a pessoa', username: 'nome', server: 'servidor', count: 'membros', channel: 'canal', date: 'data', time: 'hora', 1: '1ª palavra depois do comando', 'all': 'tudo depois do comando', 'random:a|b': 'sorteia um dos textos' };
const timeVars = (tz = 'America/Sao_Paulo') => { const d = new Date(); return { date: d.toLocaleDateString('pt-BR', { timeZone: tz }), time: d.toLocaleTimeString('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }) }; };
const cool = new Map();
/** Espera entre usos. Devolve true se ainda não pode. */
function waiting(k, sec) { const now = Date.now(); if (now - (cool.get(k) || 0) < sec * 1000) return true; if (cool.size > 10_000) cool.clear(); cool.set(k, now); return false; }

// ------------------------------------------------------------------ comandos próprios
K.add({
  id: 'proprios', group: 'utilidades', name: 'Comandos próprios', desc: 'Crie comandos como !regras, com resposta, cargos, espera e muito mais.', icon: 'bot', panel: true,
  fields: [f.text('prefix', 'Símbolo antes do comando', 3, { def: '!', required: true })],
  list: {
    name: 'comando', plural: 'comandos', max: 100, title: (r) => r.name, sub: (r) => r.desc,
    fields: [
      f.text('name', 'Nome (sem o símbolo)', 32, { required: true }), f.text('desc', 'Para que serve', 100), f.body('body', 'Resposta', VARS, { required: true }), f.list('more', 'Outras respostas (sorteia uma)', 10, [f.area('text', 'Texto', 1500, { required: true })]),
      f.bool('del', 'Apagar a mensagem da pessoa'), f.bool('dm', 'Responder por mensagem privada'), f.bool('reply', 'Responder marcando a mensagem'), f.channel('to', 'Responder em outro canal'), f.int('delAfter', 'Apagar a resposta depois de (0 = fica)', 0, 600, 0, { unit: 'sec' }),
      f.int('args', 'Palavras obrigatórias depois do comando', 0, 10, 0), f.text('argsMsg', 'Aviso se faltar', 200), f.int('cooldown', 'Espera entre usos', 0, 600, 3, { unit: 'sec' }), f.choice('coolBy', 'A espera vale', [['user', 'Por pessoa'], ['channel', 'Pelo canal']]),
      f.role('give', 'Dar ou tirar este cargo', { give: true }), f.choice('roleMode', 'O que fazer com o cargo', [['toggle', 'Dar ou tirar'], ['add', 'Dar'], ['remove', 'Tirar']], { show: { key: 'give' } }), f.bool('ping', 'Deixar a resposta marcar pessoas e cargos'), ...K.SCOPE,
    ],
    check: (g, r, old, others) => { r.name = r.name.toLowerCase(); if (/\s/.test(r.name)) throw new Error('O nome é uma palavra só.'); if (others.some((x) => x.name === r.name)) throw new Error('Já existe um comando com este nome.'); },
  },
  on: {
    async message(ctx, m) {
      const p = ctx.cfg.prefix;
      if (!m.content?.startsWith(p)) return false;
      const [word, ...args] = m.content.slice(p.length).trim().split(/\s+/);
      const it = ctx.items.find((x) => x.on && x.name === word.toLowerCase());
      if (!it || !K.allowed(m.member, m.channel, it)) return false;
      if (it.cooldown && waiting(`${ctx.guild.id}:${it.id}:${it.coolBy === 'user' ? m.author.id : m.channelId}`, it.cooldown)) return false;
      if (args.length < it.args) { await m.reply({ content: it.argsMsg || `Faltou escrever ${it.args} palavra(s) depois do comando.`, allowedMentions: { repliedUser: false } }).catch(() => {}); return false; }
      const u = (ctx.data(() => ({ uses: {} })).uses ??= {}); u[it.id] = (u[it.id] || 0) + 1; ctx.save();
      const extra = { channel: `<#${m.channelId}>`, all: args.join(' '), ...timeVars(), ...Object.fromEntries(Array.from({ length: 9 }, (_, n) => [n + 1, args[n] || ''])) };
      const pool = [it.body, ...it.more.map((x) => ({ content: x.text }))];
      const out = M.payload(ctx.guild, pool[Math.floor(Math.random() * pool.length)], M.varsOf(ctx.guild, m.author, extra));
      // quem usa não ganha o direito de marcar todo mundo: só marca se a própria pessoa puder
      out.allowedMentions = it.ping && m.member.permissions.has(P.MentionEveryone) ? { parse: ['users', 'roles'] } : { users: [m.author.id], repliedUser: false };
      if (it.give) { const had = m.member.roles.cache.has(it.give); await K.giveRole(m.member, it.give, it.roleMode === 'toggle' ? !had : it.roleMode === 'add', `${BOT_NAME}: ${p}${it.name}`); }
      let sent;
      if (it.dm) sent = await m.author.send(out).catch(() => null);
      else if (it.to) sent = await K.send(ctx.guild, it.to, out);
      else sent = it.reply && !it.del ? await m.reply(out).catch(() => null) : await m.channel.send(out).catch(() => null);
      if (it.del && !WL.has(ctx.guild, m.author.id)) await m.delete().catch(() => {});
      if (sent && it.delAfter) setTimeout(() => sent.delete().catch(() => {}), it.delAfter * 1000).unref?.();
      return false;
    },
  },
  panel: (ctx) => ({ uses: ctx.data(() => ({ uses: {} })).uses || {} }),
});

// ------------------------------------------------------------------ textos prontos
K.add({
  id: 'tags', group: 'utilidades', name: 'Textos prontos', desc: 'Respostas guardadas que a equipe usa com /tag.', icon: 'archive',
  fields: [f.roles('use', 'Quem pode usar (vazio = todos)')],
  list: { name: 'texto', plural: 'textos', max: 200, title: (r) => r.name, sub: (r) => r.cat, fields: [f.text('name', 'Nome', 40, { required: true }), f.text('cat', 'Categoria', 40), f.body('body', 'Texto', { user: 'marca quem recebe', server: 'servidor' }, { required: true }), f.roles('roles', 'Só estes cargos (vazio = todos)')], check: (g, r, old, others) => { r.name = r.name.toLowerCase(); if (others.some((x) => x.name === r.name)) throw new Error('Já existe um texto com este nome.'); } },
  commandNames: ['tag'],
  commands: () => [slash('tag', 'Mandar um texto pronto').addStringOption((o) => o.setName('nome').setDescription('Qual').setRequired(true).setAutocomplete(true)).addUserOption((o) => o.setName('para').setDescription('Marcar alguém'))],
  autocomplete: (ctx, i, q) => ctx.items.filter((t) => t.on && `${t.name} ${t.cat}`.toLowerCase().includes(q) && K.allowed(i.member, null, t)).map((t) => ({ name: truncate(t.cat ? `${t.cat}: ${t.name}` : t.name, 100), value: t.id })),
  async command(ctx, i) {
    const v = i.options.getString('nome'); const t = ctx.items.find((x) => x.on && (x.id === v || x.name === v.toLowerCase()));
    if (!t) return bad(i, 'Texto não encontrado', 'Escolha um da lista.');
    if ((ctx.cfg.use.length && !K.hasAny(i.member, ctx.cfg.use)) || !K.allowed(i.member, null, t)) return bad(i, 'Sem permissão', 'Seu cargo não pode usar este texto.');
    const u = i.options.getUser('para'); const out = M.payload(ctx.guild, t.body, M.varsOf(ctx.guild, u || i.user));
    if (u) out.content = `<@${u.id}> ${out.content || ''}`.slice(0, 2000);
    return i.reply({ ...out, allowedMentions: { users: u ? [u.id] : [] } });
  },
});

// ------------------------------------------------------------------ reações automáticas
K.add({
  id: 'reacoes', group: 'utilidades', name: 'Reações automáticas', desc: 'O VANTIS reage a mensagens de um canal ou com certas palavras.', icon: 'modules',
  fields: [],
  list: {
    name: 'reação', plural: 'reações', fem: true, max: 50, title: (r) => r.name, sub: (r) => `${r.emojis.join(' ')}${r.words.length ? ` · ${r.words.slice(0, 3).join(', ')}` : ' · toda mensagem'}`,
    fields: [f.text('name', 'Nome', 60, { required: true }), f.lines('emojis', 'Emojis, um por linha (até 3)', 3, { required: true, each: 60 }), f.lines('words', 'Só se tiver estas palavras (vazio = toda mensagem)', 50), f.bool('images', 'Só se tiver imagem'), f.bool('bots', 'Incluir bots'), ...K.SCOPE],
    check: (g, r) => { for (const e of r.emojis) if (!K.EMOJI_OK(e)) throw new Error(`"${e}" não é um emoji.`); if (!r.words.length && !r.channels.length) throw new Error('Escolha um canal ou uma palavra.'); },
  },
  on: {
    async anyMessage(ctx, m) {
      if (m.author.id === ctx.guild.client.user.id) return;
      const t = (m.content || '').toLowerCase(); const { isImage } = require('./cleanup');
      for (const r of ctx.items) {
        if (!r.on || (m.author.bot && !r.bots) || (m.member && !K.allowed(m.member, m.channel, r))) continue;
        if (!m.member && r.channels.length && !r.channels.includes(m.channelId)) continue;
        if (r.words.length && !r.words.some((w) => t.includes(w.toLowerCase()))) continue;
        if (r.images && ![...(m.attachments?.values?.() || [])].some(isImage)) continue;
        for (const e of r.emojis) await m.react(e.replace(/^<a?:/, '').replace(/>$/, '')).catch(() => {});
        return;
      }
    },
  },
});

// ------------------------------------------------------------------ texto ligado à voz
K.add({
  id: 'voztexto', group: 'utilidades', name: 'Texto ligado à voz', desc: 'Um canal de texto que só aparece para quem está na chamada.', icon: 'pulse',
  fields: [],
  list: {
    name: 'ligação', plural: 'ligações', fem: true, max: 25, title: (r) => r.name, sub: (r) => (r.purge ? 'Limpa quando esvazia' : ''),
    fields: [f.text('name', 'Nome', 60, { required: true }), f.channel('voice', 'Canal de voz', { kind: 'voice', required: true }), f.channel('text', 'Canal de texto', { required: true }), f.text('joinMsg', 'Aviso ao entrar', 200), f.text('leaveMsg', 'Aviso ao sair', 200), f.bool('purge', 'Limpar o texto quando a chamada esvaziar')],
    check: (g, r, old, others) => { if (others.some((x) => x.voice === r.voice)) throw new Error('Este canal de voz já está ligado a outro.'); },
  },
  on: {
    async voice(ctx, before, after) {
      if (before.channelId === after.channelId || after.member?.user?.bot) return;
      for (const r of ctx.items) {
        if (!r.on || ![before.channelId, after.channelId].includes(r.voice)) continue;
        const ch = await K.channelOf(ctx.guild, r.text); if (!ch) continue;
        const on = after.channelId === r.voice;
        if (on) await ch.permissionOverwrites.edit(after.id, { ViewChannel: true, SendMessages: true }, { reason: `${BOT_NAME}: texto ligado à voz` }).catch(() => {}); else await ch.permissionOverwrites.delete(after.id, `${BOT_NAME}: texto ligado à voz`).catch(() => {});
        const text = on ? r.joinMsg : r.leaveMsg;
        if (text) await ch.send({ content: M.fill(text, M.varsOf(ctx.guild, after.member)), allowedMentions: { parse: [] } }).catch(() => {});
        if (!on && r.purge && !(before.channel?.members?.filter?.((x) => !x.user.bot).size > 0)) { const got = await ch.messages.fetch({ limit: 100 }).catch(() => null); if (got?.size) await ch.bulkDelete(got.filter((x) => !x.pinned), true).catch(() => {}); }
      }
    },
  },
});

module.exports = { waiting, timeVars, ok };
