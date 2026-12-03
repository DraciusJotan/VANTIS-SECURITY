'use strict';

/**
 * Dashboard web de configuração. Roda dentro do próprio processo do bot (sem dependências extras).
 * Login com Discord (OAuth2, escopo "identify"); a permissão é verificada AO VIVO em cada
 * requisição: só quem é administrador (ou dono) do servidor consegue ver/alterar algo.
 */
const http = require('node:http');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const storage = require('../storage');
const backup = require('../backup');
const messages = require('../messages');
const replies = require('../mod/replies');
const autosetup = require('../autosetup');
const actions = require('../actions');
const lockdown = require('../lockdown');
const licensing = require('../licensing');
const store = require('../store');
const antiraid = require('../antiraid');
const access = require('../access');
const whitelist = require('../whitelist');
const status = require('../status');
const snapshots = require('../snapshots');
const { score } = require('../score');
const { CONFIG_SPEC } = require('../config');
const { INCIDENT_INFO, whyText } = require('../incidents');
const observe = require('../observe');
const conflicts = require('../conflicts');
const alertprefs = require('../alertprefs');
const copy = require('../copy');
const modMember = require('../mod/member');
const { botHealth } = require('../commands');
const { BOT_NAME, errMsg } = require('../util');
const { termsHtml } = require('./terms');

const PUBLIC_DIR = path.join(__dirname, 'public');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/i18n.js': ['i18n.js', 'text/javascript; charset=utf-8'],
  '/help.js': ['help.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/vantis-base.css': ['vantis-base.css', 'text/css; charset=utf-8'],
  '/vantis.webp': ['vantis.webp', 'image/webp'],
  '/loja': ['store.html', 'text/html; charset=utf-8'],
  '/store.js': ['store.js', 'text/javascript; charset=utf-8'],
};
const SESSION_TTL = 7 * 24 * 3_600_000;
const SNOWFLAKE = /^\d{17,20}$/;

// As sessões sobrevivem a reinícios. Só o resumo (hash) do código fica guardado: quem ler o banco não consegue entrar.
const sessions = {
  _all: () => (storage.getGuildState('__sessions__').list ??= {}),
  _key: (id) => crypto.createHash('sha256').update(String(id)).digest('hex'),
  _save: () => storage.saveGuildState('__sessions__'),
  get(id) { return this._all()[this._key(id)]; },
  set(id, s) { this._all()[this._key(id)] = s; this._save(); },
  delete(id) { delete this._all()[this._key(id)]; this._save(); },
  sweep(now) { const all = this._all(); let n = 0; for (const [k, s] of Object.entries(all)) if (!(s.expires > now)) { delete all[k]; n++; } if (n) this._save(); },
};

/** Arquivos do site: lidos e comprimidos uma vez. O navegador guarda e só baixa de novo quando o arquivo muda. */
const assets = new Map();
const hashOf = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(PUBLIC_DIR, file))).digest('hex').slice(0, 12);
function asset(route) {
  const [file, type] = STATIC[route];
  const mtime = fs.statSync(path.join(PUBLIC_DIR, file)).mtimeMs;
  const old = assets.get(route);
  if (old && old.mtime === mtime && !/html/.test(type)) return old;
  let body = fs.readFileSync(path.join(PUBLIC_DIR, file));
  // páginas apontam para a versão atual de cada arquivo
  if (/html/.test(type)) body = Buffer.from(body.toString('utf8').replace(/(href|src)="(\/[\w.-]+\.(?:js|css))"/g, (m, a, p) => (STATIC[p] ? `${a}="${p}?v=${hashOf(STATIC[p][0])}"` : m)));
  const etag = `"${crypto.createHash('sha256').update(body).digest('hex').slice(0, 16)}"`;
  if (old?.etag === etag) return old;
  const text = /text|javascript/.test(type);
  const a = { body, type, etag, mtime, v: text ? etag.slice(1, 13) : null, br: text ? zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : null, gz: text ? zlib.gzipSync(body, { level: 9 }) : null };
  assets.set(route, a);
  return a;
}
const checkpoints = new Map(); // sessão -> { at } (passo do link da key grátis)
const pendingStates = new Map(); // state -> expires
const lastRestore = new Map(); // guildId -> { at, ok, actions, details, error }

function startDashboard(client, { port, host, baseUrl, clientSecret }) {
  const secure = baseUrl.startsWith('https://');
  const origin = new URL(baseUrl).origin;
  const redirectUri = `${baseUrl}/callback`;

  setInterval(() => {
    const now = Date.now();
    sessions.sweep(now);
    for (const [k, c] of checkpoints) if (now - c.at > 30 * 60_000) checkpoints.delete(k);
    for (const [k, t] of pendingStates) if (t < now) pendingStates.delete(k);
  }, 10 * 60_000).unref();

  // ------------------------------------------------------------------ helpers
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' https://cdn.discordapp.com data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  };

  function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
    res.writeHead(status, { ...headers, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  function json(res, status, body) {
    const text = JSON.stringify(body);
    // respostas grandes vão comprimidas
    if (text.length > 2000 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''))) return send(res, status, zlib.gzipSync(text, { level: 5 }), undefined, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    return send(res, status, text);
  }
  const fail = (res, status, message) => json(res, status, { error: message });

  function redirect(res, location, cookies = []) {
    res.writeHead(302, { ...headers, Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store' });
    res.end();
  }

  function cookie(name, value, maxAgeSec) {
    return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
  }

  function parseCookies(req) {
    const out = {};
    for (const part of (req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
    return out;
  }

  function getSession(req) {
    const id = parseCookies(req).vs_session;
    const s = id && sessions.get(id);
    if (!s || s.expires < Date.now()) return null;
    Object.defineProperty(s, 'id', { value: id, enumerable: false, writable: true, configurable: true }); // o código em si nunca é gravado
    return s;
  }

  function readBody(req, max = 16_384) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > max) {
          reject(Object.assign(new Error('Corpo muito grande'), { status: 413 }));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(Object.assign(new Error('JSON inválido'), { status: 400 }));
        }
      });
      req.on('error', reject);
    });
  }

  const avatarUrl = (u) =>
    u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`;

  async function isAdmin(guild, userId) {
    if (guild.ownerId === userId) return true;
    const member = await guild.members.fetch(userId).catch(() => null);
    return Boolean(member?.permissions.has(P.Administrator));
  }

  /** Troca menções do Discord (<@id>, <@&id>, <#id>) por nomes legíveis para o painel. */
  function plainMentions(text, guild) {
    return String(text || '')
      .replace(/<@&(\d+)>/g, (_, id) => `@${guild.roles.cache.get(id)?.name || 'cargo removido'}`)
      .replace(/<@!?(\d+)>/g, (_, id) => {
        const u = client.users.cache.get(id);
        return `@${u ? u.username : id}`;
      })
      .replace(/<#(\d+)>/g, (_, id) => `#${guild.channels.cache.get(id)?.name || 'canal removido'}`)
      .replace(/<t:(\d+)(:\w)?>/g, (_, s) => new Date(Number(s) * 1000).toLocaleString('pt-BR'));
  }

  function restoreWarningsPlain(guild, meta) {
    const out = [];
    const attack = backup.lastAttackAt(guild.id);
    if (meta.safety) out.push('Este backup é a foto tirada logo antes de uma restauração: pode ser o servidor já destruído.');
    else if (attack && meta.createdAt > attack) out.push('Este backup foi feito DEPOIS do último ataque e pode não ter os canais que foram apagados.');
    const present = antiraid.activeHostileIds(guild).filter((id) => guild.members.cache.has(id));
    if (present.length) {
      out.push(`O atacante ${present.map((id) => plainMentions(`<@${id}>`, guild)).join(', ')} ainda está no servidor (provavelmente com cargo acima do VANTIS) e pode apagar de novo o que for restaurado. Expulse-o antes.`);
    }
    return out;
  }

  /** Assinatura da conta + nomes dos servidores que usam vaga. */
  const accountView = (userId, product = 'security') => {
    licensing.fillSlots(userId, client.guilds.cache.values(), product); // servidores dele entram sozinhos nas vagas livres
    const acc = licensing.userStatus(userId, product);
    return { ...acc, serverList: (acc.servers || []).map((id) => ({ id, name: client.guilds.cache.get(id)?.name || 'Servidor (bot fora dele)' })) };
  };

  /** Foto e nome atualizados: o que veio no login fica velho se a pessoa troca de avatar. */
  async function refreshUser(session) {
    const fresh = await client.users.fetch(session.user.id).catch(() => null);
    if (!fresh) return;
    session.user.avatarUrl = fresh.displayAvatarURL({ size: 128, extension: 'png' });
    session.user.globalName = fresh.globalName ?? session.user.globalName;
    session.user.username = fresh.username || session.user.username;
  }

  const withSubscriberName = (st) => (st.subscriberId ? { ...st, subscriberName: client.users.cache.get(st.subscriberId)?.username || null } : st);

  /** O que o painel mostra sobre como comprar/pegar key. */
  function salesInfo(session) {
    const st = licensing.settings();
    return {
      prices: st.prices,
      extraPrices: st.extraPrices,
      modPrices: st.modPrices,
      modExtraPrices: st.modExtraPrices,
      comboPrices: st.comboPrices,
      freeKeyEnabled: Boolean(st.freeKeyEnabled),
      freeKeyAvailableAt: session ? licensing.freeKeyAvailableAt(session.user.id) : 0,
      modFreeKeyAvailableAt: session ? licensing.freeKeyAvailableAt(session.user.id, 'mod') : 0,
    };
  }

  async function guildPayload(guild, session) {
    const state = storage.getGuildState(guild.id);
    const ld = state.lockdown;
    await Promise.all(state.config.trustedUserIds.map((id) => client.users.fetch(id).catch(() => null)));
    const execIds = [...new Set(state.incidents.slice(0, 60).map((i) => i.executorId).filter(Boolean))];
    await Promise.all(execIds.map((id) => client.users.fetch(id).catch(() => null)));

    return {
      guild: { id: guild.id, name: guild.name, iconUrl: guild.iconURL({ size: 128 }), memberCount: guild.memberCount },
      config: state.config,
      spec: CONFIG_SPEC,
      channels: [...guild.channels.cache.values()]
        .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .map((c) => ({ id: c.id, name: c.name, parent: c.parent?.name || null })),
      roles: [...guild.roles.cache.values()]
        .filter((r) => r.id !== guild.id && !r.managed)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({ id: r.id, name: r.name, color: r.hexColor })),
      trusted: state.config.trustedUserIds.map((id) => {
        const u = client.users.cache.get(id);
        return u ? { id, username: u.username, globalName: u.globalName, bot: u.bot, avatarUrl: u.displayAvatarURL({ size: 64 }) } : { id, username: null };
      }),
      lockdown: ld?.active
        ? { since: ld.since, reason: plainMentions(ld.reason, guild), auto: ld.auto, by: ld.byId ? plainMentions(`<@${ld.byId}>`, guild) : null, unlockAt: ld.unlockAt, blockedJoins: ld.blockedJoins || 0 }
        : null,
      health: botHealth(guild),
      backups: storage.listBackups(guild.id),
      recommendedBackupId: backup.bestBackup(guild.id)?.id || null,
      lastAttackAt: backup.lastAttackAt(guild.id),
      restoring: actions.isRestoring(guild.id),
      score: score(guild),
      access: { isOwner: access.isOwner(guild, session.user.id), canToggle: await access.canToggle(guild, session.user.id) },
      license: withSubscriberName(licensing.status(guild)),
      account: accountView(session.user.id),
      sales: salesInfo(session),
      lastRestore: lastRestore.get(guild.id) || null,
      activity: activityByDay(state.incidents, 14),
      observeUntil: observe.until(guild),
      canUndo: antiraid.isExempt(guild, session.user.id),
      incidents: state.incidents.slice(0, 60).map((i) => ({
        id: i.id,
        at: i.at,
        type: i.type,
        label: INCIDENT_INFO[i.type]?.label || i.type,
        meaning: (!i.observed && INCIDENT_INFO[i.type]?.meaning) || '',
        severity: i.severity,
        summary: plainMentions(i.summary, guild),
        executor: i.executorId ? plainMentions(`<@${i.executorId}>`, guild) : null,
        details: i.details.map((d) => plainMentions(d, guild)),
        actions: i.actions.map((a) => plainMentions(a, guild)),
        why: whyText(i, state.config),
        go: i.why ? `${i.why.section}/${i.why.key}` : null,
        canUndo: Boolean(i.undo?.length),
        undoneAt: i.undoneAt || null,
        observed: Boolean(i.observed),
      })),
    };
  }

  /** Incidentes por dia (fuso de Brasília) nos últimos `days` dias, separados por gravidade. */
  function activityByDay(incidents, days) {
    const key = (ms) => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);
    const out = [];
    const index = new Map();
    for (let i = days - 1; i >= 0; i--) {
      const row = { day: key(Date.now() - i * 86_400_000), low: 0, medium: 0, high: 0, critical: 0 };
      index.set(row.day, row);
      out.push(row);
    }
    for (const inc of incidents) {
      const row = index.get(key(inc.at));
      if (row && inc.severity in row) row[inc.severity] += 1;
    }
    return out;
  }

  // ------------------------------------------------------------------ catálogo de comandos
  const PERM_NAMES = {
    Administrator: 'Administrador', BanMembers: 'Banir membros', KickMembers: 'Expulsar membros', ModerateMembers: 'Castigar membros',
    ManageMessages: 'Gerenciar mensagens', ManageChannels: 'Gerenciar canais', ManageNicknames: 'Gerenciar apelidos',
    ManageRoles: 'Gerenciar cargos', MoveMembers: 'Mover membros',
  };
  const COMMAND_GROUPS = [
    ['Punições', ['ban', 'tempban', 'softban', 'unban', 'kick', 'timeout', 'untimeout']],
    ['Warns e casos', ['warn', 'warnings', 'delwarn', 'clearwarns', 'note', 'case', 'history', 'reason']],
    ['Mensagens e canais', ['clear', 'purge', 'slowmode', 'lock', 'unlock', 'hide', 'unhide', 'announce']],
    ['Membros', ['nick', 'role', 'voicekick', 'move']],
    ['Informações', ['userinfo', 'serverinfo', 'avatar', 'roleinfo', 'invites']],
  ];
  let catalogCache = null;
  function commandCatalog() {
    if (catalogCache) return catalogCache;
    const { PermissionsBitField } = require('discord.js');
    const permOf = (bits) => (bits ? new PermissionsBitField(BigInt(bits)).toArray().map((p) => PERM_NAMES[p] || p) : []);
    const optView = (o) => ({ name: o.name, description: o.description, required: Boolean(o.required), choices: (o.choices || []).map((c) => c.name) });
    const view = (c, product, group) => {
      const subs = (c.options || []).filter((o) => o.type === 1);
      const base = { product, group, perms: permOf(c.default_member_permissions) };
      if (subs.length) return subs.map((sc) => ({ ...base, name: `${c.name} ${sc.name}`, description: sc.description, options: (sc.options || []).map(optView) }));
      return [{ ...base, name: c.name, description: c.description, options: (c.options || []).map(optView) }];
    };
    const out = [];
    for (const c of require('../commands').buildCommands().map((x) => x.toJSON())) out.push(...view(c, 'security', c.name === 'backup' ? 'Backups' : 'Proteção'));
    const mod = require('../mod/commands').buildModCommands().map((x) => x.toJSON());
    const extra = feat.all().filter((d) => d.commands).flatMap((d) => d.commands().map((c) => [d, c.toJSON()]));
    for (const [group, names] of COMMAND_GROUPS) for (const n of names) { const c = mod.find((x) => x.name === n); if (c) out.push(...view(c, 'mod', group)); }
    for (const c of mod) if (!COMMAND_GROUPS.some(([, ns]) => ns.includes(c.name))) out.push(...view(c, 'mod', 'Outros'));
    for (const [d, c] of extra) out.push(...view(c, 'mod', d.name));
    catalogCache = out;
    return out;
  }

  // ------------------------------------------------------------------ VANTIS Mod
  const modConfig = require('../mod/config');
  const modCases = require('../mod/cases');
  const modEvents = require('../mod/events');
  const modAi = require('../mod/ai');
  const modAppeals = require('../mod/appeals');
  const modInvites = require('../mod/invites');
  const modRules = require('../mod/rules');
  const modHistory = require('../mod/history');
  const feat = require('../mod/feat');
  const { canManage } = require('../mod/feat/staff');
  // o Hub mostra as etapas de warns já juntas, venham da lista nova ou das opções antigas
  const modView = (mod) => ({ ...mod, warnSteps: modConfig.stepsOf(mod) });
  const modSpecView = Object.fromEntries(Object.entries(modConfig.MOD_SPEC).map(([id, g]) => [id, { ...g, options: g.options.filter((o) => !o.hidden) }]));
  const modAutomod = require('../mod/automod');
  const modStats = require('../mod/stats');

  const channelList = (guild) => [...guild.channels.cache.values()]
    .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
    .sort((a, b) => a.rawPosition - b.rawPosition)
    .map((c) => ({ id: c.id, name: c.name, parent: c.parent?.name || null }));
  /** Canais de voz e categorias, para as funções que precisam. */
  const otherChannels = (guild) => [...guild.channels.cache.values()].filter((c) => [ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildCategory].includes(c.type)).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name, kind: c.type === ChannelType.GuildCategory ? 'category' : 'voice' }));
  const roleList = (guild) => [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name, color: r.hexColor }));

  /** Caso para o Hub (com nomes, quando o bot conhece a pessoa). */
  const caseView = (c) => ({
    ...c,
    label: modCases.TYPES[c.type]?.label || c.type,
    userName: client.users.cache.get(c.userId)?.username || c.userTag || null,
    modName: c.auto ? 'automático' : client.users.cache.get(c.modId)?.username || null,
  });

  /** Mensagens, aparência, respostas automáticas e configuração com um clique. */
  async function customApi(req, res, guild, rest, method, body, session, modOnly = false) {
    const modOn = licensing.isActive(guild, 'mod');
    const products = [modOn && 'mod', !modOnly && licensing.isActive(guild) && 'security'].filter(Boolean);
    if (!products.length) return fail(res, 402, 'Este servidor não tem assinatura ativa.');
    const state = storage.getGuildState(guild.id);
    const ok = (what, extra = {}) => { console.log(`[personalizar] ${session.user.username}: ${what} em ${guild.name}`); return json(res, 200, { ok: true, ...extra }); };
    try {
      if (!rest.length && method === 'GET') {
        return json(res, 200, { ...messages.view(guild, products), products, replies: modOn ? replies.list(guild) : [], replyMax: replies.MAX, channels: channelList(guild), roles: roleList(guild), setup: autosetup.plan(guild), learned: modOn ? state.modLearn || {} : {} });
      }
      if (rest[0] === 'messages' && Object.hasOwn(messages.CATALOG, rest[1] || '')) {
        if (!products.includes(messages.CATALOG[rest[1]].product)) return fail(res, 402, 'Esta mensagem é de um produto que o servidor não tem.');
        if (rest[2] === 'test' && method === 'POST') {
          const out = messages.sample(guild, session.user, body);
          const user = await client.users.fetch(session.user.id);
          try { await user.send(out); } catch { return fail(res, 400, 'Não consegui te mandar DM. Libere as mensagens diretas deste servidor.'); }
          return json(res, 200, { ok: true });
        }
        if (rest.length === 2 && method === 'PUT') return ok(`mudou a mensagem ${rest[1]}`, { custom: messages.set(guild, rest[1], body) });
        if (rest.length === 2 && method === 'DELETE') { messages.reset(guild, rest[1]); return ok(`voltou a mensagem ${rest[1]} ao padrão`); }
      }
      if (rest[0] === 'style' && method === 'PUT') return ok('mudou a aparência', { style: messages.setStyle(guild, body) });
      if (rest[0] === 'setup' && method === 'POST') return ok('usou a configuração com um clique', await autosetup.run(guild, session.user.id));
      if (modOn && rest[0] === 'replies') {
        if (!rest[1] && method === 'POST') return ok('criou uma resposta', { reply: replies.create(guild, body) });
        if (rest[1] && method === 'PUT') return ok('mudou uma resposta', { reply: replies.update(guild, rest[1], body) });
        if (rest[1] && method === 'DELETE') { replies.remove(guild, rest[1]); return ok('apagou uma resposta'); }
      }
      if (modOn && rest[0] === 'learned' && method === 'DELETE') { state.modLearn = {}; storage.saveGuildState(guild.id); return ok('zerou o aprendizado'); }
    } catch (e) {
      return fail(res, 400, e.message);
    }
    return fail(res, 404, 'Rota não encontrada');
  }

  async function modApi(req, res, guild, rest, method, body, session) {
    const state = storage.getGuildState(guild.id);
    const active = licensing.isActive(guild, 'mod');
    // GET /api/guilds/:id/mod — tudo da área do Mod
    if (!rest.length && method === 'GET') {
      const base = {
        product: 'mod',
        conflicts: conflicts.list(guild),
        guild: { id: guild.id, name: guild.name, iconUrl: guild.iconURL({ size: 128 }), memberCount: guild.memberCount },
        license: withSubscriberName(licensing.status(guild, 'mod')),
        account: accountView(session.user.id, 'mod'),
        sales: salesInfo(session),
      };
      if (!active) return json(res, 200, { ...base, locked: true });
      const mod = modConfig.getMod(state);
      const day = Date.now() - 86_400_000;
      const all = modCases.cases(state);
      const hits = state.modHits || [];
      return json(res, 200, {
        ...base,
        locked: false,
        mod: modView(mod),
        spec: modSpecView,
        rulesOn: modRules.list(guild).filter((r) => r.on).length,
        presets: Object.fromEntries(Object.entries(modConfig.PRESETS).map(([id, p]) => [id, { label: p.label, text: p.text }])),
        aiAvailable: modAi.available(),
        channels: channelList(guild),
        roles: roleList(guild),
        features: feat.view(guild).features.map(({ id, group, name, desc, icon, on, always, commands, items }) => ({ id, group, name, desc, icon, on, always, commands, n: items.length })),
        featureGroups: feat.view(guild).groups,
        stats: {
          cases24h: all.filter((c) => c.at >= day).length,
          warnsActive: all.filter((c) => c.type === 'warn' && c.active).length,
          automod24h: hits.filter((h) => h.at >= day).length,
          tempBans: (state.modTempBans || []).length,
          totalCases: all.length,
        },
        cases: all.slice(0, 100).map(caseView),
        hits: hits.slice(0, 50),
        appeals: modAppeals.forStaff(guild).map((a) => ({ ...a, username: client.users.cache.get(a.userId)?.username || a.username, modName: a.case && !a.case.auto ? client.users.cache.get(a.case.modId)?.username || null : null, decidedByName: a.decidedBy ? client.users.cache.get(a.decidedBy)?.username || null : null })),
      });
    }
    if (!active) return fail(res, 402, 'Este servidor não tem o VANTIS Mod. Ative uma key do Mod no Hub, em seu perfil → Assinatura.');

    // GET /api/guilds/:id/mod/stats?days=7|30|90 — quem moderou, o quê e quando
    if (rest[0] === 'stats' && method === 'GET') {
      const out = modStats.staffStats(state, new URL(req.url, baseUrl).searchParams.get('days'));
      for (const m of out.staff.slice(0, 50)) m.username = (await client.users.fetch(m.id).catch(() => null))?.username || null;
      return json(res, 200, out);
    }
    // POST /api/guilds/:id/mod/appeals/:n/accept|deny {answer} — responde um recurso
    if (rest[0] === 'appeals' && /^\d+$/.test(rest[1] || '') && ['accept', 'deny'].includes(rest[2]) && method === 'POST') {
      try {
        await modAppeals.decide(guild, rest[1], { accept: rest[2] === 'accept', byId: session.user.id, answer: body.answer });
        return json(res, 200, { ok: true });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }

    // PATCH /api/guilds/:id/mod — altera a configuração do Mod
    if (!rest.length && method === 'PATCH') {
      try {
        const changed = modHistory.change(guild, session.user, () => modConfig.updateMod(state, body));
        if (changed.includes('invEnabled') && modConfig.getMod(state).invEnabled) modInvites.load(guild);
        if (changed.length) {
          storage.saveGuildState(guild.id);
          console.log(`[mod] ${session.user.username} alterou ${changed.join(', ')} em ${guild.name}`);
        }
        return json(res, 200, { ok: true, changed: changed.length, mod: modView(modConfig.getMod(state)) });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // POST /api/guilds/:id/mod/preset {name} — aplica um pacote pronto (leve, equilibrado, rígido)
    if (rest[0] === 'preset' && method === 'POST') {
      try {
        const changed = modHistory.change(guild, session.user, () => modConfig.applyPreset(state, String(body.name || '')));
        storage.saveGuildState(guild.id);
        console.log(`[mod] ${session.user.username} aplicou o pacote ${body.name} em ${guild.name}`);
        return json(res, 200, { ok: true, changed: changed.length, mod: modView(modConfig.getMod(state)) });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // /api/guilds/:id/mod/rules — regras montadas pela equipe
    if (rest[0] === 'rules') {
      const send = (extra = {}) => json(res, 200, { rules: modRules.list(guild), ...extra });
      const copy = (id) => { const r = modRules.find(guild, id); return r ? JSON.parse(JSON.stringify(r)) : null; };
      const log = (what, id, before) => { console.log(`[regras] ${session.user.username}: ${what} em ${guild.name}`); modHistory.record(guild, session.user, what, { rule: { id, before } }); };
      try {
        if (!rest[1] && method === 'GET') return send({ catalog: modRules.catalog() });
        if (!rest[1] && method === 'POST') { const r = modRules.create(guild, body); log(`Criou a regra ${r.name}`, r.id, null); return send(); }
        if (rest[1] === 'order' && method === 'PUT') { modRules.reorder(guild, body.ids); return send(); }
        if (rest[1] === 'test' && method === 'POST') return json(res, 200, modRules.preview(guild, body.rule, body.text, modAutomod.tools));
        if (rest[1] && method === 'PUT') { const before = copy(rest[1]); const r = modRules.update(guild, rest[1], body); log(`Mudou a regra ${r.name}`, r.id, before); return send(); }
        if (rest[1] && method === 'DELETE') { const before = copy(rest[1]); modRules.remove(guild, rest[1]); log(`Apagou a regra ${before.name}`, rest[1], before); return send(); }
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // /api/guilds/:id/mod/history — quem mudou o quê; export e import da configuração
    // /api/guilds/:id/mod/member — busca e ficha de um membro
    if (rest[0] === 'member') {
      const full = await isAdmin(guild, session.user.id);
      const id = rest[1];
      try {
        if (!id && method === 'GET') {
          const q = new URL(req.url, baseUrl).searchParams.get('q') || '';
          const { rows, partial } = await whitelist.list(guild, client, { type: 'people', q });
          return json(res, 200, { partial, rows: rows.slice(0, 20).map(({ id: uid, name, username, avatarUrl, inServer }) => ({ id: uid, name, username, avatarUrl, inServer })) });
        }
        if (!SNOWFLAKE.test(id || '')) return fail(res, 400, 'ID inválido.');
        const read = async () => { const x = await modMember.file(guild, id, { security: full && licensing.isActive(guild) }); return { ...x, alerts: x.alerts.map((a) => ({ ...a, label: INCIDENT_INFO[a.type]?.label || a.type })) }; };
        if (!rest[2] && method === 'GET') return json(res, 200, await read());
        if (rest[2] === 'notes' && method === 'POST') { modMember.note(guild, id, session.user, body.text); return json(res, 200, await read()); }
      } catch (e) { return fail(res, 400, e.message); }
      return fail(res, 404, 'Rota não encontrada');
    }
    if (rest[0] === 'history') {
      try {
        if (!rest[1] && method === 'GET') return json(res, 200, { history: modHistory.view(guild) });
        if (/^\d+$/.test(rest[1] || '') && rest[2] === 'undo' && method === 'POST') { modHistory.undo(guild, session.user, rest[1]); return json(res, 200, { history: modHistory.view(guild) }); }
        if (rest[1] === 'export' && method === 'GET') return send(res, 200, JSON.stringify(modHistory.exportAll(guild), null, 1), undefined, { 'Content-Disposition': `attachment; filename="vantis-mod-${guild.id}.json"` });
        if (rest[1] === 'import' && method === 'POST') return json(res, 200, modHistory.importAll(guild, session.user, body));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // /api/guilds/:id/mod/invites — ranking, prêmios e nomes dos convites
    if (rest[0] === 'invites') {
      const names = (v) => {
        const ids = new Set([...v.ranking, ...v.month].map((r) => r.id).concat(v.recent.flatMap((p) => [p.id, p.by]), v.codes.map((c) => c.by)).filter(Boolean));
        return Object.fromEntries([...ids].map((id) => [id, client.users.cache.get(id)?.username || null]).filter(([, n]) => n));
      };
      const send = async (extra = {}) => { const v = await modInvites.view(guild); return json(res, 200, { ...v, ...extra, names: names(v) }); };
      const did = (what) => console.log(`[convites] ${session.user.username} ${what} em ${guild.name}`);
      try {
        if (!rest[1] && method === 'GET') return await send();
        if (rest[1] === 'rewards' && method === 'PUT') { modInvites.setRewards(guild, body.rewards); did('mudou os prêmios'); const given = await modInvites.syncAll(guild); return await send({ given }); }
        if (rest[1] === 'label' && method === 'PUT') { modInvites.setLabel(guild, body.code, body.label); return await send(); }
        if (rest[1] === 'bonus' && method === 'POST') { await modInvites.addBonus(guild, String(body.userId || ''), body.amount); did('deu bônus'); return await send(); }
        if (rest[1] === 'import' && method === 'POST') { const imported = await modInvites.importUses(guild); did('importou os usos'); return await send({ imported }); }
        if (rest[1] === 'reset' && method === 'POST') { modInvites.reset(guild); did('zerou os convites'); return await send(); }
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // /api/guilds/:id/mod/features — as funções: opções, itens e o que cada uma mostra
    if (rest[0] === 'features') {
      const [, id, part, itemId, action] = rest;
      const u = session.user;
      const all = async (extra = {}) => json(res, 200, { ...feat.view(guild), channels: channelList(guild), others: otherChannels(guild), roles: roleList(guild), style: messages.style(guild), ...extra });
      const what = (t) => console.log(`[funções] ${u.username} ${t} ${id} em ${guild.name}`);
      try {
        if (!id && method === 'GET') return await all();
        const def = feat.get(id);
        if (!def) return fail(res, 404, 'Função não encontrada.');
        if (def.adminOnly && method !== 'GET' && !(await isAdmin(guild, u.id))) return fail(res, 403, 'Só administradores mudam esta função.');
        if (part === 'panel' && method === 'GET') {
          const out = await feat.panel(guild, id, Object.fromEntries(new URL(req.url, baseUrl).searchParams));
          const ids = [...new Set(JSON.stringify(out).match(/"\d{17,20}"/g) || [])].map((x) => x.slice(1, -1));
          return json(res, 200, { ...out, names: Object.fromEntries(ids.map((x) => [x, client.users.cache.get(x)?.username]).filter(([, n]) => n)) });
        }
        if (part === 'on' && method === 'PUT') { await feat.setOn(guild, id, body.on === true, u); what(body.on ? 'ligou' : 'desligou'); return await all(); }
        if (part === 'cfg' && method === 'PUT') { await feat.setCfg(guild, id, body, u); what('mudou'); return await all(); }
        if (part === 'action' && method === 'POST') { const r = await feat.featAction(guild, id, itemId, u, body); what(`usou ${itemId} em`); return await all({ message: r?.message }); }
        if (part === 'items') {
          if (!itemId && method === 'POST') { const it = await feat.saveItem(guild, id, null, body, u); what('criou um item em'); return await all({ created: it.id }); }
          if (itemId && !action && method === 'PUT') { await feat.saveItem(guild, id, itemId, body, u); what('mudou um item de'); return await all(); }
          if (itemId && !action && method === 'DELETE') { await feat.removeItem(guild, id, itemId, u); what('apagou um item de'); return await all(); }
          if (itemId && action === 'on' && method === 'PUT') { await feat.toggleItem(guild, id, itemId, body.on === true, u); return await all(); }
          if (itemId && action && method === 'POST') { const r = await feat.itemAction(guild, id, itemId, action, u, body); what(`usou ${action} em`); return await all({ message: r?.message }); }
        }
      } catch (e) {
        return fail(res, 400, e.message);
      }
      return fail(res, 404, 'Rota não encontrada');
    }
    // POST /api/guilds/:id/mod/verify-panel — publica a mensagem com o botão "Verificar"
    if (rest[0] === 'verify-panel' && method === 'POST') {
      try {
        await modEvents.postVerifyPanel(guild);
        return json(res, 200, { ok: true });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // POST /api/guilds/:id/mod/cases/:n/revoke — o warn deixa de contar
    if (rest[0] === 'cases' && /^\d+$/.test(rest[1] || '') && rest[2] === 'revoke' && method === 'POST') {
      const c = modCases.cases(state).find((x) => x.id === Number(rest[1]));
      if (!c) return fail(res, 404, 'Caso não encontrado.');
      if (c.type !== 'warn') return fail(res, 400, 'Só warns podem ser anulados.');
      c.active = false;
      storage.saveGuildState(guild.id);
      return json(res, 200, { ok: true, case: caseView(c) });
    }
    return fail(res, 404, 'Rota não encontrada');
  }

  // ------------------------------------------------------------------ OAuth
  const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)[\w\-/#?=&.]*$/.test(n) && n.length < 200 ? n : '/');

  function login(res, reqUrl) {
    const next = safeNext(reqUrl?.searchParams.get('next'));
    const state = crypto.randomBytes(16).toString('hex');
    pendingStates.set(state, Date.now() + 10 * 60_000);
    const url = new URL('https://discord.com/oauth2/authorize');
    url.searchParams.set('client_id', client.user.id);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'identify');
    url.searchParams.set('state', state);
    // "trocar": mostra a tela do Discord com a conta que vai entrar (lá dá para trocar de conta)
    url.searchParams.set('prompt', reqUrl?.searchParams.get('trocar') ? 'consent' : 'none');
    redirect(res, url.toString(), [cookie('vs_state', state, 600), cookie('vs_next', encodeURIComponent(next), 600)]);
  }

  async function callback(req, res, url) {
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const cookieState = parseCookies(req).vs_state;
    if (url.searchParams.get('error')) return redirect(res, '/?erro=cancelado');
    if (!code || !state || state !== cookieState || !pendingStates.has(state)) return redirect(res, '/?erro=estado');
    pendingStates.delete(state);

    const tokenRes = await fetch('https://discord.com/api/v10/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: client.user.id, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
    });
    if (!tokenRes.ok) {
      console.warn(`[dashboard] Falha no login OAuth (${tokenRes.status}): ${await tokenRes.text().catch(() => '')}`);
      return redirect(res, '/?erro=oauth');
    }
    const token = await tokenRes.json();
    const meRes = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } });
    if (!meRes.ok) return redirect(res, '/?erro=oauth');
    const me = await meRes.json();

    const sid = crypto.randomBytes(32).toString('hex');
    sessions.set(sid, {
      user: { id: me.id, username: me.username, globalName: me.global_name, avatarUrl: avatarUrl(me) },
      expires: Date.now() + SESSION_TTL,
    });
    const next = safeNext(decodeURIComponent(parseCookies(req).vs_next || '/'));
    redirect(res, next, [cookie('vs_session', sid, SESSION_TTL / 1000), cookie('vs_state', '', 0), cookie('vs_next', '', 0)]);
  }

  // ------------------------------------------------------------------ API
  async function api(req, res, url, session) {
    const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
    const method = req.method;

    if (parts[1] === 'me' && method === 'GET') {
      await refreshUser(session);
      const guilds = [];
      const alerts = [];
      const weekAgo = Date.now() - 7 * 86_400_000;
      for (const g of client.guilds.cache.values()) {
        if (await isAdmin(g, session.user.id)) {
          guilds.push({ id: g.id, name: g.name, iconUrl: g.iconURL({ size: 128 }), memberCount: g.memberCount, lockdown: lockdown.isActive(g.id), license: licensing.status(g), modLicense: licensing.status(g, 'mod') });
          // Alertas recentes de todos os servidores da pessoa (resumo do Hub).
          for (const i of storage.getGuildState(g.id).incidents || []) {
            if (i.at < weekAgo) break;
            if (i.severity === 'high' || i.severity === 'critical') {
              alerts.push({ guildId: g.id, guildName: g.name, at: i.at, severity: i.severity, label: INCIDENT_INFO[i.type]?.label || i.type });
            }
          }
        } else if (feat.active(g, 'acesso') && canManage(g, await g.members.fetch(session.user.id).catch(() => null))) {
          guilds.push({ id: g.id, name: g.name, iconUrl: g.iconURL({ size: 128 }), memberCount: g.memberCount, lockdown: false, license: licensing.status(g), modLicense: licensing.status(g, 'mod'), modOnly: true });
        } else if (await access.canToggle(g, session.user.id)) {
          // Autorizado pelo dono, sem ser admin: só vê a tela de ligar/desligar a proteção.
          guilds.push({ id: g.id, name: g.name, iconUrl: g.iconURL({ size: 128 }), memberCount: g.memberCount, lockdown: lockdown.isActive(g.id), license: licensing.status(g), modLicense: licensing.status(g, 'mod'), limited: true });
        }
      }
      alerts.sort((x, y) => y.at - x.at);
      return json(res, 200, {
        user: session.user,
        guilds,
        alerts: alerts.slice(0, 5),
        botName: BOT_NAME,
        botAvatar: client.user.displayAvatarURL({ size: 128 }),
        inviteUrl: `https://discord.com/oauth2/authorize?client_id=${client.user.id}&scope=bot%20applications.commands&permissions=8`,
        isOwner: licensing.canManagePayments(session.user.id, session.user.username), // mostra a aba Pagamento
        account: accountView(session.user.id),
        modAccount: accountView(session.user.id, 'mod'),
        sales: salesInfo(session),
        storeEnabled: store.enabled(),
        modLaunched: Boolean(licensing.settings().modLaunched),
      });
    }

    // Assinatura da CONTA (aba Assinatura, no menu do perfil): não depende de servidor.
    if (parts[1] === 'account' && method === 'POST') {
      const by = session.user.id;
      const body = await readBody(req);
      const product = licensing.productOf(body.product);
      const both = () => ({ account: accountView(by), modAccount: accountView(by, 'mod') });
      // POST /api/account/redeem {code} — o produto vem da própria key
      if (parts[2] === 'redeem') {
        try {
          const lic = licensing.redeem(null, body.code, by);
          console.log(`[assinatura] ${session.user.username} ativou uma key (${lic.activatedProduct}) pela aba Assinatura`);
          return json(res, 200, { ok: true, product: lic.activatedProduct, ...both() });
        } catch (e) {
          return fail(res, 400, e.message);
        }
      }
      // POST /api/account/release {guildId, product}
      if (parts[2] === 'release') {
        if (!licensing.releaseServer(by, String(body.guildId || ''), product)) return fail(res, 400, 'Esse servidor não usa uma vaga da sua conta.');
        return json(res, 200, { ok: true, ...both() });
      }
      // POST /api/account/cancel {product} — encerra a assinatura daquele produto agora (sem reembolso)
      if (parts[2] === 'cancel') {
        if (licensing.isBotOwner(by)) return fail(res, 400, 'Você é dono do bot: não há plano para cancelar.');
        if (!licensing.userStatus(by, product).active) return fail(res, 400, 'Sua conta não tem plano ativo desse produto.');
        licensing.cancelUser(by, by, product);
        console.log(`[assinatura] ${session.user.username} cancelou a assinatura (${product})`);
        return json(res, 200, { ok: true, ...both() });
      }
      return fail(res, 404, 'Rota não encontrada');
    }

    // GET /api/member — o que cada servidor sabe da própria pessoa
    if (parts[1] === 'member' && method === 'GET') {
      const servers = [];
      for (const g of client.guilds.cache.values()) {
        const s = modMember.self(g, await g.members.fetch(session.user.id).catch(() => null), session.user.id);
        if (s) servers.push(s);
      }
      return json(res, 200, { servers: servers.sort((a, b) => a.name.localeCompare(b.name)) });
    }

    // GET /api/appeals — minhas punições que aceitam recurso  |  POST {guildId, caseId, text}
    if (parts[1] === 'appeals' && !parts[2]) {
      if (method === 'GET') {
        const cases = [...client.guilds.cache.values()].flatMap((g) => modAppeals.mine(g, session.user.id));
        return json(res, 200, { cases: cases.sort((a, b) => b.at - a.at) });
      }
      if (method === 'POST') {
        const body = await readBody(req);
        const g = client.guilds.cache.get(String(body.guildId || ''));
        if (!g) return fail(res, 404, 'Servidor não encontrado.');
        try {
          await modAppeals.submit(g, { userId: session.user.id, username: session.user.username, caseId: body.caseId, text: body.text });
          return json(res, 200, { ok: true });
        } catch (e) {
          return fail(res, 400, e.message);
        }
      }
    }

    // GET /api/commands — todos os comandos do bot, para a página Comandos do Hub
    if (parts[1] === 'commands' && method === 'GET') return json(res, 200, { commands: commandCatalog() });

    // POST /api/freekey/start — começa o passo do link com anúncio
    if (parts[1] === 'freekey' && parts[2] === 'start' && method === 'POST') {
      const st = licensing.settings();
      const body = await readBody(req).catch(() => ({}));
      const product = licensing.productOf(body.product);
      if (!st.freeKeyEnabled) return fail(res, 400, 'A key grátis está desativada no momento.');
      const acc = licensing.userStatus(session.user.id, product);
      if (acc.owner || (acc.active && acc.plan !== 'free')) return fail(res, 400, 'Sua conta já tem plano ativo desse produto; a key grátis não é necessária.');
      const next = licensing.freeKeyAvailableAt(session.user.id, product);
      if (Date.now() < next) return fail(res, 429, `Você já pegou uma key grátis desse produto. A próxima fica disponível em ${new Date(next).toLocaleString('pt-BR')}.`);
      checkpoints.set(session.id, { at: Date.now(), product });
      return json(res, 200, { url: licensing.freeKeyUrl() });
    }

    if (parts[1] === 'owner') return ownerApi(req, res, parts.slice(2), session);
    if (parts[1] === 'store') return storeApi(req, res, url, parts.slice(2), session);

    if (parts[1] !== 'guilds' || !SNOWFLAKE.test(parts[2] || '')) return fail(res, 404, 'Rota não encontrada');
    const guild = client.guilds.cache.get(parts[2]);
    if (!guild) return fail(res, 404, 'O bot não está nesse servidor');
    if (!(await isAdmin(guild, session.user.id))) {
      // cargo com acesso ao Mod: só a área do Mod e as mensagens. Importar e apagar em massa continua com administradores.
      const area = parts[3]; const member = ['mod', 'custom'].includes(area) ? await guild.members.fetch(session.user.id).catch(() => null) : null;
      if (member && canManage(guild, member) && !(parts[4] === 'history' && parts[5] === 'import') && !(parts[4] === 'history' && parts[6] === 'undo') && parts[4] !== 'setup') {
        const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req, 512_000);
        return area === 'custom' ? customApi(req, res, guild, parts.slice(4), req.method, body, session, true) : modApi(req, res, guild, parts.slice(4), req.method, body, session);
      }
      if (await access.canToggle(guild, session.user.id)) return limitedApi(req, res, guild, parts.slice(3), session);
      return fail(res, 403, 'Você precisa ser administrador desse servidor');
    }

    const rest = parts.slice(3);
    const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req, 512_000);
    const by = session.user.id;

    // GET /api/guilds/:id
    if (!rest.length && method === 'GET') {
      // Sem assinatura: o painel só mostra a tela de assinatura.
      if (!licensing.isActive(guild)) {
        return json(res, 200, {
          locked: true,
          guild: { id: guild.id, name: guild.name, iconUrl: guild.iconURL({ size: 128 }), memberCount: guild.memberCount },
          license: withSubscriberName(licensing.status(guild)),
          account: accountView(session.user.id),
          sales: salesInfo(session),
          lockdown: lockdown.isActive(guild.id),
        });
      }
      return json(res, 200, await guildPayload(guild, session));
    }

    // POST /api/guilds/:id/license/assign — usa uma vaga da conta neste servidor
    if (rest[0] === 'license' && rest[1] === 'assign' && method === 'POST') {
      try {
        licensing.assignServer(by, guild);
        return json(res, 200, { ok: true, license: withSubscriberName(licensing.status(guild)), account: accountView(by) });
      } catch (e) {
        return json(res, 400, { error: e.message, code: e.code || null });
      }
    }
    // POST /api/guilds/:id/license/release — libera a vaga deste servidor (ou de outro: {guildId})
    if (rest[0] === 'license' && rest[1] === 'release' && method === 'POST') {
      const target = String(body.guildId || guild.id);
      if (!licensing.releaseServer(by, target)) return fail(res, 400, 'Esse servidor não usa uma vaga da sua conta.');
      return json(res, 200, { ok: true, license: withSubscriberName(licensing.status(guild)), account: accountView(by) });
    }

    // POST /api/guilds/:id/license/cancel — o próprio cliente cancela o plano (encerra agora, sem reembolso)
    if (rest[0] === 'license' && rest[1] === 'cancel' && method === 'POST') {
      const st = licensing.status(guild);
      if (st.owner) return fail(res, 400, 'Este servidor é liberado pelo dono do bot; não há plano para cancelar.');
      if (!st.active) return fail(res, 400, 'Este servidor não tem plano ativo.');
      if (st.via === 'account' && st.subscriberId !== by) {
        const who = client.users.cache.get(st.subscriberId)?.username || st.subscriberId;
        return fail(res, 403, `Este servidor está coberto pela assinatura de @${who}. Só essa pessoa pode cancelar.`);
      }
      if (st.via === 'account') licensing.cancelUser(by, by);
      else licensing.cancel(guild.id, by);
      console.log(`[assinatura] ${session.user.username} cancelou o plano (${st.via === 'account' ? 'conta' : guild.name})`);
      return json(res, 200, { ok: true, license: licensing.status(guild) });
    }

    // POST /api/guilds/:id/license  — ativa uma key
    if (rest[0] === 'license' && !rest[1] && method === 'POST') {
      try {
        licensing.redeem(guild, body.code, by);
        console.log(`[assinatura] ${session.user.username} ativou uma key em ${guild.name}`);
        return json(res, 200, { ok: true, license: licensing.status(guild), account: accountView(by) });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }

    // ---------------------------------------------------------------- VANTIS Mod (assinatura própria)
    if (rest[0] === 'custom') return customApi(req, res, guild, rest.slice(1), method, body, session);
    // GET /api/guilds/:id/whitelist — membros e bots do servidor. Vale para o Anti-raid e para o Mod.
    if (rest[0] === 'whitelist' && method === 'GET' && (licensing.isActive(guild) || licensing.isActive(guild, 'mod'))) {
      return json(res, 200, { ...(await whitelist.list(guild, client, Object.fromEntries(url.searchParams))), canEdit: access.isOwner(guild, by) });
    }

    // PUT /api/guilds/:id/whitelist/auto — bots verificados entram sozinhos (só o Owner)
    if (rest[0] === 'whitelist' && rest[1] === 'auto' && method === 'PUT' && (licensing.isActive(guild) || licensing.isActive(guild, 'mod'))) {
      if (!access.isOwner(guild, by)) return fail(res, 403, 'Só o Owner do Servidor pode mudar a whitelist.');
      const on = body.on === true; const st = storage.getGuildState(guild.id);
      if (st.config.whitelistVerified !== on) {
        st.config.whitelistVerified = on; storage.saveGuildState(guild.id);
        access.recordOwnerAction(guild, by, `<@${by}> ${on ? 'ligou' : 'desligou'} a entrada automática de bots verificados na whitelist.`).catch(() => {});
      }
      return json(res, 200, { ok: true });
    }

    // /api/guilds/:id/copy — copiar a configuração de outro servidor meu
    if (rest[0] === 'copy') {
      const products = (g) => ({ security: licensing.isActive(g), mod: licensing.isActive(g, 'mod') });
      const here = products(guild);
      if (!here.security && !here.mod) return fail(res, 402, 'Este servidor não tem assinatura ativa.');
      if (method === 'GET') {
        const servers = [];
        for (const g of client.guilds.cache.values()) if (g.id !== guild.id && (await isAdmin(g, by))) { const p = products(g); if ((p.security && here.security) || (p.mod && here.mod)) servers.push({ id: g.id, name: g.name, security: p.security && here.security, mod: p.mod && here.mod }); }
        return json(res, 200, { servers, last: copy.last(guild) });
      }
      try {
        if (rest[1] === 'undo' && method === 'POST') { copy.undo(guild, session.user); return json(res, 200, { ok: true }); }
        if (!rest[1] && method === 'POST') {
          const from = client.guilds.cache.get(String(body.from || ''));
          if (!from || !(await isAdmin(from, by))) return fail(res, 403, 'Você precisa ser administrador dos dois servidores.');
          const p = products(from);
          const parts = { security: body.security === true && p.security && here.security, mod: body.mod === true && p.mod && here.mod };
          console.log(`[copiar] ${session.user.username}: ${from.name} → ${guild.name}`);
          return json(res, 200, copy.run(from, guild, session.user, parts));
        }
      } catch (e) { return fail(res, 400, e.message); }
    }

    if (rest[0] === 'mod') return modApi(req, res, guild, rest.slice(1), method, body, session);

    // Sem assinatura, só dá para ativar key e destrancar o servidor.
    if (!licensing.isActive(guild) && !(rest[0] === 'unlock' && method === 'POST') && !(rest[0] === 'trusted' && licensing.isActive(guild, 'mod'))) {
      return fail(res, 402, 'Este servidor não tem assinatura ativa. Ative uma key no Hub, em seu perfil → Assinatura.');
    }

    // /api/guilds/:id/alerts — quais alertas EU quero por DM
    if (rest[0] === 'alerts') {
      const view = () => ({ pref: alertprefs.get(guild, by), owner: access.isOwner(guild, by) });
      if (method === 'GET') return json(res, 200, view());
      if (method === 'PUT') { try { alertprefs.set(guild, by, body); } catch (e) { return fail(res, 400, e.message); } return json(res, 200, view()); }
    }

    // POST /api/guilds/:id/undo — foi engano: devolve o que o alerta tirou
    if (rest[0] === 'undo' && method === 'POST') {
      if (!antiraid.isExempt(guild, by)) return fail(res, 403, 'Só o Owner do Servidor e quem está na whitelist podem desfazer.');
      try { return json(res, 200, await antiraid.undoIncident(guild, String(body.id || ''), by)); } catch (e) { return fail(res, 400, e.message); }
    }

    // POST /api/guilds/:id/observe — modo de observação (0 = encerrar)
    if (rest[0] === 'observe' && method === 'POST') {
      const days = Number(body.days);
      if (days === 0) {
        if (observe.stop(guild)) access.recordOwnerAction(guild, by, `<@${by}> encerrou o modo de observação. A proteção completa está ligada.`).catch(() => {});
        return json(res, 200, { observeUntil: null });
      }
      if (!(await access.canToggle(guild, by))) return fail(res, 403, 'Só o Owner do Servidor, ou quem ele autorizou, pode ligar o modo de observação.');
      try { observe.start(guild, days); } catch (e) { return fail(res, 400, e.message); }
      access.recordOwnerAction(guild, by, `<@${by}> ligou o modo de observação por ${days} dias. Até lá o VANTIS só avisa e não age.`).catch(() => {});
      return json(res, 200, { observeUntil: observe.until(guild) });
    }

    // PATCH /api/guilds/:id/config
    if (rest[0] === 'config' && method === 'PATCH') {
      const denied = await access.denyConfig(guild, body, by);
      if (denied) return fail(res, 403, denied);
      const { changes, errors } = actions.applyConfig(guild, body, by);
      if (errors.length) return json(res, 400, { error: errors.join('\n'), errors });
      if (changes.length) console.log(`[dashboard] ${session.user.username} alterou ${changes.map((c) => c.spec.key).join(', ')} em ${guild.name}`);
      return json(res, 200, { changed: changes.length, config: storage.getGuildState(guild.id).config, score: score(guild) });
    }

    // POST /api/guilds/:id/trusted  |  DELETE /api/guilds/:id/trusted/:userId
    if (rest[0] === 'trusted') {
      if (!access.isOwner(guild, by)) return fail(res, 403, 'Só o Owner do Servidor pode mudar a whitelist.');
      const userId = method === 'DELETE' ? rest[1] : String(body.userId || '').trim();
      if (!SNOWFLAKE.test(userId || '')) return fail(res, 400, 'ID de usuário inválido. Ele tem 17 a 20 dígitos.');
      if (method === 'POST') {
        const user = await client.users.fetch(userId).catch(() => null);
        if (!user) return fail(res, 404, 'Nenhum usuário do Discord com esse ID.');
        if (actions.setTrusted(guild, userId, true)) access.recordOwnerAction(guild, by, `<@${by}> adicionou <@${userId}> à whitelist.`).catch(() => {});
        return json(res, 200, { ok: true });
      }
      if (method === 'DELETE') {
        if (actions.setTrusted(guild, userId, false)) access.recordOwnerAction(guild, by, `<@${by}> tirou <@${userId}> da whitelist.`).catch(() => {});
        return json(res, 200, { ok: true });
      }
    }

    // GET|PATCH /api/guilds/:id/access  |  POST|DELETE /api/guilds/:id/access/:userId — cargos autorizados
    if (rest[0] === 'access') {
      if (!access.isOwner(guild, by)) return fail(res, 403, 'Só o Owner do Servidor pode escolher quem liga e desliga a proteção.');
      try {
        if (rest.length === 1 && method === 'PATCH') await access.setRoles(guild, body.roleIds, by);
        else if (rest[1] && SNOWFLAKE.test(rest[1]) && method === 'POST') await access.confirm(guild, rest[1], by);
        else if (rest[1] && SNOWFLAKE.test(rest[1]) && method === 'DELETE') await access.revoke(guild, rest[1], by);
        else if (rest.length !== 1 || method !== 'GET') return fail(res, 404, 'Rota não encontrada');
      } catch (e) {
        return fail(res, 400, e.message);
      }
      return json(res, 200, await access.view(guild));
    }

    // POST /api/guilds/:id/lockdown | /unlock
    if (rest[0] === 'lockdown' && method === 'POST') {
      const reason = String(body.reason || '').trim().slice(0, 300) || 'Bloqueio manual pelo dashboard';
      const durationMin = Math.max(0, Math.min(10080, parseInt(body.durationMin, 10) || 0));
      const r = await actions.startLockdown(guild, { reason, durationMin, byId: by });
      if (r.already) return fail(res, 409, 'O servidor já está em bloqueio.');
      return json(res, 200, { ok: true, actions: r.actions });
    }
    if (rest[0] === 'unlock' && method === 'POST') {
      const r = await actions.endLockdown(guild, { byId: by });
      if (r.notActive) return fail(res, 409, 'O servidor não está em bloqueio.');
      if (r.busy) return fail(res, 409, 'Ainda estou aplicando o bloqueio. Tente de novo em alguns segundos.');
      return json(res, 200, { ok: true, actions: r.actions });
    }

    // Backups
    if (rest[0] === 'backups') {
      if (rest.length === 1 && method === 'POST') {
        const name = String(body.name || '').trim().slice(0, 60) || undefined;
        const b = await backup.createBackup(guild, { name, auto: false, byId: by });
        return json(res, 200, { ok: true, id: b.id });
      }
      // POST /api/guilds/:id/backups/import {fromGuildId, backupId} — copia a estrutura de outro servidor
      if (rest[1] === 'import' && rest.length === 2 && method === 'POST') {
        if (!access.isOwner(guild, by)) return fail(res, 403, 'Só o Owner do Servidor pode trazer um backup de outro servidor.');
        const from = client.guilds.cache.get(String(body.fromGuildId || ''));
        if (!from || from.id === guild.id) return fail(res, 400, 'Escolha outro servidor.');
        if (!(await isAdmin(from, by))) return fail(res, 403, 'Você precisa ser administrador do servidor de origem.');
        if (!licensing.isActive(from)) return fail(res, 402, 'O servidor de origem não tem assinatura ativa.');
        const src = await storage.loadBackup(from.id, String(body.backupId || ''));
        if (!src) return fail(res, 404, 'Backup não encontrado.');
        const copy = await backup.importBackup(guild, src, { sourceName: from.name, byId: by });
        access.recordOwnerAction(guild, by, `<@${by}> trouxe um backup de **${from.name}**.`).catch(() => {});
        return json(res, 200, { ok: true, id: copy.id });
      }
      // GET /api/guilds/:id/backups — lista simples (para escolher a origem da cópia)
      if (rest.length === 1 && method === 'GET') return json(res, 200, { backups: storage.listBackups(guild.id).filter((b) => !b.safety) });
      const data = rest[1] && (await storage.loadBackup(guild.id, rest[1]));
      if (!data) return fail(res, 404, 'Backup não encontrado.');
      if (rest.length === 2 && method === 'DELETE') {
        if (!access.isOwner(guild, by)) return fail(res, 403, 'Só o Owner do Servidor pode apagar backups.');
        await storage.deleteBackup(guild.id, data.id);
        access.recordOwnerAction(guild, by, `<@${by}> apagou o backup \`${data.id}\` (**${data.name}**).`).catch(() => {});
        return json(res, 200, { ok: true });
      }
      // GET /api/guilds/:id/backups/:id/download — arquivo com a estrutura (sem mensagens)
      if (rest[2] === 'download' && method === 'GET') {
        return send(res, 200, JSON.stringify(data, null, 2), 'application/json; charset=utf-8', { 'Content-Disposition': `attachment; filename="vantis-backup-${data.id}.json"` });
      }
      if (rest[2] === 'plan' && method === 'POST') {
        const plan = await backup.planRestore(guild, data, { removeExtras: Boolean(body.removeExtras) });
        return json(res, 200, {
          backup: { id: data.id, name: data.name, createdAt: data.createdAt },
          missingRoles: plan.missingRoles.map((r) => r.name),
          missingCategories: plan.missingCategories.map((c) => c.name),
          missingChannels: plan.missingChannels.map((c) => c.name),
          extraChannels: plan.extraChannels.map((c) => c.name),
          extraRoles: plan.extraRoles.map((r) => r.name),
          lockdown: lockdown.isActive(guild.id),
          warnings: restoreWarningsPlain(guild, storage.listBackups(guild.id).find((b) => b.id === data.id) || data),
        });
      }
      if (rest[2] === 'restore' && method === 'POST') {
        if (actions.isRestoring(guild.id)) return fail(res, 409, 'Já existe uma restauração em andamento.');
        // Roda em segundo plano; o painel acompanha pelo campo "restoring".
        actions
          .runRestore(guild, data, { removeExtras: Boolean(body.removeExtras), byId: by })
          .then((out) => lastRestore.set(guild.id, { at: Date.now(), backupId: data.id, ok: !out.details?.length, actions: out.actions || [], details: out.details || [] }))
          .catch((e) => lastRestore.set(guild.id, { at: Date.now(), backupId: data.id, ok: false, error: errMsg(e), actions: [], details: [] }));
        return json(res, 202, { started: true });
      }
    }

    return fail(res, 404, 'Rota não encontrada');
  }

  /** Pessoa autorizada pelo dono que não é admin: só enxerga e muda o liga/desliga da proteção. */
  async function limitedApi(req, res, guild, rest, session) {
    const { config } = storage.getGuildState(guild.id);
    const active = licensing.isActive(guild);
    const view = () => ({
      locked: true,
      limited: true,
      guild: { id: guild.id, name: guild.name, iconUrl: guild.iconURL({ size: 128 }), memberCount: guild.memberCount },
      active,
      enabled: Boolean(config.enabled),
    });
    if (!rest.length && req.method === 'GET') return json(res, 200, view());
    if (rest[0] === 'config' && rest.length === 1 && req.method === 'PATCH') {
      if (!active) return fail(res, 402, 'Este servidor não tem assinatura ativa.');
      const body = await readBody(req);
      if (Object.keys(body || {}).length !== 1 || typeof body.enabled !== 'boolean') return fail(res, 403, 'Você só pode ligar ou desligar a proteção deste servidor.');
      actions.applyConfig(guild, { enabled: body.enabled }, session.user.id);
      return json(res, 200, view());
    }
    return fail(res, 403, 'Você só pode ligar ou desligar a proteção deste servidor.');
  }

  // ------------------------------------------------------------------ aba Pagamento (donos e quem cuida das vendas)
  async function ownerApi(req, res, rest, session) {
    if (!licensing.canManagePayments(session.user.id, session.user.username)) return fail(res, 403, 'Você não tem acesso à área de pagamento.');
    const method = req.method;
    const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req);

    // GET /api/owner — visão geral
    if (!rest.length && method === 'GET') {
      const guilds = [...client.guilds.cache.values()].map((g) => ({
        id: g.id,
        name: g.name,
        iconUrl: g.iconURL({ size: 64 }),
        memberCount: g.memberCount,
        ownerId: g.ownerId,
        license: licensing.status(g),
      }));
      guilds.sort((a, b) => Number(b.license.active) - Number(a.license.active) || a.name.localeCompare(b.name));
      const keys = licensing.listKeys().slice(0, 400).map((k) => ({
        ...k,
        redeemedGuildName: k.redeemedGuild ? client.guilds.cache.get(k.redeemedGuild)?.name || null : null,
      }));
      return json(res, 200, { guilds, keys, freeStats: licensing.freeKeyStats(), settings: licensing.settings(), plans: licensing.PLANS, orders: store.allOrders(200), sales: store.salesStats(), storeEnabled: store.enabled(),
        subscribers: await Promise.all([...licensing.subscribers('security'), ...licensing.subscribers('mod')].slice(0, 400).map(async (sub) => ({ ...sub, username: (await client.users.fetch(sub.userId).catch(() => null))?.username || null }))) });
    }

    // Cópias de segurança dos dados do bot: só os donos do bot (têm vendas e keys de todos)
    if (rest[0] === 'snapshots') {
      if (!licensing.isBotOwner(session.user.id)) return fail(res, 403, 'Só os donos do bot podem ver as cópias de segurança.');
      if (rest.length === 1 && method === 'GET') return json(res, 200, { snapshots: await snapshots.list(), keep: snapshots.KEEP });
      if (rest.length === 1 && method === 'POST') {
        await snapshots.create();
        return json(res, 200, { snapshots: await snapshots.list(), keep: snapshots.KEEP });
      }
      if (rest.length === 2 && method === 'GET') {
        const file = await snapshots.load(rest[1]);
        if (!file) return fail(res, 404, 'Cópia não encontrada.');
        console.log(`[cópia] ${session.user.username} baixou ${rest[1]}`);
        return send(res, 200, file, 'application/gzip', { 'Content-Disposition': `attachment; filename="vantis-${rest[1]}.json.gz"` });
      }
      return fail(res, 404, 'Rota não encontrada');
    }

    // POST /api/owner/keys — gera keys
    if (rest[0] === 'keys' && rest.length === 1 && method === 'POST') {
      try {
        const keys = licensing.createKeys({ plan: body.plan, days: body.days, quantity: body.quantity, note: body.note, createdBy: session.user.id, product: body.product || 'security' });
        console.log(`[assinatura] ${session.user.username} gerou ${keys.length} key(s) ${body.product || 'security'} ${body.plan}`);
        return json(res, 200, { keys });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }

    // POST /api/owner/users/:id/grant {days}  |  POST /api/owner/users/:id/cancel — assinatura de uma CONTA
    if (rest[0] === 'users' && SNOWFLAKE.test(rest[1] || '') && method === 'POST') {
      try {
        if (rest[2] === 'grant') licensing.grantUser(rest[1], body.days, session.user.id, 'custom', licensing.productOf(body.product));
        else if (rest[2] === 'cancel') licensing.cancelUser(rest[1], session.user.id, licensing.productOf(body.product));
        else if (rest[2] === 'unblock') store.clearPurchaseBlock(rest[1]); // volta a poder comprar antes das 2 semanas
        else return fail(res, 404, 'Rota não encontrada');
        return json(res, 200, { ok: true });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }

    // DELETE /api/owner/keys/:code — cancela uma key não usada
    if (rest[0] === 'keys' && rest[1] && method === 'DELETE') {
      try {
        licensing.revokeKey(decodeURIComponent(rest[1]));
        return json(res, 200, { ok: true });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }

    // POST /api/owner/guilds/:id/grant {days}  |  POST /api/owner/guilds/:id/cancel
    if (rest[0] === 'guilds' && SNOWFLAKE.test(rest[1] || '') && method === 'POST') {
      if (!client.guilds.cache.has(rest[1])) return fail(res, 404, 'O bot não está nesse servidor.');
      try {
        if (rest[2] === 'grant') licensing.grant(rest[1], body.days, session.user.id);
        else if (rest[2] === 'cancel') licensing.cancel(rest[1], session.user.id);
        else return fail(res, 404, 'Rota não encontrada');
        return json(res, 200, { ok: true });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }

    // PATCH /api/owner/settings
    if (rest[0] === 'settings' && method === 'PATCH') {
      try {
        return json(res, 200, { settings: licensing.updateSettings(body) });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }

    return fail(res, 404, 'Rota não encontrada');
  }

  // ------------------------------------------------------------------ página da key grátis
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function claimHtml(title, body) {
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>VANTIS · Key grátis</title><link rel="icon" href="/vantis.webp"><link rel="stylesheet" href="/vantis-base.css"><link rel="stylesheet" href="/styles.css"></head>
<body><main class="gate"><div class="gate-inner"><div class="gate-brand"><img class="brand-mark" src="/vantis.webp" alt=""><span>VANTIS</span></div>
<p class="tagline">security · key grátis</p><div class="gate-card"><h2>${esc(title)}</h2>${body}</div></div></main></body></html>`;
  }

  /**
   * Destino do link com anúncio. Só entrega a key se: a pessoa está logada, começou o passo pelo painel
   * (checkpoint desta sessão), passou o tempo mínimo e não pegou outra key nas últimas 24h.
   */
  function claimPage(req, res) {
    const session = getSession(req);
    const page = (status, title, body) => send(res, status, claimHtml(title, body), 'text/html; charset=utf-8');
    if (!session) return page(401, 'Entre no painel primeiro', '<p class="sub">Para pegar a key grátis, entre no painel com o Discord e clique em <strong>Pegar key grátis</strong>.</p><a class="btn block" href="/login">Entrar com Discord</a>');
    const cp = checkpoints.get(session.id);
    const min = licensing.settings().freeKeyMinSeconds * 1000;
    if (!cp || Date.now() - cp.at > 30 * 60_000) {
      return page(400, 'Comece pelo painel', '<p class="sub">Este link só funciona depois de clicar em <strong>Pegar key grátis</strong> no painel e passar pelo link de anúncio. Volte ao painel e tente de novo.</p><a class="btn block" href="/">Voltar ao painel</a>');
    }
    if (Date.now() - cp.at < min) {
      return page(400, 'Muito rápido', '<p class="sub">Você precisa concluir o link de anúncio antes de pegar a key. Volte ao painel e tente de novo.</p><a class="btn block" href="/">Voltar ao painel</a>');
    }
    checkpoints.delete(session.id);
    let key;
    try {
      key = licensing.claimFreeKey(session.user.id, cp.product || 'security');
    } catch (e) {
      return page(429, 'Não foi possível gerar a key', `<p class="sub">${esc(e.message)}</p><a class="btn block" href="/">Voltar ao painel</a>`);
    }
    console.log(`[assinatura] ${session.user.username} pegou uma key grátis (${cp.product || 'security'})`);
    return page(
      200,
      `Sua key grátis de 24h do ${cp.product === 'mod' ? 'VANTIS Mod' : 'VANTIS Security'}`,
      `<p class="sub">Copie a key abaixo e ative no Hub, em <strong>seu perfil → Assinatura</strong>. Ela vale 24h a partir de agora e é pessoal.</p>
<div class="key-box">${esc(key.code)}</div>
<a class="btn block" href="/#/ativar/${encodeURIComponent(key.code)}">Ativar na minha assinatura</a>
<p class="privacy-hint">Uma key grátis por conta a cada 24h. Para não depender disso, assine um plano. Ao ativar, você concorda com os <a href="/termos">Termos de uso</a>.</p>`,
    );
  }

  // ------------------------------------------------------------------ loja (Mercado Pago)
  /** Servidores em que a pessoa é admin e o bot está (para ativar o plano direto neles). */
  async function adminGuildsOf(userId) {
    const out = [];
    for (const g of client.guilds.cache.values()) {
      if (await isAdmin(g, userId)) out.push({ id: g.id, name: g.name, iconUrl: g.iconURL({ size: 64 }), license: licensing.status(g) });
    }
    return out;
  }

  async function storeApi(req, res, url, rest, session) {
    const method = req.method;
    // GET /api/store/me — servidores da pessoa e histórico de compras
    if (rest[0] === 'me' && method === 'GET') {
      await refreshUser(session);
      return json(res, 200, { user: session.user, account: accountView(session.user.id), modAccount: accountView(session.user.id, 'mod'), blockedUntil: store.purchaseBlockedUntil(session.user.id), guilds: await adminGuildsOf(session.user.id), orders: store.ordersOf(session.user.id) });
    }
    // POST /api/store/checkout {plan, guildId?}
    if (rest[0] === 'checkout' && method === 'POST') {
      const body = await readBody(req);
      if (licensing.isBotOwner(session.user.id)) return fail(res, 400, 'Você é dono do bot: seus servidores já funcionam sem plano.');
      const meta = store.planMeta(String(body.plan || ''));
      if (meta?.extra && !licensing.hasPaidPlan(session.user.id, meta.product)) {
        return fail(res, 400, `Servidor adicional do ${meta.product === 'mod' ? 'Mod' : 'Security'} só pode ser comprado com um plano pago ativo desse produto. A key grátis não conta. Compre um plano primeiro.`);
      }
      try {
        const out = await store.createCheckout({ user: session.user, plan: body.plan, baseUrl });
        return json(res, 200, out);
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // POST /api/store/orders/:id/refund — o comprador desiste da compra (até 7 dias)
    if (rest[0] === 'orders' && rest[1] && rest[2] === 'refund' && method === 'POST') {
      try {
        return json(res, 200, { order: await store.requestRefund(rest[1], session.user.id) });
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    // GET /api/store/orders/:id[?payment_id=] — situação do pedido (confere no Mercado Pago na volta do pagamento)
    if (rest[0] === 'orders' && rest[1] && method === 'GET') {
      let order = store.getOrder(rest[1], session.user.id);
      if (!order) return fail(res, 404, 'Pedido não encontrado.');
      if (order.status !== 'approved') {
        await store.refresh(rest[1], session.user.id).catch((e) => console.error('[loja] confirmação:', e.message));
        const pid = url.searchParams.get('payment_id') || url.searchParams.get('collection_id');
        if (pid && /^\d+$/.test(pid)) await store.confirmPayment(pid).catch((e) => console.error('[loja] confirmação:', e.message));
        order = store.getOrder(rest[1], session.user.id);
      }
      return json(res, 200, { order });
    }
    return fail(res, 404, 'Rota não encontrada');
  }

  /**
   * Aviso do Mercado Pago. Responde 200 rápido e confere o pagamento na API em seguida.
   * Formato (API de Orders): ?type=order&data.id=ORD...  (corpo {type:'order', action:'order.processed', data:{id}}).
   * Avisos antigos ?type=payment&data.id=123 continuam aceitos.
   */
  async function mercadoPagoWebhook(req, res, url) {
    if (req.method !== 'POST') return send(res, 405, 'Método não permitido', 'text/plain; charset=utf-8');
    let body = {};
    try {
      body = await readBody(req);
    } catch {
      /* corpo inválido: usa só a query */
    }
    const type = url.searchParams.get('type') || url.searchParams.get('topic') || body.type || body.topic;
    const id = url.searchParams.get('data.id') || body?.data?.id || (type === 'payment' ? url.searchParams.get('id') : null);
    const isOrder = type === 'order' || type === 'orders_v2';
    if ((type !== 'payment' && !isOrder) || !id) return json(res, 200, { ignored: true });
    if (!store.verifySignature(req.headers, id)) {
      console.warn('[loja] Webhook com assinatura inválida recusado');
      return fail(res, 401, 'assinatura inválida');
    }
    json(res, 200, { received: true });
    (isOrder ? store.confirmOrder(id) : store.confirmPayment(id)).catch((e) => console.error('[loja] webhook:', e.message));
  }

  // Reembolso: avisa o cliente (quando deu certo) e sempre os donos do bot.
  store.onRefund(async (kind, order, detail) => {
    const ui = require('../ui');
    const amount = `R$ ${Number(order.amount).toFixed(2).replace('.', ',')}`;
    const plan = store.PLAN_NAMES[order.plan];
    const dm = async (id, embed) => {
      const u = await client.users.fetch(id).catch(() => null);
      await u?.send({ embeds: [embed] }).catch(() => {});
    };
    if (kind === 'done') {
      await dm(order.userId, ui.base('Pagamento').setTitle('Reembolso confirmado')
        .setDescription(`O valor de **${amount}** (${plan}) foi devolvido pelo Mercado Pago, e o acesso desta compra foi encerrado. Você poderá comprar de novo depois de 2 semanas.`));
    }
    const title = { done: 'Compra reembolsada', failed: 'O Mercado Pago recusou um reembolso', unknown: 'Reembolso sem confirmação' }[kind];
    const text = {
      done: 'O valor foi devolvido e o acesso desta compra foi encerrado.',
      failed: 'Nada foi devolvido nem cancelado. Confira o saldo e o pedido no Mercado Pago.',
      unknown: 'O Mercado Pago não confirmou a devolução. Confira o pedido lá. O acesso continua ativo até a confirmação.',
    }[kind];
    const embed = ui.base('Vendas').setTitle(title).setDescription(text).addFields(...ui.row(
      ui.field('Cliente', `@${order.username}`), ui.field('Plano', plan), ui.field('Valor', amount)));
    if (detail) embed.addFields(ui.field('Detalhe', String(detail).slice(0, 300)));
    for (const id of licensing.owners()) await dm(id, embed);
  });

  // Entrega de pedido pago: ativa no servidor escolhido (se ainda for admin) e manda a key por DM.
  store.onApproved(async (order) => {
    let activated = false;
    try {
      // Retomada depois de uma queda: se a key já foi ativada nesta conta, não ativa de novo.
      if (!licensing.redeemedByUser(order.keyCode, order.userId)) licensing.redeem(null, order.keyCode, order.userId); // a key vale para a conta inteira
      activated = true;
    } catch (e) {
      console.warn(`[loja] Não ativei o pedido ${order.id} na conta: ${e.message}`);
    }
    const user = await client.users.fetch(order.userId).catch(() => null);
    if (user) {
      const ui = require('../ui');
      const meta = store.planMeta(order.plan) || { product: 'security', extra: order.plan.startsWith('extra_') };
      const extra = meta.extra;
      const productName = { security: 'VANTIS Security', mod: 'VANTIS Mod', combo: 'VANTIS Security + Mod' }[meta.product];
      const embed = ui
        .base('Pagamento')
        .setTitle('Pagamento aprovado')
        .setDescription(!activated
          ? 'Ative a key abaixo no Hub, em **seu perfil → Assinatura**.'
          : extra
            ? 'Sua assinatura ganhou **mais uma vaga de servidor**. Ela entra sozinha no próximo servidor seu sem proteção.'
            : meta.product === 'combo'
              ? 'O **Security** e o **Mod** já estão **ativos na sua conta**, cada um protegendo até **3 servidores**.'
              : 'O plano já está **ativo na sua conta** e protege até **3 servidores** em que você é Owner do Servidor ou administrador.')
        .addFields(
          ...ui.row(
            ui.field('Produto', `${productName}
-# ${store.PLAN_NAMES[order.plan]}`),
            ui.field('Duração', `${order.days} dias`),
            ui.field('Valor', `R$ ${Number(order.amount).toFixed(2).replace('.', ',')}`),
          ),
          ui.field('Sua key', `\`\`\`\n${order.keyCode}\n\`\`\``),
        );
      ui.footer(embed, `Pedido ${order.id.slice(0, 8).toUpperCase()}  ·  a key também fica no Hub, em seu perfil → Assinatura`);
      const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Abrir Hub').setStyle(ButtonStyle.Link).setURL(`${baseUrl}/#/assinatura`));
      // DM fechada ou falha no envio não pode desfazer a entrega: a key também fica na página da loja.
      try {
        await user.send({ embeds: [embed], components: [row] });
      } catch {
        /* sem DM */
      }
    }
    return activated;
  });


  // ------------------------------------------------------------------ router
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, baseUrl);

      if (req.method === 'GET' && STATIC[url.pathname]) {
        const a = asset(url.pathname);
        const fixed = a.v && url.searchParams.get('v') === a.v;
        const extra = { 'Cache-Control': fixed ? 'public, max-age=31536000, immutable' : 'no-cache', ETag: a.etag, Vary: 'Accept-Encoding' };
        if (String(req.headers['if-none-match'] || '').replace(/^W\//, '') === a.etag) { res.writeHead(304, { ...headers, ...extra }); return res.end(); }
        const accept = String(req.headers['accept-encoding'] || '');
        if (a.br && /\bbr\b/.test(accept)) return send(res, 200, a.br, a.type, { ...extra, 'Content-Encoding': 'br' });
        if (a.gz && /\bgzip\b/.test(accept)) return send(res, 200, a.gz, a.type, { ...extra, 'Content-Encoding': 'gzip' });
        return send(res, 200, a.body, a.type, extra);
      }
      if (req.method === 'GET' && url.pathname === '/login') return login(res, url);
      if (url.pathname === '/webhooks/mercadopago') return mercadoPagoWebhook(req, res, url);
      if (req.method === 'GET' && url.pathname === '/api/store/plans') {
        return json(res, 200, { enabled: store.enabled(), plans: store.plans(), loggedIn: Boolean(getSession(req)) });
      }
      if (req.method === 'GET' && url.pathname === '/callback') return await callback(req, res, url);
      // GET e HEAD (o UptimeRobot usa HEAD). 503 quando o bot está desconectado do Discord,
      // com 3 min de tolerância na inicialização para o deploy não ser marcado como falha.
      if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === '/health') {
        const ready = client.isReady();
        const ok = ready || process.uptime() < 180;
        return json(res, ok ? 200 : 503, { ok, ready, uptimeSec: Math.round(process.uptime()) });
      }
      if (req.method === 'GET' && url.pathname === '/status') return send(res, 200, status.html(client), 'text/html; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/api/status') return json(res, 200, status.report(client));
      if (req.method === 'GET' && url.pathname === '/key/claim') return claimPage(req, res);
      if (req.method === 'GET' && url.pathname === '/termos') return send(res, 200, termsHtml(), 'text/html; charset=utf-8');

      if (url.pathname === '/logout' && req.method === 'POST') {
        const id = parseCookies(req).vs_session;
        if (id) sessions.delete(id);
        return send(res, 200, { ok: true }, undefined, { 'Set-Cookie': cookie('vs_session', '', 0) });
      }

      if (url.pathname.startsWith('/api/')) {
        // Proteção CSRF: toda alteração precisa vir do próprio painel.
        if (req.method !== 'GET') {
          const reqOrigin = req.headers.origin;
          if (req.headers['x-requested-with'] !== 'vantis-dashboard' || (reqOrigin && reqOrigin !== origin)) {
            return fail(res, 403, 'Requisição recusada.');
          }
        }
        const session = getSession(req);
        if (!session) return fail(res, 401, 'Sessão expirada. Entre de novo.');
        if (!client.isReady()) return fail(res, 503, 'O bot ainda está conectando ao Discord.');
        return await api(req, res, url, session);
      }

      return send(res, 404, 'Não encontrado', 'text/plain; charset=utf-8');
    } catch (e) {
      console.error('[dashboard]', e);
      if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : `Erro interno: ${errMsg(e)}`);
    }
  });

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error(`[dashboard] A porta ${port} já está em uso. Defina outra em DASHBOARD_PORT no .env.`);
    else console.error('[dashboard]', e);
  });
  server.listen(port, host, () => {
    console.log(`[dashboard] Painel no ar em ${baseUrl}`);
    console.log(`[dashboard] Redirect cadastrado no Developer Portal deve ser exatamente: ${redirectUri}`);
  });
  return server;
}

module.exports = { startDashboard };
