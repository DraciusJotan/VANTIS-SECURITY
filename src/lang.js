'use strict';

/** Textos padrão do VANTIS aos membros em inglês e espanhol. Vale só para o que o servidor não personalizou. */
const EN = {
  welcome: { content: 'Welcome, {user}! You are member number {count} of **{server}**.' },
  inviteJoin: { content: '{user} joined. Invited by **{invitername}**, who now has **{invites}** invite(s).' },
  inviteLeave: { content: '**{username}** left. They were invited by **{invitername}**, who now has **{invites}** invite(s).' },
  inviteReward: { content: '{user} reached **{invites}** invites and earned {role}!' },
  leave: { content: '**{username}** left the server.' },
  verifyPanel: { title: 'Welcome to {server}', description: 'Click **Verify** to unlock the server.', button: 'Verify' },
  verifyDone: { content: 'Done, you are verified. Welcome!' },
  tooNew: { title: 'Your account is too new for {server}', description: 'This server only accepts accounts that are at least **{days} day(s)** old. Try again later.' },
  automodNotice: { content: '{user}, your message was removed: **{rule}**. {warning}' },
  dmWarn: { description: 'You received a **warning** in **{server}**.\n**Reason:** {reason}\n{appeal}' },
  dmTimeout: { description: 'You are in **timeout** in **{server}** for **{duration}**.\n**Reason:** {reason}\n{appeal}' },
  dmKick: { description: 'You were **kicked** from **{server}**.\n**Reason:** {reason}' },
  dmBan: { description: 'You were **banned** from **{server}**.\n**Duration:** {duration}\n**Reason:** {reason}\n{appeal}' },
  dmFree: { description: 'Your punishment in **{server}** was removed.\n**Reason:** {reason}' },
  appealAccepted: { title: 'Your appeal was accepted', description: 'The punishment from case #{case} in **{server}** was removed.\n{answer}' },
  appealDenied: { title: 'Your appeal was denied', description: 'The punishment from case #{case} in **{server}** still stands.\n{answer}' },
  channelLock: { title: 'Channel locked', description: 'Only the staff can talk here for now.\n> {reason}' },
  lockdownDm: { title: '{server} is temporarily closed', description: 'The server is in emergency mode and is not accepting new members right now. It is nothing about you: try again later.' },
  spamDm: { title: 'You received a temporary timeout', description: 'Your messages in **{server}** were identified as spam.\n**Reason:** {reason}\n**Duration:** {duration}' },
  scamDm: { title: 'Your message was deleted: scam link', description: 'The link `{link}` sent in **{server}** imitates Discord, Nitro or Steam.\nWas it not you? Change your password now and turn on two-factor authentication.' },
  inviteDm: { title: 'Your message was deleted: invite', description: '**{server}** does not allow invites to other servers.' },
};
const ES = {
  welcome: { content: '¡Hola, {user}! Eres el miembro número {count} de **{server}**.' },
  inviteJoin: { content: '{user} entró. Invitación de **{invitername}**, que ahora tiene **{invites}** invitación(es).' },
  inviteLeave: { content: '**{username}** salió. Había llegado por **{invitername}**, que ahora tiene **{invites}** invitación(es).' },
  inviteReward: { content: '¡{user} llegó a **{invites}** invitaciones y ganó {role}!' },
  leave: { content: '**{username}** salió del servidor.' },
  verifyPanel: { title: 'Te damos la bienvenida a {server}', description: 'Pulsa **Verificar** para entrar al servidor.', button: 'Verificar' },
  verifyDone: { content: 'Listo, tu cuenta está verificada. ¡Te damos la bienvenida!' },
  tooNew: { title: 'Tu cuenta es demasiado nueva para {server}', description: 'Este servidor solo acepta cuentas con al menos **{days} día(s)**. Inténtalo más tarde.' },
  automodNotice: { content: '{user}, tu mensaje fue eliminado: **{rule}**. {warning}' },
  dmWarn: { description: 'Recibiste una **advertencia** en **{server}**.\n**Motivo:** {reason}\n{appeal}' },
  dmTimeout: { description: 'Estás en **aislamiento** en **{server}** por **{duration}**.\n**Motivo:** {reason}\n{appeal}' },
  dmKick: { description: 'Te **expulsaron** de **{server}**.\n**Motivo:** {reason}' },
  dmBan: { description: 'Te **banearon** de **{server}**.\n**Duración:** {duration}\n**Motivo:** {reason}\n{appeal}' },
  dmFree: { description: 'Tu sanción en **{server}** fue retirada.\n**Motivo:** {reason}' },
  appealAccepted: { title: 'Tu apelación fue aceptada', description: 'La sanción del caso #{case} en **{server}** fue retirada.\n{answer}' },
  appealDenied: { title: 'Tu apelación fue rechazada', description: 'La sanción del caso #{case} en **{server}** sigue vigente.\n{answer}' },
  channelLock: { title: 'Canal cerrado', description: 'Por ahora solo el equipo puede hablar aquí.\n> {reason}' },
  lockdownDm: { title: '{server} está cerrado temporalmente', description: 'El servidor está en modo de emergencia y no acepta miembros nuevos ahora. No es nada contigo: inténtalo más tarde.' },
  spamDm: { title: 'Recibiste un aislamiento temporal', description: 'Tus mensajes en **{server}** fueron identificados como spam.\n**Motivo:** {reason}\n**Duración:** {duration}' },
  scamDm: { title: 'Tu mensaje fue eliminado: enlace de estafa', description: 'El enlace `{link}` enviado en **{server}** imita a Discord, Nitro o Steam.\n¿No fuiste tú? Cambia tu contraseña ahora y activa la verificación en dos pasos.' },
  inviteDm: { title: 'Tu mensaje fue eliminado: invitación', description: '**{server}** no permite invitaciones a otros servidores.' },
};
const T = { en: EN, es: ES };
/** Frases soltas que entram no meio das mensagens. */
const BITS = {
  appeal: { pt: 'Pedir revisão', en: 'Request a review', es: 'Pedir revisión' },
  forever: { pt: 'Permanente', en: 'Permanent', es: 'Permanente' },
  noReason: { pt: 'Sem motivo informado', en: 'No reason given', es: 'Sin motivo indicado' },
  levelUp: { pt: '{user} chegou ao nível **{level}**!', en: '{user} reached level **{level}**!', es: '¡{user} llegó al nivel **{level}**!' },
  verified: { pt: 'Você já está verificado(a).', en: 'You are already verified.', es: 'Tu cuenta ya está verificada.' },
};
const LANGS = ['pt', 'en', 'es'];
const get = (lang, id) => T[lang]?.[id] || null;
const bit = (lang, id) => BITS[id][lang] || BITS[id].pt;
module.exports = { LANGS, get, bit, T };
