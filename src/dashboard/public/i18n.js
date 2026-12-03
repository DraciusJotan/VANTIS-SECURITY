'use strict';
/* Inglês e espanhol. O que não estiver aqui aparece em português. Cada linha: português|inglês|espanhol */
(() => {
  const RAW = `
Início|Home|Inicio
Visão geral|Overview|Resumen
Todas as funções|All features|Todas las funciones
Todos os módulos|All modules|Todos los módulos
Todas as opções|All options|Todas las opciones
Guia inicial|Getting started|Guía inicial
Proteção|Protection|Protección
Mensagens do chat|Chat messages|Mensajes del chat
Backups|Backups|Copias de seguridad
Opções de backup|Backup options|Opciones de copia
Alertas e textos|Alerts and texts|Alertas y textos
Acesso|Access|Acceso
Incidentes|Incidents|Incidentes
Mensagens|Messages|Mensajes
Whitelist|Whitelist|Lista blanca
Geral e emergência|General and emergency|General y emergencia
Geral|General|General
Entradas|Joins|Entradas
Estrutura|Structure|Estructura
Proteção da estrutura|Structure protection|Protección de la estructura
Spam|Spam|Spam
Links|Links|Enlaces
Quem liga e desliga|Who turns it on and off|Quién activa y desactiva
Punições|Punishments|Sanciones
Automod e canais|Automod and channels|Automod y canales
Entrada e convites|Joins and invites|Entrada e invitaciones
Cargos|Roles|Roles
Mensagens e comandos|Messages and commands|Mensajes y comandos
Atendimento|Support|Atención
Comunidade|Community|Comunidad
Redes sociais|Social media|Redes sociales
Logs e números|Logs and numbers|Registros y números
Casos|Cases|Casos
Recursos|Appeals|Apelaciones
Equipe|Team|Equipo
Regras|Rules|Reglas
Respostas|Replies|Respuestas
Convites|Invites|Invitaciones
Histórico|History|Historial
Moderação|Moderation|Moderación
Utilidades|Utilities|Utilidades
Servidor|Server|Servidor
Opções de moderação|Moderation options|Opciones de moderación
Filtros do automod|Automod filters|Filtros del automod
Anti-NSFW e gore|Anti-NSFW and gore|Anti-NSFW y gore
Logs básicos|Basic logs|Registros básicos
Opções de convites|Invite options|Opciones de invitaciones
Boas-vindas e verificação|Welcome and verification|Bienvenida y verificación
Resumo do servidor e listas com tudo.|Server summary and full lists.|Resumen del servidor y listas con todo.
Casos, recursos, equipe e como as punições funcionam.|Cases, appeals, team and how punishments work.|Casos, apelaciones, equipo y cómo funcionan las sanciones.
O que o VANTIS apaga ou barra sozinho.|What VANTIS deletes or blocks by itself.|Lo que VANTIS borra o bloquea solo.
Boas-vindas, verificação, quem pode entrar e quem convidou.|Welcome, verification, who can join and who invited.|Bienvenida, verificación, quién puede entrar y quién invitó.
Cargos automáticos, por painel, por comando e com prazo.|Automatic roles, by panel, by command and temporary.|Roles automáticos, por panel, por comando y con plazo.
Textos do VANTIS, respostas e comandos criados por você.|VANTIS texts, replies and your own commands.|Textos de VANTIS, respuestas y comandos creados por ti.
Tickets e formulários.|Tickets and forms.|Tickets y formularios.
Níveis, pontos, sorteios e o que anima o servidor.|Levels, points, giveaways and what livens up the server.|Niveles, puntos, sorteos y lo que anima el servidor.
Avisos de vídeos, lives e posts.|Alerts for videos, streams and posts.|Avisos de videos, directos y publicaciones.
Registros, estatísticas e o que mudou na configuração.|Logs, statistics and what changed in the settings.|Registros, estadísticas y lo que cambió en la configuración.
Quem o VANTIS ignora e quem pode usar cada coisa.|Who VANTIS ignores and who can use each thing.|A quién ignora VANTIS y quién puede usar cada cosa.
O que o VANTIS detecta e como ele reage.|What VANTIS detects and how it reacts.|Lo que VANTIS detecta y cómo reacciona.
Spam, links de golpe e convites.|Spam, scam links and invites.|Spam, enlaces de estafa e invitaciones.
Cópias do servidor e de quanto em quanto tempo elas são feitas.|Server copies and how often they are made.|Copias del servidor y cada cuánto se hacen.
O que aconteceu no servidor e o que o VANTIS escreve.|What happened on the server and what VANTIS writes.|Lo que pasó en el servidor y lo que escribe VANTIS.
Quem o VANTIS ignora e quem liga e desliga a proteção.|Who VANTIS ignores and who turns protection on and off.|A quién ignora VANTIS y quién activa o desactiva la protección.
Como está o servidor agora.|How the server is right now.|Cómo está el servidor ahora.
Todas as funções numa lista só.|All features in one list.|Todas las funciones en una lista.
Liga e desliga rápido.|Quick on and off.|Activar y desactivar rápido.
Todas as opções numa página só.|All options on one page.|Todas las opciones en una página.
Punições já aplicadas.|Punishments already applied.|Sanciones ya aplicadas.
Pedidos de revisão.|Review requests.|Pedidos de revisión.
O que cada moderador fez.|What each moderator did.|Lo que hizo cada moderador.
Regras criadas por você.|Rules created by you.|Reglas creadas por ti.
Textos que o VANTIS envia.|Texts VANTIS sends.|Textos que envía VANTIS.
Respostas automáticas.|Automatic replies.|Respuestas automáticas.
Quem convidou quem, e prêmios.|Who invited whom, and rewards.|Quién invitó a quién, y premios.
Veja e desfaça mudanças.|See and undo changes.|Mira y deshaz cambios.
Contas com que o VANTIS não faz nada.|Accounts VANTIS does nothing to.|Cuentas a las que VANTIS no hace nada.
Primeiros passos.|First steps.|Primeros pasos.
Cópias salvas.|Saved copies.|Copias guardadas.
Ataques e alertas.|Attacks and alerts.|Ataques y alertas.
Quem liga e desliga a proteção.|Who turns protection on and off.|Quién activa y desactiva la protección.
Servidores|Servers|Servidores
Comandos|Commands|Comandos
Loja|Store|Tienda
Assinatura|Subscription|Suscripción
Trocar de servidor|Switch server|Cambiar de servidor
Adicionar o bot a outro servidor|Add the bot to another server|Añadir el bot a otro servidor
Sair|Log out|Salir
Administrador|Administrator|Administrador
Membro|Member|Miembro
Dono do bot|Bot owner|Dueño del bot
Buscar|Search|Buscar
Salvar|Save|Guardar
Cancelar|Cancel|Cancelar
Confirmar|Confirm|Confirmar
Descartar|Discard|Descartar
Editar|Edit|Editar
Apagar|Delete|Borrar
Duplicar|Duplicate|Duplicar
Publicar|Publish|Publicar
Ajustar|Adjust|Ajustar
Abrir|Open|Abrir
Ligado|On|Activado
Desligado|Off|Desactivado
Ligar|Turn on|Activar
Desligar|Turn off|Desactivar
Sempre ativo|Always on|Siempre activo
Carregando…|Loading…|Cargando…
Carregando servidor…|Loading server…|Cargando servidor…
Carregando moderação…|Loading moderation…|Cargando moderación…
Opções|Options|Opciones
Salvar opções|Save options|Guardar opciones
Descartar alterações?|Discard changes?|¿Descartar cambios?
Ver todos|See all|Ver todo
Todos|All|Todos
Críticos|Critical|Críticos
Ataques|Attacks|Ataques
Ações da staff|Staff actions|Acciones del equipo
Crítica|Critical|Crítica
Alta|High|Alta
Média|Medium|Media
Baixa|Low|Baja
Só observado|Only watched|Solo observado
Desfeito|Undone|Deshecho
Desfazer|Undo|Deshacer
Responsável|Responsible|Responsable
O que isso significa|What this means|Qué significa
O que foi detectado|What was detected|Qué se detectó
O que o bot fez|What the bot did|Qué hizo el bot
O que o bot faria|What the bot would do|Qué haría el bot
Por que agiu|Why it acted|Por qué actuó
Por que avisou|Why it warned|Por qué avisó
Foi engano: desfazer|It was a mistake: undo|Fue un error: deshacer
Foi engano?|Was it a mistake?|¿Fue un error?
Mudar este ajuste|Change this setting|Cambiar este ajuste
Protegido|Protected|Protegido
Pausado|Paused|En pausa
Observando|Watching|Observando
Em emergência|In emergency|En emergencia
Entradas, canais, cargos, permissões e mensagens monitorados em tempo real.|Joins, channels, roles, permissions and messages monitored in real time.|Entradas, canales, roles, permisos y mensajes vigilados en tiempo real.
Nenhum incidente nas últimas 24h.|No incidents in the last 24h.|Ningún incidente en las últimas 24 h.
Ativar modo de emergência|Turn on emergency mode|Activar modo de emergencia
Desbloquear servidor|Unlock server|Desbloquear servidor
Ligar proteção|Turn protection on|Activar protección
Ligar a proteção completa agora|Turn full protection on now|Activar la protección completa ahora
nota|score|nota
módulos ligados|modules on|módulos activos
membros no servidor|members on the server|miembros en el servidor
Últimos incidentes|Latest incidents|Últimos incidentes
O que o bot detectou e fez mais recentemente.|What the bot detected and did most recently.|Lo que el bot detectó e hizo últimamente.
Nenhum incidente registrado até agora.|No incidents so far.|Ningún incidente hasta ahora.
Nenhum incidente neste filtro.|No incidents in this filter.|Ningún incidente en este filtro.
Configurar para mim|Set up for me|Configurar por mí
O bot preenche só o que falta. O que você já escolheu não muda.|The bot fills in only what is missing. What you chose stays.|El bot completa solo lo que falta. Lo que elegiste no cambia.
Configurar agora|Set up now|Configurar ahora
Só observar|Watch only|Solo observar
Observar por 3 dias|Watch for 3 days|Observar 3 días
Observar por 7 dias|Watch for 7 days|Observar 7 días
Seus servidores|Your servers|Tus servidores
Escolha o servidor que você quer proteger ou configurar.|Choose the server you want to protect or set up.|Elige el servidor que quieres proteger o configurar.
O bot ainda não está em nenhum servidor em que você é administrador.|The bot is not yet on any server where you are an administrator.|El bot aún no está en ningún servidor donde eres administrador.
Abrir painel|Open panel|Abrir panel
+ Adicionar a outro servidor|+ Add to another server|+ Añadir a otro servidor
Convide o bot para mais um servidor. Ele aparece aqui assim que entrar.|Invite the bot to one more server. It shows up here once it joins.|Invita al bot a otro servidor. Aparece aquí cuando entra.
Abrir convite|Open invite|Abrir invitación
Idioma|Language|Idioma
Páginas deste setor|Pages in this section|Páginas de esta sección
Liga e desliga rápido|Quick on and off|Activar y desactivar rápido
Outros|Others|Otros
Cópia da configuração|Settings copy|Copia de la configuración
Salvar aparência|Save look|Guardar apariencia
Voltar ao padrão|Back to default|Volver al valor original
Aparência|Look|Apariencia
Cor|Color|Color
Rodapé|Footer|Pie
Nome no topo do quadro|Name at the top of the box|Nombre en la parte superior
Idioma das mensagens aos membros|Language of messages to members|Idioma de los mensajes a los miembros
Meu painel|My panel|Mi panel
Suas punições, nível, tickets e convites em cada servidor.|Your punishments, level, tickets and invites on each server.|Tus sanciones, nivel, tickets e invitaciones en cada servidor.
Nada por aqui ainda|Nothing here yet|Nada por aquí todavía
Nenhum servidor em que você está usa o painel do membro.|None of your servers use the member panel.|Ninguno de tus servidores usa el panel del miembro.
Nível|Level|Nivel
Pontos|Points|Puntos
Warns que contam|Warnings that count|Advertencias que cuentan
Tickets abertos|Open tickets|Tickets abiertos
Abrir no Discord|Open in Discord|Abrir en Discord
Nenhuma punição.|No punishments.|Ninguna sanción.
Nenhum ticket aberto.|No open tickets.|Ningún ticket abierto.
Valendo|In force|Vigente
Encerrada|Ended|Terminada
Anulado|Revoked|Anulado
Enviar recurso|Send appeal|Enviar apelación
Você só pode pedir uma vez por punição.|You can only ask once per punishment.|Solo puedes pedirlo una vez por sanción.
Explique por que a punição deve ser revista (20 a 1000 letras).|Explain why the punishment should be reviewed (20 to 1000 letters).|Explica por qué debe revisarse la sanción (20 a 1000 letras).
Recurso enviado.|Appeal sent.|Apelación enviada.
Pedir revisão|Request a review|Pedir revisión
Esperando resposta|Waiting for an answer|Esperando respuesta
Aceito|Accepted|Aceptada
Negado|Denied|Rechazada
Banimento|Ban|Baneo
Banimento temporário|Temporary ban|Baneo temporal
Desbanimento|Unban|Desbaneo
Expulsão|Kick|Expulsión
Castigo|Timeout|Aislamiento
Castigo removido|Timeout removed|Aislamiento retirado
Warn|Warning|Advertencia
Nota|Note|Nota
Ficha do membro|Member file|Ficha del miembro
Tudo sobre uma pessoa numa tela só.|Everything about a person on one screen.|Todo sobre una persona en una pantalla.
Procure pelo nome ou cole o ID|Search by name or paste the ID|Busca por nombre o pega el ID
Ninguém encontrado.|Nobody found.|No se encontró a nadie.
Conta criada|Account created|Cuenta creada
Entrou no servidor|Joined the server|Entró al servidor
Fora do servidor|Not on the server|Fuera del servidor
Na whitelist|On the whitelist|En la lista blanca
Em castigo|In timeout|En aislamiento
Adicionar nota|Add note|Añadir nota
Nota guardada.|Note saved.|Nota guardada.
Alertas do Anti-raid|Anti-raid alerts|Alertas del Anti-raid
Convidado por|Invited by|Invitado por
Alertas no meu celular|Alerts on my phone|Alertas en mi móvil
Salvar avisos|Save alerts|Guardar avisos
Copiar de outro servidor|Copy from another server|Copiar de otro servidor
Copiar|Copy|Copiar
Desfazer a cópia|Undo the copy|Deshacer la copia
Como usar|How to use|Cómo usar
Como fica no Discord|How it looks in Discord|Cómo se ve en Discord
Ajuda|Help|Ayuda
Entendi|Got it|Entendido
Registros detalhados|Detailed logs|Registros detallados
Bloqueio de entrada|Join blocking|Bloqueo de entrada
Cargos automáticos|Automatic roles|Roles automáticos
Cargos por comando|Roles by command|Roles por comando
Cargos com prazo e que voltam|Temporary and returning roles|Roles con plazo y que vuelven
Apagar mensagens sozinho|Auto-delete messages|Borrar mensajes solo
Limpeza agendada|Scheduled cleanup|Limpieza programada
Fechar canais|Close channels|Cerrar canales
Modo lento|Slow mode|Modo lento
Mais comandos da equipe|More team commands|Más comandos del equipo
Controle de comandos|Command control|Control de comandos
Acesso ao site|Site access|Acceso al sitio
Atendimento (tickets)|Support (tickets)|Atención (tickets)
Painéis de cargos|Role panels|Paneles de roles
Criador de mensagens|Message builder|Creador de mensajes
Mensagens programadas|Scheduled messages|Mensajes programados
Formulários|Forms|Formularios
Enquetes|Polls|Encuestas
Comandos próprios|Custom commands|Comandos propios
Textos prontos|Saved texts|Textos guardados
Reações automáticas|Automatic reactions|Reacciones automáticas
Texto ligado à voz|Voice-linked text|Texto ligado a la voz
Níveis|Levels|Niveles
Sorteios|Giveaways|Sorteos
Mural de destaques|Highlights board|Muro de destacados
Avisos de palavras|Word alerts|Avisos de palabras
Lembretes|Reminders|Recordatorios
Ausência|Away|Ausencia
Estatísticas|Statistics|Estadísticas
31 tipos de acontecimento, cada um no canal que você quiser.|31 kinds of events, each in the channel you choose.|31 tipos de eventos, cada uno en el canal que quieras.
Barra contas novas, nomes suspeitos, contas sem foto e bots assim que entram.|Blocks new accounts, suspicious names, accounts without photo and bots on join.|Bloquea cuentas nuevas, nombres sospechosos, cuentas sin foto y bots al entrar.
Dá ou tira cargos de quem entra, na hora ou depois de um tempo.|Gives or removes roles on join, right away or later.|Da o quita roles a quien entra, al momento o después.
Cargos que a própria pessoa pega e larga com /rank.|Roles people take and drop with /rank.|Roles que cada persona toma y deja con /rank.
/temprole dá um cargo por um tempo. /rolepersist devolve o cargo a quem sair e voltar.|/temprole gives a role for a while. /rolepersist returns it to whoever leaves and comes back.|/temprole da un rol por un tiempo. /rolepersist lo devuelve a quien sale y vuelve.
Apaga na hora, ou depois de um tempo, as mensagens que você escolher num canal.|Deletes the messages you choose in a channel, right away or later.|Borra los mensajes que elijas en un canal, al momento o después.
Limpa um canal de tempos em tempos, com filtros. Fixadas e com mais de 14 dias ficam.|Cleans a channel from time to time, with filters. Pinned and 14+ day messages stay.|Limpia un canal cada cierto tiempo, con filtros. Quedan los fijados y los de más de 14 días.
Um comando fecha e reabre de uma vez os canais que você escolher.|One command closes and reopens the channels you choose.|Un comando cierra y reabre los canales que elijas.
Espera entre mensagens por pessoa ou pelo canal inteiro, com cargos livres.|Wait between messages per person or channel, with exempt roles.|Espera entre mensajes por persona o canal, con roles libres.
Notas, números de cada moderador, punições em andamento, duração, diagnóstico, emojis e mais.|Notes, moderator numbers, active punishments, duration, diagnosis, emojis and more.|Notas, números de cada moderador, sanciones activas, duración, diagnóstico, emojis y más.
Desligue comandos ou diga quem pode usar cada um e em que canal.|Turn commands off or choose who uses each one and where.|Desactiva comandos o di quién usa cada uno y dónde.
Cargos que podem configurar o Mod aqui no site sem ser administrador.|Roles that can set up Mod here without being administrators.|Roles que pueden configurar Mod aquí sin ser administradores.
Botão que abre uma conversa privada com a equipe, com formulário e transcrição.|Button that opens a private chat with the team, with form and transcript.|Botón que abre una charla privada con el equipo, con formulario y transcripción.
Pessoas escolhem cargos por botão, menu ou reação.|People choose roles by button, menu or reaction.|La gente elige roles por botón, menú o reacción.
Monte mensagens com quadro, publique pelo VANTIS e edite quando quiser.|Build messages, publish them with VANTIS and edit anytime.|Crea mensajes, publícalos con VANTIS y edítalos cuando quieras.
Mensagens que saem numa data ou se repetem sozinhas.|Messages sent on a date or repeated automatically.|Mensajes que salen en una fecha o se repiten solos.
Inscrições, denúncias e pedidos, com aprovação da equipe e cargos.|Applications, reports and requests, with team approval and roles.|Inscripciones, denuncias y pedidos, con aprobación del equipo y roles.
Votação com botões e barra de resultado, com /poll.|Voting with buttons and result bar, with /poll.|Votación con botones y barra de resultado, con /poll.
Crie comandos como !regras, com resposta, cargos, espera e muito mais.|Create commands like !rules, with reply, roles, cooldown and more.|Crea comandos como !reglas, con respuesta, roles, espera y más.
Respostas guardadas que a equipe usa com /tag.|Saved replies the team uses with /tag.|Respuestas guardadas que el equipo usa con /tag.
O VANTIS reage a mensagens de um canal ou com certas palavras.|VANTIS reacts to messages in a channel or with certain words.|VANTIS reacciona a mensajes de un canal o con ciertas palabras.
Um canal de texto que só aparece para quem está na chamada.|A text channel only visible to people in the call.|Un canal de texto visible solo para quien está en la llamada.
Quem conversa ganha XP, sobe de nível e recebe cargos.|Chatting earns XP, levels and roles.|Quien conversa gana XP, sube de nivel y recibe roles.
A equipe dá pontos, ou eles vêm de palavras. Pontos viram cargos.|The team gives points, or words do. Points become roles.|El equipo da puntos, o vienen de palabras. Los puntos dan roles.
Sorteios com botão, requisitos, chances extras e novo sorteio.|Giveaways with button, requirements, extra entries and reroll.|Sorteos con botón, requisitos, entradas extra y nuevo sorteo.
Mensagens com muitas reações vão para um canal de destaques.|Messages with many reactions go to a highlights channel.|Los mensajes con muchas reacciones van a un canal de destacados.
Cada pessoa escolhe palavras e recebe uma mensagem privada quando alguém usar.|Each person picks words and gets a DM when someone uses them.|Cada persona elige palabras y recibe un mensaje privado cuando alguien las usa.
O VANTIS avisa na hora marcada com /remind.|VANTIS reminds at the set time with /remind.|VANTIS avisa a la hora marcada con /remind.
Com /afk, quem marcar a pessoa fica sabendo que ela está ausente.|With /afk, whoever mentions the person learns they are away.|Con /afk, quien menciona a la persona sabe que está ausente.
Membros, mensagens, moderação e comandos em gráficos, com arquivo para baixar.|Members, messages, moderation and commands in charts, with a file to download.|Miembros, mensajes, moderación y comandos en gráficos, con archivo para descargar.
Avisa vídeos novos, sem precisar de chave.|Announces new videos, no key needed.|Avisa videos nuevos, sin clave.
Avisa publicações novas de uma comunidade.|Announces new posts from a community.|Avisa publicaciones nuevas de una comunidad.
Avisa quando uma live começa.|Announces when a stream starts.|Avisa cuando empieza un directo.
Segurança: Excelente|Security: Excellent|Seguridad: Excelente
Segurança: Boa|Security: Good|Seguridad: Buena
Segurança: Regular|Security: Fair|Seguridad: Regular
Segurança: Fraca|Security: Weak|Seguridad: Débil
Nota 100: tudo certo|Score 100: all good|Nota 100: todo bien
O bot está pronto para agir sozinho em qualquer ataque.|The bot is ready to act by itself in any attack.|El bot está listo para actuar solo ante cualquier ataque.
Corrigir|Fix|Corregir
Abrir o guia inicial|Open getting started|Abrir la guía inicial
Está começando? Veja o que o VANTIS faria, sem ele agir. Ataques não são barrados nesse tempo.|Just starting? See what VANTIS would do, without it acting. Attacks are not stopped during this time.|¿Empezando? Mira lo que haría VANTIS, sin que actúe. Los ataques no se frenan en ese tiempo.
O anti-raid está desligado e nada está sendo monitorado.|Anti-raid is off and nothing is being monitored.|El anti-raid está desactivado y no se vigila nada.
Ligue de novo para voltar a proteger entradas, canais, cargos e mensagens.|Turn it back on to protect joins, channels, roles and messages.|Actívalo otra vez para proteger entradas, canales, roles y mensajes.
O VANTIS só avisa o que teria feito. Ataques não são barrados.|VANTIS only says what it would have done. Attacks are not stopped.|VANTIS solo avisa lo que habría hecho. Los ataques no se frenan.
backups · nenhum ainda|backups · none yet|copias · ninguna todavía
incidentes em 24h|incidents in 24h|incidentes en 24 h
Atividade nos últimos 14 dias|Activity in the last 14 days|Actividad en los últimos 14 días
Cargo do VANTIS no topo e com permissões|VANTIS role at the top with permissions|Rol de VANTIS arriba y con permisos
O bot só consegue agir sobre quem está abaixo dele.|The bot can only act on people below it.|El bot solo puede actuar sobre quien está por debajo.
Proteção ligada|Protection on|Protección activada
Desligada, o bot não reage a nenhum ataque.|When off, the bot does not react to any attack.|Desactivada, el bot no reacciona a ningún ataque.
Backup dos últimos 7 dias|Backup from the last 7 days|Copia de los últimos 7 días
Sem um backup recente, não dá para recuperar o servidor.|Without a recent backup, the server cannot be recovered.|Sin una copia reciente, no se puede recuperar el servidor.
Canal de alertas|Alerts channel|Canal de alertas
É onde a equipe vê o que o bot detectou.|Where the team sees what the bot detected.|Donde el equipo ve lo que detectó el bot.
Cargo avisado nos alertas|Role pinged on alerts|Rol avisado en las alertas
Sem ele, só o Owner do Servidor fica sabendo.|Without it, only the server owner finds out.|Sin él, solo se entera el dueño del servidor.
Backup automático|Automatic backup|Copia automática
Guarda a estrutura sem ninguém precisar lembrar.|Saves the structure without anyone having to remember.|Guarda la estructura sin que nadie tenga que acordarse.
Emergência automática|Automatic emergency|Emergencia automática
Tranca o servidor na hora do ataque.|Locks the server as the attack happens.|Cierra el servidor en el momento del ataque.
Restauração automática|Automatic restore|Restauración automática
Recria o que foi apagado depois do ataque.|Recreates what was deleted after the attack.|Recrea lo borrado después del ataque.
Punição para quem ataca|Punishment for attackers|Sanción para quien ataca
Só alertar deixa o atacante continuar.|Only alerting lets the attacker continue.|Solo avisar deja continuar al atacante.
@everyone sem permissões perigosas|@everyone without dangerous permissions|@everyone sin permisos peligrosos
Qualquer membro poderia causar estrago. Ajuste no Discord, em Cargos.|Any member could cause damage. Change it in Discord, under Roles.|Cualquier miembro podría causar daño. Ajústalo en Discord, en Roles.
Desfazer permissões perigosas|Undo dangerous permissions|Deshacer permisos peligrosos
Impede que alguém dê Administrador a um invasor.|Stops anyone from giving Administrator to an attacker.|Impide que alguien dé Administrador a un invasor.
Quarentena de bots novos|New bot quarantine|Cuarentena de bots nuevos
Bots de ataque já entram com Administrador.|Attack bots join with Administrator already.|Los bots de ataque ya entran con Administrador.
Segurar bots não autorizados|Hold unauthorized bots|Retener bots no autorizados
Só pessoas confiáveis devem adicionar bots.|Only trusted people should add bots.|Solo personas de confianza deben añadir bots.
Proteger nome e ícone|Protect name and icon|Proteger nombre e icono
Desfaz mudanças feitas por quem não é confiável.|Undoes changes made by untrusted people.|Deshace cambios de quien no es de confianza.
Bloquear links de golpe|Block scam links|Bloquear enlaces de estafa
Protege os membros de roubo de conta.|Protects members from account theft.|Protege a los miembros del robo de cuentas.
Entrada em massa|Mass join|Entrada masiva
Contas suspeitas em massa|Mass suspicious accounts|Cuentas sospechosas en masa
Exclusão de canais em massa|Mass channel deletion|Borrado masivo de canales
Criação excessiva de canais|Mass channel creation|Creación masiva de canales
Criação de cargos em massa|Mass role creation|Creación masiva de roles
Exclusão de cargos em massa|Mass role deletion|Borrado masivo de roles
Alterações suspeitas de permissões|Suspicious permission changes|Cambios sospechosos de permisos
Permissão crítica concedida|Critical permission granted|Permiso crítico concedido
Banimentos/expulsões em massa|Mass bans/kicks|Baneos/expulsiones en masa
Ataque contra o próprio VANTIS|Attack against VANTIS itself|Ataque contra el propio VANTIS
Bot novo em quarentena|New bot in quarantine|Bot nuevo en cuarentena
Engano desfeito|Mistake undone|Error deshecho
Modo de observação encerrado|Watch mode ended|Modo de observación terminado
Bot permitido|Bot allowed|Bot permitido
Bot verificado na whitelist|Verified bot on the whitelist|Bot verificado en la lista blanca
Backup automático pausado|Automatic backup paused|Copia automática en pausa
Servidor alterado sem autorização|Server changed without permission|Servidor cambiado sin autorización
Renomeação em massa|Mass renaming|Cambio masivo de nombres
Exclusão de emojis/figurinhas em massa|Mass emoji/sticker deletion|Borrado masivo de emojis/stickers
Expulsão em massa (limpeza de membros)|Mass kick (member prune)|Expulsión masiva (limpieza de miembros)
Atacante continuou agindo|Attacker kept acting|El atacante siguió actuando
Bot adicionado sem autorização|Bot added without permission|Bot añadido sin autorización
Criação de webhooks em massa|Mass webhook creation|Creación masiva de webhooks
Link de golpe bloqueado|Scam link blocked|Enlace de estafa bloqueado
Convite de outro servidor bloqueado|Invite to another server blocked|Invitación a otro servidor bloqueada
Spam detectado|Spam detected|Spam detectado
Raid de spam|Spam raid|Raid de spam
Modo de emergência ativado|Emergency mode on|Modo de emergencia activado
Modo de emergência desativado|Emergency mode off|Modo de emergencia desactivado
Configuração do VANTIS alterada|VANTIS settings changed|Configuración de VANTIS cambiada
Cargo autorizado recebido|Authorized role received|Rol autorizado recibido
Estrutura restaurada|Structure restored|Estructura restaurada
Moderação ativa|Moderation on|Moderación activa
Moderação pausada|Moderation paused|Moderación en pausa
Automod, comandos de moderação e logs funcionando neste servidor.|Automod, moderation commands and logs are working on this server.|Automod, comandos de moderación y registros funcionando en este servidor.
Nada está sendo moderado automaticamente.|Nothing is being moderated automatically.|Nada se modera automáticamente.
Ver módulos|See modules|Ver módulos
Ligar moderação|Turn moderation on|Activar moderación
casos em 24h|cases in 24h|casos en 24 h
mensagens barradas em 24h|messages blocked in 24h|mensajes bloqueados en 24 h
warns ativos|active warnings|advertencias activas
Últimos casos|Latest cases|Últimos casos
Ações de moderação mais recentes, manuais e automáticas.|Latest moderation actions, manual and automatic.|Acciones de moderación más recientes, manuales y automáticas.
Nenhum caso com esse filtro.|No cases in this filter.|Ningún caso con este filtro.
automático|automatic|automático
anulado|revoked|anulado
Anular warn|Revoke warning|Anular advertencia
Warns|Warnings|Advertencias
Banimentos|Bans|Baneos
Castigos|Timeouts|Aislamientos
Expulsões|Kicks|Expulsiones
Automáticos|Automatic|Automáticos
Moderação completa|Full moderation|Moderación completa
Só a equipe vê esta nota.|Only the team sees this note.|Solo el equipo ve esta nota.
O VANTIS manda por mensagem privada. Com o Discord no celular, chega a notificação. Vale só para você e só neste servidor.|VANTIS sends a direct message. With Discord on your phone, you get the notification. Only for you and only on this server.|VANTIS manda un mensaje privado. Con Discord en el móvil, llega la notificación. Solo para ti y solo en este servidor.
O que quero receber|What I want to receive|Qué quiero recibir
Não escolher (só o que precisa de você)|Not set (only what needs you)|Sin elegir (solo lo que te necesita)
Nenhum|None|Ninguno
Só ataques graves|Only serious attacks|Solo ataques graves
Graves e altos|Serious and high|Graves y altos
Graves, altos e médios|Serious, high and medium|Graves, altos y medios
Não me avisar num horário|Do not alert me during some hours|No avisarme en un horario
Das|From|De
até|to|a
Com os avisos ligados, ataque grave chega a qualquer hora. Sua DM precisa aceitar mensagens de membros do servidor.|With alerts on, serious attacks arrive at any hour. Your DMs must accept messages from server members.|Con los avisos activados, un ataque grave llega a cualquier hora. Tus mensajes privados deben aceptar a miembros del servidor.
Avisos salvos.|Alerts saved.|Avisos guardados.
Use aqui a mesma configuração de outro servidor seu.|Use here the same settings as another server of yours.|Usa aquí la misma configuración de otro servidor tuyo.
As opções daqui passam a ser as de lá. Canais e cargos são achados pelo nome. As funções do Mod chegam desligadas, para você conferir.|The settings here become the ones from there. Channels and roles are matched by name. Mod features arrive off, so you can check them.|Las opciones de aquí pasan a ser las de allá. Canales y roles se buscan por nombre. Las funciones del Mod llegan desactivadas, para que las revises.
Anti-raid: limites e reações|Anti-raid: limits and reactions|Anti-raid: límites y reacciones
Mod: opções, regras, respostas, mensagens e funções|Mod: options, rules, replies, messages and features|Mod: opciones, reglas, respuestas, mensajes y funciones
Whitelist, acessos e backups não são copiados. Dá para desfazer.|Whitelist, access and backups are not copied. You can undo it.|Lista blanca, accesos y copias no se copian. Se puede deshacer.
Cópia desfeita.|Copy undone.|Copia deshecha.
Vale para os textos padrão. O que você escreveu fica como está.|Applies to default texts. What you wrote stays as it is.|Vale para los textos originales. Lo que escribiste queda igual.
Baixar cópia|Download copy|Descargar copia
Importar arquivo|Import file|Importar archivo
Criar backup agora|Create backup now|Crear copia ahora
Situação|Status|Estado
Buscar função (ex.: ticket, cargo, sorteio)|Search feature (e.g. ticket, role, giveaway)|Buscar función (ej.: ticket, rol, sorteo)
Buscar comando (ex.: ban, cargo, apagar)|Search command (e.g. ban, role, delete)|Buscar comando (ej.: ban, rol, borrar)
Comandos:|Commands:|Comandos:
Começar por um modelo|Start from a template|Empezar con un modelo
Abre no editor para você mudar o que quiser.|Opens in the editor so you can change anything.|Se abre en el editor para que cambies lo que quieras.
Nova nota|New note|Nueva nota
Você tem alterações não salvas.|You have unsaved changes.|Tienes cambios sin guardar.
Feito|Done|Hecho
Configurar|Set up|Configurar
nenhum crítico|none critical|ninguno crítico
`;
  // frases com números no meio
  const PAT = [
    [/^há (\d+) min$/, '$1 min ago', 'hace $1 min'], [/^há (\d+) h$/, '$1 h ago', 'hace $1 h'], [/^há (\d+) dias$/, '$1 days ago', 'hace $1 días'], [/^agora mesmo$/, 'just now', 'ahora mismo'],
    [/^([\d.?]+) membros$/, '$1 members', '$1 miembros'], [/^por (@.+)$/, 'by $1', 'por $1'], [/^Faltam (\d+) item\(ns\) para a nota máxima\.$/, '$1 item(s) left for the top score.', 'Faltan $1 punto(s) para la nota máxima.'],
    [/^Nota (\d+) de 100 · .+$/, 'Score $1 of 100', 'Nota $1 de 100'], [/^incidentes em 24h · (\d+) crítico\(s\)$/, 'incidents in 24h · $1 critical', 'incidentes en 24 h · $1 crítico(s)'], [/^(\d+) incidente\(s\) detectado\(s\)\. Passe o mouse.*$/, '$1 incident(s) detected. Hover a day for details.', '$1 incidente(s) detectado(s). Pasa el ratón sobre un día.'],
    [/^Copiar de (.+)\?$/, 'Copy from $1?', '¿Copiar de $1?'], [/^(#\d+)  Warn$/, '$1  Warning', '$1  Advertencia'], [/^(#\d+)  Castigo$/, '$1  Timeout', '$1  Aislamiento'], [/^(#\d+)  Banimento$/, '$1  Ban', '$1  Baneo'], [/^(#\d+)  Expulsão$/, '$1  Kick', '$1  Expulsión'], [/^(#\d+)  Nota$/, '$1  Note', '$1  Nota'],
    [/^Trancado desde (.+)$/s, 'Locked since $1', 'Cerrado desde $1'], [/^A proteção completa liga sozinha em (.+)$/, 'Full protection turns on by itself at $1', 'La protección completa se activa sola el $1'],
    [/^(\d+) incidente\(s\) nas últimas 24h, (\d+) crítico\(s\)\.$/, '$1 incident(s) in the last 24h, $2 critical.', '$1 incidente(s) en las últimas 24 h, $2 crítico(s).'],
    [/^(\d+) incidente\(s\) nas últimas 24h, nenhum crítico\.$/, '$1 incident(s) in the last 24h, none critical.', '$1 incidente(s) en las últimas 24 h, ninguno crítico.'],
    [/^Motivo: (.*)$/s, 'Reason: $1', 'Motivo: $1'], [/^Resposta da equipe: (.*)$/s, 'Team answer: $1', 'Respuesta del equipo: $1'],
    [/^Faltam (\d+) XP para o nível (\d+)$/, '$1 XP to level $2', 'Faltan $1 XP para el nivel $2'], [/^(\d+)º de (\d+)$/, '#$1 of $2', '$1.º de $2'],
  ];
  const LANGS = { pt: 'Português', en: 'English', es: 'Español' };
  const saved = localStorage.getItem('vs_lang');
  const lang = LANGS[saved] ? saved : 'pt';
  const map = new Map();
  if (lang !== 'pt') for (const line of RAW.trim().split('\n')) { const p = line.split('|'); const out = p[lang === 'en' ? 1 : 2]; if (out) map.set(p[0], out); }
  function t(text) {
    if (lang === 'pt' || typeof text !== 'string') return text;
    const key = text.trim();
    if (!key) return text;
    let out = map.get(key);
    if (out === undefined) for (const [re, en, es] of PAT) if (re.test(key)) { out = key.replace(re, lang === 'en' ? en : es); break; }
    return out === undefined ? text : text.replace(key, () => out);
  }
  window.VT_I18N = {
    t, lang, LANGS, locale: { pt: 'pt-BR', en: 'en-GB', es: 'es-ES' }[lang],
    set(l) { if (!LANGS[l]) return; localStorage.setItem('vs_lang', l); location.reload(); },
  };
  document.documentElement.lang = { pt: 'pt-BR', en: 'en', es: 'es' }[lang];
})();
