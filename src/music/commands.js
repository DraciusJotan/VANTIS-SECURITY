'use strict';

/**
 * Comandos de música do VANTIS (grátis em todos os servidores).
 * /play /search /nowplaying /queue /skip /back /pause /resume /stop /loop /shuffle
 * /remove /move /clear /jump /volume /seek /playlist
 */
const { SlashCommandBuilder, MessageFlags, ActionRowBuilder, StringSelectMenuBuilder, ComponentType } = require('discord.js');
const storage = require('../storage');
const ui = require('../ui');
const { truncate, errMsg } = require('../util');
const player = require('./player');
const sources = require('./sources');
const panel = require('./panel');
const { LOOP_MODES } = require('./queue');

const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const MAX_SAVED = 25;       // playlists salvas por servidor
const LOOP_LABEL = { off: 'desligado', track: 'faixa', queue: 'fila' };

function buildMusicCommands() {
  const cmd = (name, desc) => new SlashCommandBuilder().setName(name).setDescription(desc).setDMPermission(false);
  const posOpt = (o, name, desc) => o.setName(name).setDescription(desc).setRequired(true).setMinValue(1);
  return [
    cmd('play', 'Tocar uma música ou playlist (nome ou link do YouTube/Spotify/SoundCloud)')
      .addStringOption((o) => o.setName('busca').setDescription('Nome da música ou link').setRequired(true))
      .addBooleanOption((o) => o.setName('agora').setDescription('Colocar na frente da fila')),
    cmd('search', 'Procurar no YouTube e escolher da lista')
      .addStringOption((o) => o.setName('termo').setDescription('O que procurar').setRequired(true)),
    cmd('nowplaying', 'Ver a música que está tocando'),
    cmd('queue', 'Ver a fila').addIntegerOption((o) => o.setName('pagina').setDescription('Página da fila').setMinValue(1)),
    cmd('skip', 'Pular a música atual').addIntegerOption((o) => o.setName('quantas').setDescription('Quantas pular').setMinValue(1).setMaxValue(50)),
    cmd('back', 'Voltar para a música anterior'),
    cmd('pause', 'Pausar'),
    cmd('resume', 'Retomar'),
    cmd('stop', 'Parar, limpar a fila e sair do canal'),
    cmd('loop', 'Repetir').addStringOption((o) => o.setName('modo').setDescription('O que repetir').setRequired(true)
      .addChoices({ name: 'Desligado', value: 'off' }, { name: 'Faixa atual', value: 'track' }, { name: 'Fila toda', value: 'queue' })),
    cmd('shuffle', 'Embaralhar a fila'),
    cmd('remove', 'Tirar uma música da fila pela posição').addIntegerOption((o) => posOpt(o, 'posicao', 'Posição na fila')),
    cmd('moverfila', 'Mudar uma música de lugar na fila')
      .addIntegerOption((o) => posOpt(o, 'de', 'Posição atual')).addIntegerOption((o) => posOpt(o, 'para', 'Nova posição')),
    cmd('limparfila', 'Limpar a fila (sem parar a música atual)'),
    cmd('jump', 'Pular direto para uma posição da fila').addIntegerOption((o) => posOpt(o, 'posicao', 'Posição na fila')),
    cmd('volume', 'Ajustar o volume (0 a 100)').addIntegerOption((o) => o.setName('nivel').setDescription('0 a 100').setRequired(true).setMinValue(0).setMaxValue(100)),
    cmd('seek', 'Ir para um ponto da música (ex.: 1:30)').addStringOption((o) => o.setName('tempo').setDescription('Ex.: 90, 1:30, 2m10s').setRequired(true)),
    new SlashCommandBuilder().setName('playlist').setDescription('Playlists salvas do servidor').setDMPermission(false)
      .addSubcommand((s) => s.setName('salvar').setDescription('Salvar a fila atual com um nome').addStringOption((o) => o.setName('nome').setDescription('Nome da playlist').setRequired(true).setMaxLength(60)))
      .addSubcommand((s) => s.setName('tocar').setDescription('Carregar uma playlist salva').addStringOption((o) => o.setName('nome').setDescription('Nome da playlist').setRequired(true)))
      .addSubcommand((s) => s.setName('lista').setDescription('Ver as playlists salvas'))
      .addSubcommand((s) => s.setName('apagar').setDescription('Apagar uma playlist salva').addStringOption((o) => o.setName('nome').setDescription('Nome da playlist').setRequired(true))),
  ];
}

const MUSIC_COMMANDS = new Set(buildMusicCommands().map((c) => c.name));

// ---- helpers ----
const reply = (i, embed, extra = {}) => (i.deferred || i.replied ? i.editReply({ embeds: [embed], ...extra }) : i.reply({ embeds: [embed], ...extra }));
const fail = (i, title, desc, hint) => reply(i, ui.error(title, desc, hint), i.deferred || i.replied ? {} : EPHEMERAL);
const voiceOf = (interaction) => interaction.member?.voice?.channel || null;
const fmtDur = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60; return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(x).padStart(2, '0')}`; };

function parseTime(text) {
  const t = String(text || '').trim();
  if (/^\d+$/.test(t)) return Number(t);
  if (/^\d{1,2}:\d{2}$/.test(t)) { const [m, s] = t.split(':').map(Number); return m * 60 + s; }
  let total = 0; const re = /(\d+)\s*([hms])/gi; let m;
  while ((m = re.exec(t))) total += Number(m[1]) * ({ h: 3600, m: 60, s: 1 }[m[2].toLowerCase()]);
  return total || null;
}

/** Garante que quem chamou está num canal de voz com o bot (ou pode entrar). Devolve o canal ou responde erro. */
function requireVoice(interaction) {
  const vc = voiceOf(interaction);
  if (!vc) { fail(interaction, 'Entre num canal de voz', 'Você precisa estar num canal de voz para usar a música.'); return null; }
  const perms = vc.permissionsFor(interaction.guild.members.me);
  if (!perms?.has('Connect') || !perms?.has('Speak')) { fail(interaction, 'Sem permissão no canal', `Não tenho permissão para **entrar e falar** em **${vc.name}**.`); return null; }
  return vc;
}

/** Para controles: exige um player ativo e que a pessoa esteja no mesmo canal. Devolve o player ou null. */
function requireSamePlayer(interaction) {
  const gp = player.get(interaction.guildId);
  if (!gp) { fail(interaction, 'Nada tocando', 'Não há música tocando neste servidor.'); return null; }
  const vc = voiceOf(interaction);
  if (!vc || vc.id !== gp.voiceChannelId) { fail(interaction, 'Entre no canal', 'Você precisa estar no mesmo canal de voz do bot.'); return null; }
  return gp;
}

const trackLine = (t, i) => `\`${String(i).padStart(2, ' ')}.\` **${truncate(t.title, 60)}** \`${t.durationSec ? fmtDur(t.durationSec) : 'ao vivo'}\``;

function addedEmbed(result, gp, front) {
  const { tracks, playlistTitle } = result;
  if (playlistTitle) return ui.titled('Música', `${tracks.length} faixa(s) adicionada(s)`, `Da lista **${truncate(playlistTitle, 100)}**.`);
  const t = tracks[0];
  const pos = gp.queue.current && gp.queue.current !== t ? `${front ? 'Próxima a tocar' : `Posição ${gp.queue.size}`} na fila.` : 'Tocando agora.';
  return ui.titled('Música', 'Adicionada à fila', `**${truncate(t.title, 100)}** \`${t.durationSec ? fmtDur(t.durationSec) : 'ao vivo'}\`\n${pos}`)
    .setThumbnail(t.thumbnail || null);
}

// ---- storage de playlists ----
function musicState(guildId) {
  const st = storage.getGuildState(guildId);
  st.music = st.music || { playlists: {} };
  st.music.playlists = st.music.playlists || {};
  return st;
}
const slimTrack = (t) => ({ title: t.title, url: t.url || null, durationSec: t.durationSec || 0, source: t.source, searchQuery: t.searchQuery || null, thumbnail: t.thumbnail || null });

async function handleMusicCommand(interaction) {
  const name = interaction.commandName;
  const o = interaction.options;
  try {
    // --- tocar / buscar precisam de canal de voz ---
    if (name === 'play') {
      const vc = requireVoice(interaction); if (!vc) return;
      await interaction.deferReply();
      const gp = await player.ensure(interaction.guild, vc, interaction.channel);
      const result = await sources.resolve(o.getString('busca', true), interaction.user.tag);
      const front = o.getBoolean('agora') || false;
      const added = await gp.enqueue(result.tracks, { front });
      if (!added) return reply(interaction, ui.warn('Fila cheia', 'A fila atingiu o limite. Tente de novo mais tarde.'));
      return reply(interaction, addedEmbed(result, gp, front));
    }

    if (name === 'search') {
      const vc = requireVoice(interaction); if (!vc) return;
      await interaction.deferReply(EPHEMERAL);
      const found = await sources.search(o.getString('termo', true), 5, interaction.user.tag);
      if (!found.length) return reply(interaction, ui.warn('Nada encontrado', 'Tente outras palavras.'));
      const menu = new StringSelectMenuBuilder().setCustomId('music_pick').setPlaceholder('Escolha uma faixa')
        .addOptions(found.map((t, i) => ({ label: truncate(t.title, 100), description: t.durationSec ? fmtDur(t.durationSec) : 'ao vivo', value: String(i) })));
      const msg = await interaction.editReply({ embeds: [ui.info('Resultados', 'Escolha o que tocar:')], components: [new ActionRowBuilder().addComponents(menu)] });
      const pick = await msg.awaitMessageComponent({ componentType: ComponentType.StringSelect, time: 30_000 }).catch(() => null);
      if (!pick) return interaction.editReply({ embeds: [ui.info('Tempo esgotado', 'Nada foi escolhido.')], components: [] });
      const gp = await player.ensure(interaction.guild, vc, interaction.channel);
      await gp.enqueue([found[Number(pick.values[0])]]);
      return pick.update({ embeds: [addedEmbed({ tracks: [found[Number(pick.values[0])]] }, gp, false)], components: [] });
    }

    // --- controles: mesmo canal do bot ---
    if (['skip', 'back', 'pause', 'resume', 'stop', 'loop', 'shuffle', 'remove', 'moverfila', 'limparfila', 'jump', 'volume', 'seek'].includes(name)) {
      const gp = requireSamePlayer(interaction); if (!gp) return;

      if (name === 'skip') { const n = o.getInteger('quantas') || 1; const next = await gp.skip(n); return reply(interaction, ui.titled('Música', next ? 'Música pulada' : 'Fila encerrada', next ? `Tocando agora: **${truncate(next.title, 100)}**` : 'Não havia mais nada na fila.')); }
      if (name === 'back') { const prev = await gp.back(); return prev ? reply(interaction, ui.titled('Música', 'Voltando', `**${truncate(prev.title, 100)}**`)) : fail(interaction, 'Sem histórico', 'Não há música anterior.'); }
      if (name === 'pause') return gp.pause() ? reply(interaction, ui.info('Pausado', 'Use `/resume` para continuar.')) : fail(interaction, 'Já pausado', 'A música já está pausada.');
      if (name === 'resume') return gp.resume() ? reply(interaction, ui.info('Retomado', 'Tocando de novo.')) : fail(interaction, 'Não estava pausado', 'Já está tocando.');
      if (name === 'stop') { gp.destroy('parado pelo comando'); return reply(interaction, ui.info('Parado', 'Fila limpa e saí do canal.')); }
      if (name === 'loop') { const mode = o.getString('modo', true); gp.queue.setLoop(mode); return reply(interaction, ui.info('Repetição', `Agora: **${LOOP_LABEL[mode]}**.`)); }
      if (name === 'shuffle') { const n = gp.queue.shuffle(); return n ? reply(interaction, ui.info('Embaralhado', `${n} faixa(s) em ordem nova.`)) : fail(interaction, 'Fila vazia', 'Não há o que embaralhar.'); }
      if (name === 'limparfila') { const n = gp.queue.clear(); return reply(interaction, ui.info('Fila limpa', `${n} faixa(s) removida(s). A música atual continua.`)); }
      if (name === 'remove') { const t = gp.queue.remove(o.getInteger('posicao', true)); return t ? reply(interaction, ui.info('Removida', `Tirei **${truncate(t.title, 100)}** da fila.`)) : fail(interaction, 'Posição inválida', 'Não há faixa nessa posição.'); }
      if (name === 'moverfila') { const ok = gp.queue.move(o.getInteger('de', true), o.getInteger('para', true)); return ok ? reply(interaction, ui.info('Movida', 'Fila reorganizada.')) : fail(interaction, 'Posições inválidas', 'Confira os números.'); }
      if (name === 'jump') { const t = await gp.jump(o.getInteger('posicao', true)); return t ? reply(interaction, ui.titled('Música', 'Pulando', `Tocando: **${truncate(t.title, 100)}**`)) : fail(interaction, 'Posição inválida', 'Não há faixa nessa posição.'); }
      if (name === 'volume') { const v = gp.setVolume(o.getInteger('nivel', true)); return reply(interaction, ui.info('Volume', `Agora em **${v}%**.`)); }
      if (name === 'seek') { const sec = parseTime(o.getString('tempo', true)); if (sec == null) return fail(interaction, 'Tempo inválido', 'Use algo como `90`, `1:30` ou `2m10s`.'); const cur = gp.queue.current; if (cur?.durationSec && sec > cur.durationSec) return fail(interaction, 'Além do fim', `Essa música tem ${fmtDur(cur.durationSec)}.`); await interaction.deferReply(); await gp.seek(sec); return reply(interaction, ui.info('Avançado', `Fui para **${fmtDur(sec)}**.`)); }
    }

    if (name === 'nowplaying') { const gp = player.get(interaction.guildId); if (!gp?.queue.current) return fail(interaction, 'Nada tocando', 'A fila está vazia.'); return reply(interaction, panel.nowPlayingEmbed(gp)); }

    if (name === 'queue') { const gp = player.get(interaction.guildId); if (!gp || gp.queue.isEmpty) return fail(interaction, 'Fila vazia', 'Use `/play` para começar.'); return reply(interaction, queueEmbed(gp, o.getInteger('pagina') || 1)); }

    if (name === 'playlist') return handlePlaylist(interaction);

    return fail(interaction, 'Comando desconhecido', 'Tente de novo.');
  } catch (e) {
    console.warn(`[música] /${name}: ${errMsg(e)}`);
    return fail(interaction, 'Deu errado', errMsg(e));
  }
}

function queueEmbed(gp, page) {
  const per = 10;
  const pages = Math.max(1, Math.ceil(gp.queue.size / per));
  const p = Math.min(Math.max(1, page), pages);
  const slice = gp.queue.tracks.slice((p - 1) * per, p * per);
  const list = slice.map((t, i) => trackLine(t, (p - 1) * per + i + 1)).join('\n') || '*(nada na fila)*';
  const e = ui.titled('Música', 'Fila', gp.queue.current ? `**Tocando:** ${truncate(gp.queue.current.title, 100)}` : null)
    .addFields(ui.field(`Próximas (${gp.queue.size})`, list));
  const total = gp.queue.totalDurationSec();
  ui.footer(e, `Página ${p}/${pages}  ·  loop: ${LOOP_LABEL[gp.queue.loop]}  ·  ${total ? `~${fmtDur(total)} no total` : 'duração variável'}`);
  return e;
}

async function handlePlaylist(interaction) {
  const sub = interaction.options.getSubcommand();
  const st = musicState(interaction.guildId);
  const lists = st.music.playlists;

  if (sub === 'lista') {
    const names = Object.keys(lists);
    if (!names.length) return reply(interaction, ui.info('Sem playlists', 'Toque algo e use `/playlist salvar`.'), EPHEMERAL);
    const body = names.map((n) => `› **${truncate(n, 60)}** — ${lists[n].length} faixa(s)`).join('\n');
    return reply(interaction, ui.titled('Música', 'Playlists salvas', body), EPHEMERAL);
  }

  const nome = interaction.options.getString('nome', true).trim().slice(0, 60);

  if (sub === 'salvar') {
    const gp = player.get(interaction.guildId);
    const all = gp ? [gp.queue.current, ...gp.queue.tracks].filter(Boolean) : [];
    if (!all.length) return fail(interaction, 'Nada para salvar', 'Toque uma música ou monte uma fila primeiro.');
    if (!lists[nome] && Object.keys(lists).length >= MAX_SAVED) return fail(interaction, 'Limite de playlists', `Este servidor já tem ${MAX_SAVED} playlists salvas. Apague uma antes.`);
    lists[nome] = all.slice(0, 200).map(slimTrack);
    storage.saveGuildState(interaction.guildId);
    return reply(interaction, ui.success('Playlist salva', `**${truncate(nome, 60)}** com ${lists[nome].length} faixa(s).`));
  }

  if (sub === 'apagar') {
    if (!lists[nome]) return fail(interaction, 'Não encontrada', `Não há playlist chamada **${truncate(nome, 60)}**.`);
    delete lists[nome];
    storage.saveGuildState(interaction.guildId);
    return reply(interaction, ui.info('Apagada', `Playlist **${truncate(nome, 60)}** removida.`), EPHEMERAL);
  }

  if (sub === 'tocar') {
    const saved = lists[nome];
    if (!saved?.length) return fail(interaction, 'Não encontrada', `Não há playlist chamada **${truncate(nome, 60)}**.`);
    const vc = requireVoice(interaction); if (!vc) return;
    await interaction.deferReply();
    const gp = await player.ensure(interaction.guild, vc, interaction.channel);
    const tracks = saved.map((t) => ({ ...t, requestedBy: interaction.user.tag }));
    const added = await gp.enqueue(tracks);
    return reply(interaction, ui.success('Playlist na fila', `**${truncate(nome, 60)}**: ${added} faixa(s) adicionada(s).`));
  }
}

module.exports = { buildMusicCommands, MUSIC_COMMANDS, handleMusicCommand };
