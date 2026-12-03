'use strict';

/** Tudo o que dá para personalizar numa fila. O Hub monta as telas a partir daqui. */

const STYLES = [{ name: 'Azul', value: 'Primary' }, { name: 'Cinza', value: 'Secondary' }, { name: 'Verde', value: 'Success' }, { name: 'Vermelho', value: 'Danger' }];
const on = (key) => ({ key });
const is = (key, ...v) => ({ key, is: v });
const bool = (key, def, label, help, dependsOn) => ({ key, def, type: 'bool', label, help, dependsOn });
const int = (key, def, min, max, label, help, dependsOn) => ({ key, def, type: 'int', min, max, label, help, dependsOn });
const text = (key, def, max, label, help, dependsOn) => ({ key, def, type: 'text', max, label, help, dependsOn });
const choice = (key, def, choices, label, help, dependsOn) => ({ key, def, type: 'choice', choices: choices.map(([value, name]) => ({ value, name })), label, help, dependsOn });
const pick = (key, type, label, help, dependsOn) => ({ key, def: type.endsWith('s') ? [] : null, type, label, help, dependsOn });

const QUEUE_SPEC = {
  geral: { title: 'Geral', description: 'Nome, tamanho dos times e quem cuida da fila.', options: [
    text('name', 'Fila', 60, 'Nome da fila', 'Aparece na mensagem e nas partidas.'),
    int('teamSize', 5, 1, 25, 'Jogadores por time', 'Muda a partir da próxima partida.'),
    int('numTeams', 2, 2, 8, 'Número de times', 'Quantos times por partida.'),
    { key: 'teamNames', def: [], type: 'list', max: 8, itemMax: 30, label: 'Nomes dos times', help: 'Um por linha, na ordem. Sem nome, usa "Time 1", "Time 2"...' },
    bool('captainNames', false, 'Dar ao time o nome do capitão', 'Quando houver capitães.'),
    pick('staffRoleIds', 'roles', 'Cargos da equipe da fila', 'Podem gerenciar partidas. Quem tem Gerenciar canais também pode.'),
    text('statsName', '', 40, 'Compartilhar estatísticas', 'Filas com o mesmo nome aqui dividem MMR e ranking. Vazio: só desta fila.'),
    bool('locked', false, 'Fila fechada', 'Ninguém entra enquanto estiver fechada.'),
  ] },
  visual: { title: 'Mensagem da fila', description: 'A aparência da mensagem no canal.', options: [
    text('title', '{fila}', 200, 'Título', 'Use {fila}, {atual}, {total} e {faltam}.'),
    text('description', '**{atual}/{total}** na fila', 1500, 'Texto', 'Use {fila}, {atual}, {total}, {faltam} e {times}.'),
    { key: 'color', def: '#8a0f1d', type: 'color', label: 'Cor', help: 'Cor da lateral da mensagem.' },
    { key: 'image', def: '', type: 'url', label: 'Imagem grande', help: 'Link https de uma imagem.' },
    { key: 'thumbnail', def: '', type: 'url', label: 'Imagem pequena', help: 'Link https de uma imagem.' },
    text('footer', '', 200, 'Rodapé', 'Texto pequeno no final.'),
    bool('showPlayers', true, 'Mostrar quem está na fila', 'Desligado, a fila fica anônima.'),
    bool('showMmr', false, 'Mostrar o MMR de cada um', 'Ao lado do nome.', on('showPlayers')),
    text('joinLabel', 'Entrar', 40, 'Botão de entrar', 'Texto do botão.'),
    choice('joinStyle', 'Success', STYLES.map((s) => [s.value, s.name]), 'Cor do botão de entrar', 'Cor do botão.'),
    { key: 'joinEmoji', def: '', type: 'emoji', label: 'Emoji do botão de entrar', help: 'Opcional.' },
    text('leaveLabel', 'Sair', 40, 'Botão de sair', 'Texto do botão.'),
    choice('leaveStyle', 'Danger', STYLES.map((s) => [s.value, s.name]), 'Cor do botão de sair', 'Cor do botão.'),
    { key: 'leaveEmoji', def: '', type: 'emoji', label: 'Emoji do botão de sair', help: 'Opcional.' },
  ] },
  entrada: { title: 'Entrada na fila', description: 'Quem pode entrar e o que acontece com quem some.', options: [
    pick('requiredRoleIds', 'roles', 'Cargos exigidos', 'Precisa ter pelo menos um. Vazio: todos podem.'),
    pick('bannedRoleIds', 'roles', 'Cargos proibidos', 'Quem tiver um deles não entra.'),
    bool('mmrGate', false, 'Exigir faixa de MMR', 'Só entra quem estiver na faixa abaixo.'),
    int('gateMin', 0, -100000, 100000, 'MMR mínimo', 'Para entrar na fila.', on('mmrGate')),
    int('gateMax', 5000, -100000, 100000, 'MMR máximo', 'Para entrar na fila.', on('mmrGate')),
    bool('multiQueue', true, 'Permitir estar em outras filas', 'Desligado, só uma fila por vez no servidor.'),
    bool('leaveOthers', true, 'Sair das outras filas ao começar', 'Quando a partida começa.', on('multiQueue')),
    int('afkMinutes', 90, 0, 1440, 'Tirar quem está parado (minutos)', 'Tempo máximo na fila. Aviso por DM 5 minutos antes. 0: nunca.'),
    int('resetMinutes', 60, 0, 1440, 'Esvaziar fila parada (minutos)', 'Se ninguém entrar ou sair por esse tempo. 0: nunca.'),
    pick('queueRoleId', 'role', 'Cargo de quem está na fila', 'Dado ao entrar e tirado ao sair.'),
    pick('gameRoleId', 'role', 'Cargo de quem está jogando', 'Dado durante a partida.'),
  ] },
  avisos: { title: 'Avisos', description: 'Chamar jogadores quando a fila está enchendo.', options: [
    pick('pingRoleId', 'role', 'Cargo avisado', 'Marcado quando faltar pouco. Vazio: não avisa.'),
    int('pingAt', 8, 1, 200, 'Avisar ao chegar em (jogadores)', 'Quantos na fila para avisar.', on('pingRoleId')),
    text('pingText', '{cargo} faltam **{faltam}** para começar {fila}!', 300, 'Texto do aviso', 'Use {cargo}, {fila}, {atual}, {total} e {faltam}.', on('pingRoleId')),
    int('pingCooldown', 600, 0, 86400, 'Intervalo entre avisos (segundos)', 'Para não marcar toda hora.', on('pingRoleId')),
    int('pingDelete', 0, 0, 3600, 'Apagar o aviso depois de (segundos)', '0: não apaga.', on('pingRoleId')),
    bool('dmOnStart', false, 'Avisar por DM quando a partida começar', 'Cada jogador recebe uma mensagem.'),
  ] },
  pronto: { title: 'Confirmação', description: 'Conferir se todos estão presentes.', options: [
    choice('readyMode', 'voice', [['voice', 'Entrar no canal de voz'], ['button', 'Clicar no botão'], ['off', 'Não confirmar']], 'Como confirmar', 'O que cada jogador faz para confirmar.'),
    pick('lobbyVoiceId', 'voice', 'Canal de voz fixo do lobby', 'Vazio: o bot cria um por partida.', is('readyMode', 'voice')),
    int('readySeconds', 300, 15, 3600, 'Tempo para confirmar (segundos)', 'Depois disso, quem faltou perde a vaga.', is('readyMode', 'voice', 'button')),
    bool('replaceMissing', true, 'Substituir quem faltou', 'Chama o próximo da fila com MMR mais próximo.', is('readyMode', 'voice', 'button')),
    int('dodgeSeconds', 180, 0, 2592000, 'Bloquear quem faltou (segundos)', 'Fica sem entrar em nenhuma fila. 0: não bloqueia.', is('readyMode', 'voice', 'button')),
    int('dodgeMmr', 0, 0, 1000, 'MMR perdido por faltar', '0: não perde.', { key: 'dodgeSeconds', gt: 0 }),
  ] },
  times: { title: 'Times', description: 'Como os times são montados.', options: [
    { key: 'teamModes', def: ['balanced', 'captains', 'random'], type: 'multi', min: 1, choices: [['balanced', 'Equilibrado'], ['captains', 'Capitães'], ['random', 'Aleatório'], ['choose', 'Cada um escolhe'], ['unfair', 'Desequilibrado']].map(([value, name]) => ({ value, name })), label: 'Formas de montar', help: 'Com mais de uma, os jogadores votam.' },
    int('voteSeconds', 60, 10, 600, 'Tempo das votações (segundos)', 'Vale para times e mapas.'),
    int('votePercent', 51, 1, 100, 'Votos para decidir na hora (%)', 'Sem isso, decide quem tiver mais votos no fim do tempo.'),
    bool('reshuffle', true, 'Votar para refazer times aleatórios', 'Os jogadores dizem se querem sortear de novo, uma vez.'),
    choice('captainMode', 'mmr', [['mmr', 'Maior MMR'], ['random', 'Sorteio'], ['games', 'Mais partidas'], ['first', 'Primeiros da fila']], 'Escolha dos capitães', 'Quem vira capitão.'),
    pick('captainRoleId', 'role', 'Cargo com preferência para capitão', 'Quem tem vira capitão antes.'),
    pick('noCaptainRoleId', 'role', 'Cargo que não pode ser capitão', 'Opcional.'),
    choice('draftType', 'snake', [['snake', 'Cobra (1-2-2-1)'], ['straight', 'Alternado (1-2-1-2)'], ['custom', 'Personalizado']], 'Ordem das escolhas', 'Em que ordem os capitães escolhem.'),
    text('draftCustom', '1-2-2-1', 60, 'Ordem personalizada', 'Quantas escolhas em cada vez, alternando os times.', is('draftType', 'custom')),
    choice('firstPick', 'low', [['low', 'Capitão de menor MMR'], ['high', 'Capitão de maior MMR'], ['random', 'Sorteio']], 'Quem escolhe primeiro', 'O capitão que começa.'),
    int('pickSeconds', 60, 10, 600, 'Tempo de cada escolha (segundos)', 'Depois disso, o bot escolhe o de maior MMR.'),
  ] },
  mapas: { title: 'Mapas', description: 'Sem mapas na lista, esta parte é pulada.', options: [
    { key: 'maps', def: [], type: 'list', max: 50, itemMax: 60, label: 'Mapas', help: 'Um por linha. Para uma imagem, escreva: Nome | https://link-da-imagem' },
    choice('mapMode', 'vote', [['vote', 'Votação'], ['random', 'Sorteio'], ['least', 'Menos jogado']], 'Escolha do mapa', 'Como o mapa é escolhido.'),
    int('mapOptions', 5, 2, 20, 'Opções na votação', 'Quantos mapas aparecem, sorteados da lista.', is('mapMode', 'vote')),
    bool('mapBans', false, 'Capitães banem mapas antes', 'Cada time bane um mapa. Sem capitães, o primeiro de cada time bane.'),
  ] },
  partida: { title: 'Partida', description: 'Canais e detalhes do jogo.', options: [
    bool('createText', true, 'Criar canal de texto', 'Um por partida.'),
    bool('createVoice', true, 'Criar canais de voz por time', 'Um para cada time.'),
    pick('categoryId', 'category', 'Categoria dos canais', 'Onde os canais são criados.'),
    text('textName', 'partida-{numero}', 60, 'Nome do canal de texto', 'Use {numero} e {fila}.', on('createText')),
    text('voiceName', '{time} · {numero}', 60, 'Nome dos canais de voz', 'Use {time}, {numero} e {fila}.', on('createVoice')),
    bool('privateChannels', true, 'Canais só para os jogadores', 'Outros não veem o texto nem entram na voz.'),
    bool('movePlayers', true, 'Mover os jogadores para a voz do time', 'Só quem já está em um canal de voz.', on('createVoice')),
    bool('returnPlayers', true, 'Devolver ao canal de voz de antes', 'Quando a partida termina.', on('movePlayers')),
    text('details', '', 1500, 'Detalhes do jogo', 'Enviado quando os times ficam prontos. Use {numero}, {mapa}, {host}, {senha}, {time_aleatorio} e {times}.'),
    int('bestOf', 1, 1, 9, 'Melhor de', 'Número ímpar. Acima de 1, a partida é uma série e o MMR muda uma vez só.'),
    int('deleteSeconds', 30, 0, 3600, 'Apagar os canais depois de (segundos)', 'Contado do fim da partida.'),
    int('maxMinutes', 180, 10, 1440, 'Tempo máximo da partida (minutos)', 'Depois disso, vale o time com mais votos. Sem votos, empate.'),
  ] },
  resultado: { title: 'Resultado', description: 'Como o vencedor é decidido.', options: [
    choice('reportMode', 'vote', [['vote', 'Jogadores votam'], ['captains', 'Capitães votam'], ['staff', 'Só a equipe decide']], 'Quem informa o vencedor', 'A equipe sempre pode decidir.'),
    int('winPercent', 51, 1, 100, 'Votos necessários (%)', 'Dos jogadores (ou capitães).', is('reportMode', 'vote', 'captains')),
    bool('allowTie', true, 'Permitir empate', 'Mostra o botão Empate.'),
    bool('allowCancel', true, 'Permitir cancelar por votação', 'Mostra o botão Cancelar partida.'),
    bool('mvp', false, 'Votar no melhor da partida', 'Os jogadores escolhem o MVP depois do resultado.'),
    int('mvpSeconds', 60, 10, 600, 'Tempo da votação de MVP (segundos)', 'Depois disso, vale o mais votado.', on('mvp')),
    pick('resultsChannelId', 'channel', 'Canal dos resultados', 'Onde os resultados são publicados.'),
    bool('rematch', true, 'Botão de revanche', 'Todos precisam aceitar em 2 minutos.', on('resultsChannelId')),
  ] },
  mmr: { title: 'MMR', description: 'Pontos de habilidade.', options: [
    bool('mmrOn', true, 'Usar MMR', 'Desligado, só conta vitórias e derrotas.'),
    int('mmrStart', 1000, -100000, 100000, 'MMR inicial', 'De quem joga pela primeira vez.', on('mmrOn')),
    int('mmrChange', 25, 1, 500, 'Ganho médio', 'Quanto vale uma partida equilibrada.', on('mmrOn')),
    bool('mmrStatic', false, 'Sempre o mesmo valor', 'Ignora a diferença entre os times.', on('mmrOn')),
    int('mmrVariance', 1600, 50, 10000, 'Variação', 'Quanto menor, mais a diferença entre os times pesa.', on('mmrOn')),
    bool('mmrMinOn', false, 'Limitar o mínimo', 'O MMR não desce abaixo disso.', on('mmrOn')),
    int('mmrMin', 0, -100000, 100000, 'MMR mínimo', 'Piso.', on('mmrMinOn')),
    bool('mmrMaxOn', false, 'Limitar o máximo', 'O MMR não passa disso.', on('mmrOn')),
    int('mmrMax', 5000, -100000, 100000, 'MMR máximo', 'Teto.', on('mmrMaxOn')),
    int('mmrStreakBonus', 0, 0, 200, 'Bônus por sequência', 'Somado a partir da 3ª vitória seguida.', on('mmrOn')),
    int('mmrMvpBonus', 0, 0, 200, 'Bônus de MVP', 'Somado a quem for o melhor da partida.', on('mvp')),
    int('decayDays', 0, 0, 365, 'Perder MMR parado por (dias)', '0: não perde.', on('mmrOn')),
    int('decayAmount', 10, 1, 500, 'MMR perdido por dia parado', 'Nunca desce abaixo do MMR inicial.', { key: 'decayDays', gt: 0 }),
    bool('mmrInName', false, 'Mostrar o MMR no apelido', 'O bot muda o apelido dos jogadores.', on('mmrOn')),
    text('nameFormat', '({mmr}) {nome}', 32, 'Formato do apelido', 'Use {mmr} e {nome}.', on('mmrInName')),
    { key: 'rankRoles', def: [], type: 'ranks', max: 25, label: 'Cargos por MMR', help: 'O jogador recebe o cargo da faixa em que está.' },
    { key: 'topRoles', def: [], type: 'tops', max: 10, label: 'Cargos por posição no ranking', help: 'Por exemplo: os 3 primeiros.' },
    bool('rankDm', true, 'Avisar mudança de cargo por DM', 'Quando o jogador sobe ou desce.'),
  ] },
  pontos: { title: 'Pontos', description: 'Pontos virtuais, sem valor em dinheiro.', options: [
    int('pointsStart', 1000, 0, 1000000, 'Pontos iniciais', 'De quem joga pela primeira vez.'),
    int('pointsWin', 0, 0, 100000, 'Pontos por vitória', 'Ganhos a cada vitória.'),
    int('pointsLoss', 0, 0, 100000, 'Pontos por derrota', 'Ganhos só por jogar. 0: nada.'),
    bool('betOn', false, 'Partidas valendo pontos', 'Liga a aposta entre os times.'),
    choice('betSource', 'points', [['points', 'Pontos'], ['mmr', 'MMR']], 'O que é apostado', 'Pontos separados ou o próprio MMR.', on('betOn')),
    bool('betReplaceMmr', false, 'A aposta substitui o ganho normal de MMR', 'Só muda o MMR pela aposta.', is('betSource', 'mmr')),
    choice('betMode', 'percent', [['percent', 'Porcentagem dos pontos do time'], ['fixed', 'Valor fixo'], ['vote', 'Jogadores votam o valor'], ['entry', 'Cada um aposta ao entrar']], 'Valor da aposta', 'A porcentagem usa o time que tem menos pontos, para ser justo com os dois.', on('betOn')),
    int('betPercent', 10, 1, 100, 'Porcentagem (%)', 'Dos pontos somados do time com menos pontos.', is('betMode', 'percent')),
    int('betFixed', 100, 1, 1000000, 'Valor fixo por time', 'Quanto cada time coloca.', is('betMode', 'fixed')),
    { key: 'betOptions', def: ['5%', '10%', '25%', '50%'], type: 'bets', max: 8, label: 'Opções de aposta', help: 'Uma por linha. Use um número (200) ou uma porcentagem dos pontos (10%).', dependsOn: is('betMode', 'vote') },
    int('betEntryFixed', 0, 0, 1000000, 'Valor fixo na entrada', 'Todos apostam o mesmo. 0: cada um escolhe quanto.', is('betMode', 'entry')),
    bool('betMatch', true, 'Igualar os dois times', 'Cada time arrisca o total do time que apostou menos. Desligado, quem perde paga tudo o que apostou.', is('betMode', 'entry')),
    bool('betShow', true, 'Mostrar a aposta de cada um na fila', 'Ao lado do nome.', is('betMode', 'entry')),
    text('txtBetAsk', 'Quantos pontos você aposta?', 45, 'Pergunta ao entrar', 'Aparece na janela da aposta.', is('betMode', 'entry')),
    int('betMin', 1, 1, 1000000, 'Aposta mínima', 'Por time. Na aposta de entrada, por jogador.', on('betOn')),
    int('betMax', 0, 0, 1000000, 'Aposta máxima', 'Por time. Na aposta de entrada, por jogador. 0: sem máximo.', on('betOn')),
    choice('betPoor', 'limit', [['limit', 'Apostar só o que ele tem'], ['skip', 'Jogar sem aposta']], 'Se um time não tiver pontos suficientes', 'Ninguém fica com pontos negativos.', on('betOn')),
    bool('betAccept', true, 'Os dois times precisam aceitar', 'A maioria de cada time. Se não aceitarem, joga sem aposta.', is('betMode', 'percent', 'fixed')),
    int('betSeconds', 60, 10, 600, 'Tempo para decidir a aposta (segundos)', 'Depois disso, joga sem aposta.', on('betOn')),
    choice('betSplit', 'equal', [['equal', 'Partes iguais'], ['proportional', 'Conforme os pontos de cada um']], 'Divisão entre os jogadores', 'De quem paga e de quem ganha.', on('betOn')),
    text('txtBet', 'Esta partida vale pontos?', 200, 'Pergunta da aposta', '', on('betOn')),
  ] },
  torneio: { title: 'Torneio automático', description: 'Ligado, a fila junta jogadores para um torneio em vez de uma partida.', options: [
    bool('tourOn', false, 'Esta fila é um torneio', 'O torneio começa quando a fila enche. Muda o total de jogadores da fila.'),
    int('tourTeams', 8, 2, 64, 'Times no torneio', 'O total da fila é este número vezes os jogadores por time.', on('tourOn')),
    bool('tourAuto', false, 'Modalidade pelo número de jogadores', 'Ex.: 8 inscritos viram 2v2, 12 viram 3v3 e 16 viram 4v4. Ignora jogadores por time e times.', on('tourOn')),
    { key: 'tourSizes', def: ['2', '3', '4'], type: 'multi', min: 1, choices: ['1', '2', '3', '4', '5'].map((n) => ({ value: n, name: `${n}v${n}` })), label: 'Modalidades', help: 'Vale a que deixa menos gente de fora.', dependsOn: on('tourAuto') },
    int('tourMinTeams', 4, 2, 32, 'Mínimo de times', 'Com menos, o torneio não começa.', on('tourAuto')),
    int('tourMaxPlayers', 32, 4, 256, 'Máximo de inscritos', 'Ao chegar nele, começa na hora.', on('tourAuto')),
    int('tourWaitMinutes', 10, 1, 1440, 'Espera por mais inscritos (minutos)', 'Contada a partir do mínimo de jogadores.', on('tourAuto')),
    choice('tourFormat', 'single', [['single', 'Eliminação simples'], ['double', 'Eliminação dupla'], ['round', 'Todos contra todos'], ['swiss', 'Suíço']], 'Formato', 'Como os times avançam.', on('tourOn')),
    bool('tourThird', true, 'Disputa de 3º lugar', 'Entre os perdedores das semifinais.', is('tourFormat', 'single')),
    int('tourBestOf', 1, 1, 9, 'Melhor de', 'Número ímpar. Vale para cada confronto.', on('tourOn')),
    choice('tourTeamMode', 'balanced', [['balanced', 'Equilibrados por MMR'], ['random', 'Sorteados'], ['order', 'Por ordem de entrada']], 'Montagem dos times', 'Como os jogadores da fila viram times.', on('tourOn')),
    choice('tourSeed', 'mmr', [['mmr', 'Maior MMR'], ['random', 'Sorteio'], ['order', 'Ordem dos times']], 'Cabeças de chave', 'Os melhores só se encontram no fim.', on('tourOn')),
    bool('tourAutoStart', true, 'Começar sozinho quando encher', 'Desligado, a equipe começa.', on('tourOn')),
    bool('tourAutoMatches', true, 'Começar os jogos sozinho', 'Desligado, a equipe começa cada rodada.', on('tourOn')),
    bool('tourAutoNew', true, 'Abrir outro torneio ao terminar', 'A fila volta a juntar jogadores.', on('tourOn')),
    int('tourEntry', 0, 0, 1000000, 'Inscrição em pontos', 'Por jogador. Vai para o prêmio. 0: grátis.', on('tourOn')),
    int('tourFee', 0, 0, 100, 'Taxa retirada do prêmio (%)', 'Parte da inscrição que some.', { key: 'tourEntry', gt: 0 }),
    int('tourBonus', 0, 0, 10000000, 'Pontos extras no prêmio', 'Somados ao que foi arrecadado.', on('tourOn')),
    { key: 'tourPrizes', def: ['70', '20', '10'], type: 'shares', max: 8, label: 'Divisão do prêmio (%)', help: 'Uma por linha, do 1º lugar em diante. A soma não pode passar de 100.', dependsOn: on('tourOn') },
    pick('tourRoleId', 'role', 'Cargo do campeão', 'Passa para o próximo campeão.', on('tourOn')),
    pick('tourChannelId', 'channel', 'Canal da chave', 'Vazio: no canal da fila.', on('tourOn')),
    text('tourName', 'Torneio {numero} · {fila}', 100, 'Nome do torneio', 'Use {numero}, {fila} e {modalidade}.', on('tourOn')),
    text('tourTxtStart', '{torneio} começou!', 300, 'Mensagem de começo', 'Use {torneio}.', on('tourOn')),
    text('tourTxtEnd', '{campeao} venceu {torneio}!', 300, 'Mensagem de fim', 'Use {campeao} e {torneio}.', on('tourOn')),
  ] },
  ranking: { title: 'Ranking', description: 'A lista dos melhores.', options: [
    pick('leaderboardChannelId', 'channel', 'Canal do ranking', 'Mensagem que se atualiza sozinha.'),
    choice('leaderboardSort', 'mmr', [['mmr', 'MMR'], ['pts', 'Pontos'], ['wins', 'Vitórias']], 'Ordenar por', 'O que define a posição.'),
    int('leaderboardSize', 10, 3, 25, 'Jogadores na lista', 'Por página.'),
    int('leaderboardGames', 1, 0, 1000, 'Partidas mínimas', 'Para aparecer na lista. 0: todos.'),
    text('leaderboardTitle', 'Ranking · {fila}', 200, 'Título', 'Use {fila}.'),
    text('leaderboardLine', '**{pos}.** {jogador} · {mmr} MMR · {v}V {d}D', 200, 'Formato de cada linha', 'Use {pos}, {jogador}, {mmr}, {pontos}, {v}, {d}, {e}, {jogos}, {taxa}, {seq} e {mvp}.'),
  ] },
  textos: { title: 'Mensagens', description: 'Troque qualquer texto das partidas.', options: [
    text('txtStart', 'Partida {numero} encontrada!', 200, 'Partida encontrada', 'Use {numero} e {fila}.'),
    text('txtReadyVoice', 'Entrem em {canal} para confirmar. Tempo até {prazo}.', 400, 'Pedir confirmação por voz', 'Use {canal} e {prazo}.'),
    text('txtReadyButton', 'Cliquem em **Estou pronto**. Tempo até {prazo}.', 400, 'Pedir confirmação por botão', 'Use {prazo}.'),
    text('txtTeams', 'Como vamos montar os times?', 200, 'Votação dos times', ''),
    text('txtPick', '{capitao}, escolha um jogador.', 200, 'Vez do capitão', 'Use {capitao}.'),
    text('txtMap', 'Qual mapa?', 200, 'Votação do mapa', ''),
    text('txtPlay', 'Boa partida! Quando terminar, informem o vencedor.', 400, 'Começo do jogo', 'Use {mapa}.'),
    text('txtWin', 'Vitória de {time}!', 200, 'Vitória', 'Use {time} e {numero}.'),
    text('txtTie', 'A partida {numero} terminou empatada.', 200, 'Empate', 'Use {numero}.'),
    text('txtCancel', 'A partida {numero} foi cancelada.', 200, 'Cancelamento', 'Use {numero}.'),
  ] },
};

const OPTIONS = Object.values(QUEUE_SPEC).flatMap((g) => g.options);
const BY_KEY = new Map(OPTIONS.map((o) => [o.key, o]));
const defaults = () => structuredClone(Object.fromEntries(OPTIONS.map((o) => [o.key, o.def])));

const SNOW = /^\d{17,20}$/;
const EMOJI = /^(?:<a?:\w{2,32}:\d{17,20}>|(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]️?⃣)[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}️‍⃣]*)$/u;
const isEmoji = (t) => typeof t === 'string' && t.length <= 60 && EMOJI.test(t);
const isUrl = (t) => { try { const u = new URL(t); return u.protocol === 'https:' && t.length <= 500; } catch { return false; } };
const betOk = (x) => { const m = /^(\d{1,7})(%?)$/.exec(x); return Boolean(m) && Number(m[1]) > 0 && (!m[2] || Number(m[1]) <= 100); };
const CHANNEL_TYPES = { channel: [0, 5], voice: [2], category: [4] };

/** Valida um valor. Devolve o valor limpo ou lança um erro que a pessoa entende. */
function clean(spec, raw, guild, roleProblem) {
  const bad = (why) => { throw new Error(`${spec.label}: ${why}`); };
  switch (spec.type) {
    case 'bool': return typeof raw === 'boolean' ? raw : bad('use ligado ou desligado');
    case 'int': { const n = Number(raw); return Number.isInteger(n) && n >= spec.min && n <= spec.max ? n : bad(`use um número de ${spec.min} a ${spec.max}`); }
    case 'choice': return spec.choices.some((c) => c.value === raw) ? raw : bad('opção inválida');
    case 'multi': { const v = Array.isArray(raw) ? [...new Set(raw)].filter((x) => spec.choices.some((c) => c.value === x)) : []; return v.length >= (spec.min || 0) ? v : bad('escolha pelo menos uma opção'); }
    case 'text': return String(raw ?? '').slice(0, spec.max);
    case 'color': return /^#[0-9a-f]{6}$/i.test(raw) ? String(raw).toLowerCase() : bad('use uma cor como #8a0f1d');
    case 'url': { const t = String(raw ?? '').trim(); return !t || isUrl(t) ? t : bad('use um link que comece com https://'); }
    case 'emoji': { const t = String(raw ?? '').trim(); return !t || isEmoji(t) ? t : bad('use um emoji, ou <:nome:id> para um emoji do servidor'); }
    case 'list': {
      const v = Array.isArray(raw) ? [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))] : bad('lista inválida');
      if (v.length > spec.max) bad(`no máximo ${spec.max} itens`);
      for (const x of v) {
        const [name, url] = x.split('|').map((y) => y.trim());
        if (!name || name.length > spec.itemMax) bad(`cada nome pode ter até ${spec.itemMax} letras`);
        if (url && !isUrl(url)) bad(`o link de "${name}" precisa começar com https://`);
      }
      return v;
    }
    case 'bets': {
      const v = Array.isArray(raw) ? [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))] : bad('lista inválida');
      if (!v.length || v.length > spec.max || v.some((x) => !betOk(x))) bad(`use de 1 a ${spec.max} valores, como 200 ou 10%`);
      return v;
    }
    case 'shares': {
      const v = Array.isArray(raw) ? raw.map((x) => String(x).trim()).filter(Boolean) : bad('lista inválida');
      if (v.length > spec.max || v.some((x) => !/^\d{1,3}$/.test(x)) || v.reduce((t, x) => t + Number(x), 0) > 100) bad('use porcentagens inteiras que somem até 100');
      return v;
    }
    case 'role': if (!raw) return null; if (!guild.roles.cache.has(raw)) bad('o cargo não existe'); return raw;
    case 'roles': { const v = Array.isArray(raw) ? [...new Set(raw.map(String))] : bad('lista inválida'); if (v.length > 25 || v.some((id) => !SNOW.test(id) || !guild.roles.cache.has(id))) bad('um dos cargos não existe'); return v; }
    case 'channel': case 'voice': case 'category': {
      if (!raw) return null;
      const ch = guild.channels.cache.get(raw);
      return ch && CHANNEL_TYPES[spec.type].includes(ch.type) ? raw : bad('o canal não existe');
    }
    case 'ranks': case 'tops': {
      const v = Array.isArray(raw) ? raw : bad('lista inválida');
      if (v.length > spec.max) bad(`no máximo ${spec.max} cargos`);
      return v.map((r) => {
        const p = roleProblem(guild, String(r?.roleId));
        if (p) bad(p);
        if (spec.type === 'tops') { const top = Number(r.top); return Number.isInteger(top) && top >= 1 && top <= 100 ? { roleId: String(r.roleId), top } : bad('a posição vai de 1 a 100'); }
        const [min, max] = [Number(r.min), Number(r.max)];
        return Number.isInteger(min) && Number.isInteger(max) && max > min ? { roleId: String(r.roleId), min, max } : bad('o MMR final precisa ser maior que o inicial');
      });
    }
    default: return bad('tipo desconhecido');
  }
}

// Cargos que o bot dá sozinho precisam ser seguros; os que só são lidos, não.
const GIVEN = new Set(['queueRoleId', 'gameRoleId', 'tourRoleId']);

/** Valida tudo antes de mudar qualquer coisa. Devolve as chaves alteradas. */
function update(cfg, partial, guild, roleProblem) {
  const next = {};
  for (const [k, raw] of Object.entries(partial || {})) {
    const spec = BY_KEY.get(k);
    if (!spec) throw new Error(`Opção desconhecida: ${k}`);
    next[k] = clean(spec, raw, guild, roleProblem);
    if (GIVEN.has(k) && next[k]) { const p = roleProblem(guild, next[k]); if (p) throw new Error(`${spec.label}: ${p}`); }
  }
  const m = { ...cfg, ...next };
  if (!m.name.trim()) throw new Error('Dê um nome para a fila.');
  if (m.teamSize * m.numTeams > 50) throw new Error('Uma partida pode ter no máximo 50 jogadores.');
  if (m.bestOf % 2 === 0 || m.tourBestOf % 2 === 0) throw new Error('"Melhor de" precisa ser um número ímpar.');
  if (m.tourOn && m.tourAuto && m.tourMaxPlayers < m.tourMinTeams * Math.min(...m.tourSizes.map(Number))) throw new Error('O máximo de inscritos não alcança o mínimo de times.');
  if (m.tourOn && !m.tourAuto && m.teamSize * m.tourTeams > 256) throw new Error('Um torneio pode ter no máximo 256 jogadores.');
  if (m.betEntryFixed && (m.betEntryFixed < m.betMin || (m.betMax && m.betEntryFixed > m.betMax))) throw new Error('O valor fixo na entrada precisa ficar entre a aposta mínima e a máxima.');
  if (m.betMax && m.betMax < m.betMin) throw new Error('A aposta máxima precisa ser maior que a mínima.');
  if (m.mmrGate && m.gateMax < m.gateMin) throw new Error('O MMR máximo da entrada precisa ser maior que o mínimo.');
  if (m.mmrMinOn && m.mmrMaxOn && m.mmrMax <= m.mmrMin) throw new Error('O MMR máximo precisa ser maior que o mínimo.');
  if (!m.joinLabel.trim() && !m.joinEmoji) throw new Error('O botão de entrar precisa de texto ou emoji.');
  if (!m.leaveLabel.trim() && !m.leaveEmoji) throw new Error('O botão de sair precisa de texto ou emoji.');
  const changed = Object.keys(next).filter((k) => JSON.stringify(cfg[k]) !== JSON.stringify(next[k]));
  Object.assign(cfg, next);
  return changed;
}

/** Mapas da lista: [{ name, image }] */
const mapsOf = (cfg) => cfg.maps.map((x) => { const [name, image] = x.split('|').map((y) => y.trim()); return { name, image: image || null }; });

module.exports = { QUEUE_SPEC, OPTIONS, BY_KEY, defaults, update, mapsOf, isEmoji, isUrl, STYLES };
