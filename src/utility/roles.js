'use strict';

/**
 * Painéis de cargos: a pessoa pega ou larga cargos por botão, menu ou reação.
 * Tudo é configurado no Hub. Cargos com permissões de equipe nunca são dados.
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { data, save, active, roleProblem } = require('./data');
const { isEmoji, isUrl, STYLES } = require('./qconfig');
const { fill } = require('./logic');
const { errMsg, BOT_NAME } = require('../util');

const MODES = ['buttons', 'select', 'reactions'];
const BEHAVIORS = ['toggle', 'add', 'remove', 'unique'];
const MAX_PANELS = 25;
const LIMIT = { buttons: 25, select: 25, reactions: 20 };
const SNOW = /^\d{17,20}$/;

const DEFAULT = {
  name: 'Painel de cargos', channelId: null, messageId: null, mode: 'buttons', behavior: 'toggle',
  content: '', title: 'Escolha seus cargos', description: '{lista}', color: '#8a0f1d', image: '', thumbnail: '', footer: '',
  placeholder: 'Escolha…', max: 0, requiredRoleIds: [], blockedRoleIds: [], tempMinutes: 0, dm: false,
  txtAdd: 'Você recebeu {cargo}.', txtRemove: 'Você perdeu {cargo}.', txtDenied: 'Você não pode usar este painel.', txtMax: 'Você já tem o máximo de {max} cargo(s) deste painel.',
  options: [],
};

/** Valida um painel vindo do Hub. */
function clean(guild, raw) {
  const p = { ...DEFAULT };
  const text = (k, max) => { p[k] = String(raw[k] ?? DEFAULT[k]).slice(0, max); };
  text('name', 60); text('content', 1500); text('title', 200); text('description', 3000); text('footer', 200); text('placeholder', 100);
  for (const k of ['txtAdd', 'txtRemove', 'txtDenied', 'txtMax']) text(k, 300);
  if (!p.name.trim()) throw new Error('Dê um nome para o painel.');
  if (raw.channelId) {
    const ch = guild.channels.cache.get(String(raw.channelId));
    if (!ch || ![0, 5].includes(ch.type)) throw new Error('Escolha um canal de texto.');
    p.channelId = ch.id;
  }
  p.mode = MODES.includes(raw.mode) ? raw.mode : 'buttons';
  p.behavior = BEHAVIORS.includes(raw.behavior) ? raw.behavior : 'toggle';
  p.color = /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color.toLowerCase() : DEFAULT.color;
  for (const k of ['image', 'thumbnail']) {
    p[k] = String(raw[k] ?? '').trim();
    if (p[k] && !isUrl(p[k])) throw new Error('As imagens precisam ser links que começam com https://');
  }
  p.max = Math.max(0, Math.min(25, Math.floor(Number(raw.max)) || 0));
  p.tempMinutes = Math.max(0, Math.min(525_600, Math.floor(Number(raw.tempMinutes)) || 0));
  p.dm = Boolean(raw.dm);
  for (const k of ['requiredRoleIds', 'blockedRoleIds']) {
    p[k] = [...new Set((Array.isArray(raw[k]) ? raw[k] : []).map(String))].slice(0, 25);
    if (p[k].some((id) => !SNOW.test(id) || !guild.roles.cache.has(id))) throw new Error('Um dos cargos exigidos ou bloqueados não existe.');
  }
  const options = Array.isArray(raw.options) ? raw.options : [];
  if (!options.length) throw new Error('Adicione pelo menos um cargo.');
  if (options.length > LIMIT[p.mode]) throw new Error(`Este formato aceita até ${LIMIT[p.mode]} cargos.`);
  const seen = new Set();
  const emojis = new Set();
  p.options = options.map((o) => {
    const roleId = String(o?.roleId || '');
    const problem = roleProblem(guild, roleId);
    if (problem) throw new Error(problem);
    if (seen.has(roleId)) throw new Error('Há um cargo repetido na lista.');
    seen.add(roleId);
    const emoji = String(o.emoji ?? '').trim();
    if (emoji && !isEmoji(emoji)) throw new Error(`"${emoji}" não é um emoji válido. Para um emoji do servidor, use <:nome:id>.`);
    if (p.mode === 'reactions') {
      if (!emoji) throw new Error('Com reações, cada cargo precisa de um emoji.');
      if (emojis.has(emojiKey(emoji))) throw new Error('Cada cargo precisa de um emoji diferente.');
      emojis.add(emojiKey(emoji));
    }
    return { roleId, emoji, label: String(o.label ?? '').slice(0, 80), description: String(o.description ?? '').slice(0, 100), style: STYLES.some((s) => s.value === o.style) ? o.style : 'Secondary' };
  });
  return p;
}

/** Chave de comparação: ID do emoji do servidor, ou o próprio emoji sem o seletor de variação. */
function emojiKey(e) {
  const m = /^<a?:\w+:(\d+)>$/.exec(e);
  return m ? m[1] : e.replace(/️/g, '');
}
const reactionKey = (emoji) => emoji.id || String(emoji.name || '').replace(/️/g, '');

const labelOf = (guild, o) => (o.label || guild.roles.cache.get(o.roleId)?.name || 'Cargo').slice(0, 80);

/** Mensagem pronta para enviar. */
function render(guild, p) {
  const list = p.options.map((o) => `${o.emoji ? `${o.emoji} ` : ''}<@&${o.roleId}>${o.description ? ` · ${o.description}` : ''}`).join('\n');
  const vars = { lista: list, servidor: guild.name };
  const e = new EmbedBuilder().setColor(p.color);
  if (p.title.trim()) e.setTitle(fill(p.title, vars).slice(0, 256));
  const desc = fill(p.description, vars).slice(0, 4096);
  if (desc.trim()) e.setDescription(desc);
  if (p.image) e.setImage(p.image);
  if (p.thumbnail) e.setThumbnail(p.thumbnail);
  if (p.footer.trim()) e.setFooter({ text: fill(p.footer, vars) });
  if (!p.title.trim() && !desc.trim() && !p.image) e.setDescription(list.slice(0, 4096));
  const components = [];
  if (p.mode === 'buttons') {
    for (let i = 0; i < p.options.length; i += 5) {
      components.push(new ActionRowBuilder().addComponents(p.options.slice(i, i + 5).map((o) => {
        const b = new ButtonBuilder().setCustomId(`vr|${p.id}|${o.roleId}`).setLabel(labelOf(guild, o)).setStyle(ButtonStyle[o.style]);
        if (o.emoji) b.setEmoji(o.emoji);
        return b;
      })));
    }
  } else if (p.mode === 'select') {
    const max = p.behavior === 'unique' ? 1 : p.max || p.options.length;
    components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`vr|${p.id}|menu`)
      .setPlaceholder(p.placeholder || DEFAULT.placeholder).setMinValues(0).setMaxValues(Math.min(max, p.options.length))
      .addOptions(p.options.map((o) => ({ label: labelOf(guild, o), value: o.roleId, ...(o.description ? { description: o.description } : {}), ...(o.emoji ? { emoji: o.emoji } : {}) })))));
  }
  return { content: fill(p.content, vars) || null, embeds: [e], components, allowedMentions: { parse: [] } };
}

const list = (guildId) => data(guildId).panels;
const find = (guildId, id) => list(guildId).find((p) => p.id === id);

function saveNew(guild, raw) {
  const u = data(guild.id);
  if (u.panels.length >= MAX_PANELS) throw new Error(`No máximo ${MAX_PANELS} painéis por servidor.`);
  const p = { ...clean(guild, raw), id: `p${(u.panelSeq = (u.panelSeq || 0) + 1)}` };
  u.panels.push(p);
  save(guild.id);
  return p;
}

function update(guild, id, raw) {
  const p = find(guild.id, id);
  if (!p) throw new Error('Painel não encontrado.');
  const next = clean(guild, raw);
  // mudou de canal: a mensagem antiga continua registrada até a próxima publicação
  Object.assign(p, next, { id: p.id, messageId: p.messageId, postedIn: p.postedIn || null });
  save(guild.id);
  return p;
}

async function oldMessage(guild, p) {
  if (!p.messageId || !p.postedIn) return null;
  const ch = await guild.channels.fetch(p.postedIn).catch(() => null);
  return ch?.messages?.fetch(p.messageId).catch(() => null) || null;
}

/** Publica o painel, ou atualiza a mensagem que já existe. */
async function publish(guild, id) {
  const p = find(guild.id, id);
  if (!p) throw new Error('Painel não encontrado.');
  if (!p.channelId) throw new Error('Escolha o canal do painel.');
  for (const o of p.options) { const problem = roleProblem(guild, o.roleId); if (problem) throw new Error(problem); }
  const ch = await guild.channels.fetch(p.channelId).catch(() => null);
  if (!ch) throw new Error('O canal do painel não existe mais.');
  const old = await oldMessage(guild, p);
  let msg;
  try {
    if (old && p.postedIn === p.channelId) msg = await old.edit(render(guild, p));
    else {
      msg = await ch.send(render(guild, p));
      await old?.delete().catch(() => {});
    }
  } catch (e) {
    throw new Error(`Não consegui publicar: ${errMsg(e)}`);
  }
  p.messageId = msg.id;
  p.postedIn = ch.id;
  save(guild.id);
  if (p.mode === 'reactions') {
    const want = new Set(p.options.map((o) => emojiKey(o.emoji)));
    for (const r of [...(msg.reactions?.cache?.values() || [])]) if (!want.has(reactionKey(r.emoji))) await r.remove().catch(() => {});
    const failed = [];
    for (const o of p.options) await msg.react(o.emoji).catch(() => failed.push(o.emoji));
    if (failed.length) throw new Error(`Publiquei, mas não consegui reagir com: ${failed.join(' ')}`);
  } else if (msg.reactions?.cache?.size) await msg.reactions.removeAll().catch(() => {});
  return p;
}

async function remove(guild, id) {
  const u = data(guild.id);
  const p = find(guild.id, id);
  if (!p) throw new Error('Painel não encontrado.');
  await (await oldMessage(guild, p))?.delete().catch(() => {});
  u.panels = u.panels.filter((x) => x !== p);
  save(guild.id);
}

const busy = new Set(); // pessoa+painel: cliques ao mesmo tempo não passam do limite

/**
 * Aplica a escolha. `want`: true = quer, false = não quer mais, null = alternar (conforme o comportamento).
 * Devolve { added, removed, error }.
 */
async function apply(guild, p, member, roleIds, want) {
  const lock = `${guild.id}:${p.id}:${member.id}`;
  if (busy.has(lock)) return { added: [], removed: [], error: 'Espere um instante.' };
  busy.add(lock);
  try {
    const has = (id) => member.roles.cache.has(id);
    if (p.requiredRoleIds.length && !p.requiredRoleIds.some(has)) return { added: [], removed: [], error: p.txtDenied };
    if (p.blockedRoleIds.some(has)) return { added: [], removed: [], error: p.txtDenied };
    const ids = p.options.map((o) => o.roleId);
    const current = ids.filter(has);
    const add = new Set();
    const del = new Set();
    for (const id of roleIds) {
      if (!ids.includes(id)) continue;
      const wants = want ?? (p.behavior === 'add' ? true : p.behavior === 'remove' ? false : !has(id));
      if (wants && p.behavior !== 'remove') { if (!has(id)) add.add(id); } else if (!wants && p.behavior !== 'add') { if (has(id)) del.add(id); }
      else if (p.behavior === 'remove' && want === true && has(id)) del.add(id); // reagir num painel de retirar
    }
    if (p.behavior === 'unique' && add.size) {
      const keep = [...add][0];
      add.clear(); add.add(keep);
      for (const id of current) if (id !== keep) del.add(id);
    }
    const after = current.filter((id) => !del.has(id)).length + add.size;
    if (p.max && add.size && after > p.max) return { added: [], removed: [], error: fill(p.txtMax, { max: p.max }) };
    for (const id of add) { const problem = roleProblem(guild, id); if (problem) return { added: [], removed: [], error: 'Este cargo não pode ser dado agora. Avise a equipe.', problem }; }
    if (!add.size && !del.size) return { added: [], removed: [] };
    const reason = `${BOT_NAME}: painel de cargos "${p.name}"`;
    if (del.size) await member.roles.remove([...del], reason);
    if (add.size) await member.roles.add([...add], reason);
    const u = data(guild.id);
    u.tempRoles = u.tempRoles.filter((t) => !(t.userId === member.id && (add.has(t.roleId) || del.has(t.roleId))));
    if (p.tempMinutes) for (const id of add) u.tempRoles.push({ userId: member.id, roleId: id, until: Date.now() + p.tempMinutes * 60_000 });
    save(guild.id);
    return { added: [...add], removed: [...del] };
  } catch (e) {
    return { added: [], removed: [], error: 'Não consegui mudar seus cargos. Avise a equipe.', problem: errMsg(e) };
  } finally {
    busy.delete(lock);
  }
}

function describe(p, r) {
  if (r.error) return fill(r.error, { max: p.max });
  const names = (ids) => ids.map((id) => `<@&${id}>`).join(', ');
  const out = [];
  if (r.added.length) out.push(fill(p.txtAdd, { cargo: names(r.added) }));
  if (r.removed.length) out.push(fill(p.txtRemove, { cargo: names(r.removed) }));
  return out.join('\n') || 'Nada mudou.';
}

/** Botões e menus. Devolve true se era de um painel. */
async function onComponent(interaction) {
  if (!interaction.customId?.startsWith('vr|')) return false;
  const [, id, what] = interaction.customId.split('|');
  const { guild } = interaction;
  const p = guild && find(guild.id, id);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (content) => interaction.editReply({ content, allowedMentions: { parse: [] } });
  if (!p || !active(guild)) { await say('Este painel não está mais ativo.'); return true; }
  const member = await guild.members.fetch(interaction.user.id);
  let r;
  if (what === 'menu') {
    const picked = [...interaction.values];
    // a mensagem é a mesma para todos e não mostra o que cada um já tem: o que não foi escolhido fica como está
    r = p.behavior === 'unique' && !picked.length
      ? await apply(guild, p, member, p.options.map((o) => o.roleId), false)
      : await apply(guild, p, member, picked, p.behavior === 'unique' ? true : null);
  } else r = await apply(guild, p, member, [what], null);
  if (r.problem) console.warn(`[cargos] ${guild.name}: ${r.problem}`);
  await say(describe(p, r));
  return true;
}

/** Reações (inclusive em mensagens antigas, fora da memória). */
async function onReaction(reaction, user, added) {
  if (user.bot) return;
  const guild = reaction.message.guild || reaction.client.guilds.cache.get(reaction.message.guildId);
  if (!guild || !active(guild)) return;
  const p = list(guild.id).find((x) => x.mode === 'reactions' && x.messageId === reaction.message.id);
  if (!p) return;
  const o = p.options.find((x) => emojiKey(x.emoji) === reactionKey(reaction.emoji));
  if (!o) { if (added) await reaction.users.remove(user.id).catch(() => {}); return; }
  if (!added && (p.behavior === 'add' || p.behavior === 'remove')) return;
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member || member.user.bot) return;
  const r = await apply(guild, p, member, [o.roleId], added);
  if (r.problem) console.warn(`[cargos] ${guild.name}: ${r.problem}`);
  if (added && (r.error || p.behavior === 'remove')) await reaction.users.remove(user.id).catch(() => {});
  // só um cargo: tira as reações dos outros
  if (added && !r.error && p.behavior === 'unique') {
    for (const other of reaction.message.reactions?.cache?.values() || []) if (reactionKey(other.emoji) !== reactionKey(reaction.emoji)) await other.users.remove(user.id).catch(() => {});
  }
  if (p.dm && (r.error || r.added.length || r.removed.length)) {
    const name = (ids) => ids.map((id) => guild.roles.cache.get(id)?.name || 'cargo').join(', ');
    const text = r.error ? describe(p, r) : [r.added.length ? fill(p.txtAdd, { cargo: name(r.added) }) : '', r.removed.length ? fill(p.txtRemove, { cargo: name(r.removed) }) : ''].filter(Boolean).join('\n');
    await user.send(`**${guild.name}**: ${text}`.slice(0, 1900)).catch(() => {});
  }
}

/** Tira os cargos com prazo vencido. Falha temporária tenta de novo. */
async function tick(guild, now = Date.now()) {
  const u = data(guild.id);
  const due = u.tempRoles.filter((t) => t.until <= now && (t.next || 0) <= now);
  for (const t of due) {
    try {
      const m = await guild.members.fetch(t.userId);
      if (m.roles.cache.has(t.roleId)) await m.roles.remove(t.roleId, `${BOT_NAME}: prazo do cargo acabou`);
    } catch (e) {
      const gone = [10007, 10011, 10013].includes(e.code); // pessoa ou cargo não existe mais
      if (!gone) { t.next = now + 10 * 60_000; save(guild.id); continue; }
    }
    u.tempRoles = u.tempRoles.filter((x) => x !== t);
    save(guild.id);
  }
}

module.exports = { DEFAULT, MODES, BEHAVIORS, LIMIT, clean, render, list, saveNew, update, publish, remove, apply, onComponent, onReaction, tick, emojiKey };
