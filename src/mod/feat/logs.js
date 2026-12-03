'use strict';

/** Registros detalhados: cada acontecimento pode ter o seu canal. Quem fez vem do registro de auditoria do Discord. */
const { AuditLogEvent: A } = require('discord.js');
const K = require('./core');
const ui = require('../../ui');
const { ts, truncate } = require('../../util');

const { f } = K;
const EVENTS = {
  msgDelete: ['Mensagens', 'Mensagem apagada'], imgDelete: ['Mensagens', 'Imagem apagada'], msgEdit: ['Mensagens', 'Mensagem editada'], msgBulk: ['Mensagens', 'Apagadas em massa'], invitePost: ['Mensagens', 'Convite postado'], command: ['Mensagens', 'Comando do VANTIS usado'],
  join: ['Membros', 'Entrou'], leave: ['Membros', 'Saiu'], kick: ['Membros', 'Expulso'], ban: ['Membros', 'Banido'], unban: ['Membros', 'Desbanido'], timeout: ['Membros', 'Castigo'], nick: ['Membros', 'Apelido'], roleAdd: ['Membros', 'Ganhou cargo'], roleRemove: ['Membros', 'Perdeu cargo'], botAdd: ['Membros', 'Bot adicionado'],
  roleCreate: ['Servidor', 'Cargo criado'], roleDelete: ['Servidor', 'Cargo apagado'], roleUpdate: ['Servidor', 'Cargo alterado'], chCreate: ['Servidor', 'Canal criado'], chDelete: ['Servidor', 'Canal apagado'], chUpdate: ['Servidor', 'Canal alterado'], threadCreate: ['Servidor', 'Tópico criado'], threadDelete: ['Servidor', 'Tópico apagado'], emoji: ['Servidor', 'Emoji ou figurinha'], webhook: ['Servidor', 'Webhook'], server: ['Servidor', 'Servidor alterado'], inviteNew: ['Servidor', 'Convite criado'],
  vJoin: ['Voz', 'Entrou na voz'], vLeave: ['Voz', 'Saiu da voz'], vMove: ['Voz', 'Trocou de canal de voz'],
};
const CHOICES = Object.entries(EVENTS).map(([id, [g, l]]) => [id, `${g}: ${l}`]);
const INVITE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/[\w-]+/i;

const target = (cfg, ev) => (cfg.others || []).find((o) => o.event === ev && o.channel)?.channel || cfg.channel;
/** Este acontecimento já sai por aqui? Assim o registro antigo não repete. */
function handles(guild, ev) { const r = K.conf(guild).registros; return Boolean(r?.on && r.cfg?.events?.includes(ev) && target(r.cfg, ev)); }

// vários registros juntos viram uma mensagem só, para não bater no limite do Discord
const queues = new Map();
function push(guild, channelId, embed) {
  const q = queues.get(channelId) || { guild, list: [], timer: null };
  q.list.push(embed); if (q.list.length > 60) q.list.shift();
  queues.set(channelId, q);
  q.timer ??= setTimeout(() => flush(channelId), 1200);
}
async function flush(channelId) {
  const q = queues.get(channelId);
  if (!q) return;
  q.timer = null;
  const pick = []; let size = 0;
  while (q.list.length && pick.length < 10) { const n = JSON.stringify(q.list[0]).length; if (pick.length && size + n > 5200) break; size += n; pick.push(q.list.shift()); }
  if (pick.length) await K.send(q.guild, channelId, { embeds: pick });
  if (q.list.length) q.timer ??= setTimeout(() => flush(channelId), 2500); else if (!q.timer) queues.delete(channelId);
}

function skip(ctx, { channel, member, user }) {
  const { cfg } = ctx;
  if (cfg.ignoreBots && (user?.bot || member?.user?.bot)) return true;
  if (channel && cfg.ignoredChannels.some((c) => [channel.id, channel.parentId, channel.parent?.parentId].includes(c))) return true;
  return Boolean(member?.roles?.cache && K.hasAny(member, cfg.ignoredRoles));
}
function put(ctx, ev, fields, { user, text } = {}) {
  if (!ctx.cfg.events.includes(ev)) return;
  const to = target(ctx.cfg, ev);
  if (!to) return;
  const [g, l] = EVENTS[ev];
  const e = ui.base(`Registros  ·  ${g}`).setTitle(l).addFields(...ui.row(...fields.slice(0, 6).map(([a, b]) => ui.field(a, b))));
  if (text) e.addFields(ui.field('Conteúdo', truncate(text, 1000)));
  if (ctx.cfg.avatar && user?.displayAvatarURL) e.setThumbnail(user.displayAvatarURL({ size: 128 }));
  push(ctx.guild, to, e);
}
const who = (id) => (id ? `<@${id}>` : 'Desconhecido');
const isLog = (ctx, id) => id === ctx.cfg.channel || ctx.cfg.others.some((o) => o.channel === id);

const ACTION = {
  [A.MemberKick]: 'kick', [A.MemberBanAdd]: 'ban', [A.MemberBanRemove]: 'unban', [A.BotAdd]: 'botAdd', [A.RoleCreate]: 'roleCreate', [A.RoleDelete]: 'roleDelete', [A.RoleUpdate]: 'roleUpdate',
  [A.ChannelCreate]: 'chCreate', [A.ChannelDelete]: 'chDelete', [A.ChannelUpdate]: 'chUpdate', [A.ChannelOverwriteCreate]: 'chUpdate', [A.ChannelOverwriteUpdate]: 'chUpdate', [A.ChannelOverwriteDelete]: 'chUpdate', [A.ThreadCreate]: 'threadCreate', [A.ThreadDelete]: 'threadDelete',
  [A.EmojiCreate]: 'emoji', [A.EmojiUpdate]: 'emoji', [A.EmojiDelete]: 'emoji', [A.StickerCreate]: 'emoji', [A.StickerUpdate]: 'emoji', [A.StickerDelete]: 'emoji',
  [A.WebhookCreate]: 'webhook', [A.WebhookUpdate]: 'webhook', [A.WebhookDelete]: 'webhook', [A.GuildUpdate]: 'server', [A.InviteCreate]: 'inviteNew',
};
const show = (v) => (v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? `${v.length} item(ns)` : typeof v === 'object' ? 'alterado' : truncate(String(v), 120));
const KEYS = { name: 'Nome', color: 'Cor', hoist: 'Separado', mentionable: 'Mencionável', permissions: 'Permissões', topic: 'Tópico', nsfw: '+18', rate_limit_per_user: 'Modo lento', parent_id: 'Categoria', bitrate: 'Qualidade', user_limit: 'Limite', icon_hash: 'Ícone', code: 'Código', description: 'Descrição' };

function onAudit(ctx, entry) {
  const t = entry.targetId; const by = ['Por', who(entry.executorId)];
  const reason = entry.reason ? [['Motivo', truncate(entry.reason, 200)]] : [];
  const tgt = entry.target; const changes = entry.changes || [];
  const user = tgt?.displayAvatarURL ? tgt : null;
  if (entry.action === A.MemberRoleUpdate) {
    for (const [key, ev] of [['$add', 'roleAdd'], ['$remove', 'roleRemove']]) {
      const l = changes.find((c) => c.key === key)?.new;
      if (l?.length) put(ctx, ev, [['Membro', who(t)], ['Cargos', l.map((r) => `<@&${r.id}>`).join(' ')], by], { user });
    }
    return;
  }
  if (entry.action === A.MemberUpdate) {
    for (const c of changes) {
      if (c.key === 'nick') put(ctx, 'nick', [['Membro', who(t)], ['Antes', show(c.old)], ['Depois', show(c.new)], by], { user });
      if (c.key === 'communication_disabled_until') put(ctx, 'timeout', [['Membro', who(t)], ['Até', c.new ? ts(Date.parse(c.new), 'R') : 'Castigo retirado'], by, ...reason], { user });
    }
    return;
  }
  const ev = ACTION[entry.action];
  if (!ev) return;
  const kindName = A[entry.action] || '';
  const person = ['kick', 'ban', 'unban', 'botAdd'].includes(ev);
  const name = person ? `${who(t)}\n-# \`${t}\`` : (ev.startsWith('ch') || ev.startsWith('thread')) && ctx.guild.channels.cache.has(t) ? `<#${t}>` : `**${show(tgt?.name || tgt?.code || changes.find((c) => c.key === 'name')?.old)}**`;
  const diff = /Update/.test(kindName) ? changes.filter((c) => KEYS[c.key]).slice(0, 4).map((c) => `${KEYS[c.key]}: ${show(c.old)} → ${show(c.new)}`).join('\n') : '';
  const kind = ev === 'emoji' || ev === 'webhook' ? [['O que houve', /Create/.test(kindName) ? 'Criado' : /Delete/.test(kindName) ? 'Apagado' : 'Alterado']] : /Overwrite/.test(kindName) ? [['O que mudou', 'Permissões']] : [];
  put(ctx, ev, [[person ? 'Pessoa' : 'Qual', name], by, ...kind, ...reason], { user, text: diff || null });
}

const textOf = (m) => m.content || (m.embeds?.length ? '*(quadro)*' : '*(sem texto)*');
K.add({
  id: 'registros', group: 'moderacao', name: 'Registros detalhados', desc: `${CHOICES.length} tipos de acontecimento, cada um no canal que você quiser.`, icon: 'archive',
  help: 'Use canais que só a equipe vê. O que estiver marcado aqui não se repete nos logs simples da Configuração.',
  fields: [
    f.channel('channel', 'Canal principal', { required: true }),
    f.multi('events', 'O que registrar', CHOICES, { def: ['msgDelete', 'msgEdit', 'ban', 'unban', 'kick', 'timeout'] }),
    f.list('others', 'Canais separados', 40, [f.choice('event', 'Acontecimento', CHOICES), f.channel('channel', 'Canal')], { help: 'O que não estiver aqui vai para o canal principal.' }),
    f.bool('ignoreBots', 'Ignorar bots', true), f.bool('avatar', 'Mostrar a foto da pessoa', true),
    f.int('newDays', 'Marcar conta nova com menos de', 0, 365, 7, { unit: 'day' }),
    f.channels('ignoredChannels', 'Ignorar estes canais e categorias', { kind: 'any' }), f.roles('ignoredRoles', 'Ignorar quem tem estes cargos'),
  ],
  on: {
    messageDelete(ctx, m) {
      if (isLog(ctx, m.channelId) || skip(ctx, { channel: m.channel, member: m.member, user: m.author })) return;
      const files = [...(m.attachments?.values?.() || [])];
      const base = [['Autor', who(m.author?.id)], ['Canal', `<#${m.channelId}>`], ['Enviada', m.createdTimestamp ? ts(m.createdTimestamp, 'R') : '—']];
      const pics = files.filter((a) => /^image\//.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || ''));
      if (pics.length && ctx.cfg.events.includes('imgDelete')) put(ctx, 'imgDelete', base, { user: m.author, text: `${m.content ? `${m.content}\n` : ''}${pics.map((a) => a.name).join('\n')}` });
      else put(ctx, 'msgDelete', base, { user: m.author, text: m.partial ? '*Mensagem antiga: o conteúdo não estava guardado.*' : `${textOf(m)}${files.length ? `\n${files.map((a) => a.name).join('\n')}` : ''}` });
    },
    messageUpdate(ctx, before, after) {
      if (isLog(ctx, after.channelId) || before.partial || before.content === after.content || skip(ctx, { channel: after.channel, member: after.member, user: after.author })) return;
      put(ctx, 'msgEdit', [['Autor', who(after.author?.id)], ['Canal', `<#${after.channelId}>`], ['Mensagem', `[Abrir](${after.url})`], ['Antes', truncate(before.content || '—', 900)], ['Depois', truncate(after.content || '—', 900)]], { user: after.author });
    },
    messageBulk(ctx, msgs, channel) { if (!skip(ctx, { channel })) put(ctx, 'msgBulk', [['Canal', `<#${channel.id}>`], ['Quantidade', `**${msgs.size}**`]]); },
    message(ctx, m) { if (INVITE.test(m.content || '') && !skip(ctx, { channel: m.channel, member: m.member, user: m.author })) put(ctx, 'invitePost', [['Autor', who(m.author.id)], ['Canal', `<#${m.channelId}>`], ['Mensagem', `[Abrir](${m.url})`]], { user: m.author, text: m.content }); },
    command(ctx, i) { if (!skip(ctx, { channel: i.channel, member: i.member, user: i.user })) put(ctx, 'command', [['Quem', who(i.user.id)], ['Canal', `<#${i.channelId}>`], ['Comando', `\`/${i.commandName}\``]], { user: i.user }); },
    memberAdd(ctx, m) {
      if (skip(ctx, { member: m })) return;
      const days = (Date.now() - m.user.createdTimestamp) / 864e5;
      put(ctx, 'join', [['Membro', `${who(m.id)}\n-# \`${m.id}\``], ['Conta criada', `${ts(m.user.createdTimestamp, 'R')}${days < ctx.cfg.newDays ? '\n-# conta nova' : ''}`], ['Membros', `**${ctx.guild.memberCount}**`]], { user: m.user });
    },
    memberRemove(ctx, m) {
      if (skip(ctx, { member: m })) return;
      const roles = m.roles?.cache?.filter?.((r) => r.id !== ctx.guild.id);
      put(ctx, 'leave', [['Membro', `${who(m.id)}\n-# ${truncate(m.user?.username || '', 60)}`], ['Entrou', m.joinedTimestamp ? ts(m.joinedTimestamp, 'R') : '—'], ['Cargos', roles?.size ? truncate(roles.map((r) => `<@&${r.id}>`).join(' '), 900) : '—']], { user: m.user });
    },
    voice(ctx, before, after) {
      if (before.channelId === after.channelId || skip(ctx, { channel: after.channel || before.channel, member: after.member })) return;
      const ch = (id) => (id ? `<#${id}>` : '—');
      put(ctx, !before.channelId ? 'vJoin' : !after.channelId ? 'vLeave' : 'vMove', [['Membro', who(after.id)], ['De', ch(before.channelId)], ['Para', ch(after.channelId)]], { user: after.member?.user });
    },
    audit: onAudit,
  },
});
module.exports = { handles, EVENTS };
