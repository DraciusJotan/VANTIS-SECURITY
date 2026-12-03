'use strict';

/**
 * Mensagens personalizáveis: tudo o que o bot diz aos membros pode ser trocado por servidor.
 * Sem personalização, vale o texto padrão de cada parte do bot. Os alertas da equipe não passam por aqui.
 */
const { EmbedBuilder } = require('discord.js');
const storage = require('./storage');
const { truncate } = require('./util');
const L = require('./lang');

const INV = { inviter: 'quem convidou', invitername: 'nome de quem convidou', invites: 'convites de quem convidou', code: 'código do convite', source: 'nome da divulgação' };
const COMMON = { user: 'marca a pessoa', username: 'nome da pessoa', server: 'nome do servidor', count: 'número de membros' };
const PUNISH = { ...COMMON, reason: 'motivo', duration: 'duração', case: 'número do caso', appeal: 'link para pedir revisão' };
const dm = (label, text) => ({ product: 'mod', label, where: 'DM', vars: PUNISH, needs: 'Ligue o aviso por DM em Punições → Opções de moderação.', def: { description: text } });

const CATALOG = {
  // Mod
  welcome: { product: 'mod', label: 'Boas-vindas', where: 'Canal de boas-vindas', vars: { ...COMMON, ...INV }, needs: 'Ligue as boas-vindas em Entrada e convites → Boas-vindas e verificação.', def: { content: 'Bem-vindo(a), {user}! Você é o membro número {count} de **{server}**.' } },
  inviteJoin: { product: 'mod', label: 'Entrada com convite', where: 'Canal dos convites', vars: { ...COMMON, ...INV }, needs: 'Ligue em Entrada e convites → Opções de convites.', def: { content: '{user} entrou. Convite de **{invitername}**, que agora tem **{invites}** convite(s).' } },
  inviteLeave: { product: 'mod', label: 'Saída com convite', where: 'Canal dos convites', vars: { ...COMMON, ...INV }, needs: 'Ligue em Entrada e convites → Opções de convites.', def: { content: '**{username}** saiu. Tinha sido convite de **{invitername}**, que agora tem **{invites}** convite(s).' } },
  inviteReward: { product: 'mod', label: 'Prêmio por convites', where: 'Canal dos convites', vars: { ...COMMON, invites: 'convites da pessoa', role: 'cargo ganho' }, needs: 'Escolha o canal em Entrada e convites → Opções de convites.', def: { content: '{user} chegou a **{invites}** convites e ganhou {role}!' } },
  welcomeDm: { product: 'mod', label: 'Boas-vindas por DM', where: 'DM', vars: COMMON, optIn: true, def: { title: 'Bem-vindo(a) a {server}!', description: 'Oi, {username}! Leia as regras e aproveite.' } },
  leave: { product: 'mod', label: 'Saída', where: 'Canal de saída', vars: COMMON, needs: 'Ligue a saída em Entrada e convites → Boas-vindas e verificação.', def: { content: '**{username}** saiu do servidor.' } },
  verifyPanel: { product: 'mod', label: 'Painel de verificação', where: 'Canal de verificação', vars: { server: COMMON.server, count: COMMON.count }, fixed: true, button: 'Verificar', def: { title: 'Bem-vindo(a) a {server}', description: 'Clique em **Verificar** para liberar o acesso ao servidor.' } },
  verifyDone: { product: 'mod', label: 'Verificação concluída', where: 'Resposta só para a pessoa', vars: COMMON, fixed: true, def: { content: 'Pronto, você está verificado(a). Bem-vindo(a)!' } },
  tooNew: { product: 'mod', label: 'Conta nova demais', where: 'DM', vars: { ...COMMON, days: 'idade mínima em dias' }, def: { title: 'Sua conta é nova demais para {server}', description: 'Este servidor só aceita contas com pelo menos **{days} dia(s)**. Tente de novo mais tarde.' } },
  automodNotice: { product: 'mod', label: 'Aviso do automod', where: 'Canal, por alguns segundos', vars: { ...COMMON, rule: 'regra quebrada', warning: 'aviso do próximo castigo' }, def: { content: '{user}, sua mensagem foi removida: **{rule}**. {warning}' } },
  dmWarn: dm('Punição: warn', 'Você recebeu um **warn** em **{server}**.\n**Motivo:** {reason}\n{appeal}'),
  dmTimeout: dm('Punição: castigo', 'Você está de **castigo** em **{server}** por **{duration}**.\n**Motivo:** {reason}\n{appeal}'),
  dmKick: dm('Punição: expulsão', 'Você foi **expulso(a)** de **{server}**.\n**Motivo:** {reason}'),
  dmBan: dm('Punição: banimento', 'Você foi **banido(a)** de **{server}**.\n**Duração:** {duration}\n**Motivo:** {reason}\n{appeal}'),
  dmFree: dm('Punição retirada', 'Sua punição em **{server}** foi retirada.\n**Motivo:** {reason}'),
  appealAccepted: { product: 'mod', label: 'Recurso aceito', where: 'DM', vars: { ...COMMON, case: PUNISH.case, answer: 'resposta da equipe' }, def: { title: 'Seu recurso foi aceito', description: 'A punição do caso #{case} em **{server}** foi retirada.\n{answer}' } },
  appealDenied: { product: 'mod', label: 'Recurso negado', where: 'DM', vars: { ...COMMON, case: PUNISH.case, answer: 'resposta da equipe' }, def: { title: 'Seu recurso foi negado', description: 'A punição do caso #{case} em **{server}** continua valendo.\n{answer}' } },
  channelLock: { product: 'mod', label: 'Canal trancado', where: 'Canal', vars: { server: COMMON.server, reason: 'motivo' }, def: { title: 'Canal trancado', description: 'Só a staff pode falar aqui por enquanto.\n> {reason}' } },
  // Security
  lockdownDm: { product: 'security', label: 'Servidor fechado (emergência)', where: 'DM', vars: COMMON, def: { title: '{server} está temporariamente fechado', description: 'O servidor está em modo de emergência e não aceita novos membros agora. Não é nada com você: tente de novo mais tarde.' } },
  spamDm: { product: 'security', label: 'Castigo por spam', where: 'DM', vars: { ...COMMON, reason: 'motivo', duration: 'duração' }, def: { title: 'Você recebeu um castigo temporário', description: 'Suas mensagens em **{server}** foram identificadas como spam.\n**Motivo:** {reason}\n**Duração:** {duration}' } },
  scamDm: { product: 'security', label: 'Link de golpe apagado', where: 'DM', vars: { ...COMMON, link: 'endereço apagado' }, def: { title: 'Sua mensagem foi apagada: link de golpe', description: 'O link `{link}` enviado em **{server}** imita Discord, Nitro ou Steam.\nNão foi você? Troque sua senha agora e ative a autenticação em 2 fatores.' } },
  inviteDm: { product: 'security', label: 'Convite apagado', where: 'DM', vars: { ...COMMON, link: 'convite apagado' }, def: { title: 'Sua mensagem foi apagada: convite', description: '**{server}** não permite convites para outros servidores.' } },
};

const LIMITS = { content: 1800, title: 250, description: 3500, footer: 300, image: 500, thumbnail: 500, button: 80, author: 200, url: 500 };
const isUrl = (u) => { try { return /^https:$/.test(new URL(u).protocol); } catch { return false; } };
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
const isColor = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));

/** Valida o corpo de uma mensagem. Serve também para as respostas automáticas. */
function cleanBody(raw) {
  const out = {};
  for (const [k, max] of Object.entries(LIMITS)) { const v = clean(raw?.[k], max); if (v.trim()) out[k] = v; }
  for (const k of ['image', 'thumbnail']) if (out[k] && !/^\{(?:avatar|icon)\}$/.test(out[k].trim()) && !isUrl(out[k].trim())) throw new Error('As imagens precisam ser links que começam com https://');
  if (raw?.color) { if (!isColor(raw.color)) throw new Error('Cor inválida.'); out.color = raw.color.toLowerCase(); }
  if (out.url && !isUrl(out.url.trim())) throw new Error('O link do título precisa começar com https://');
  const fields = (Array.isArray(raw?.fields) ? raw.fields : []).slice(0, 15).map((x) => ({ name: clean(x?.name, 200).trim(), value: clean(x?.value, 1000).trim(), inline: Boolean(x?.inline) })).filter((x) => x.name && x.value);
  if (fields.length) out.fields = fields;
  if (!out.content && !out.title && !out.description && !out.image && !out.fields) throw new Error('Escreva um texto, um título ou uma descrição.');
  return out;
}

const store = (guild) => (storage.getGuildState(guild.id).messages ??= {});
function set(guild, id, raw) {
  const spec = CATALOG[id];
  if (!spec) throw new Error('Mensagem desconhecida.');
  const body = cleanBody(raw);
  if (!spec.button) delete body.button;
  store(guild)[id] = { ...body, on: spec.fixed ? true : raw.on !== false };
  storage.saveGuildState(guild.id);
  return store(guild)[id];
}
function reset(guild, id) {
  if (!CATALOG[id]) throw new Error('Mensagem desconhecida.');
  delete store(guild)[id];
  storage.saveGuildState(guild.id);
}

// ---- aparência (cor, nome e rodapé) das mensagens aos membros
const STYLE_KEYS = { color: 7, name: 60, footer: 120 };
const style = (guild) => storage.getGuildState(guild.id).style || {};
function setStyle(guild, raw) {
  const out = {};
  for (const [k, max] of Object.entries(STYLE_KEYS)) { const v = clean(raw?.[k], max).trim(); if (v) out[k] = v; }
  if (out.color && !isColor(out.color)) throw new Error('Cor inválida.');
  if (raw?.lang && raw.lang !== 'pt' && L.LANGS.includes(raw.lang)) out.lang = raw.lang;
  storage.getGuildState(guild.id).style = out;
  storage.saveGuildState(guild.id);
  return out;
}

/** Variáveis {assim} e sorteio {random:a|b|c}. O que a pessoa escreveu (nome, motivo) não vira variável de novo. */
function fill(text, vars) {
  return String(text || '').replace(/\{random:([^{}]{1,800})\}/g, (_, o) => { const l = o.split('|'); return l[Math.floor(Math.random() * l.length)].trim(); })
    .replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

/** Variáveis comuns a partir da pessoa. */
function varsOf(guild, user, extra = {}) {
  const u = user?.user || user;
  return { user: u?.id ? `<@${u.id}>` : '', username: u?.username || '', server: guild.name, count: guild.memberCount, avatar: u?.displayAvatarURL?.({ size: 256 }) || '', icon: guild.iconURL?.({ size: 256 }) || '', ...extra };
}

/** Corpo salvo → mensagem do Discord. */
function payload(guild, body, vars) {
  const st = style(guild);
  const put = (t, max) => truncate(fill(t, vars).replace(/\n{3,}/g, '\n\n').trim(), max);
  const out = { allowedMentions: { parse: [] } };
  if (body.content) out.content = put(body.content, 1990) || undefined;
  if (body.title || body.description || body.image || body.fields) {
    const e = new EmbedBuilder().setColor(body.color || st.color || '#8a0f1d');
    const title = put(body.title, 256); const desc = put(body.description, 4000); const foot = put(body.footer || st.footer, 500);
    const pic = (k) => { const u = put(body[k], 500); return isUrl(u) ? u : null; };
    if (title) e.setTitle(title);
    if (desc) e.setDescription(desc);
    if (body.author || st.name) e.setAuthor({ name: put(body.author || st.name, 250) });
    if (title && body.url) { const u = put(body.url, 500); if (isUrl(u)) e.setURL(u); }
    let room = 5400 - desc.length - title.length - foot.length; // o Discord aceita 6000 letras por quadro
    for (const x of body.fields || []) { const name = put(x.name, 250); const value = put(x.value, 1000); room -= name.length + value.length; if (room > 0 && name && value) e.addFields({ name, value, inline: x.inline }); }
    if (foot) e.setFooter({ text: foot });
    if (pic('image')) e.setImage(pic('image'));
    if (pic('thumbnail')) e.setThumbnail(pic('thumbnail'));
    if (title || desc || pic('image') || e.data.fields?.length) out.embeds = [e];
  }
  if (!out.content && !out.embeds) out.content = '​';
  return out;
}

/** Mensagem padrão do bot com a cor, o nome e o rodapé do servidor. */
function restyle(guild, embed) {
  const st = style(guild);
  if (st.color) embed.setColor(st.color);
  if (st.name) embed.setAuthor({ name: st.name });
  if (st.footer) embed.setFooter({ text: st.footer });
  return embed;
}

const langOf = (guild) => style(guild).lang || 'pt';
/** Boas-vindas ou saída escritas pelo servidor na Configuração: ninguém traduz por cima. */
function legacyText(guild, id) {
  const key = { welcome: 'welcomeMessage', leave: 'leaveMessage' }[id];
  if (!key) return false;
  const conf = require('./mod/config');
  return conf.getMod(storage.getGuildState(guild.id))[key] !== conf.MOD_DEFAULTS[key];
}

/**
 * Mensagem pronta para enviar, ou null se o servidor a desligou.
 * `fallback`: mensagem padrão ({ content } ou { embeds }), usada quando ninguém personalizou.
 */
function build(guild, id, vars, fallback) {
  const own = store(guild)[id];
  if (own) return own.on === false ? null : payload(guild, own, vars);
  if (CATALOG[id]?.optIn || !fallback) return null;
  const lang = langOf(guild);
  const tr = L.get(lang, id);
  if (tr && !legacyText(guild, id)) return payload(guild, tr, vars);
  for (const e of fallback.embeds || []) restyle(guild, e);
  return fallback;
}

/** Texto do botão (quando a mensagem tem um). */
const buttonOf = (guild, id) => store(guild)[id]?.button || L.get(langOf(guild), id)?.button || CATALOG[id]?.button;

/** Para o Hub. */
function view(guild, products) {
  const mine = store(guild);
  const mod = products.includes('mod') ? require('./mod/config').getMod(storage.getGuildState(guild.id)) : null;
  // boas-vindas e saída já tinham um texto próprio na Configuração: ele é o padrão
  const lang = langOf(guild);
  const legacy = mod ? { welcome: { content: mod.welcomeMessage }, leave: { content: mod.leaveMessage } } : {};
  return {
    style: style(guild),
    items: Object.entries(CATALOG).filter(([, s]) => products.includes(s.product)).map(([id, s]) => ({
      id, label: s.label, where: s.where, vars: { ...s.vars, 'random:a|b': 'sorteia um dos textos' }, product: s.product, needs: s.needs || null, optIn: Boolean(s.optIn), fixed: Boolean(s.fixed), hasButton: Boolean(s.button),
      def: { ...s.def, ...(legacy[id] || {}), ...(s.button ? { button: s.button } : {}), ...(legacyText(guild, id) ? {} : L.get(lang, id)) }, custom: mine[id] || null,
    })),
  };
}

const SAMPLE = { reason: 'Exemplo de motivo', duration: '30min', case: 12, rule: 'Flood', warning: 'Se repetir, o castigo é de 5 min.', answer: 'Resposta de exemplo da equipe', days: 7, link: 'exemplo.com', inviter: '@Carlos', invitername: 'Carlos', invites: 10, code: 'abc123', source: 'YouTube', role: 'Divulgador', appeal: '[Pedir revisão](https://discord.com)' };
const sample = (guild, user, raw) => payload(guild, cleanBody(raw), varsOf(guild, user, SAMPLE));

module.exports = { langOf, restyle, CATALOG, cleanBody, set, reset, setStyle, style, fill, varsOf, payload, build, buttonOf, view, sample };
