'use strict';

/**
 * Configuração padrão de cada servidor. Tudo é alterado pelo painel web.
 * Janelas em segundos, durações em minutos/horas conforme o nome.
 */
const DEFAULT_CONFIG = {
  // Geral
  enabled: true,
  logChannelId: null,
  alertRoleId: null,
  trustedUserIds: [],
  weeklySummary: true, // resumo semanal no canal de alertas
  whitelistVerified: true, // bots verificados pelo Discord entram sozinhos na whitelist
  whitelistRemoved: [], // bots verificados que o Owner tirou à mão: não voltam sozinhos
  autoLockdown: true,
  autoUnlockMin: 0, // 0 = só desbloqueia manualmente
  blockJoinsInLockdown: true,
  raiseVerification: true,

  // Entradas
  joinLimit: 10,
  joinWindowSec: 15,
  minAccountAgeDays: 7,
  newAccountLimit: 5,
  newAccountWindowSec: 30,
  cloneNames: 4, // contas novas com nome quase igual em 5 min (0 = desligado)
  cloneBatch: 6, // contas novas criadas quase juntas em 5 min (0 = desligado)
  raidJoinAction: 'kick', // none | kick | ban — aplicado a quem entrou durante a onda

  // Ações estruturais (contadas por executor, via registro de auditoria)
  actionWindowSec: 30,
  channelDeleteLimit: 3,
  channelCreateLimit: 3,
  roleCreateLimit: 5,
  roleDeleteLimit: 3,
  permChangeLimit: 5,
  banKickLimit: 5,
  executorAction: 'strip', // none | strip | kick | ban
  undoCreations: true,
  revertDangerousPerms: true,
  autoRestore: true, // restaura sozinho o backup de antes do ataque, depois de neutralizá-lo
  autoRestoreDelaySec: 45, // quanto tempo sem ações do atacante antes de restaurar (não aparece no painel)
  blockBotAdds: true,
  quarantineBots: true,
  webhookCreateLimit: 3,
  renameLimit: 3,
  protectServerSettings: true,

  // Links
  blockScamLinks: true,
  blockInvites: false,
  linkTimeoutMin: 60,

  // Spam
  spamMessages: 7,
  spamWindowSec: 5,
  spamDuplicates: 4,
  spamMentions: 6,
  spamTimeoutMin: 10,
  raidSpamUsers: 3,

  // Backup
  backupIntervalHours: 24, // 0 = desliga o backup automático
  maxBackups: 10,
};

const ACTION_CHOICES = {
  executor: [
    { name: 'Nenhuma (só alertar)', value: 'none' },
    { name: 'Remover todos os cargos', value: 'strip' },
    { name: 'Expulsar', value: 'kick' },
    { name: 'Banir', value: 'ban' },
  ],
  join: [
    { name: 'Nenhuma (só bloquear novas entradas)', value: 'none' },
    { name: 'Expulsar quem entrou na onda', value: 'kick' },
    { name: 'Banir quem entrou na onda', value: 'ban' },
  ],
};

/**
 * Opções do painel, agrupadas por seção. Cada item vira um campo do painel e
 * aponta para uma chave de DEFAULT_CONFIG.
 */
const CONFIG_SPEC = {
  geral: {
    title: 'Geral',
    description: 'Ativar/desativar, canal de logs, cargo de alerta e modo de emergência',
    options: [
      { opt: 'ativo', key: 'enabled', type: 'bool', label: 'Proteção ativa', help: 'Liga ou desliga toda a detecção automática. Os comandos continuam funcionando.' },
      { opt: 'canal_logs', key: 'logChannelId', type: 'channel', label: 'Canal de logs/alertas', help: 'Onde o bot publica alertas e o histórico de ações. Recomendo um canal privado da staff.' },
      { opt: 'cargo_alerta', key: 'alertRoleId', type: 'role', label: 'Cargo mencionado nos alertas', help: 'Cargo marcado quando um ataque é detectado (ex.: @Staff). Sem ele, só o Owner do Servidor recebe DM.' },
      { opt: 'lockdown_automatico', key: 'autoLockdown', type: 'bool', label: 'Emergência automática ao detectar ataque', help: 'Ao detectar um ataque, o bot bloqueia o servidor sozinho, sem esperar um admin.' },
      { opt: 'desbloqueio_auto_min', key: 'autoUnlockMin', dependsOn: { key: 'autoLockdown' }, type: 'int', min: 0, max: 10080, label: 'Desbloqueio automático (min, 0 = manual)', help: 'Depois de quantos minutos o bloqueio automático é desfeito. 0 = só um admin desbloqueia.' },
      { opt: 'bloquear_entradas', key: 'blockJoinsInLockdown', type: 'bool', label: 'Impedir entradas durante o bloqueio', help: 'Durante o bloqueio, pausa os convites e expulsa quem conseguir entrar.' },
      { opt: 'resumo_semanal', key: 'weeklySummary', type: 'bool', label: 'Resumo semanal', help: 'Uma vez por semana, conta no canal de alertas o que o VANTIS detectou. Precisa do canal de alertas.' },
      { opt: 'elevar_verificacao', key: 'raiseVerification', type: 'bool', label: 'Elevar nível de verificação no bloqueio', help: 'Durante o bloqueio, exige o nível máximo de verificação (telefone verificado).' },
    ],
  },
  entradas: {
    title: 'Entradas',
    description: 'Detecção de entrada em massa e de contas suspeitas',
    options: [
      { opt: 'limite', key: 'joinLimit', type: 'int', min: 2, max: 500, label: 'Entradas para disparar', help: 'Quantas entradas dentro da janela abaixo contam como raid.' },
      { opt: 'janela_seg', key: 'joinWindowSec', type: 'int', min: 3, max: 3600, label: 'Janela das entradas (s)', help: 'Período (em segundos) em que as entradas são contadas.' },
      { opt: 'idade_minima_dias', key: 'minAccountAgeDays', type: 'int', min: 0, max: 365, label: 'Conta suspeita se mais nova que (dias)', help: 'Contas criadas há menos dias que isso são consideradas suspeitas.' },
      { opt: 'contas_novas_limite', key: 'newAccountLimit', type: 'int', min: 2, max: 500, label: 'Contas suspeitas para disparar', help: 'Quantas contas suspeitas entrando juntas contam como raid.' },
      { opt: 'contas_novas_janela_seg', key: 'newAccountWindowSec', type: 'int', min: 3, max: 3600, label: 'Janela das contas suspeitas (s)', help: 'Período (em segundos) em que as contas suspeitas são contadas.' },
      { opt: 'clones_nome', key: 'cloneNames', type: 'int', min: 0, max: 100, label: 'Contas novas com nome quase igual', help: 'Quantas, em 5 minutos, contam como raid. Use 0 para desligar. O menor limite é 3.' },
      { opt: 'clones_lote', key: 'cloneBatch', type: 'int', min: 0, max: 100, label: 'Contas novas criadas quase juntas', help: 'Quantas, em 5 minutos, contam como raid. Use 0 para desligar. O menor limite é 3.' },
      { opt: 'acao_raid', key: 'raidJoinAction', type: 'choice', choices: ACTION_CHOICES.join, label: 'Ação sobre quem entrou na onda', help: 'O que fazer com quem entrou durante a onda que disparou o alarme.' },
    ],
  },
  protecao: {
    title: 'Proteção da estrutura',
    description: 'Limites por pessoa para exclusão/criação de canais, cargos e permissões',
    options: [
      { opt: 'acao_executor', key: 'executorAction', type: 'choice', choices: ACTION_CHOICES.executor, label: 'Ação contra o responsável', help: 'O que fazer com quem passou do limite (quem apagou/criou canais em massa, etc.).' },
      { opt: 'janela_seg', key: 'actionWindowSec', type: 'int', min: 5, max: 3600, label: 'Janela das ações (s)', help: 'Período (em segundos) em que as ações de cada pessoa são contadas.' },
      { opt: 'exclusao_canais', key: 'channelDeleteLimit', type: 'int', min: 1, max: 100, label: 'Exclusões de canal/categoria', help: 'Quantos canais/categorias uma pessoa pode apagar dentro da janela.' },
      { opt: 'criacao_canais', key: 'channelCreateLimit', type: 'int', min: 1, max: 100, label: 'Criações de canal', help: 'Quantos canais uma pessoa pode criar dentro da janela.' },
      { opt: 'criacao_cargos', key: 'roleCreateLimit', type: 'int', min: 1, max: 100, label: 'Criações de cargo', help: 'Quantos cargos uma pessoa pode criar dentro da janela.' },
      { opt: 'exclusao_cargos', key: 'roleDeleteLimit', type: 'int', min: 1, max: 100, label: 'Exclusões de cargo', help: 'Quantos cargos uma pessoa pode apagar dentro da janela.' },
      { opt: 'permissoes', key: 'permChangeLimit', type: 'int', min: 1, max: 100, label: 'Alterações de permissão', help: 'Quantas alterações de permissão uma pessoa pode fazer dentro da janela.' },
      { opt: 'banimentos', key: 'banKickLimit', type: 'int', min: 1, max: 100, label: 'Banimentos/expulsões', help: 'Quantos banimentos/expulsões uma pessoa pode fazer dentro da janela.' },
      { opt: 'restaurar_auto', key: 'autoRestore', type: 'bool', label: 'Restaurar o servidor sozinho depois de um ataque', help: 'Depois de neutralizar um ataque, o bot espera ele parar e restaura o último backup feito antes do ataque (canais, cargos e permissões). Antes, salva uma foto do estado atual para poder desfazer.' },
      { opt: 'desfazer_criacoes', key: 'undoCreations', type: 'bool', label: 'Apagar canais/cargos criados pelo atacante', help: 'Apaga automaticamente os canais e cargos criados por quem passou do limite.' },
      { opt: 'reverter_permissoes', key: 'revertDangerousPerms', type: 'bool', label: 'Reverter permissões perigosas concedidas', help: 'Desfaz na hora quando alguém fora da whitelist concede Administrador ou permissões críticas.' },
      { opt: 'quarentena_bots', key: 'quarantineBots', type: 'bool', label: 'Quarentena de bots novos', help: 'Bot convidado pelo Owner ou por alguém da whitelist entra normalmente. Qualquer outro tem as permissões perigosas retiradas até alguém clicar em Liberar ou Expulsar no alerta.' },
      { opt: 'bloquear_bots', key: 'blockBotAdds', type: 'bool', label: 'Segurar bots adicionados por quem está fora da whitelist', help: 'O bot fica sem as permissões perigosas e o alerta pergunta: liberar ou expulsar. Se não der para tirar as permissões, ele é expulso. Bot verificado pelo Discord só vai para a quarentena, se ela estiver ligada.' },
      { opt: 'renomeacoes', key: 'renameLimit', type: 'int', min: 1, max: 50, label: 'Renomeações de canal/cargo', help: 'Quantos canais/cargos uma pessoa pode renomear dentro da janela. Raids costumam renomear tudo com o nome do grupo.' },
      { opt: 'proteger_servidor', key: 'protectServerSettings', type: 'bool', label: 'Proteger nome, ícone e configurações do servidor', help: 'Se alguém fora da whitelist mudar nome, ícone, banner, verificação ou outras configurações do servidor, o bot desfaz na hora.' },
      { opt: 'criacao_webhooks', key: 'webhookCreateLimit', type: 'int', min: 1, max: 50, label: 'Criações de webhook', help: 'Quantos webhooks uma pessoa pode criar dentro da janela. Webhooks em massa são usados para spam.' },
    ],
  },
  links: {
    title: 'Links',
    description: 'Links de golpe (phishing) e convites de outros servidores',
    options: [
      { opt: 'bloquear_golpes', key: 'blockScamLinks', type: 'bool', label: 'Bloquear links de golpe', help: 'Apaga links que imitam Discord, Nitro ou Steam (ex.: "dlscord-nitro.gift"). Staff com Gerenciar mensagens é ignorada.' },
      { opt: 'bloquear_convites', key: 'blockInvites', type: 'bool', label: 'Bloquear convites de outros servidores', help: 'Apaga links discord.gg / discord.com/invite enviados por membros comuns. Convites do próprio servidor (URL personalizada) são permitidos.' },
      { opt: 'castigo_golpe_min', key: 'linkTimeoutMin', dependsOn: { key: 'blockScamLinks' }, type: 'int', min: 0, max: 40320, label: 'Castigo por link de golpe (min, 0 = não)', help: 'Quem manda link de golpe geralmente teve a conta invadida; o castigo impede que continue espalhando.' },
    ],
  },
  spam: {
    title: 'Spam',
    description: 'Mensagens repetitivas, flood e menções em massa',
    options: [
      { opt: 'mensagens', key: 'spamMessages', type: 'int', min: 2, max: 100, label: 'Mensagens por pessoa', help: 'Quantas mensagens seguidas de uma pessoa contam como flood.' },
      { opt: 'janela_seg', key: 'spamWindowSec', type: 'int', min: 1, max: 300, label: 'Janela do flood (s)', help: 'Período (em segundos) em que as mensagens são contadas.' },
      { opt: 'repetidas', key: 'spamDuplicates', type: 'int', min: 2, max: 100, label: 'Mensagens idênticas', help: 'Quantas mensagens iguais seguidas contam como spam.' },
      { opt: 'mencoes', key: 'spamMentions', type: 'int', min: 2, max: 100, label: 'Menções numa mensagem', help: 'Quantas menções numa única mensagem contam como spam.' },
      { opt: 'timeout_min', key: 'spamTimeoutMin', type: 'int', min: 0, max: 40320, label: 'Castigo do spammer (min, 0 = não)', help: 'Duração do castigo (timeout) aplicado a quem faz spam. 0 = só apaga as mensagens.' },
      { opt: 'usuarios_raid', key: 'raidSpamUsers', type: 'int', min: 2, max: 100, label: 'Spammers simultâneos = raid', help: 'Quantas pessoas fazendo spam ao mesmo tempo contam como raid (ativa a emergência).' },
    ],
  },
  backup: {
    title: 'Backup',
    description: 'Frequência e quantidade de backups automáticos',
    options: [
      { opt: 'intervalo_horas', key: 'backupIntervalHours', type: 'int', min: 0, max: 720, label: 'Backup automático a cada (h, 0 = desligado)', help: 'De quantas em quantas horas o bot salva a estrutura sozinho. 0 = desligado.' },
      { opt: 'maximo', key: 'maxBackups', dependsOn: { key: 'backupIntervalHours', gt: 0 }, type: 'int', min: 1, max: 50, label: 'Backups automáticos guardados', help: 'Quantos backups automáticos guardar. Os manuais nunca são apagados automaticamente.' },
    ],
  },
};

/**
 * Ajustes em configurações já salvas quando um padrão muda por segurança.
 * Só altera valores que ainda estão no padrão antigo (o que o admin escolheu é mantido).
 */
const CONFIG_VERSION = 2;
function migrateConfig(cfg) {
  const v = cfg.configVersion || 1;
  if (v < 2) {
    // v2: 4 canais criados por uma raid passavam do limite antigo de 5.
    if (cfg.channelCreateLimit === 5) cfg.channelCreateLimit = 3;
  }
  cfg.configVersion = CONFIG_VERSION;
  return cfg;
}

module.exports = { DEFAULT_CONFIG, CONFIG_SPEC, ACTION_CHOICES, migrateConfig };
