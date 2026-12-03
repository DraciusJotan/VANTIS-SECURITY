'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getGuildState, saveGuildState, listBackups } = require('./storage');
const { COLORS, incidentId, truncate, ts } = require('./util');
const ui = require('./ui');
const prefs = require('./alertprefs');
const { CONFIG_SPEC } = require('./config');

/**
 * Texto de cada tipo de incidente: título, explicação em linguagem simples e o que fazer em seguida.
 * Em `next`, {backup} vira o ID do backup mais recente.
 */
const INCIDENT_INFO = {
  join_flood: {
    emoji: '',
    label: 'Entrada em massa',
    meaning: 'Muitas contas entraram em pouco tempo. É o padrão típico de uma raid feita com contas automatizadas ou combinada por um grupo.',
    next: ['Confira em **Membros** quem entrou nos últimos minutos', 'Quando estiver tudo calmo, reabra o servidor com `/security unlock`'],
  },
  suspicious_accounts: {
    emoji: '',
    label: 'Contas suspeitas em massa',
    meaning: 'Várias contas recém-criadas entraram ao mesmo tempo. Contas novas em grupo costumam ser contas descartáveis usadas em raids.',
    next: ['Confira em **Membros** as contas que entraram agora', 'Quando estiver tudo calmo, reabra o servidor com `/security unlock`'],
  },
  channel_delete: {
    emoji: '',
    label: 'Exclusão de canais em massa',
    meaning: 'Uma pessoa apagou vários canais ou categorias em sequência. Isso indica uma conta de staff comprometida ou um ataque de destruição do servidor (nuke).',
    next: [
      'Recrie o que foi apagado com `/backup restore id:{backup}`',
      'Revise quem tem a permissão **Gerenciar canais**',
      'Se foi alguém de confiança, adicione em **Hub → Acesso → Whitelist**',
    ],
  },
  channel_create: {
    emoji: '',
    label: 'Criação excessiva de canais',
    meaning: 'Uma pessoa criou muitos canais em pouco tempo. Atacantes fazem isso para poluir o servidor e espalhar spam.',
    next: ['Confira se sobrou algum canal indesejado', 'Se foi um bot de confiança (tickets, etc.), adicione-o em **Hub → Acesso → Whitelist**'],
  },
  role_create: {
    emoji: '',
    label: 'Criação de cargos em massa',
    meaning: 'Uma pessoa criou muitos cargos em sequência. Isso costuma vir junto de uma tentativa de bagunçar a hierarquia ou dar permissões a contas do atacante.',
    next: ['Revise a lista de cargos', 'Se precisar, volte a estrutura com `/backup restore id:{backup} remover_extras:True`'],
  },
  role_delete: {
    emoji: '',
    label: 'Exclusão de cargos em massa',
    meaning: 'Uma pessoa apagou vários cargos em sequência. Membros perdem acesso e a organização do servidor é desfeita.',
    next: ['Recrie os cargos com `/backup restore id:{backup}`', 'Revise quem tem a permissão **Gerenciar cargos**'],
  },
  perm_change: {
    emoji: '',
    label: 'Alterações suspeitas de permissões',
    meaning: 'Uma pessoa mexeu em muitas permissões de canais e cargos em pouco tempo. Pode ser uma tentativa de abrir canais privados ou tirar acesso da staff.',
    next: ['Confira as permissões dos canais principais', 'Se algo ficou errado, corrija com `/backup restore id:{backup}`'],
  },
  dangerous_perm: {
    emoji: '',
    label: 'Permissão crítica concedida',
    meaning: 'Alguém que não está na whitelist deu uma permissão poderosa (como Administrador) a um cargo ou membro. Com ela, quem recebe pode destruir o servidor.',
    next: ['Confirme com quem fez a alteração se ela era intencional', 'Se era legítima, adicione essa pessoa em **Hub → Acesso → Whitelist** e refaça a alteração'],
  },
  ban_kick: {
    emoji: '',
    label: 'Banimentos/expulsões em massa',
    meaning: 'Uma pessoa baniu ou expulsou muitos membros em pouco tempo. Isso é típico de conta de staff comprometida.',
    next: ['Confira a lista de banidos em **Configurações → Banimentos** e desfaça os indevidos', 'Revise quem tem permissão de banir e expulsar'],
  },
  auto_restore: {
    emoji: '',
    label: 'Restauração automática',
    meaning: 'Depois de neutralizar o ataque, o bot tenta restaurar sozinho o último backup feito antes dele, para o servidor voltar ao normal sem ninguém precisar agir.',
    next: ['Confira se canais, cargos e permissões voltaram como esperado', 'Se algo não ficou certo, restaure outro backup pelo Hub'],
  },
  self_attack: {
    emoji: '',
    label: 'Ataque contra o próprio VANTIS',
    meaning: 'Alguém tentou desarmar o bot de segurança, tirando permissões ou cargos dele. Atacantes fazem isso logo antes de destruir o servidor.',
    next: [
      'Deixe o cargo do VANTIS no **topo** da lista de cargos: assim só o Owner do Servidor consegue mexer nele',
      'Se as permissões não voltaram sozinhas, devolva **Administrador** ao cargo do VANTIS',
      'Revise quem tem Administrador e troque senhas de contas suspeitas',
    ],
  },
  bot_quarantine: {
    emoji: '',
    label: 'Bot novo em quarentena',
    meaning: 'Um bot que não foi convidado por alguém de confiança entrou no servidor. Bots de raid entram assim, então o VANTIS segura as permissões perigosas até alguém decidir.',
    next: ['Se você conhece o bot, clique em **Liberar o bot**: as permissões voltam sozinhas', 'Se não conhece, clique em **Expulsar o bot**'],
  },
  undone: {
    emoji: '',
    label: 'Engano desfeito',
    meaning: 'O Owner ou alguém da whitelist disse que um alerta foi engano, e o VANTIS devolveu o que dava.',
    next: [],
  },
  observe_end: {
    emoji: '',
    label: 'Modo de observação encerrado',
    meaning: 'A partir de agora o VANTIS age de verdade quando detecta um ataque.',
    next: [],
  },
  bot_allowed: {
    emoji: '',
    label: 'Bot permitido',
    meaning: 'Alguém de confiança adicionou ou liberou um bot. Ele continua vigiado contra ataques.',
    next: [],
  },
  bot_verified: {
    emoji: '',
    label: 'Bot verificado na whitelist',
    meaning: 'Bots verificados pelo Discord entram sozinhos na whitelist, para o VANTIS não atrapalhar o trabalho deles.',
    next: [],
  },
  backup_paused: {
    emoji: '',
    label: 'Backup automático pausado',
    meaning: 'Muitos canais ou cargos sumiram desde o último backup sem que um ataque fosse detectado. Para não trocar o backup bom por um servidor danificado, o backup automático foi pausado.',
    next: ['Se a remoção foi intencional, crie um backup novo com `/backup create`', 'Se não foi, restaure com `/backup restore` (sem informar o ID, o bot escolhe o último backup bom)'],
  },
  guild_update: {
    emoji: '',
    label: 'Servidor alterado sem autorização',
    meaning: 'Alguém fora da whitelist mudou o nome, o ícone ou configurações do servidor. Raids fazem isso para "assinar" o ataque. O bot voltou tudo como estava.',
    next: ['Confira se o nome e o ícone voltaram certo', 'Se a mudança era legítima, adicione a pessoa em **Hub → Acesso → Whitelist** e refaça'],
  },
  rename: {
    emoji: '',
    label: 'Renomeação em massa',
    meaning: 'Uma pessoa renomeou vários canais ou cargos em pouco tempo, como raids costumam fazer. Os nomes foram restaurados.',
    next: ['Confira os nomes dos canais e cargos', 'Revise quem tem permissão de gerenciar canais e cargos'],
  },
  emoji_delete: {
    emoji: '',
    label: 'Exclusão de emojis/figurinhas em massa',
    meaning: 'Uma pessoa apagou vários emojis ou figurinhas em sequência.',
    next: ['Emojis e figurinhas não entram no backup: reenvie os arquivos se tiver uma cópia'],
  },
  prune: {
    emoji: '',
    label: 'Expulsão em massa (limpeza de membros)',
    meaning: 'Alguém usou a "limpeza de membros" para expulsar muitas pessoas de uma vez. É um jeito rápido de esvaziar um servidor.',
    next: ['Divulgue o convite do servidor de novo para os membros voltarem', 'Revise quem tem a permissão **Expulsar membros**'],
  },
  hostile_action: {
    emoji: '',
    label: 'Atacante continuou agindo',
    meaning: 'Uma conta já identificada como atacante tentou fazer mais alterações. O bot desfez tudo automaticamente.',
    next: ['Se o atacante não foi expulso, arraste o cargo do VANTIS para o topo e expulse-o manualmente'],
  },
  bot_add: {
    emoji: '',
    label: 'Bot adicionado sem autorização',
    meaning: 'Alguém que não está na whitelist adicionou um bot ao servidor. Bots de "nuke" entram assim, com permissão de administrador, para apagar tudo em segundos.',
    next: ['Confirme com quem adicionou se o bot era esperado', 'Se for um bot legítimo, adicione o dono em **Hub → Acesso → Whitelist** (ou o próprio bot) e convide-o de novo'],
  },
  webhook_create: {
    emoji: '',
    label: 'Criação de webhooks em massa',
    meaning: 'Uma pessoa criou vários webhooks em pouco tempo. Webhooks enviam mensagens sem precisar de conta e são muito usados para spam em massa.',
    next: ['Revise os webhooks em **Configurações do servidor → Integrações**', 'Revise quem tem a permissão **Gerenciar webhooks**'],
  },
  scam_link: {
    emoji: '',
    label: 'Link de golpe bloqueado',
    meaning: 'Uma mensagem com link que imita Discord, Nitro ou Steam foi apagada. Esses links roubam contas; quem envia normalmente teve a própria conta invadida.',
    next: ['Avise o membro para trocar a senha e ativar a autenticação em 2 fatores', 'Se o link era legítimo, desative em **Hub → Mensagens do chat → Links**'],
  },
  invite_link: {
    emoji: '',
    label: 'Convite de outro servidor bloqueado',
    meaning: 'Um membro comum enviou convite para outro servidor e a mensagem foi apagada, conforme a configuração de links.',
    next: [],
  },
  spam: {
    emoji: '',
    label: 'Spam detectado',
    meaning: 'Uma conta mandou mensagens rápidas demais, repetidas ou com menções em massa. As mensagens foram apagadas.',
    next: ['Nada a fazer se foi um caso isolado', 'Se o castigo foi injusto, remova o timeout no perfil do membro'],
  },
  spam_raid: {
    emoji: '',
    label: 'Raid de spam',
    meaning: 'Várias contas começaram a fazer spam ao mesmo tempo. É uma raid coordenada para inundar os canais.',
    next: ['Confira os membros que entraram recentemente', 'Quando estiver tudo calmo, reabra o servidor com `/security unlock`'],
  },
  lockdown: {
    emoji: '',
    label: 'Modo de emergência ativado',
    meaning: 'O servidor foi bloqueado: membros comuns não podem enviar mensagens e novas entradas estão suspensas. Administradores continuam com acesso normal.',
    next: ['Quando o perigo passar, use `/security unlock` para voltar tudo como estava'],
  },
  unlock: {
    emoji: '',
    label: 'Modo de emergência desativado',
    meaning: 'O servidor voltou ao normal. As permissões de cada canal, o nível de verificação e os convites voltaram exatamente ao estado de antes do bloqueio.',
    next: [],
  },
  config_change: {
    emoji: '',
    label: 'Configuração do VANTIS alterada',
    meaning: 'Alguém mudou ajustes do VANTIS neste servidor.',
    next: ['Se não reconhece a mudança, desfaça no Hub e revise quem tem Administrador'],
  },
  access_role: {
    emoji: '',
    label: 'Cargo autorizado recebido',
    meaning: 'Um membro passou a ter um cargo que o Owner do Servidor escolheu para ligar e desligar a proteção. Ele só vale depois que o Owner do Servidor confirmar a pessoa.',
    next: ['Se foi você, confirme a pessoa em **Hub → Acesso → Quem liga e desliga**', 'Se não foi, tire o cargo e revise quem pode dar cargos'],
  },
  backup_restore: {
    emoji: '',
    label: 'Estrutura restaurada',
    meaning: 'A estrutura do servidor foi restaurada a partir de um backup: canais, categorias, cargos e permissões foram recriados ou corrigidos.',
    next: ['Confira se a ordem dos canais e cargos ficou como esperado'],
  },
};

const INCIDENT_LABELS = Object.fromEntries(Object.entries(INCIDENT_INFO).map(([k, v]) => [k, v.label]));

const SEVERITY = {
  low: { label: 'Baixa', icon: '', color: COLORS.ok },
  medium: { label: 'Média', icon: '', color: COLORS.warn },
  high: { label: 'Alta', icon: '', color: COLORS.brand },
  critical: { label: 'Crítica', icon: '', color: COLORS.danger },
};
const SEVERITY_LABEL = Object.fromEntries(Object.entries(SEVERITY).map(([k, v]) => [k, v.label]));
/** Barra de gravidade em texto: ■■■□ */
const SEVERITY_BAR = { low: '■□□□', medium: '■■□□', high: '■■■□', critical: '■■■■' };

/**
 * Registra um incidente no histórico do servidor.
 * @param {{type:string, severity?:string, summary:string, executorId?:string|null, details?:string[], actions?:string[]}} data
 */
function addIncident(guild, data) {
  const state = getGuildState(guild.id);
  const incident = {
    id: incidentId(),
    at: Date.now(),
    type: data.type,
    severity: data.severity || 'medium',
    summary: truncate(data.summary, 300),
    executorId: data.executorId || null,
    details: (data.details || []).map((d) => truncate(d, 300)).slice(0, 20),
    actions: (data.actions || []).map((a) => truncate(a, 300)).slice(0, 20),
    ...(data.why ? { why: data.why } : {}),
    ...(data.undo?.length ? { undo: data.undo } : {}),
    ...(data.observed ? { observed: true } : {}),
  };
  state.incidents.unshift(incident);
  saveGuildState(guild.id);
  return incident;
}

/** "Por que agiu", em uma frase: o texto do alerta e o ajuste do Hub que decidiu. */
function whyText(incident, config) {
  const spec = incident.why && CONFIG_SPEC[incident.why.section]?.options.find((o) => o.key === incident.why.key);
  if (!spec) return null;
  const v = config?.[spec.key];
  const now = spec.type === 'int' ? `: agora em ${v}` : spec.type === 'choice' ? `: ${spec.choices.find((c) => c.value === v)?.name || v}` : '';
  return `${incident.why.text ? `${incident.why.text} ` : ''}Ajuste do Hub: ${CONFIG_SPEC[incident.why.section].title} → ${spec.label}${now}.`;
}

/** Botões do alerta: desfazer e abrir o ajuste no Hub. */
function buttons(guild, incident) {
  const row = [];
  if (incident.undo?.length) row.push(new ButtonBuilder().setCustomId(`vundo|${guild.id}|${incident.id}`).setLabel('Foi engano: desfazer').setStyle(ButtonStyle.Secondary));
  const hub = require('./commands').dashboardUrl?.();
  if (incident.why && /^https?:\/\//.test(hub || '')) row.push(new ButtonBuilder().setLabel('Mudar este ajuste').setStyle(ButtonStyle.Link).setURL(`${hub.replace(/\/+$/, '')}/#/g/${guild.id}/${incident.why.section}/${incident.why.key}`));
  return row.length ? [new ActionRowBuilder().addComponents(row)] : [];
}

function incidentEmbed(incident, guildId) {
  const meta = INCIDENT_INFO[incident.type] || { emoji: '', label: incident.type, meaning: '', next: [] };
  const sev = SEVERITY[incident.severity] || SEVERITY.medium;
  // Backup recomendado: o último feito ANTES deste incidente (nunca um tirado durante o ataque).
  const latest = guildId ? listBackups(guildId).find((b) => !b.safety && !String(b.id).startsWith('imp-') && b.createdAt < incident.at)?.id || null : null;

  const embed = ui
    .raid(`Alerta de segurança  ·  ${sev.label}`)
    .setTitle(incident.observed ? `Observação: ${meta.label}` : meta.label)
    .setDescription(truncate(`${incident.summary}${meta.meaning && !incident.observed ? `\n-# ${meta.meaning}` : ''}`, 4096))
    .addFields(...ui.row(
      ui.field('Gravidade', `\`${SEVERITY_BAR[incident.severity] || '■■□□'}\`  ${sev.label}`),
      ui.field('Quando', `${ts(incident.at, 'T')}\n-# ${ts(incident.at, 'R')}`),
      incident.executorId ? ui.field('Responsável', `<@${incident.executorId}>\n-# \`${incident.executorId}\``) : null,
    ))
    .setTimestamp(incident.at);
  ui.footer(embed, `Incidente ${incident.id}  ·  /security logs incidente:${incident.id}`, ui.RAID);

  if (incident.details.length) embed.addFields(ui.field('O que foi detectado', ui.bullets(incident.details)));
  if (incident.actions.length) embed.addFields(incident.observed ? ui.field('O que o bot faria', `${ui.bullets(incident.actions)}\n-# Modo de observação ligado: nada foi feito.`) : ui.field('O que o bot fez', ui.actionLines(incident.actions)));
  const why = guildId && whyText(incident, getGuildState(guildId).config);
  if (why) embed.addFields(ui.field(incident.observed ? 'Por que avisou' : 'Por que agiu', why));

  const next = meta.next
    .filter((n) => latest || !n.includes('{backup}'))
    .map((n) => n.replace('{backup}', latest || ''))
    .map((n) => n.replace(/Painel → /g, 'Hub → '));
  if (next.length && !incident.observed) embed.addFields(ui.field('Próximos passos', ui.steps(next)));
  return embed;
}

/**
 * Envia o incidente para o canal de logs. Se `ping` for verdadeiro, menciona o cargo
 * de alerta e também avisa o dono do servidor por DM.
 */
async function alert(guild, incident, { ping = false, dmOwner = false, components = [] } = {}) {
  const { config } = getGuildState(guild.id);
  components = [...components, ...buttons(guild, incident)];
  const embed = incidentEmbed(incident, guild.id);
  let sent = false;

  if (config.logChannelId) {
    const channel = await guild.channels.fetch(config.logChannelId).catch(() => null);
    if (channel?.isTextBased()) {
      const mention = ping && config.alertRoleId ? `<@&${config.alertRoleId}>  alerta de segurança` : undefined;
      sent = await channel
        .send({
          content: mention,
          embeds: [embed],
          ...(components.length ? { components } : {}),
          allowedMentions: { roles: ping && config.alertRoleId ? [config.alertRoleId] : [] },
        })
        .then(() => true)
        .catch((e) => {
          console.warn(`[alerta] Não consegui enviar no canal de logs de ${guild.name}: ${e.message}`);
          return false;
        });
    }
  }

  // Sem canal de logs funcionando, ou ataque grave: avisa o dono direto.
  // o Owner pode escolher o que recebe; crítico e mudanças sensíveis sempre chegam
  if (prefs.ownerWants(guild, incident.severity, !sent || ping || dmOwner, dmOwner)) {
    const owner = await guild.fetchOwner().catch(() => null);
    if (owner) {
      const note = sent ? '' : '\n-# Você recebeu isto por DM porque o servidor não tem canal de logs configurado (**Hub → Proteção → Geral e emergência**).';
      await owner
        .send({ content: `Alerta de segurança em **${guild.name}**${note}`, embeds: [embed], ...(components.length ? { components } : {}) })
        .catch(() => {});
    }
  }
  await prefs.notify(guild, incident.severity, { content: `Alerta de segurança em **${guild.name}**`, embeds: [embed], ...(components.length ? { components } : {}) });
}

/** Atalho: registra e alerta. */
async function report(guild, data, opts) {
  const incident = addIncident(guild, data);
  await alert(guild, incident, opts).catch((e) => console.error('[alerta]', e));
  return incident;
}

module.exports = { addIncident, alert, report, incidentEmbed, whyText, INCIDENT_INFO, INCIDENT_LABELS, SEVERITY, SEVERITY_LABEL, SEVERITY_BAR };
