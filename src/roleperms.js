'use strict';

const { PermissionFlagsBits: P } = require('discord.js');

/**
 * O VANTIS pode mudar as permissões deste cargo?
 * Não use role.editable para isso: no discord.js ele é sempre false em cargo de bot (managed),
 * mas o Discord deixa mudar as permissões desses cargos quando estão abaixo do nosso.
 */
function canEditPerms(guild, role) {
  const me = guild.members.me;
  if (!role || !me) return false;
  if (role.editable) return true;
  if (!role.managed || !me.permissions?.has(P.ManageRoles)) return false;
  return Boolean(me.roles?.highest?.comparePositionTo && me.roles.highest.comparePositionTo(role) > 0);
}

module.exports = { canEditPerms };
