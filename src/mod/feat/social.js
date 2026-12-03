'use strict';

/**
 * Avisos de redes sociais. YouTube e Reddit usam as páginas públicas de novidades. Twitch e Kick precisam de uma
 * chave gratuita, criada pelo dono do bot (TWITCH_CLIENT_ID/SECRET, KICK_CLIENT_ID/SECRET no ambiente).
 * Os endereços são fixos: o que a pessoa escreve só entra como nome, nunca como site.
 */
const K = require('./core');
const M = require('../../messages');
const { truncate } = require('../../util');

const { f } = K;
const EVERY = { youtube: 10, reddit: 10, twitch: 3, kick: 3 }; // minutos
const UA = 'Mozilla/5.0 (compatible; community-bot)';
async function get(url, o = {}) { const r = await fetch(url, { ...o, headers: { 'user-agent': UA, ...(o.headers || {}) }, signal: AbortSignal.timeout(12_000) }); if (!r.ok) throw new Error(`resposta ${r.status}`); return r; }
async function text(url, max = 2_000_000) { const r = await get(url); const t = await r.text(); return t.slice(0, max); }
const un = (t) => String(t || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
const tag = (x, n) => un(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`).exec(x)?.[1]);
const entries = (xml) => [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
const link = (x) => un(/<link[^>]*href="([^"]+)"/.exec(x)?.[1]);

// chaves de Twitch e Kick
const tokens = {};
async function appToken(kind) {
  const [id, secret] = [process.env[`${kind.toUpperCase()}_CLIENT_ID`], process.env[`${kind.toUpperCase()}_CLIENT_SECRET`]];
  if (!id || !secret) return null;
  if (tokens[kind]?.until > Date.now()) return { id, token: tokens[kind].token };
  const r = await get(kind === 'twitch' ? 'https://id.twitch.tv/oauth2/token' : 'https://id.kick.com/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }) });
  const j = await r.json(); tokens[kind] = { token: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  return { id, token: j.access_token };
}
const ready = (kind) => Boolean(process.env[`${kind.toUpperCase()}_CLIENT_ID`] && process.env[`${kind.toUpperCase()}_CLIENT_SECRET`]);

const SOURCES = {
  async youtube(it) {
    const xml = await text(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(it.ref)}`);
    return entries(xml).map((x) => ({ id: tag(x, 'yt:videoId'), title: tag(x, 'title'), url: link(x), author: tag(x, 'name'), image: un(/<media:thumbnail[^>]*url="([^"]+)"/.exec(x)?.[1]), short: /\/shorts\//.test(link(x)) }));
  },
  async reddit(it) {
    const xml = await text(`https://www.reddit.com/r/${encodeURIComponent(it.ref)}/new/.rss?limit=25`);
    return entries(xml).map((x) => ({ id: tag(x, 'id'), title: tag(x, 'title'), url: link(x), author: tag(x, 'name'), image: un(/<media:thumbnail[^>]*url="([^"]+)"/.exec(x)?.[1]) }));
  },
  async twitch(it) {
    const a = await appToken('twitch'); if (!a) throw new Error('sem chave');
    const j = await (await get(`https://api.twitch.tv/helix/streams?user_login=${encodeURIComponent(it.ref)}`, { headers: { 'client-id': a.id, authorization: `Bearer ${a.token}` } })).json();
    return (j.data || []).map((s) => ({ id: s.id, title: s.title, url: `https://twitch.tv/${s.user_login}`, author: s.user_name, game: s.game_name, image: s.thumbnail_url?.replace('{width}', '1280').replace('{height}', '720') }));
  },
  async kick(it) {
    const a = await appToken('kick'); if (!a) throw new Error('sem chave');
    const j = await (await get(`https://api.kick.com/public/v1/channels?slug=${encodeURIComponent(it.ref)}`, { headers: { authorization: `Bearer ${a.token}` } })).json();
    return (j.data || []).filter((c) => c.stream?.is_live).map((c) => ({ id: c.stream.start_time, title: c.stream_title, url: `https://kick.com/${c.slug}`, author: c.slug, game: c.category?.name, image: c.stream.thumbnail }));
  },
};
/** Nome, @ ou link → o que a rede entende. */
function refOf(kind, raw) {
  const t = String(raw).trim();
  if (kind === 'youtube') { const id = /(UC[\w-]{22})/.exec(t)?.[1]; if (id) return { ref: id }; const h = /@([\w.-]{3,60})/.exec(t)?.[1]; if (h) return { handle: h }; throw new Error('Use o @ ou o link do canal do YouTube.'); }
  const name = t.replace(/^https:\/\/(?:www\.|old\.|m\.)?[\w.]+\//, '').replace(/^\/?r\//, '').replace(/^@/, '').split(/[/?#]/)[0];
  if (!/^[\w-]{2,50}$/.test(name)) throw new Error('Nome inválido. Use só o nome ou o link.');
  return { ref: kind === 'reddit' ? name : name.toLowerCase() };
}
async function resolve(it, kind) {
  const r = refOf(kind, it.name);
  if (r.ref) return r.ref;
  const page = await text(`https://www.youtube.com/@${encodeURIComponent(r.handle)}`).catch(() => '');
  const id = /"(?:externalId|channelId)":"(UC[\w-]{22})"/.exec(page)?.[1] || /channel\/(UC[\w-]{22})/.exec(page)?.[1];
  if (!id) throw new Error('Não achei esse canal. Tente colar o link com /channel/UC...');
  return id;
}
const low = (t) => String(t || '').toLowerCase();
function wanted(it, p) {
  if (it.include?.length && !it.include.some((w) => low(p.title).includes(low(w)))) return false;
  if (it.exclude?.some((w) => low(p.title).includes(low(w)))) return false;
  if (p.short && it.shorts === false) return false;
  if (it.onlyImages && !p.image) return false;
  return true;
}
async function post(ctx, it, p) {
  const vars = M.varsOf(ctx.guild, null, { title: p.title, link: p.url, author: p.author, game: p.game || '', image: p.image || '' });
  const out = M.payload(ctx.guild, it.body || { content: '**{author}**: {title}\n{link}' }, vars);
  if (p.image && out.embeds?.[0] && !it.body?.image) out.embeds[0].setImage(p.image);
  const roles = it.mention.filter((r) => ctx.guild.roles.cache.has(r));
  if (roles.length) { out.content = truncate(`${roles.map((r) => `<@&${r}>`).join(' ')} ${out.content || ''}`, 2000); out.allowedMentions = { roles }; }
  return K.send(ctx.guild, it.channel, out);
}
async function check(ctx, kind, now) {
  const d = ctx.data(() => ({ seen: {}, next: {}, err: {} }));
  for (const it of ctx.items) {
    if (!it.on || (d.next[it.id] || 0) > now) continue;
    d.next[it.id] = now + EVERY[kind] * 6e4;
    try {
      if (!it.ref) { it.ref = await resolve(it, kind); K.patchItem(ctx.guild, ctx.id, it.id, { ref: it.ref }); }
      const list = (await SOURCES[kind](it)).filter((p) => p.id); const seen = d.seen[it.id]; delete d.err[it.id];
      if (!seen) { d.seen[it.id] = list.map((p) => p.id); ctx.save(); continue; } // a primeira leitura só marca o que já existe
      const fresh = list.filter((p) => !seen.includes(p.id)).reverse();
      d.seen[it.id] = [...new Set([...list.map((p) => p.id), ...seen])].slice(0, 100);
      if (fresh.length) ctx.save();
      for (const p of fresh.filter((x) => wanted(it, x)).slice(-5)) await post(ctx, it, p);
    } catch (e) { d.err[it.id] = String(e.message).slice(0, 120); }
  }
}
const VARS = { author: 'autor', title: 'título', link: 'link', game: 'jogo ou categoria', server: 'servidor' };
function network(kind, name, desc, extra = [], key = false) {
  K.add({
    id: kind, group: 'redes', name, desc, icon: 'link', panel: true,
    help: key ? `Precisa de uma chave gratuita que o dono do bot cria no site da ${name} e põe na hospedagem. Sem ela, nada é avisado.` : 'A primeira leitura só anota o que já existe. Os avisos começam na próxima novidade.',
    fields: [],
    list: {
      name: 'aviso', plural: 'avisos', max: 20, title: (r) => r.name, state: (it, g) => { const d = K.data(g, kind); return d.err?.[it.id] ? `Erro: ${d.err[it.id]}` : d.seen?.[it.id] ? 'Acompanhando' : 'Esperando a primeira leitura'; },
      fields: [f.text('name', kind === 'youtube' ? 'Canal (@ ou link)' : kind === 'reddit' ? 'Comunidade (nome ou link)' : 'Canal (nome ou link)', 150, { required: true }), f.channel('channel', 'Avisar em', { required: true }), f.body('body', 'Mensagem', VARS), f.roles('mention', 'Marcar estes cargos'), f.lines('include', 'Só se o título tiver (uma por linha)', 20), f.lines('exclude', 'Nunca se o título tiver', 20), ...extra],
      check: (g, r) => { refOf(kind, r.name); },
      saved: async (ctx, it) => { const d = ctx.data(() => ({ seen: {}, next: {}, err: {} })); const r = refOf(kind, it.name); const same = it.refOf === it.name; if (!same) { delete d.seen[it.id]; K.patchItem(ctx.guild, kind, it.id, { ref: r.ref || null, refOf: it.name }); } delete d.next[it.id]; ctx.save(); },
      removed: (ctx, it) => { const d = ctx.data(() => ({ seen: {}, next: {}, err: {} })); delete d.seen[it.id]; delete d.next[it.id]; delete d.err[it.id]; ctx.save(); },
      actions: [{ id: 'test', label: 'Testar mensagem', run: async (ctx, it) => { const m = await post(ctx, it, { id: 'x', title: 'Título de exemplo', url: 'https://example.com', author: it.name, game: 'Jogo' }); if (!m) throw new Error('Não consegui enviar nesse canal.'); return { message: 'Exemplo enviado.' }; } }],
    },
    tick: (ctx, now) => (key && !ready(kind) ? null : check(ctx, kind, now)),
    panel: () => ({ missingKey: key && !ready(kind) }),
  });
}
network('youtube', 'YouTube', 'Avisa vídeos novos, sem precisar de chave.', [f.bool('shorts', 'Avisar Shorts', true)]);
network('reddit', 'Reddit', 'Avisa publicações novas de uma comunidade.', [f.bool('onlyImages', 'Só com imagem')]);
network('twitch', 'Twitch', 'Avisa quando uma live começa.', [], true);
network('kick', 'Kick', 'Avisa quando uma live começa.', [], true);

module.exports = { refOf, entries, tag, SOURCES, wanted, check };
