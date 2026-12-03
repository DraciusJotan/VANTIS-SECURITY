'use strict';

/**
 * Configuração do VANTIS Mod por servidor (fica em state.mod). Tudo é alterado pelo Hub.
 *
 * Regra de ouro: o Mod chega DESLIGADO. Nenhum filtro, punição automática ou log age
 * até um administrador ligar no Hub (um por um, ou com um pacote pronto que ele escolher).
 */
const MOD_VERSION = 2; // configs mais antigas (que vinham ligadas por padrão) voltam para o padrão desligado

const MOD_DEFAULTS = {
  enabled: true, // chave geral: pausa tudo de uma vez (os módulos abaixo começam desligados)

  // Moderação (comandos e casos)
  modLogChannelId: null,
  dmOnAction: false,
  warnExpireDays: 30,
  warnTimeoutAt: 0, // punição automática por acúmulo de warns: tudo desligado (0)
  warnTimeoutMin: 60,
  warnKickAt: 0,
  warnBanAt: 0,
  warnSteps: null, // [{ at, kind, min }]; null = as três opções antigas acima

  // Automod: cada filtro tem a sua punição
  automodEnabled: false,
  automodNoticeSec: 6,
  smartLimit: 10,
  smartDays: 7,
  logMessagesChannelId: null,
  logMembersChannelId: null,
  logRolesChannelId: null,
  logVoiceChannelId: null,
  automodNotice: true, // aviso rápido no canal quando uma mensagem é apagada
  automodTimeoutMin: 10, // duração do castigo quando a punição escolhida é "castigar"
  smartEnabled: false, // automod inteligente: decide sozinho, sem limites para configurar
  smartLevel: 'normal',
  smartFlood: true, smartScam: true, smartInvites: true, smartMentions: true, smartHate: true, smartStyle: true,
  smartStep1: 0, smartStep2: 5, smartStep3: 30, smartStep4: 360, smartStep5: 1440,
  amBadWords: false,
  amBadWordsPreset: false,
  badWords: [],
  badWordsAction: 'delete',
  amInvites: false,
  invitesAction: 'delete',
  amLinks: false,
  linkWhitelist: ['youtube.com', 'youtu.be', 'tenor.com', 'giphy.com', 'discord.com', 'twitch.tv'],
  linksAction: 'delete',
  amMentions: false,
  mentionMax: 5,
  mentionsAction: 'delete',
  amCaps: false,
  capsPercent: 80,
  capsMin: 15,
  capsAction: 'delete',
  amEmoji: false,
  emojiMax: 12,
  emojiAction: 'delete',
  amNewlines: false,
  newlineMax: 15,
  newlinesAction: 'delete',
  amZalgo: false,
  zalgoAction: 'delete',
  amFlood: false,
  floodMessages: 8,
  floodWindowSec: 6,
  floodAction: 'delete',
  amExemptRoleIds: [],
  amExemptChannelIds: [],

  // IA (OpenAI Moderation)
  aiNsfw: false,
  nsfwAction: 'delete',
  aiGore: false,
  goreAction: 'delete',
  aiText: false,
  toxicAction: 'delete',

  // Logs
  logChannelId: null,
  logMessages: false,
  logMembers: false,
  logRoles: false,
  logVoice: false,

  // Recursos
  appealsEnabled: false,
  memberPanel: true, // a pessoa vê os próprios avisos, nível e tickets no site

  // Entrada de membros
  verifyEnabled: false,
  verifyChannelId: null,
  verifyRoleId: null,
  minAccountAgeDays: 0,
  autoRoleIds: [],
  // Convites
  invEnabled: false,
  invMinAgeDays: 7,
  invChannelId: null,
  invJoinMsg: false,
  invLeaveMsg: false,
  invRemoveRoles: false,

  welcomeEnabled: false,
  welcomeChannelId: null,
  welcomeMessage: 'Bem-vindo(a), {user}! Você é o membro número {count} de **{server}**.',
  leaveEnabled: false,
  leaveChannelId: null,
  leaveMessage: '**{username}** saiu do servidor.',
};

const ACTIONS = [
  { name: 'Só apagar a mensagem', value: 'delete' },
  { name: 'Apagar e dar warn', value: 'delete_warn' },
  { name: 'Apagar e castigar', value: 'delete_timeout' },
  { name: 'Apagar e expulsar', value: 'delete_kick' },
  { name: 'Apagar e banir', value: 'delete_ban' },
];

// Dependências: a opção só fica disponível quando a outra estiver como indicado.
//   { key }            a outra está ligada / preenchida
//   { key, gt: 0 }     a outra é maior que 0
//   { key, is: [...] } a outra tem um destes valores
//   { any: [...] }     qualquer uma destas está ligada
const on = (key) => ({ key });
const act = (key, toggle, label) => ({ key, type: 'choice', choices: ACTIONS, label, help: 'O que acontece com quem quebrar esta regra.', dependsOn: on(toggle) });

/**
 * Opções do Hub, por área. Cada item vira um campo. `help` explica em uma frase o que a opção faz.
 * Tipos: bool, int, choice, channel, role, roles, channels, words, domains, text.
 */
const MOD_SPEC = {
  moderacao: {
    title: 'Moderação',
    description: 'Registro dos casos (ban, kick, castigo, warn) e punições automáticas por acúmulo de warns.',
    guide: 'Escolha um canal privado da staff para os casos. A punição automática por warns começa desligada: ligue só se quiser que o bot castigue, expulse ou bane sozinho quem juntar warns.',
    options: [
      { key: 'modLogChannelId', type: 'channel', label: 'Canal dos casos', help: 'Cada ban, kick, castigo e warn vira um caso numerado e é registrado aqui.' },
      { key: 'dmOnAction', type: 'bool', label: 'Avisar o membro por DM', help: 'Quem for punido recebe uma mensagem privada com o motivo.' },
      { key: 'appealsEnabled', type: 'bool', label: 'Aceitar recursos pelo site', help: 'Quem for banido, castigado ou receber warn pode pedir revisão no Hub. A equipe responde em Recursos.' },
      { key: 'memberPanel', type: 'bool', label: 'Painel do membro no site', help: 'Cada pessoa entra com o Discord e vê as próprias punições, nível, pontos, convites e tickets. Notas da equipe e quem puniu nunca aparecem.' },
      { key: 'warnExpireDays', type: 'int', min: 0, max: 365, label: 'Validade do warn (dias)', help: 'Warns mais velhos que isso deixam de contar. Use 0 para nunca expirar.' },
      { key: 'warnSteps', type: 'steps', label: 'Punições por acúmulo de warns', help: 'O que acontece ao chegar em cada número de warns. Sem nenhuma, nada é automático.' },
      { key: 'warnTimeoutAt', hidden: true, type: 'int', min: 0, max: 50, label: 'Castigar automaticamente ao chegar em (warns)', help: 'Quantos warns válidos levam a um castigo automático. 0 = desligado.' },
      { key: 'warnTimeoutMin', hidden: true, type: 'int', min: 1, max: 40320, label: 'Duração desse castigo (minutos)', help: 'Quanto tempo dura o castigo automático por warns.', dependsOn: { key: 'warnTimeoutAt', gt: 0 } },
      { key: 'warnKickAt', hidden: true, type: 'int', min: 0, max: 50, label: 'Expulsar automaticamente ao chegar em (warns)', help: 'Quantos warns válidos levam à expulsão automática. 0 = desligado.' },
      { key: 'warnBanAt', hidden: true, type: 'int', min: 0, max: 50, label: 'Banir automaticamente ao chegar em (warns)', help: 'Quantos warns válidos levam ao banimento automático. 0 = desligado.' },
    ],
  },
  automod: {
    title: 'Automod',
    description: 'Filtros que apagam mensagens problemáticas na hora. Cada filtro tem a sua própria punição.',
    guide: 'O jeito mais fácil é o pacote Inteligente: um clique e pronto. Se preferir, ligue os filtros um por um. Comece com "Só apagar a mensagem" e endureça depois. Risadas e reações curtas (kkkk, hahaha, emojis) nunca contam como CAPS.',
    options: [
      { key: 'automodEnabled', type: 'bool', label: 'Ligar o Automod', help: 'Chave geral dos filtros abaixo. Desligada, nenhum filtro age.' },
      { key: 'smartEnabled', type: 'bool', label: 'Automod inteligente', help: 'Cuida sozinho de flood, repetição, golpes, conta invadida, menções, convites e ofensas de ódio. Avisa na primeira vez e aumenta o castigo se a pessoa repetir. Nunca expulsa nem bane.', dependsOn: on('automodEnabled') },
      { key: 'smartLevel', type: 'choice', choices: [{ name: 'Leve', value: 'leve' }, { name: 'Normal (recomendado)', value: 'normal' }, { name: 'Rigoroso', value: 'rigoroso' }, { name: 'Personalizada', value: 'custom' }], label: 'Sensibilidade do inteligente', help: 'Quanto precisa acontecer para ele agir.', dependsOn: on('smartEnabled') },
      { key: 'smartLimit', type: 'int', min: 4, max: 40, label: 'Pontos para agir', help: 'Cada sinal ruim soma pontos, que somem com o tempo. Menor = mais rigoroso. O Normal usa 10.', dependsOn: { key: 'smartLevel', is: ['custom'] } },
      { key: 'smartDays', type: 'int', min: 1, max: 90, label: 'Esquecer as repetições depois de', help: 'Sem novas infrações por esse tempo, a pessoa volta ao começo.', dependsOn: on('smartEnabled') },
      { key: 'smartFlood', type: 'bool', label: 'Inteligente: flood e repetição', help: 'Mensagens rápidas demais ou copiadas várias vezes.', dependsOn: on('smartEnabled') },
      { key: 'smartScam', type: 'bool', label: 'Inteligente: golpes', help: 'Links falsos, iscas e contas invadidas.', dependsOn: on('smartEnabled') },
      { key: 'smartInvites', type: 'bool', label: 'Inteligente: convites', help: 'Convites de outros servidores. O convite do seu é sempre permitido.', dependsOn: on('smartEnabled') },
      { key: 'smartMentions', type: 'bool', label: 'Inteligente: menções', help: 'Quem marca gente demais.', dependsOn: on('smartEnabled') },
      { key: 'smartHate', type: 'bool', label: 'Inteligente: ofensas de ódio', help: 'Ofensas racistas e parecidas. Palavrão comum não entra.', dependsOn: on('smartEnabled') },
      { key: 'smartStyle', type: 'bool', label: 'Inteligente: poluição', help: 'Maiúsculas, emojis e texto corrompido em excesso.', dependsOn: on('smartEnabled') },
      { key: 'smartStep1', type: 'int', min: 0, max: 40320, label: '1ª vez: castigo (min)', help: 'Use 0 para só apagar e avisar.', dependsOn: on('smartEnabled') },
      { key: 'smartStep2', type: 'int', min: 0, max: 40320, label: '2ª vez: castigo (min)', help: 'Use 0 para só apagar.', dependsOn: on('smartEnabled') },
      { key: 'smartStep3', type: 'int', min: 0, max: 40320, label: '3ª vez: castigo (min)', help: 'Use 0 para só apagar.', dependsOn: on('smartEnabled') },
      { key: 'smartStep4', type: 'int', min: 0, max: 40320, label: '4ª vez: castigo (min)', help: 'Use 0 para só apagar.', dependsOn: on('smartEnabled') },
      { key: 'smartStep5', type: 'int', min: 0, max: 40320, label: '5ª vez em diante: castigo (min)', help: '1440 minutos são 24 horas.', dependsOn: on('smartEnabled') },
      { key: 'automodNotice', type: 'bool', label: 'Avisar no canal quando apagar', help: 'Mostra por alguns segundos "sua mensagem foi removida". O texto muda na aba Mensagens.', dependsOn: on('automodEnabled') },
      { key: 'automodNoticeSec', type: 'int', min: 2, max: 120, label: 'Quanto tempo o aviso fica', help: 'Depois disso o aviso é apagado.', dependsOn: on('automodNotice') },
      { key: 'automodTimeoutMin', type: 'int', min: 1, max: 40320, label: 'Duração do castigo (minutos)', help: 'Usada pelos filtros cuja punição é "Apagar e castigar".', dependsOn: on('automodEnabled') },
      { key: 'amBadWords', type: 'bool', label: 'Palavras proibidas', help: 'Apaga mensagens com palavras da lista, mesmo disfarçadas (p.u.t.a, PUUUTA).', dependsOn: on('automodEnabled') },
      { key: 'amBadWordsPreset', type: 'bool', label: 'Incluir a lista pronta de palavrões e ofensas', help: 'Uma lista comum em português e inglês, somada às suas palavras.', dependsOn: on('amBadWords') },
      { key: 'badWords', type: 'words', label: 'Suas palavras proibidas', help: 'Uma por linha.', dependsOn: on('amBadWords') },
      act('badWordsAction', 'amBadWords', 'Punição: palavras proibidas'),
      { key: 'amInvites', type: 'bool', label: 'Convites de outros servidores', help: 'Apaga links discord.gg que levam para outros servidores.', dependsOn: on('automodEnabled') },
      act('invitesAction', 'amInvites', 'Punição: convites'),
      { key: 'amLinks', type: 'bool', label: 'Links', help: 'Apaga links de sites que não estão na lista de permitidos.', dependsOn: on('automodEnabled') },
      { key: 'linkWhitelist', type: 'domains', label: 'Sites permitidos', help: 'Um por linha, por exemplo youtube.com.', dependsOn: on('amLinks') },
      act('linksAction', 'amLinks', 'Punição: links'),
      { key: 'amMentions', type: 'bool', label: 'Menções em massa', help: 'Apaga mensagens que marcam pessoas ou cargos demais.', dependsOn: on('automodEnabled') },
      { key: 'mentionMax', type: 'int', min: 2, max: 50, label: 'Máximo de menções por mensagem', help: 'Acima disso a mensagem é apagada.', dependsOn: on('amMentions') },
      act('mentionsAction', 'amMentions', 'Punição: menções'),
      { key: 'amCaps', type: 'bool', label: 'Excesso de maiúsculas', help: 'Apaga textos longos quase todos em CAPS. Risadas como KKKKK são ignoradas.', dependsOn: on('automodEnabled') },
      { key: 'capsPercent', type: 'int', min: 50, max: 100, label: 'Porcentagem de maiúsculas', help: 'A partir de quanto % de letras maiúsculas conta como CAPS.', dependsOn: on('amCaps') },
      { key: 'capsMin', type: 'int', min: 5, max: 200, label: 'Tamanho mínimo (letras)', help: 'Mensagens menores que isso nunca contam como CAPS.', dependsOn: on('amCaps') },
      act('capsAction', 'amCaps', 'Punição: CAPS'),
      { key: 'amEmoji', type: 'bool', label: 'Excesso de emojis', help: 'Apaga mensagens com emojis demais.', dependsOn: on('automodEnabled') },
      { key: 'emojiMax', type: 'int', min: 3, max: 100, label: 'Máximo de emojis por mensagem', help: 'Acima disso a mensagem é apagada.', dependsOn: on('amEmoji') },
      act('emojiAction', 'amEmoji', 'Punição: emojis'),
      { key: 'amNewlines', type: 'bool', label: 'Paredão de linhas', help: 'Apaga mensagens com quebras de linha demais.', dependsOn: on('automodEnabled') },
      { key: 'newlineMax', type: 'int', min: 5, max: 100, label: 'Máximo de linhas por mensagem', help: 'Acima disso a mensagem é apagada.', dependsOn: on('amNewlines') },
      act('newlinesAction', 'amNewlines', 'Punição: paredão'),
      { key: 'amZalgo', type: 'bool', label: 'Texto corrompido (zalgo)', help: 'Apaga textos com caracteres empilhados que poluem o chat.', dependsOn: on('automodEnabled') },
      act('zalgoAction', 'amZalgo', 'Punição: zalgo'),
      { key: 'amFlood', type: 'bool', label: 'Flood', help: 'Apaga mensagens de quem manda rápido demais. A pessoa precisa passar do limite sozinha.', dependsOn: on('automodEnabled') },
      { key: 'floodMessages', type: 'int', min: 3, max: 50, label: 'Mensagens', help: 'Quantas mensagens de uma pessoa, dentro da janela abaixo, contam como flood.', dependsOn: on('amFlood') },
      { key: 'floodWindowSec', type: 'int', min: 2, max: 60, label: 'Janela (segundos)', help: 'Em quantos segundos as mensagens são contadas.', dependsOn: on('amFlood') },
      act('floodAction', 'amFlood', 'Punição: flood'),
      { key: 'amExemptRoleIds', type: 'roles', label: 'Cargos que o Automod ignora', help: 'Quem tem um destes cargos nunca é filtrado. A staff (Gerenciar mensagens ou Castigar membros) já é ignorada.', dependsOn: on('automodEnabled') },
      { key: 'amExemptChannelIds', type: 'channels', label: 'Canais que o Automod ignora', help: 'O Automod não age nestes canais.', dependsOn: on('automodEnabled') },
    ],
  },
  ia: {
    title: 'Anti-NSFW e anti-gore',
    description: 'Inteligência artificial que olha as imagens e o texto e apaga o que for impróprio.',
    guide: 'Ligue só o que quiser. Canais marcados como +18 podem ter nudez; conteúdo sexual envolvendo menores é sempre apagado e a conta é castigada, em qualquer canal.',
    options: [
      { key: 'aiNsfw', type: 'bool', label: 'Bloquear nudez e conteúdo sexual', help: 'Analisa as imagens enviadas fora dos canais +18.' },
      { key: 'nsfwAction', type: 'choice', choices: ACTIONS, label: 'Punição: nudez', help: 'O que acontece com quem mandar.', dependsOn: on('aiNsfw') },
      { key: 'aiGore', type: 'bool', label: 'Bloquear gore e violência gráfica', help: 'Analisa as imagens enviadas em todos os canais.' },
      { key: 'goreAction', type: 'choice', choices: ACTIONS, label: 'Punição: gore', help: 'O que acontece com quem mandar.', dependsOn: on('aiGore') },
      { key: 'aiText', type: 'bool', label: 'Bloquear texto tóxico', help: 'Ódio, assédio, ameaças e incentivo à automutilação, mesmo sem palavrão.' },
      { key: 'toxicAction', type: 'choice', choices: ACTIONS, label: 'Punição: texto tóxico', help: 'O que acontece com quem mandar.', dependsOn: on('aiText') },
    ],
  },
  logs: {
    title: 'Logs',
    description: 'Registro do que acontece no servidor, num canal da staff.',
    guide: 'Escolha o canal primeiro; depois ligue o que quer registrar.',
    options: [
      { key: 'logChannelId', type: 'channel', label: 'Canal de logs', help: 'Onde os registros são publicados. Use um canal que só a staff vê.' },
      { key: 'logMessages', type: 'bool', label: 'Mensagens apagadas e editadas', help: 'Mostra o conteúdo antes e depois.', dependsOn: on('logChannelId') },
      { key: 'logMessagesChannelId', type: 'channel', label: 'Outro canal para as mensagens', help: 'Vazio = usa o canal de logs.', dependsOn: on('logMessages') },
      { key: 'logMembers', type: 'bool', label: 'Entradas, saídas e banimentos', help: 'Inclui a idade da conta de quem entra.', dependsOn: on('logChannelId') },
      { key: 'logMembersChannelId', type: 'channel', label: 'Outro canal para os membros', help: 'Vazio = usa o canal de logs.', dependsOn: on('logMembers') },
      { key: 'logRoles', type: 'bool', label: 'Cargos e apelidos', help: 'Cargos dados ou tirados e trocas de apelido.', dependsOn: on('logChannelId') },
      { key: 'logRolesChannelId', type: 'channel', label: 'Outro canal para os cargos', help: 'Vazio = usa o canal de logs.', dependsOn: on('logRoles') },
      { key: 'logVoice', type: 'bool', label: 'Canais de voz', help: 'Quem entrou, saiu ou trocou de canal de voz.', dependsOn: on('logChannelId') },
      { key: 'logVoiceChannelId', type: 'channel', label: 'Outro canal para a voz', help: 'Vazio = usa o canal de logs.', dependsOn: on('logVoice') },
    ],
  },
  convites: {
    title: 'Convites',
    description: 'Descobre quem convidou cada pessoa e conta os convites de cada um.',
    guide: 'Ligue o rastreador e pronto. O ranking e os prêmios ficam na aba Convites. O VANTIS precisa da permissão Gerenciar servidor.',
    options: [
      { key: 'invEnabled', type: 'bool', label: 'Rastrear convites', help: 'Guarda quem convidou cada pessoa que entrar a partir de agora.' },
      { key: 'invMinAgeDays', type: 'int', min: 0, max: 365, label: 'Idade mínima da conta (dias)', help: 'Contas mais novas não contam como convite, para ninguém ganhar com conta falsa. Use 0 para contar todas.', dependsOn: on('invEnabled') },
      { key: 'invChannelId', type: 'channel', label: 'Canal dos convites', help: 'Onde saem os avisos de convite e de prêmio.', dependsOn: on('invEnabled') },
      { key: 'invJoinMsg', type: 'bool', label: 'Avisar quem convidou', help: 'Uma mensagem a cada entrada. O texto muda na aba Mensagens.', dependsOn: on('invChannelId') },
      { key: 'invLeaveMsg', type: 'bool', label: 'Avisar quando sair', help: 'Mostra de quem era o convite.', dependsOn: on('invChannelId') },
      { key: 'invRemoveRoles', type: 'bool', label: 'Tirar o prêmio de quem perder convites', help: 'Se os convidados saírem e o número cair, o cargo sai junto.', dependsOn: on('invEnabled') },
    ],
  },
  entrada: {
    title: 'Entrada de membros',
    description: 'Verificação por botão, bloqueio de contas novas, cargos automáticos e mensagens de boas-vindas e saída.',
    guide: 'Para a verificação: crie um cargo "Verificado", deixe os canais visíveis só para ele, escolha o canal e o cargo aqui e clique em "Publicar mensagem de verificação".',
    options: [
      { key: 'verifyEnabled', type: 'bool', label: 'Verificação por botão', help: 'Novos membros clicam em "Verificar" para ganhar o cargo abaixo.' },
      { key: 'verifyChannelId', type: 'channel', label: 'Canal da verificação', help: 'Onde fica a mensagem com o botão.', dependsOn: on('verifyEnabled') },
      { key: 'verifyRoleId', type: 'role', label: 'Cargo de verificado', help: 'Cargo dado ao clicar em Verificar.', dependsOn: on('verifyEnabled') },
      { key: 'minAccountAgeDays', type: 'int', min: 0, max: 365, label: 'Idade mínima da conta (dias)', help: 'Contas mais novas são expulsas ao entrar (contas fake e alts). 0 = desligado.' },
      { key: 'autoRoleIds', type: 'roles', label: 'Cargos automáticos', help: 'Dados a todo membro que entra.' },
      { key: 'welcomeEnabled', type: 'bool', label: 'Mensagem de boas-vindas', help: 'Manda uma mensagem quando alguém entra.' },
      { key: 'welcomeChannelId', type: 'channel', label: 'Canal de boas-vindas', help: 'Onde a mensagem aparece.', dependsOn: on('welcomeEnabled') },
      { key: 'welcomeMessage', type: 'text', max: 500, label: 'Texto de boas-vindas', help: '{user} marca a pessoa, {username} é o nome, {server} o servidor e {count} o número de membros. Para imagem, cor e mais, use a aba Mensagens: ela vale no lugar deste texto.', dependsOn: on('welcomeEnabled') },
      { key: 'leaveEnabled', type: 'bool', label: 'Mensagem de saída', help: 'Avisa quando alguém sai.' },
      { key: 'leaveChannelId', type: 'channel', label: 'Canal de saída', help: 'Onde o aviso aparece.', dependsOn: on('leaveEnabled') },
      { key: 'leaveMessage', type: 'text', max: 500, label: 'Texto de saída', help: 'Use {username} e {server}.', dependsOn: on('leaveEnabled') },
    ],
  },
};

/** Pacotes prontos: só aplicados quando o administrador escolhe um no Hub. */
const PRESETS = {
  inteligente: {
    label: 'Inteligente (recomendado)',
    text: 'Um clique e pronto: o bot decide sozinho, avisa primeiro e castiga quem insiste. Golpe e conta invadida levam 24 horas na hora.',
    values: { automodEnabled: true, smartEnabled: true, smartLevel: 'normal', dmOnAction: true },
  },
  leve: {
    label: 'Leve',
    text: 'Só apaga convites e palavrões da lista pronta. Ninguém é punido.',
    values: { automodEnabled: true, amInvites: true, invitesAction: 'delete', amBadWords: true, amBadWordsPreset: true, badWordsAction: 'delete', amMentions: true, mentionMax: 8, mentionsAction: 'delete' },
  },
  equilibrado: {
    label: 'Equilibrado',
    text: 'Leve + flood, CAPS e zalgo, com warn para convites e menções em massa. Castiga quem juntar 3 warns.',
    values: {
      automodEnabled: true, amInvites: true, invitesAction: 'delete_warn', amBadWords: true, amBadWordsPreset: true, badWordsAction: 'delete',
      amMentions: true, mentionMax: 6, mentionsAction: 'delete_warn', amFlood: true, floodMessages: 8, floodWindowSec: 6, floodAction: 'delete',
      amCaps: true, capsPercent: 80, capsMin: 20, capsAction: 'delete', amZalgo: true, zalgoAction: 'delete',
      warnTimeoutAt: 3, warnTimeoutMin: 30, dmOnAction: true,
    },
  },
  rigido: {
    label: 'Rígido',
    text: 'Todos os filtros com warn, castigo com 3 warns e expulsão com 5. Para servidores grandes e abertos.',
    values: {
      automodEnabled: true, amInvites: true, invitesAction: 'delete_warn', amBadWords: true, amBadWordsPreset: true, badWordsAction: 'delete_warn',
      amMentions: true, mentionMax: 5, mentionsAction: 'delete_timeout', amFlood: true, floodMessages: 6, floodWindowSec: 6, floodAction: 'delete_warn',
      amCaps: true, capsPercent: 75, capsMin: 15, capsAction: 'delete', amEmoji: true, emojiMax: 12, emojiAction: 'delete', amNewlines: true, newlineMax: 15,
      newlinesAction: 'delete', amZalgo: true, zalgoAction: 'delete_warn', warnTimeoutAt: 3, warnTimeoutMin: 60, warnKickAt: 5, dmOnAction: true,
    },
  },
};

// Onde cada opção aparece na tela: um bloco recolhível por assunto.
const SECTIONS = [
  ['Automod inteligente', /^smart/], ['Aviso no canal', /^automodNotice/], ['Palavras proibidas', /^(?:amBadWords|badWords)/], ['Convites', /^(?:amInvites|invites)/], ['Links', /^(?:amLinks|link)/],
  ['Menções', /^(?:amMentions|mention)/], ['Maiúsculas', /^(?:amCaps|caps)/], ['Emojis', /^(?:amEmoji|emoji)/], ['Linhas demais', /^(?:amNewlines|newline)/], ['Texto corrompido', /^(?:amZalgo|zalgo)/],
  ['Flood', /^(?:amFlood|flood)/], ['Quem fica de fora', /^amExempt/], ['Duração do castigo', /^automodTimeoutMin/],
  ['Verificação', /^verify/], ['Contas novas e cargos', /^(?:minAccount|autoRole)/], ['Boas-vindas', /^welcome/], ['Saída', /^leave/],
  ['Nudez', /^(?:aiNsfw|nsfw)/], ['Violência gráfica', /^(?:aiGore|gore)/], ['Texto tóxico', /^(?:aiText|toxic)/],
];
for (const g of Object.values(MOD_SPEC)) for (const o of g.options) { const sec = SECTIONS.find(([, re]) => re.test(o.key)); if (sec && g !== MOD_SPEC.convites) o.section = sec[0]; }

const ALL_SPECS = () => Object.values(MOD_SPEC).flatMap((g) => g.options);

const merged = new WeakSet(); // configs já completadas com os padrões (evita refazer a cada mensagem)

function getMod(state) {
  if (state.mod && merged.has(state.mod)) return state.mod;
  // Versões antigas vinham com quase tudo ligado: volta tudo para o padrão desligado, uma vez.
  if (state.mod && (state.mod.v || 0) < MOD_VERSION) state.mod = { v: MOD_VERSION };
  state.mod = { ...MOD_DEFAULTS, ...(state.mod || {}), v: MOD_VERSION };
  merged.add(state.mod);
  return state.mod;
}

/** A opção está disponível (as opções de que ela depende estão ligadas)? */
function depOk(dep, mod) {
  if (!dep) return true;
  if (dep.any) return dep.any.some((k) => Boolean(mod[k]));
  const v = mod[dep.key];
  if (dep.gt !== undefined) return Number(v) > dep.gt;
  if (dep.is) return dep.is.includes(v);
  return Array.isArray(v) ? v.length > 0 : Boolean(v);
}

const SNOW = /^\d{17,20}$/;
const DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

const labelOf = (key) => ALL_SPECS().find((s) => s.key === key)?.label || key;
const STEP_KINDS = ['timeout', 'kick', 'ban', 'tempban'];
const LEGACY_WARN = ['warnTimeoutAt', 'warnTimeoutMin', 'warnKickAt', 'warnBanAt'];

/** Etapas por acúmulo de warns, venham da lista nova ou das três opções antigas. */
function stepsOf(mod) {
  if (mod.warnSteps) return mod.warnSteps;
  // na regra antiga, com o mesmo número, valia a mais grave
  const out = new Map();
  if (mod.warnTimeoutAt) out.set(mod.warnTimeoutAt, { at: mod.warnTimeoutAt, kind: 'timeout', min: mod.warnTimeoutMin });
  if (mod.warnKickAt) out.set(mod.warnKickAt, { at: mod.warnKickAt, kind: 'kick', min: 0 });
  if (mod.warnBanAt) out.set(mod.warnBanAt, { at: mod.warnBanAt, kind: 'ban', min: 0 });
  return [...out.values()].sort((a, b) => a.at - b.at);
}

function cleanSteps(v) {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > 20) throw new Error('Punições por warns: no máximo 20 etapas.');
  const seen = new Set();
  return v.map((s) => {
    const at = Number(s?.at); const min = Number(s?.min || 0);
    if (!Number.isInteger(at) || at < 1 || at > 100 || seen.has(at)) throw new Error('Punições por warns: cada etapa precisa de um número diferente, de 1 a 100.');
    seen.add(at);
    if (!STEP_KINDS.includes(s.kind)) throw new Error('Punições por warns: opção inválida.');
    const timed = s.kind === 'timeout' || s.kind === 'tempban';
    const top = s.kind === 'timeout' ? 40_320 : 525_600;
    if (timed && (!Number.isInteger(min) || min < 1 || min > top)) throw new Error(s.kind === 'timeout' ? 'O castigo vai de 1 minuto a 28 dias.' : 'O banimento temporário vai de 1 minuto a 365 dias.');
    return { at, kind: s.kind, min: timed ? min : 0 };
  }).sort((a, b) => a.at - b.at);
}

/** Valida e aplica uma alteração vinda do Hub. Devolve as chaves alteradas. `exact`: valores já completos (desfazer, importar). */
function updateMod(state, partial, { exact = false } = {}) {
  const mod = getMod(state);
  const specs = ALL_SPECS();
  const changed = [];
  const next = {}; // valida tudo antes: um erro no meio não deixa a configuração pela metade
  for (const [key, raw] of Object.entries(partial || {})) {
    const spec = specs.find((s) => s.key === key);
    if (!spec && key !== 'enabled') throw new Error(`Opção desconhecida: ${key}`);
    let v = raw;
    const type = spec?.type || 'bool';
    if (type === 'bool') { if (typeof v !== 'boolean') throw new Error(`${spec?.label || key}: use ligado ou desligado`); }
    else if (type === 'int') {
      v = Number(v);
      if (!Number.isInteger(v) || v < spec.min || v > spec.max) throw new Error(`${spec.label}: entre ${spec.min} e ${spec.max}`);
    } else if (type === 'choice') { if (!spec.choices.some((c) => c.value === v)) throw new Error(`${spec.label}: opção inválida`); }
    else if (type === 'channel' || type === 'role') { if (v !== null && v !== '' && !SNOW.test(String(v))) throw new Error(`${spec.label}: inválido`); v = v || null; }
    else if (type === 'roles' || type === 'channels') {
      if (!Array.isArray(v) || v.some((x) => !SNOW.test(String(x)))) throw new Error(`${spec.label}: lista inválida`);
      v = [...new Set(v.map(String))].slice(0, 50);
    } else if (type === 'words') {
      if (!Array.isArray(v)) throw new Error(`${spec.label}: lista inválida`);
      v = [...new Set(v.map((w) => String(w).trim().toLowerCase()).filter(Boolean).map((w) => w.slice(0, 60)))].slice(0, 500);
    } else if (type === 'domains') {
      if (!Array.isArray(v)) throw new Error(`${spec.label}: lista inválida`);
      v = [...new Set(v.map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean))];
      if (v.some((d) => !DOMAIN.test(d))) throw new Error(`${spec.label}: use domínios como youtube.com`);
      v = v.slice(0, 200);
    } else if (type === 'text') {
      v = String(v ?? '').slice(0, spec.max || 500);
    }
    else if (type === 'steps') v = cleanSteps(v);
    next[key] = v;
  }
  // mexer nas opções antigas (ex.: pacote pronto) troca a lista de etapas
  if (!exact && !('warnSteps' in next) && LEGACY_WARN.some((k) => k in next && next[k] !== mod[k])) next.warnSteps = null;
  for (const [key, v] of Object.entries(next)) if (JSON.stringify(mod[key]) !== JSON.stringify(v)) { mod[key] = v; changed.push(key); }
  if (changed.length) mod.configured = true;
  return changed;
}

/** Aplica um pacote pronto por cima da configuração atual. */
function applyPreset(state, name) {
  const preset = PRESETS[name];
  if (!preset) throw new Error('Pacote desconhecido.');
  return updateMod(state, preset.values);
}

module.exports = { ALL_SPECS, labelOf, stepsOf, MOD_VERSION, MOD_DEFAULTS, MOD_SPEC, ACTIONS, PRESETS, getMod, updateMod, applyPreset, depOk };
