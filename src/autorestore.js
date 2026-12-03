'use strict';

/**
 * Restauração automática depois de um ataque.
 *
 * Quando o bot neutraliza um ataque (raid, nuke ou qualquer outro), ele espera o ataque parar
 * e então restaura sozinho o backup recomendado: o último feito ANTES do ataque.
 *
 * Só restaura quando é seguro:
 *  - nenhum atacante identificado continua no servidor (senão ele apagaria tudo de novo);
 *  - nenhuma ação de atacante nos últimos instantes;
 *  - existe um backup de antes do ataque.
 * Se o atacante continua no servidor, tenta de novo a cada minuto por até 30 minutos e avisa.
 */
const storage = require('./storage');
const backup = require('./backup');
const actions = require('./actions');
const licensing = require('./licensing');
const { report } = require('./incidents');
const { errMsg } = require('./util');

const timers = new Map(); // guildId -> { timer, since, type }
const RETRY_MS = 60_000;
const GIVE_UP_MS = 30 * 60_000;

let hooks = { hostilesPresent: () => [], lastHostileAt: () => 0, botId: null };

function init(h) {
  hooks = { ...hooks, ...h };
}

/** Chamado a cada ataque neutralizado. Agenda (ou reinicia) a restauração automática do servidor. */
function schedule(guild, type) {
  const { config } = storage.getGuildState(guild.id);
  if (!config.autoRestore) return;
  const prev = timers.get(guild.id);
  if (prev) clearTimeout(prev.timer);
  const entry = { since: prev?.since || Date.now(), type: prev?.type || type, warned: prev?.warned || false };
  entry.timer = setTimeout(() => attempt(guild, entry).catch((e) => console.error('[restauração automática]', e)), delayMs(config));
  entry.timer.unref?.();
  timers.set(guild.id, entry);
}

const delayMs = (config) => Math.max(0, Number(config.autoRestoreDelaySec ?? 45)) * 1000;

function retry(guild, entry) {
  entry.timer = setTimeout(() => attempt(guild, entry).catch((e) => console.error('[restauração automática]', e)), RETRY_MS);
  entry.timer.unref?.();
  timers.set(guild.id, entry);
}

async function attempt(guild, entry) {
  const { config } = storage.getGuildState(guild.id);
  if (!config.autoRestore || !licensing.isActive(guild)) return done(guild);
  if (actions.isRestoring(guild.id)) return retry(guild, entry);

  // O ataque ainda está acontecendo?
  if (Date.now() - hooks.lastHostileAt(guild) < delayMs(config)) return retry(guild, entry);

  // O atacante ainda está no servidor? Restaurar agora seria desfeito por ele.
  const present = hooks.hostilesPresent(guild);
  if (present.length) {
    if (Date.now() - entry.since > GIVE_UP_MS) {
      await report(
        guild,
        {
          type: 'auto_restore',
          severity: 'high',
          summary: 'A restauração automática foi cancelada: o atacante continuou no servidor por 30 minutos.',
          details: present.map((id) => `Atacante ainda presente: <@${id}>`),
          actions: ['Falha: expulse o atacante e restaure pelo Hub ou com /backup restore'],
        },
        { ping: true },
      );
      return done(guild);
    }
    if (!entry.warned) {
      entry.warned = true;
      await report(guild, {
        type: 'auto_restore',
        severity: 'high',
        summary: 'A restauração automática está esperando: o atacante ainda está no servidor (provavelmente com cargo acima do VANTIS).',
        details: present.map((id) => `Atacante ainda presente: <@${id}>`),
        actions: ['Assim que ele sair ou for expulso, o servidor é restaurado sozinho'],
      }, { ping: true });
    }
    return retry(guild, entry);
  }

  const best = backup.bestBackup(guild.id);
  const attackAt = backup.lastAttackAt(guild.id);
  if (!best || (attackAt && best.createdAt >= attackAt)) {
    await report(guild, {
      type: 'auto_restore',
      severity: 'medium',
      summary: 'Não havia backup de antes do ataque, então nada foi restaurado automaticamente.',
      actions: ['Falha: confira o servidor e crie um backup novo quando estiver tudo certo'],
    });
    return done(guild);
  }

  const data = await storage.loadBackup(guild.id, best.id);
  if (!data) return done(guild);

  // Se nada foi apagado nem alterado de forma relevante, não mexe no servidor.
  const plan = await backup.planRestore(guild, data, { removeExtras: false });
  const missing = plan.missingRoles.length + plan.missingCategories.length + plan.missingChannels.length;
  const STRUCTURAL = new Set(['channel_delete', 'role_delete', 'perm_change', 'rename', 'self_attack', 'guild_update', 'emoji_delete']);
  if (!missing && !STRUCTURAL.has(entry.type)) return done(guild);

  try {
    await actions.runRestore(guild, data, { byId: hooks.botId, auto: true });
  } catch (e) {
    await report(guild, {
      type: 'auto_restore',
      severity: 'high',
      summary: `A restauração automática do backup \`${data.id}\` falhou.`,
      actions: [`Falha: ${errMsg(e)}`, 'Restaure pelo Hub ou com /backup restore'],
    }, { ping: true });
  }
  return done(guild);
}

function done(guild) {
  const e = timers.get(guild.id);
  if (e) clearTimeout(e.timer);
  timers.delete(guild.id);
}

const pending = (guildId) => timers.has(guildId);
/** Tira da fila (o alerta foi engano). Devolve true se havia uma. */
function cancel(guild) { const had = pending(guild.id); done(guild); return had; }

module.exports = { init, schedule, pending, cancel };
