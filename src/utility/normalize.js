'use strict';

/**
 * Exclusivo do servidor Normalize: filas de aposta (fora do painel), torneio, cargos de menção e /chamar.
 * Os comandos daqui só são registrados nesse servidor.
 */
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, MessageFlags } = require('discord.js');
const D = require('./data');
const Q = require('./qconfig');
const Qz = require('./queue');
const R = require('./roles');
const { truncate, errMsg, BOT_NAME } = require('../util');

const GUILD_IDS = new Set(['1575328405828796558', ...(process.env.BET_GUILD_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)]);
const allowed = (guild) => GUILD_IDS.has(guild?.id);

// O link do servidor privado NÃO fica no código (o repositório é público): é definido por /aposta campo:Link e fica no banco.
const CALL_COOLDOWN = 10 * 60_000;

// Cargos de menção. `staff`: só a equipe chama.
const CALLS = {
  spar: { role: 'Spar', emoji: '⚔️', text: 'chamou para um spar' },
  queue: { role: 'Queue', emoji: '🎮', text: 'está chamando para a queue' },
  aposta: { role: 'Apostas', emoji: '🎲', text: 'está chamando para uma aposta' },
  torneio: { role: 'Torneio', emoji: '🏆', text: 'avisou sobre o torneio', staff: true },
  evento: { role: 'Eventos', emoji: '🎉', text: 'avisou sobre um evento', staff: true },
  aviso: { role: 'Avisos', emoji: '📢', text: 'publicou um aviso', staff: true },
};

// Categorias: usa a que já existe com esse nome.
const CATEGORIES = { bets: 'Apostas', tours: 'Torneio' };
const BET_SIZES = [3, 4];
const TOUR_SIZES = [2, 3, 4];

// Canais. `cat`: só vale o canal dentro dessa categoria (há outros "2v2" no servidor). `also`: outro nome aceito. `quiet`: só o bot e a equipe escrevem. `call`: onde as chamadas daquele tipo aparecem.
const CHANNELS = [
  { key: 'cargos', name: 'pegar-cargos', also: 'pings', quiet: true },
  { key: 'spar', name: 'spar', call: 'spar' },
  { key: 'torneio', name: 'torneio', under: 'tours', call: 'torneio' },
  { key: 'evento', name: 'eventos', call: 'evento', quiet: true },
  { key: 'aviso', name: 'avisos', call: 'aviso', quiet: true },
  { key: 'aposta', name: 'apostas-chat', also: 'apostas', under: 'bets', call: 'aposta' },
  ...BET_SIZES.map((n) => ({ key: `bet${n}`, name: `⊱⧽${n}v${n}`, label: `Apostas › ${n}v${n}`, cat: 'bets', quiet: true })),
  { key: 'betres', name: 'resultados-apostas', under: 'bets', quiet: true },
  ...TOUR_SIZES.map((n) => ({ key: `tour${n}`, name: `⊱⧽${n}v${n}`, label: `Torneio › ${n}v${n}`, cat: 'tours', quiet: true })),
];

const betCfg = (n, res) => ({
  name: `Aposta ${n}v${n}`, teamSize: n, numTeams: 2, statsName: 'apostas', title: `Aposta ${n}v${n}`,
  description: '**{atual}/{total}** na fila\nClique em Entrar e escolha quantos pontos apostar.',
  joinLabel: 'Apostar e entrar', readyMode: 'button', readySeconds: 300, teamModes: ['balanced', 'captains', 'random'],
  betOn: true, betMode: 'entry', betSource: 'points', betMin: 10, betMax: 0, betMatch: true, betShow: true, pointsStart: 1000, mmrOn: true, leaderboardSort: 'pts', leaderboardLine: '**{pos}.** {jogador} · {pontos} pontos · {v}V {d}D', resultsChannelId: res,
});
const tourCfg = (n) => ({ name: `Torneio ${n}v${n}`, teamSize: n, numTeams: 2, title: `Torneio ${n}v${n}`, tourOn: true, tourAuto: true, tourSizes: [String(n)], tourMinTeams: 4, tourMaxPlayers: n * 16, tourWaitMinutes: 10, tourName: 'Torneio {numero} · {modalidade}', afkMinutes: 0, resetMinutes: 0, tourFormat: 'single', tourThird: true, tourBestOf: 1, readyMode: 'button', readySeconds: 300, description: '**{atual}/{total}** inscritos\nComeça com pelo menos 4 times.' });

function buildCommands() {
  const cmd = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d).setDMPermission(false);
  return [
    cmd('montar', 'Criar canais, cargos de menção e filas do Normalize').setDefaultMemberPermissions(P.Administrator)
      .addBooleanOption((o) => o.setName('confirmar').setDescription('Sem isto, só mostra o que seria criado'))
      .addChannelOption((o) => o.setName('canal_queue').setDescription('Canal que já existe para chamar na queue').addChannelTypes(ChannelType.GuildText)).toJSON(),
    cmd('aposta', 'Ajustar as filas de aposta').setDefaultMemberPermissions(P.Administrator)
      .addStringOption((o) => o.setName('campo').setDescription('O que mudar').setRequired(true).addChoices(
        { name: 'Aposta mínima', value: 'betMin' }, { name: 'Aposta máxima (0: sem limite)', value: 'betMax' }, { name: 'Valor fixo (0: cada um escolhe)', value: 'betEntryFixed' },
        { name: 'Pontos iniciais', value: 'pointsStart' }, { name: 'Link do servidor privado', value: 'link' }, { name: 'Igualar os times (sim/não)', value: 'betMatch' }, { name: 'Ligar apostas (sim/não)', value: 'betOn' }))
      .addStringOption((o) => o.setName('valor').setDescription('Novo valor').setRequired(true).setMaxLength(300)).toJSON(),
    cmd('chamar', 'Marcar quem quer jogar')
      .addStringOption((o) => o.setName('tipo').setDescription('Quem chamar').setRequired(true).addChoices(...Object.entries(CALLS).map(([value, c]) => ({ name: `${c.role}${c.staff ? ' (equipe)' : ''}`, value }))))
      .addStringOption((o) => o.setName('mensagem').setDescription('Opcional').setMaxLength(300)).toJSON(),
  ];
}
const COMMANDS = new Set(['montar', 'aposta', 'chamar']);

const state = (guild) => (D.data(guild.id).normalize ??= { channels: {}, roles: {}, queues: {}, panel: null, calls: {} });
const save = (guild) => D.save(guild.id);

// O nome no Discord pode ter enfeites ("⚔️・spar"): compara só as letras e números.
const plain = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
function findCategory(guild, key) {
  const known = guild.channels.cache.get(state(guild).cats?.[key]);
  return known || guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && plain(c.name) === plain(CATEGORIES[key])) || null;
}
function findChannel(guild, spec) {
  const known = guild.channels.cache.get(state(guild).channels[spec.key]);
  if (known) return known;
  const parent = spec.cat ? findCategory(guild, spec.cat) : null;
  if (spec.cat && !parent) return null;
  const by = (name) => name && guild.channels.cache.find((c) => c.type === ChannelType.GuildText && plain(c.name) === plain(name) && (!spec.cat || c.parentId === parent.id));
  return by(spec.name) || by(spec.also) || null;
}
function findRole(guild, key) {
  const known = guild.roles.cache.get(state(guild).roles[key]);
  return known || guild.roles.cache.find((r) => !r.managed && r.id !== guild.id && plain(r.name) === plain(CALLS[key].role)) || null;
}

/** O que falta criar e o que já existe. */
function plan(guild) {
  const s = state(guild);
  const tell = (found, name) => `${found ? 'já existe' : '**criar**'}: ${name}`;
  return [
    '**Cargos de menção**', ...Object.entries(CALLS).map(([k, c]) => tell(findRole(guild, k), c.role)),
    '**Canais**', ...CHANNELS.map((c) => { const f = findChannel(guild, c); return tell(f, c.label || (f ? `#${f.name}` : `#${c.name}`)); }),
    '**Filas**', ...[...BET_SIZES.map((n) => [`bet${n}`, `Aposta ${n}v${n}`]), ...TOUR_SIZES.map((n) => [`tour${n}`, `Torneio ${n}v${n}`])].map(([k, n]) => tell(Qz.getQueue(guild.id, s.queues[k]), n)),
    '**Painel de cargos**', tell(R.list(guild.id).some((p) => p.id === s.panel), 'em #pegar-cargos'),
  ].join('\n');
}

let running = false;
/** Cria só o que falta. Pode rodar de novo sem duplicar nada. */
async function setup(guild, { queueChannelId = null } = {}) {
  if (running) throw new Error('A montagem já está em andamento.');
  running = true;
  const s = state(guild);
  const done = [];
  const failed = [];
  const step = async (name, fn) => { try { if (await fn()) done.push(name); } catch (e) { failed.push(`${name}: ${errMsg(e)}`); } };
  const reason = `${BOT_NAME}: montagem do Normalize`;
  try {
    for (const [key, c] of Object.entries(CALLS)) {
      await step(`cargo ${c.role}`, async () => {
        let role = findRole(guild, key);
        const fresh = !role;
        // sem permissões e sem menção livre: só o /chamar marca, com intervalo
        if (fresh) role = await guild.roles.create({ name: c.role, permissions: [], mentionable: false, reason });
        s.roles[key] = role.id; save(guild);
        return fresh;
      });
    }
    const missing = CHANNELS.filter((c) => !findChannel(guild, c));
    s.cats ??= {};
    let parent = guild.channels.cache.get(s.category);
    for (const [key, name] of Object.entries(CATEGORIES)) {
      if (!missing.some((c) => (c.cat || c.under) === key)) continue;
      await step(`categoria ${name}`, async () => {
        let cat = findCategory(guild, key);
        const fresh = !cat;
        if (fresh) cat = await guild.channels.create({ name, type: ChannelType.GuildCategory, reason });
        s.cats[key] = cat.id; save(guild);
        return fresh;
      });
    }
    if (missing.some((c) => !c.cat && !c.under) && !parent) await step('categoria', async () => { parent = await guild.channels.create({ name: 'VANTIS', type: ChannelType.GuildCategory, reason }); s.category = parent.id; save(guild); return true; });
    for (const c of CHANNELS) {
      await step(`canal ${c.label || `#${c.name}`}`, async () => {
        let ch = findChannel(guild, c);
        const fresh = !ch;
        if (fresh) {
          if (c.cat && !findCategory(guild, c.cat)) throw new Error('a categoria não foi criada');
          ch = await guild.channels.create({ name: c.name, type: ChannelType.GuildText, parent: ((c.cat || c.under) ? findCategory(guild, c.cat || c.under) : parent)?.id || null, reason,
            permissionOverwrites: c.quiet ? [{ id: guild.id, type: 0, deny: P.SendMessages | P.CreatePublicThreads | P.CreatePrivateThreads, allow: 0n }, { id: guild.client.user.id, type: 1, allow: P.ViewChannel | P.SendMessages | P.EmbedLinks, deny: 0n }] : undefined });
        }
        s.channels[c.key] = ch.id; save(guild);
        return fresh;
      });
    }
    if (queueChannelId) { s.channels.queue = queueChannelId; save(guild); }
    const queue = (key, chKey, cfg) => step(`fila ${cfg.name}`, async () => {
      if (Qz.getQueue(guild.id, s.queues[key])) return false;
      if (!s.channels[chKey]) throw new Error('o canal não foi criado');
      const q = await Qz.createQueue(guild, { channelId: s.channels[chKey], name: cfg.name, teamSize: cfg.teamSize, numTeams: cfg.numTeams });
      s.queues[key] = q.id; save(guild);
      Q.update(q.cfg, cfg, guild, D.roleProblem);
      await Qz.configChanged(guild, q);
      return true;
    });
    for (const n of BET_SIZES) await queue(`bet${n}`, `bet${n}`, betCfg(n, s.channels.betres || null));
    for (const n of TOUR_SIZES) await queue(`tour${n}`, `tour${n}`, tourCfg(n));
    await step('painel de cargos', async () => {
      const keys = Object.keys(CALLS).filter((k) => s.roles[k]);
      let p = R.list(guild.id).find((x) => x.id === s.panel);
      const fresh = !p;
      if (fresh) {
        p = R.saveNew(guild, { ...R.DEFAULT, name: 'Cargos de menção', channelId: s.channels.cargos, title: 'Escolha o que quer ser avisado', description: 'Clique para pegar. Clique de novo para tirar.\n\n{lista}',
          options: keys.map((k) => ({ roleId: s.roles[k], emoji: CALLS[k].emoji, label: CALLS[k].role, style: 'Secondary' })) });
        s.panel = p.id; save(guild);
      }
      if (fresh || !p.messageId) await R.publish(guild, p.id);
      return fresh;
    });
  } finally {
    running = false;
  }
  return { done, failed };
}

const yes = (t) => { const v = plain(t); if (['sim', 's', 'ligado', 'true'].includes(v)) return true; if (['nao', 'n', 'desligado', 'false'].includes(v)) return false; throw new Error('Responda sim ou não.'); };
/** Muda um ajuste nas duas filas de aposta. Confere as duas antes de mudar qualquer uma. */
async function adjust(guild, field, raw) {
  const s = state(guild);
  const bets = BET_SIZES.map((n) => `bet${n}`);
  const keys = field === 'link' ? [...bets, ...TOUR_SIZES.map((n) => `tour${n}`)] : bets; // o link vale também para o torneio
  const list = keys.map((k) => Qz.getQueue(guild.id, s.queues[k])).filter(Boolean);
  if (!list.length) throw new Error('As filas de aposta ainda não existem. Use /montar.');
  let patch;
  if (field === 'link') { const url = raw.trim(); if (!Q.isUrl(url)) throw new Error('Use um link que comece com https://'); patch = { details: `**PS LINK:** ${url}` }; } else if (field === 'betMatch' || field === 'betOn') patch = { [field]: yes(raw) };
  else patch = { [field]: Number(String(raw).replace(/\./g, '')) };
  for (const q of list) Q.update(structuredClone(q.cfg), patch, guild, D.roleProblem);
  for (const q of list) { Q.update(q.cfg, patch, guild, D.roleProblem); await Qz.configChanged(guild, q); }
  return list.length;
}

const staffCan = (member) => member.permissions?.has(P.Administrator) || member.permissions?.has(P.ManageChannels) || member.permissions?.has(P.ManageMessages);
async function call(guild, member, type, message, now = Date.now()) {
  const c = CALLS[type];
  const s = state(guild);
  if (!c) throw new Error('Tipo inválido.');
  if (c.staff && !staffCan(member)) throw new Error('Só a equipe pode chamar este cargo.');
  const role = guild.roles.cache.get(s.roles[type]);
  const ch = guild.channels.cache.get(s.channels[type]);
  if (!role || !ch) throw new Error(type === 'queue' && role ? 'Falta escolher o canal da queue: use /montar com canal_queue.' : 'O cargo ou o canal ainda não existe. Peça para um administrador usar /montar.');
  if (type === 'aviso' || type === 'evento' ? !ch.send : false) throw new Error('O canal não aceita mensagens.');
  const left = CALL_COOLDOWN - (now - (s.calls[type] || 0));
  if (left > 0 && !member.permissions?.has(P.Administrator)) throw new Error(`Este cargo foi chamado há pouco. Tente de novo em ${Math.ceil(left / 60_000)} min.`);
  const before = s.calls[type];
  s.calls[type] = now; // marca antes de enviar: dois comandos juntos não chamam duas vezes
  save(guild);
  try {
    await ch.send({ content: truncate(`<@&${role.id}> <@${member.id}> ${c.text}.${message ? `\n> ${message.replace(/\s+/g, ' ')}` : ''}`, 1900), allowedMentions: { roles: [role.id], users: [] } });
  } catch (e) {
    s.calls[type] = before; save(guild);
    throw new Error(`Não consegui enviar: ${errMsg(e)}`);
  }
  return ch.id;
}

async function handle(interaction) {
  const { guild, member, options: o, commandName } = interaction;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (content) => interaction.editReply({ content: truncate(content, 1900), allowedMentions: { parse: [] } });
  if (!allowed(guild)) return say('Este comando não existe neste servidor.');
  if (!D.active(guild)) return say('O VANTIS Mod não está ativo neste servidor.');
  try {
    if (commandName === 'chamar') return say(`Chamada enviada em <#${await call(guild, member, o.getString('tipo', true), o.getString('mensagem'))}>.`);
    if (!member.permissions?.has(P.Administrator) && guild.ownerId !== member.id) return say('Só administradores podem usar este comando.');
    if (commandName === 'montar') {
      if (!o.getBoolean('confirmar')) return say(`Isto é só uma prévia. Nada foi criado.\n\n${plan(guild)}\n\nPara criar, use **/montar confirmar:True**.`);
      const r = await setup(guild, { queueChannelId: o.getChannel('canal_queue')?.id });
      return say(`${r.done.length ? `Criado:\n${r.done.map((x) => `- ${x}`).join('\n')}` : 'Nada novo para criar.'}\n\nFalta o link do servidor privado? Use **/aposta campo:Link**.${r.failed.length ? `\n\nNão deu certo:\n${r.failed.map((x) => `- ${x}`).join('\n')}` : ''}`);
    }
    const n = await adjust(guild, o.getString('campo', true), o.getString('valor', true));
    return say(`Pronto: ${n} fila(s) atualizada(s).`);
  } catch (e) {
    return say(e.message);
  }
}

module.exports = { GUILD_IDS, allowed, buildCommands, COMMANDS, handle, plan, setup, adjust, call, CALLS, CHANNELS, state };
