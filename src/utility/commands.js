'use strict';

/** Comandos do Utilitário: /queue, /match, /mmr, /stats e /leaderboard. */
const { SlashCommandBuilder, EmbedBuilder, MessageFlags, ChannelType } = require('discord.js');
const { data, active } = require('./data');
const Qz = require('./queue');
const S = require('./stats');
const T = require('./tournament');
const C = require('../mod/cases');
const { truncate } = require('../util');

const eph = { flags: MessageFlags.Ephemeral };
const user = (o, d = 'Jogador', req = true) => o.setName('jogador').setDescription(d).setRequired(req);
const queueOpt = (o) => o.setName('fila').setDescription('Nome da fila (padrão: a deste canal)').setAutocomplete(true);
const num = (o) => o.setName('numero').setDescription('Número da partida').setRequired(true).setMinValue(1);

function buildUtilityCommands() {
  const cmd = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d).setDMPermission(false);
  const sub = (n, d, f = (s) => s) => (s) => f(s.setName(n).setDescription(d));
  return [
    cmd('queue', 'Filas de jogadores')
      .addSubcommand(sub('create', 'Criar uma fila neste canal (equipe)', (s) => s.addStringOption((o) => o.setName('nome').setDescription('Nome da fila').setRequired(true).setMaxLength(60))
        .addIntegerOption((o) => o.setName('por_time').setDescription('Jogadores por time').setRequired(true).setMinValue(1).setMaxValue(25))
        .addIntegerOption((o) => o.setName('times').setDescription('Número de times (padrão 2)').setMinValue(2).setMaxValue(8))))
      .addSubcommand(sub('delete', 'Apagar uma fila (equipe)', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('join', 'Entrar na fila', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('leave', 'Sair da fila', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('show', 'Mandar a mensagem da fila de novo', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('lock', 'Fechar ou abrir a fila (equipe)', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('clear', 'Esvaziar a fila (equipe)', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('start', 'Começar com quem já está na fila (equipe)', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('add', 'Colocar alguém na fila (equipe)', (s) => s.addUserOption((o) => user(o)).addStringOption(queueOpt)))
      .addSubcommand(sub('remove', 'Tirar alguém da fila (equipe)', (s) => s.addUserOption((o) => user(o)).addStringOption(queueOpt)))
      .addSubcommand(sub('ban', 'Proibir alguém de entrar em filas (equipe)', (s) => s.addUserOption((o) => user(o)).addStringOption((o) => o.setName('duracao').setDescription('Ex.: 30m, 12h, 7d. Vazio: sem prazo')).addStringOption((o) => o.setName('motivo').setDescription('Motivo').setMaxLength(200))))
      .addSubcommand(sub('unban', 'Liberar alguém (equipe)', (s) => s.addUserOption((o) => user(o))))
      .addSubcommand(sub('banlist', 'Ver quem está proibido (equipe)'))
      .toJSON(),
    cmd('match', 'Partidas das filas')
      .addSubcommand(sub('list', 'Partidas em andamento'))
      .addSubcommand(sub('info', 'Ver uma partida encerrada', (s) => s.addIntegerOption(num)))
      .addSubcommand(sub('winner', 'Definir ou corrigir o vencedor (equipe)', (s) => s.addIntegerOption(num).addIntegerOption((o) => o.setName('time').setDescription('Número do time que venceu').setRequired(true).setMinValue(1).setMaxValue(8)).addBooleanOption((o) => o.setName('recalcular').setDescription('Refazer também as partidas seguintes'))))
      .addSubcommand(sub('tie', 'Definir empate (equipe)', (s) => s.addIntegerOption(num).addBooleanOption((o) => o.setName('recalcular').setDescription('Refazer também as partidas seguintes'))))
      .addSubcommand(sub('cancel', 'Cancelar a partida (equipe)', (s) => s.addIntegerOption(num).addBooleanOption((o) => o.setName('recalcular').setDescription('Refazer também as partidas seguintes'))))
      .addSubcommand(sub('sub', 'Trocar um jogador (equipe)', (s) => s.addIntegerOption(num).addUserOption((o) => o.setName('sai').setDescription('Quem sai').setRequired(true)).addUserOption((o) => o.setName('entra').setDescription('Quem entra').setRequired(true))))
      .toJSON(),
    cmd('tournament', 'Torneios automáticos')
      .addSubcommand(sub('bracket', 'Ver a chave', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('start', 'Começar com quem já está na fila (equipe)', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('next', 'Começar os jogos que estão prontos (equipe)', (s) => s.addStringOption(queueOpt)))
      .addSubcommand(sub('report', 'Informar o vencedor de um jogo (equipe)', (s) => s.addStringOption((o) => o.setName('jogo').setDescription('Código do jogo na chave, como w1.0').setRequired(true).setMaxLength(10)).addIntegerOption((o) => o.setName('time').setDescription('1 para o primeiro time, 2 para o segundo').setRequired(true).setMinValue(1).setMaxValue(2)).addStringOption(queueOpt)))
      .addSubcommand(sub('cancel', 'Cancelar o torneio e devolver as inscrições (equipe)', (s) => s.addStringOption(queueOpt)))
      .toJSON(),
    cmd('mmr', 'MMR dos jogadores (equipe)')
      .addSubcommand(sub('set', 'Definir um número', (s) => s.addUserOption((o) => user(o)).addStringOption((o) => o.setName('campo').setDescription('O que mudar').setRequired(true).addChoices(...Object.entries({ mmr: 'MMR', pts: 'Pontos', wins: 'Vitórias', losses: 'Derrotas', ties: 'Empates', streak: 'Sequência', mvp: 'MVPs' }).map(([value, name]) => ({ value, name })))).addIntegerOption((o) => o.setName('valor').setDescription('Novo valor').setRequired(true)).addStringOption(queueOpt)))
      .addSubcommand(sub('add', 'Somar ou tirar MMR', (s) => s.addUserOption((o) => user(o)).addIntegerOption((o) => o.setName('valor').setDescription('Quanto somar (negativo tira)').setRequired(true)).addStringOption(queueOpt)))
      .addSubcommand(sub('reset', 'Zerar um jogador', (s) => s.addUserOption((o) => user(o)).addStringOption(queueOpt)))
      .toJSON(),
    cmd('stats', 'Ver os números de um jogador').addUserOption((o) => user(o, 'Jogador (padrão: você)', false)).addStringOption(queueOpt).toJSON(),
    cmd('leaderboard', 'Ver o ranking').addStringOption(queueOpt).addIntegerOption((o) => o.setName('pagina').setDescription('Página').setMinValue(1)).toJSON(),
  ];
}
const UTILITY_COMMANDS = new Set(['tournament', 'queue', 'match', 'mmr', 'stats', 'leaderboard']);

function pickQueue(interaction) {
  const { guild } = interaction;
  const id = interaction.options.getString('fila');
  const all = Qz.queues(guild.id);
  if (!all.length) throw new Error('Este servidor ainda não tem filas.');
  if (id) {
    const q = all.find((x) => x.id === id) || all.find((x) => x.cfg.name.toLowerCase() === id.toLowerCase());
    if (!q) throw new Error('Fila não encontrada.');
    return q;
  }
  const here = Qz.inChannel(guild.id, interaction.channelId);
  if (here.length === 1) return here[0];
  if (all.length === 1) return all[0];
  throw new Error('Escolha a fila na opção "fila".');
}

function autocomplete(interaction) {
  const typed = String(interaction.options.getFocused() || '').toLowerCase();
  return interaction.respond(Qz.queues(interaction.guild.id).filter((q) => q.cfg.name.toLowerCase().includes(typed)).slice(0, 25).map((q) => ({ name: truncate(q.cfg.name, 100), value: q.id })));
}

async function handle(interaction) {
  const { guild, member, options: o } = interaction;
  const say = (content) => interaction.editReply({ content: truncate(content, 1900), allowedMentions: { parse: [] } });
  const name = interaction.commandName;
  const open = name === 'leaderboard' || name === 'stats';
  await interaction.deferReply(open ? {} : eph);
  if (!active(guild)) return say('Este servidor não tem o VANTIS Mod, que inclui as filas.');
  try {
    const sub = open ? null : o.getSubcommand();
    const staff = (q) => { if (!Qz.isStaff(member, q)) throw new Error('Só a equipe da fila pode usar este comando.'); };
    const staffOfMatch = (n) => { const m = Qz.getMatch(guild.id, n) || data(guild.id).history.find((r) => r.n === n); staff(m && Qz.getQueue(guild.id, m.queueId)); if (!m) throw new Error('Partida não encontrada.'); return m; };

    if (name === 'leaderboard') {
      const { embed } = S.rankingEmbed(guild.id, pickQueue(interaction), (o.getInteger('pagina') || 1) - 1);
      return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
    }
    if (name === 'stats') {
      const q = pickQueue(interaction);
      const u = o.getUser('jogador') || interaction.user;
      const s = S.peek(guild.id, q, u.id);
      const n = S.games(s);
      const pos = S.ranking(guild.id, q).findIndex((x) => x.id === u.id) + 1;
      const last = data(guild.id).history.filter((r) => r.bucket === S.bucketName(q) && r.winner !== 'cancel' && r.teams.flat().includes(u.id)).slice(0, 5);
      const e = new EmbedBuilder().setColor(q.cfg.color).setTitle(truncate(`${u.username} · ${q.cfg.name}`, 256)).setThumbnail(u.displayAvatarURL({ size: 128 })).addFields(
        ...(q.cfg.mmrOn ? [{ name: 'MMR', value: `${s.mmr} (maior: ${s.peak})`, inline: true }] : []),
        { name: 'Pontos', value: String(s.pts ?? q.cfg.pointsStart), inline: true },
        { name: 'Posição', value: pos ? `${pos}º` : '—', inline: true },
        { name: 'Vitórias / derrotas / empates', value: `${s.wins} / ${s.losses} / ${s.ties}`, inline: true },
        { name: 'Aproveitamento', value: n ? `${Math.round((s.wins / n) * 100)}%` : '—', inline: true },
        { name: 'Sequência', value: String(s.streak), inline: true },
        { name: 'MVPs', value: String(s.mvp), inline: true });
      if (last.length) e.addFields({ name: 'Últimas partidas', value: last.map((r) => { const t = r.teams.findIndex((x) => x.includes(u.id)); const d = r.changes[u.id] || 0; return `#${r.n} ${r.winner === 'tie' ? 'empate' : r.winner === t ? 'vitória' : 'derrota'}${q.cfg.mmrOn ? ` (${d >= 0 ? '+' : ''}${d})` : ''}`; }).join('\n') });
      return interaction.editReply({ embeds: [e] });
    }

    if (name === 'queue') {
      if (sub === 'create') {
        staff(null);
        if (interaction.channel?.type !== ChannelType.GuildText) throw new Error('Use em um canal de texto.');
        const q = await Qz.createQueue(guild, { channelId: interaction.channelId, name: o.getString('nome', true), teamSize: o.getInteger('por_time', true), numTeams: o.getInteger('times') || 2 });
        return say(`Fila **${q.cfg.name}** criada. Personalize tudo no Hub, em Mod → Filas.`);
      }
      if (sub === 'ban' || sub === 'unban' || sub === 'banlist') {
        staff(Qz.inChannel(guild.id, interaction.channelId)[0]);
        if (sub === 'banlist') {
          const list = Object.entries(data(guild.id).bans).map(([id, b]) => `<@${id}> · ${b.until ? `<t:${Math.floor(b.until / 1000)}:R>` : 'sem prazo'} · ${b.reason}`);
          return say(list.join('\n') || 'Ninguém está proibido.');
        }
        const u = o.getUser('jogador', true);
        if (sub === 'unban') return say(Qz.unban(guild, u.id) ? `<@${u.id}> pode entrar nas filas de novo.` : 'Essa pessoa não estava proibida.');
        const raw = o.getString('duracao');
        const ms = raw ? C.parseDuration(raw) : 0;
        if (raw && !ms) throw new Error('Duração inválida. Use, por exemplo: 30m, 12h ou 7d.');
        Qz.ban(guild, u.id, { until: ms ? Date.now() + ms : 0, reason: o.getString('motivo') });
        return say(`<@${u.id}> não pode mais entrar em filas${ms ? ` até <t:${Math.floor((Date.now() + ms) / 1000)}:f>` : ''}.`);
      }
      const q = pickQueue(interaction);
      if (sub === 'join') { if (Qz.entryBet(q) && !q.cfg.betEntryFixed) throw new Error('Nesta fila, entre pelo botão da mensagem.'); await Qz.join(guild, q, member); return say('Você entrou na fila.'); }
      if (sub === 'leave') return say(Qz.leave(guild, q, member.id) ? 'Você saiu da fila.' : 'Você não está nesta fila.');
      if (sub === 'show') { staff(q); await Qz.postQueue(guild, q, { fresh: true }); return say('Mensagem enviada.'); }
      staff(q);
      if (sub === 'delete') { await Qz.deleteQueue(guild, q.id); return say('Fila apagada. As estatísticas continuam guardadas.'); }
      if (sub === 'lock') { q.cfg.locked = !q.cfg.locked; await Qz.configChanged(guild, q); return say(q.cfg.locked ? 'Fila fechada.' : 'Fila aberta.'); }
      if (sub === 'clear') { Qz.clearQueue(guild, q); return say('Fila esvaziada.'); }
      if (sub === 'start') { const m = await Qz.forceStart(guild, q); return say(`Partida ${m.n} começou.`); }
      const u = o.getUser('jogador', true);
      if (sub === 'remove') return say(Qz.leave(guild, q, u.id) ? 'Jogador retirado.' : 'Esse jogador não está na fila.');
      if (sub === 'add') {
        const m = await guild.members.fetch(u.id).catch(() => null);
        if (!m) throw new Error('Essa pessoa não está no servidor.');
        await Qz.join(guild, q, m, { force: true });
        return say('Jogador colocado na fila.');
      }
    }

    if (name === 'match') {
      if (sub === 'list') {
        const list = data(guild.id).matches.map((m) => `**${m.n}** · ${Qz.getQueue(guild.id, m.queueId)?.cfg.name || ''} · ${m.players.length} jogadores · <#${m.textId}>`);
        return say(list.join('\n') || 'Nenhuma partida em andamento.');
      }
      const n = o.getInteger('numero', true);
      if (sub === 'info') {
        const r = data(guild.id).history.find((x) => x.n === n);
        const q = r && Qz.getQueue(guild.id, r.queueId);
        if (!q) throw new Error('Partida não encontrada.');
        return interaction.editReply({ embeds: [Qz.resultEmbed(guild, q, r, `Partida ${n}`)], allowedMentions: { parse: [] } });
      }
      const m = staffOfMatch(n);
      if (sub === 'sub') {
        const [a, b] = [o.getUser('sai', true).id, o.getUser('entra', true).id];
        if (Qz.getMatch(guild.id, n)) await Qz.substitute(guild, n, a, b);
        else await Qz.correctResult(guild, n, { replace: { out: a, in: b }, recalc: true });
        return say(`<@${b}> entrou no lugar de <@${a}>.`);
      }
      const winner = sub === 'tie' ? 'tie' : sub === 'cancel' ? 'cancel' : o.getInteger('time', true) - 1;
      const live = Boolean(Qz.getMatch(guild.id, n));
      if (!live && typeof winner === 'number' && !m.teams[winner]) throw new Error('Time inválido.');
      if (live) await Qz.setWinner(guild, n, winner, member.id);
      else await Qz.correctResult(guild, n, { winner, recalc: Boolean(o.getBoolean('recalcular')) });
      return say(live ? 'Partida encerrada.' : 'Resultado corrigido.');
    }

    if (name === 'tournament') {
      const q = pickQueue(interaction);
      if (sub === 'bracket') {
        const t = T.running(guild.id, q.id) || T.all(guild.id).find((x) => x.queueId === q.id);
        if (!t) throw new Error('Nenhum torneio nesta fila ainda.');
        return interaction.editReply({ embeds: [T.view(t, q)], allowedMentions: { parse: [] } });
      }
      staff(q);
      if (sub === 'start') {
        if (!q.cfg.tourOn) throw new Error('Esta fila não é de torneio. Ligue no Hub, em Torneio automático.');
        const t = await Qz.forceStart(guild, q);
        return say(`${t.name} começou.`);
      }
      const t = T.running(guild.id, q.id);
      if (!t) throw new Error('Nenhum torneio em andamento nesta fila.');
      if (sub === 'next') { const n = await T.startReady(guild, q, t); await T.show(guild, q, t); return say(n ? `${n} jogo(s) começaram.` : 'Nenhum jogo pronto para começar.'); }
      if (sub === 'cancel') { await T.cancel(guild, q, t); return say('Torneio cancelado. As inscrições foram devolvidas.'); }
      await T.report(guild, q, t, o.getString('jogo', true), o.getInteger('time', true) - 1, member.id);
      return say('Resultado registrado.');
    }

    if (name === 'mmr') {
      const q = pickQueue(interaction);
      staff(q);
      const u = o.getUser('jogador', true);
      if (sub === 'reset') S.reset(guild.id, q, { userId: u.id });
      else if (sub === 'add') S.setPlayer(guild.id, q, u.id, { mmr: S.peek(guild.id, q, u.id).mmr + o.getInteger('valor', true) });
      else S.setPlayer(guild.id, q, u.id, { [o.getString('campo', true)]: o.getInteger('valor', true) });
      await S.syncPlayers(guild, q, [u.id]).catch(() => {});
      await S.refreshLeaderboard(guild, q).catch(() => {});
      const now = S.peek(guild.id, q, u.id);
      return say(sub === 'reset' ? 'Jogador zerado.' : `<@${u.id}>: ${now.mmr} MMR e ${now.pts ?? q.cfg.pointsStart} pontos.`);
    }
  } catch (e) {
    return say(e.message);
  }
  return null;
}

module.exports = { buildUtilityCommands, UTILITY_COMMANDS, handle, autocomplete };
