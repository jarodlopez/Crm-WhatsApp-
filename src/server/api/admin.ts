import 'server-only';
import * as s from '@/shared/schemas';
import { forbidden, notFound } from '../errors';
import { db } from '../firebase';
import { tenantRefs } from '../refs';
import { LIMITS, route } from '../router';
import { addMember, memberAccessLink, updateMember } from '../services/accounts';
import * as channels from '../services/channels';
import { applyIndustry, deleteTeam, saveTeam, updateSettings } from '../services/settings';
import { audit } from '../writers';

route({
  method: 'POST',
  path: 'yo/disponibilidad',
  permission: 'miembro.propio',
  limit: LIMITS.write,
  body: s.setAvailability,
  handler: async ({ tenant, member, body }) => {
    await tenantRefs(tenant.id)
      .members.doc(member.id)
      .update({ availability: body.availability, lastSeenAt: Date.now() });
  },
});

// ───────────────────────── Personas y equipos

route({
  method: 'POST',
  path: 'miembros',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  body: s.createMember,
  handler: ({ tenant, body, actor }) => addMember(tenant, body, actor),
});
route({
  method: 'PATCH',
  path: 'miembros/:id',
  permission: 'ajustes.gestionar',
  limit: LIMITS.write,
  body: s.updateMember,
  handler: ({ tenant, member, params, body, actor }) =>
    updateMember(tenant, params.id!, body, member, actor),
});
route({
  method: 'POST',
  path: 'miembros/:id/acceso',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  handler: ({ tenant, params, actor }) => memberAccessLink(tenant, params.id!, actor),
});
route({
  method: 'POST',
  path: 'miembros/:id/disponibilidad',
  permission: 'chat.asignar',
  limit: LIMITS.write,
  body: s.setAvailability,
  handler: async ({ tenant, member, params, body, actor }) => {
    const ref = tenantRefs(tenant.id).members.doc(params.id!);
    const target = (await ref.get()).data() as { name: string; teamIds: string[] } | undefined;
    if (!target) throw notFound('Esa persona');
    if (member.role === 'supervisor' && !target.teamIds.some((t) => member.teamIds.includes(t))) {
      throw forbidden('Esa persona no es de tus equipos');
    }
    const batch = db().batch();
    batch.update(ref, { availability: body.availability });
    audit(batch, tenant.id, actor, {
      action: 'disponibilidad',
      entity: 'miembro',
      entityId: params.id!,
      summary: `${target.name}: ${body.availability}`,
    });
    await batch.commit();
  },
});

route({
  method: 'POST',
  path: 'equipos',
  permission: 'ajustes.gestionar',
  limit: LIMITS.write,
  body: s.saveTeam,
  handler: ({ tenant, body, actor }) => saveTeam(tenant, null, body, actor),
});
route({
  method: 'PUT',
  path: 'equipos/:id',
  permission: 'ajustes.gestionar',
  limit: LIMITS.write,
  body: s.saveTeam,
  handler: ({ tenant, params, body, actor }) => saveTeam(tenant, params.id!, body, actor),
});
route({
  method: 'DELETE',
  path: 'equipos/:id',
  permission: 'ajustes.gestionar',
  limit: LIMITS.write,
  handler: ({ tenant, params, actor }) => deleteTeam(tenant, params.id!, actor),
});

// ───────────────────────── Negocio

route({
  method: 'PATCH',
  path: 'ajustes',
  permission: 'ajustes.gestionar',
  limit: LIMITS.write,
  body: s.updateSettings,
  handler: ({ tenant, body, actor }) => updateSettings(tenant, body, actor),
});
route({
  method: 'POST',
  path: 'ajustes/rubro',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  body: s.applyIndustry,
  handler: ({ tenant, body, actor }) => applyIndustry(tenant, body.industry, actor),
});

// ───────────────────────── Números

route({
  method: 'GET',
  path: 'canales/consumo',
  permission: 'ajustes.gestionar',
  limit: LIMITS.read,
  handler: ({ tenant }) => channels.monthUsage(tenant),
});
route({
  method: 'POST',
  path: 'canales',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  body: s.saveChannel,
  handler: ({ tenant, body, actor }) => channels.saveChannel(tenant, null, body, actor),
});
route({
  method: 'POST',
  path: 'canales/conectar',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  body: s.embeddedSignup,
  handler: ({ tenant, body, actor }) => channels.connectEmbedded(tenant, body, actor),
});
route({
  method: 'PUT',
  path: 'canales/:id',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  body: s.saveChannel,
  handler: ({ tenant, params, body, actor }) =>
    channels.saveChannel(tenant, params.id!, body, actor),
});
route({
  method: 'DELETE',
  path: 'canales/:id',
  permission: 'ajustes.gestionar',
  limit: LIMITS.write,
  handler: ({ tenant, params, actor }) => channels.deleteChannel(tenant, params.id!, actor),
});
route({
  method: 'POST',
  path: 'canales/:id/probar',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  handler: async ({ tenant, params }) => {
    const { status, lastError } = await channels.verifyChannel(tenant, params.id!);
    return { status, lastError };
  },
});
route({
  method: 'POST',
  path: 'canales/:id/registrar',
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  body: s.registerPhone,
  handler: ({ tenant, params, body, actor }) =>
    channels.registerPhone(tenant, params.id!, body.pin, actor),
});
