'use strict';

/** Comandos extras da equipe, controle de cada comando e acesso ao site por cargo. */
const { PermissionFlagsBits: P } = require('discord.js');
const K = require('./core');
const C = require('../cases');
const storage = require('../../storage');
const ui = require('../../ui');
const WL = require('../../whitelist');
const { slash, userOpt, ok, bad } = require('./entry');
const { ts, truncate, BOT_NAME } = require('../../util');

const { f } = K;
const DAY = 864e5;
const memberOpt = (c) => c.addUserOption(userOpt);
const caseOpt = (c) => c.addIntegerOption((o) => o.setName('caso').setDescription('Número do caso').setRequired(true).setMinValue(1));

const HANDLERS = {
  async notes(x) {
    const { i, o, st, all, guild } = x; const sub = o.getSubcommand();
    if (sub === 'ver') { const u = o.getUser('membro'); const l = all.filter((c) => c.type === 'note' && c.userId === u.id); return x.show(ui.base('Notas').setTitle(`Notas de ${truncate(u.username, 80)}`).setDescription(l.length ? truncate(l.slice(0, 20).map((c) => `**#${c.id}** ${truncate(c.reason, 180)}\n-# por <@${c.modId}> ${ts(c.at, 'R')}`).join('\n'), 4000) : 'Nenhuma nota.')); }
    if (sub === 'limpar') { const u = o.getUser('membro'); const keep = all.filter((c) => !(c.type === 'note' && c.userId === u.id)); st.modCases = keep; storage.saveGuildState(guild.id); return ok(i, 'Notas apagadas', `${all.length - keep.length} nota(s) de <@${u.id}>.`); }
    const c = all.find((y) => y.id === o.getInteger('caso') && y.type === 'note');
    if (!c) return bad(i, 'Nota não encontrada', 'Veja os números com `/notes ver`.');
    if (sub === 'editar') c.reason = truncate(o.getString('texto'), 500); else st.modCases = all.filter((y) => y !== c);
    storage.saveGuildState(guild.id);
    return ok(i, sub === 'editar' ? 'Nota mudada' : 'Nota apagada', `Caso **#${c.id}**.`);
  },
  async modstats({ i, o, all, show }) {
    const u = o.getUser('membro') || i.user; const mine = all.filter((c) => c.modId === u.id && !c.auto);
    const row = (d) => { const l = d ? mine.filter((c) => c.at > Date.now() - d * DAY) : mine; const by = {}; for (const c of l) { const n = C.TYPES[c.type]?.label || c.type; by[n] = (by[n] || 0) + 1; } return `**${l.length}** no total\n${Object.entries(by).map(([k, v]) => `${k}: ${v}`).join('\n')}`; };
    return show(ui.base('Moderação').setTitle(`Ações de ${truncate(u.username, 80)}`).addFields(...ui.row(ui.field('7 dias', row(7)), ui.field('30 dias', row(30)), ui.field('Sempre', row(0)))));
  },
  async moderations({ guild, st, show }) {
    const out = [...guild.members.cache.values()].filter((m) => m.communicationDisabledUntilTimestamp > Date.now()); const bans = st.modTempBans || [];
    return show(ui.base('Moderação').setTitle('Em andamento').addFields(ui.field(`Castigos (${out.length})`, truncate(out.slice(0, 20).map((m) => `<@${m.id}> até ${ts(m.communicationDisabledUntilTimestamp, 'R')}`).join('\n'), 1000) || 'Nenhum'), ui.field(`Banimentos temporários (${bans.length})`, truncate(bans.slice(0, 20).map((b) => `<@${b.userId}> até ${ts(b.until, 'R')}`).join('\n'), 1000) || 'Nenhum')));
  },
  async modlogs({ o, all, show }) {
    const u = o.getUser('membro'); const l = all.filter((c) => c.userId === u.id); const pages = Math.max(1, Math.ceil(l.length / 10)); const pg = Math.min(o.getInteger('pagina') || 1, pages);
    return show(ui.base('Moderação').setTitle(`Casos de ${truncate(u.username, 80)}  ·  ${pg}/${pages}`).setDescription(l.length ? truncate(l.slice((pg - 1) * 10, pg * 10).map((c) => `**#${c.id}** ${C.TYPES[c.type]?.label || c.type} ${ts(c.at, 'R')}\n-# ${truncate(c.reason, 120)}`).join('\n'), 4000) : 'Nenhum caso.'));
  },
  async duration({ i, o, all, st, guild }) {
    const c = all.find((x) => x.id === o.getInteger('caso')); const ms = C.parseDuration(o.getString('tempo', true));
    if (!c || !['timeout', 'tempban', 'ban'].includes(c.type)) return bad(i, 'Caso não serve', 'Use o número de um castigo ou banimento.');
    if (!ms || ms > 3650 * DAY || (c.type === 'timeout' && ms > 28 * DAY)) return bad(i, 'Tempo inválido', 'Use, por exemplo, `2h` ou `7d`. Castigo vai até 28 dias.');
    if (c.type !== 'timeout' && !i.member.permissions.has(P.BanMembers)) return bad(i, 'Sem permissão', 'Precisa de Banir membros.');
    if (c.type === 'timeout') {
      const m = await guild.members.fetch(c.userId).catch(() => null); if (!m) return bad(i, 'Membro não encontrado', 'Essa pessoa saiu do servidor.');
      const why = C.hierarchyError(guild, i.member, m); if (why) return bad(i, 'Não é possível', why);
      if (!(m.communicationDisabledUntilTimestamp > Date.now())) return bad(i, 'Castigo já acabou', 'Use `/timeout` para um castigo novo.');
      await m.timeout(ms, `${BOT_NAME}: /duration por ${i.user.username}`);
    } else {
      if (WL.has(guild, c.userId)) return bad(i, 'Não é possível', WL.DENIED);
      if (!(await guild.bans.fetch(c.userId).catch(() => null))) return bad(i, 'Não está banido', 'Essa pessoa já foi desbanida.');
      st.modTempBans = [...(st.modTempBans || []).filter((b) => b.userId !== c.userId), { userId: c.userId, until: Date.now() + ms, caseId: c.id }]; c.type = 'tempban';
    }
    c.durationMs = ms; storage.saveGuildState(guild.id);
    return ok(i, 'Duração mudada', `Caso **#${c.id}**: **${C.fmtDuration(ms)}** a partir de agora.`);
  },
  async members({ o, show }) { const r = o.getRole('cargo'); const l = [...r.members.values()]; return show(ui.base('Membros').setTitle(`${truncate(r.name, 80)}  ·  ${l.length}`).setDescription(l.length ? truncate(l.slice(0, 80).map((m) => `<@${m.id}>`).join(' '), 4000) : 'Ninguém tem este cargo.')); },
  async deafen({ i, o, guild }) {
    const m = o.getMember('membro'); if (!m?.voice?.channelId) return bad(i, 'Fora da voz', 'Essa pessoa não está em um canal de voz.');
    const why = C.hierarchyError(guild, i.member, m); if (why) return bad(i, 'Não é possível', why);
    const on = !m.voice.serverDeaf; await m.voice.setDeaf(on, `${BOT_NAME}: /deafen por ${i.user.username}`);
    return ok(i, on ? 'Ensurdecido' : 'Liberado', `<@${m.id}>`);
  },
  async membercount({ i, guild }) { return i.reply({ embeds: [ui.base('Servidor').setTitle(`${guild.memberCount} membros`)] }); },
  async inviteinfo({ i, o, guild, show }) {
    const inv = await guild.client.fetchInvite(o.getString('convite')).catch(() => null); if (!inv) return bad(i, 'Convite inválido', 'Ele não existe ou já venceu.');
    return show(ui.base('Convite').setTitle(truncate(inv.guild?.name || 'Servidor', 100)).addFields(...ui.row(ui.field('Membros', `**${inv.memberCount ?? '?'}**`), ui.field('Canal', inv.channel?.name || '—'), ui.field('Quem criou', inv.inviter ? `<@${inv.inviter.id}>` : '—'), ui.field('ID do servidor', `\`${inv.guild?.id || '?'}\``))));
  },
  async emoji({ i, o, guild, show }) {
    if (o.getSubcommand() === 'lista') { const l = [...guild.emojis.cache.values()]; return show(ui.base('Emojis').setTitle(`${l.length} emojis`).setDescription(truncate(l.map(String).join(' '), 4000) || 'Nenhum.')); }
    const m = /<(a?):(\w{2,32}):(\d{17,20})>/.exec(o.getString('emoji')); if (!m) return bad(i, 'Emoji inválido', 'Use um emoji de servidor.');
    const e = await guild.emojis.create({ attachment: `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'png'}`, name: (o.getString('nome') || m[2]).replace(/\W/g, '_').slice(0, 32), reason: `${BOT_NAME}: /emoji por ${i.user.username}` });
    return ok(i, 'Emoji adicionado', `${e}`);
  },
  async roleedit({ i, o, guild }) {
    const r = o.getRole('cargo'); const cor = o.getString('cor'); const nome = o.getString('nome');
    if (!cor && !nome) return bad(i, 'Nada para mudar', 'Escolha uma cor ou um nome.');
    if (cor && !/^#[0-9a-f]{6}$/i.test(cor)) return bad(i, 'Cor inválida', 'Use o formato `#ff0000`.');
    if (r.managed || r.position >= guild.members.me.roles.highest.position || (i.user.id !== guild.ownerId && r.position >= i.member.roles.highest.position)) return bad(i, 'Não é possível', 'Este cargo está acima do seu, do meu, ou é de um bot.');
    await r.edit({ ...(cor ? { color: cor } : {}), ...(nome ? { name: nome } : {}), reason: `${BOT_NAME}: /roleedit por ${i.user.username}` });
    return ok(i, 'Cargo mudado', `<@&${r.id}>`);
  },
  async diagnose({ i, o, guild, show }) {
    const q = o.getString('nome').replace(/^\//, '').toLowerCase().trim(); const d = K.all().find((x) => x.id === q || x.name.toLowerCase() === q || x.commandNames?.includes(q));
    const me = guild.members.me; const block = K.commandBlocked(guild, q, i.member, i.channel);
    const l = [[!d || K.active(guild, d.id), d ? `Função ${d.name} ligada` : 'Faz parte do Mod'], [!block, block || 'Você pode usar aqui'], [me.permissions.has(P.ManageRoles), 'O VANTIS pode gerenciar cargos'], [me.permissions.has(P.ManageMessages), 'O VANTIS pode gerenciar mensagens'], [me.permissions.has(P.ModerateMembers), 'O VANTIS pode castigar'], [me.permissionsIn?.(i.channel)?.has(P.EmbedLinks) ?? true, 'O VANTIS pode mandar quadros neste canal']];
    return show(ui.base('Diagnóstico').setTitle(truncate(q, 80)).setDescription(l.map(([y, t]) => `\`${y ? 'CERTO' : 'VEJA'}\`  ${t}`).join('\n')));
  },
};
K.add({
  id: 'modextra', group: 'moderacao', name: 'Mais comandos da equipe', desc: 'Notas, números de cada moderador, punições em andamento, duração, diagnóstico, emojis e mais.', icon: 'shield',
  commandNames: Object.keys(HANDLERS),
  commands: () => [
    slash('notes', 'Notas sobre um membro', P.ModerateMembers).addSubcommand((s) => memberOpt(s.setName('ver').setDescription('Ver as notas'))).addSubcommand((s) => caseOpt(s.setName('editar').setDescription('Mudar uma nota')).addStringOption((o) => o.setName('texto').setDescription('Novo texto').setRequired(true).setMaxLength(500))).addSubcommand((s) => caseOpt(s.setName('apagar').setDescription('Apagar uma nota'))).addSubcommand((s) => memberOpt(s.setName('limpar').setDescription('Apagar todas as notas de alguém'))),
    slash('modstats', 'Quantas ações cada moderador fez', P.ModerateMembers).addUserOption((o) => o.setName('membro').setDescription('Moderador (vazio = você)')),
    slash('moderations', 'Castigos e banimentos temporários em andamento', P.ModerateMembers),
    slash('modlogs', 'Todos os casos de alguém, por página', P.ModerateMembers).addUserOption(userOpt).addIntegerOption((o) => o.setName('pagina').setDescription('Página').setMinValue(1)),
    caseOpt(slash('duration', 'Mudar a duração de um castigo ou banimento', P.ModerateMembers)).addStringOption((o) => o.setName('tempo').setDescription('Novo tempo a partir de agora, ex.: 2h, 7d').setRequired(true)),
    slash('members', 'Quem tem um cargo', P.ModerateMembers).addRoleOption((o) => o.setName('cargo').setDescription('Cargo').setRequired(true)),
    slash('diagnose', 'Conferir se um comando ou função está pronto', P.ManageGuild).addStringOption((o) => o.setName('nome').setDescription('Comando ou função').setRequired(true).setMaxLength(60)),
    slash('deafen', 'Ensurdecer ou liberar alguém na voz', P.DeafenMembers).addUserOption(userOpt),
    slash('membercount', 'Quantos membros o servidor tem'),
    slash('inviteinfo', 'De onde é um convite', P.ModerateMembers).addStringOption((o) => o.setName('convite').setDescription('Link ou código').setRequired(true).setMaxLength(100)),
    slash('emoji', 'Emojis do servidor', P.ManageGuildExpressions).addSubcommand((s) => s.setName('adicionar').setDescription('Copiar um emoji para cá').addStringOption((o) => o.setName('emoji').setDescription('O emoji').setRequired(true)).addStringOption((o) => o.setName('nome').setDescription('Nome').setMaxLength(32))).addSubcommand((s) => s.setName('lista').setDescription('Ver os emojis')),
    slash('roleedit', 'Mudar a cor ou o nome de um cargo', P.ManageRoles).addRoleOption((o) => o.setName('cargo').setDescription('Cargo').setRequired(true)).addStringOption((o) => o.setName('cor').setDescription('Ex.: #ff0000')).addStringOption((o) => o.setName('nome').setDescription('Novo nome').setMaxLength(100)),
  ],
  async command(ctx, i) {
    const st = storage.getGuildState(ctx.guild.id);
    return HANDLERS[i.commandName]({ i, o: i.options, st, all: C.cases(st), guild: ctx.guild, show: (e) => i.reply({ embeds: [e], ...K.EPH, allowedMentions: { parse: [] } }) });
  },
});

// ------------------------------------------------------------------ controle de comandos
K.add({
  id: 'comandos', group: 'servidor', name: 'Controle de comandos', desc: 'Desligue comandos ou diga quem pode usar cada um e em que canal.', icon: 'sliders', always: true, panel: true,
  list: {
    name: 'comando', plural: 'comandos', max: 100, title: (r) => `/${r.command}`,
    fields: [f.text('command', 'Comando', 32, { required: true }), ...K.SCOPE],
    check: (g, r, old, others) => { r.command = r.command.replace(/^\//, '').toLowerCase(); if (!/^[\w-]{1,32}$/.test(r.command)) throw new Error('Comando inválido.'); if (others.some((x) => x.command === r.command)) throw new Error('Este comando já está na lista.'); },
    saved: (ctx) => K.refresh(ctx.guild), removed: (ctx) => K.refresh(ctx.guild),
  },
});

// ------------------------------------------------------------------ acesso ao site por cargo
K.add({
  id: 'acesso', group: 'servidor', name: 'Acesso ao site', desc: 'Cargos que podem configurar o Mod aqui no site sem ser administrador.', icon: 'users', noExport: true, adminOnly: true,
  help: 'Só administradores mudam esta página. Quem tiver um destes cargos poderá mudar o Mod, as regras e as mensagens. Escolha gente de confiança.',
  fields: [f.roles('roles', 'Cargos com acesso', { required: true })],
});
const canManage = (guild, member) => Boolean(member && K.active(guild, 'acesso') && K.hasAny(member, K.ctx(guild, 'acesso').cfg.roles));

module.exports = { canManage };
