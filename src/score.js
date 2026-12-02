'use strict';

/** Nota de segurança do servidor (0 a 100) e o que falta para melhorar. */
const { PermissionFlagsBits: P } = require('discord.js');
const storage = require('./storage');
const backup = require('./backup');

const DAY = 86_400_000;
const DANGEROUS = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageWebhooks | P.ManageChannels | P.BanMembers | P.KickMembers | P.MentionEveryone | P.ModerateMembers;

/**
 * Cada item: pontos, se está certo, por que importa e como corrigir.
 * `set` = ajuste que o Hub aplica com um clique; `go` = página do Hub onde se resolve.
 */
function score(guild) {
  const { config: c } = storage.getGuildState(guild.id);
  const health = require('./commands').botHealth(guild);
  const last = storage.listBackups(guild.id).find((b) => !b.safety && !backup.isImported(b));
  const everyone = guild.roles.cache.get(guild.id)?.permissions?.bitfield || 0n;
  const items = [
    { id: 'health', points: 20, ok: !health.length, label: 'Cargo do VANTIS no topo e com permissões', why: health[0] || 'O bot só consegue agir sobre quem está abaixo dele.', go: 'guia' },
    { id: 'enabled', points: 15, ok: Boolean(c.enabled), label: 'Proteção ligada', why: 'Desligada, o bot não reage a nenhum ataque.', set: { enabled: true }, go: 'geral' },
    { id: 'backup', points: 15, ok: Boolean(last && Date.now() - last.createdAt < 7 * DAY), label: 'Backup dos últimos 7 dias', why: 'Sem um backup recente, não dá para recuperar o servidor.', go: 'backups' },
    { id: 'log', points: 10, ok: Boolean(c.logChannelId && guild.channels.cache.has(c.logChannelId)), label: 'Canal de alertas', why: 'É onde a equipe vê o que o bot detectou.', go: 'geral' },
    { id: 'role', points: 5, ok: Boolean(c.alertRoleId && guild.roles.cache.has(c.alertRoleId)), label: 'Cargo avisado nos alertas', why: 'Sem ele, só o Owner do Servidor fica sabendo.', go: 'geral' },
    { id: 'autobackup', points: 5, ok: c.backupIntervalHours > 0, label: 'Backup automático', why: 'Guarda a estrutura sem ninguém precisar lembrar.', set: { backupIntervalHours: 24 }, go: 'backup' },
    { id: 'lockdown', points: 5, ok: Boolean(c.autoLockdown), label: 'Emergência automática', why: 'Tranca o servidor na hora do ataque.', set: { autoLockdown: true }, go: 'geral' },
    { id: 'restore', points: 5, ok: Boolean(c.autoRestore), label: 'Restauração automática', why: 'Recria o que foi apagado depois do ataque.', set: { autoRestore: true }, go: 'protecao' },
    { id: 'punish', points: 5, ok: c.executorAction !== 'none', label: 'Punição para quem ataca', why: 'Só alertar deixa o atacante continuar.', set: { executorAction: 'strip' }, go: 'protecao' },
    { id: 'everyone', points: 4, ok: !(everyone & DANGEROUS), label: '@everyone sem permissões perigosas', why: 'Qualquer membro poderia causar estrago. Ajuste no Discord, em Cargos.' },
    { id: 'perms', points: 3, ok: Boolean(c.revertDangerousPerms), label: 'Desfazer permissões perigosas', why: 'Impede que alguém dê Administrador a um invasor.', set: { revertDangerousPerms: true }, go: 'protecao' },
    { id: 'quarantine', points: 2, ok: Boolean(c.quarantineBots), label: 'Quarentena de bots novos', why: 'Bots de ataque já entram com Administrador.', set: { quarantineBots: true }, go: 'protecao' },
    { id: 'botadd', points: 2, ok: Boolean(c.blockBotAdds), label: 'Expulsar bots não autorizados', why: 'Só pessoas confiáveis devem adicionar bots.', set: { blockBotAdds: true }, go: 'protecao' },
    { id: 'settings', points: 2, ok: Boolean(c.protectServerSettings), label: 'Proteger nome e ícone', why: 'Desfaz mudanças feitas por quem não é confiável.', set: { protectServerSettings: true }, go: 'protecao' },
    { id: 'scam', points: 2, ok: Boolean(c.blockScamLinks), label: 'Bloquear links de golpe', why: 'Protege os membros de roubo de conta.', set: { blockScamLinks: true }, go: 'links' },
  ];
  const value = items.reduce((t, i) => t + (i.ok ? i.points : 0), 0);
  const grade = value >= 90 ? 'Excelente' : value >= 70 ? 'Boa' : value >= 50 ? 'Regular' : 'Fraca';
  return { value, grade, items: items.map(({ ok, ...i }) => ({ ...i, ok })).sort((a, b) => Number(a.ok) - Number(b.ok) || b.points - a.points) };
}

module.exports = { score };
