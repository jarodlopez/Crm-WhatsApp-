import 'server-only';
import { canSeeConversation } from '@/shared/permissions';
import { chatsOfLead } from '@/shared/queries';
import * as s from '@/shared/schemas';
import type { Conversation } from '@/shared/types';
import { runQuery } from '../query';
import { LIMITS, route } from '../router';
import * as leads from '../services/leads';

route({
  method: 'POST',
  path: 'leads',
  permission: 'lead.editar',
  limit: LIMITS.write,
  body: s.createLead,
  handler: ({ tenant, member, body, actor }) => leads.createLead(tenant, member, body, actor),
});

route({
  method: 'GET',
  path: 'leads/buscar',
  permission: 'lead.ver',
  limit: LIMITS.read,
  query: s.searchParams,
  handler: ({ tenant, member, query }) => leads.searchLeads(tenant, member, query.q),
});

route({
  method: 'GET',
  path: 'leads/duplicados',
  permission: 'lead.fusionar',
  limit: LIMITS.read,
  handler: ({ tenant, member }) => leads.listDuplicates(tenant, member),
});

route({
  method: 'POST',
  path: 'leads/fusionar',
  permission: 'lead.fusionar',
  limit: LIMITS.write,
  body: s.mergeLeads,
  handler: ({ tenant, member, body, actor }) =>
    leads.mergeLeads(tenant, member, body.keepId, body.mergeId, actor),
});

route({
  method: 'POST',
  path: 'leads/importar',
  permission: 'lead.importar',
  // Un archivo de 6,000 filas son 30 tandas.
  limit: { max: 40, windowSec: 60, durable: true },
  body: s.importLeads,
  handler: ({ tenant, member, body, actor }) => leads.importLeads(tenant, member, body, actor),
});

route({
  method: 'GET',
  path: 'leads/exportar',
  permission: 'lead.exportar',
  limit: LIMITS.heavy,
  handler: ({ tenant, member, actor }) => leads.exportLeads(tenant, member, actor),
});

route({
  method: 'PATCH',
  path: 'leads/:id',
  permission: 'lead.editar',
  limit: LIMITS.write,
  body: s.updateLead,
  handler: ({ tenant, member, params, body, actor }) =>
    leads.updateLead(tenant, member, params.id!, body, actor),
});

route({
  method: 'DELETE',
  path: 'leads/:id',
  // Borrado definitivo de datos personales: solo quien administra el negocio.
  permission: 'ajustes.gestionar',
  limit: LIMITS.heavy,
  handler: ({ tenant, params, actor }) => leads.deleteLead(tenant, params.id!, actor),
});

route({
  method: 'POST',
  path: 'leads/:id/etapa',
  permission: 'lead.editar',
  limit: LIMITS.write,
  body: s.moveLead,
  handler: ({ tenant, member, params, body, actor }) =>
    leads.moveLead(tenant, member, params.id!, body, actor),
});

route({
  method: 'POST',
  path: 'leads/:id/consentimiento',
  permission: 'lead.editar',
  limit: LIMITS.write,
  body: s.setConsent,
  handler: ({ tenant, member, params, body, actor }) =>
    leads.changeConsent(tenant, member, params.id!, body, actor),
});

route({
  method: 'POST',
  path: 'leads/:id/proxima',
  permission: 'lead.editar',
  limit: LIMITS.write,
  body: s.setNextAction,
  handler: ({ tenant, member, params, body, actor }) =>
    leads.setNextAction(tenant, member, params.id!, body, actor),
});

route({
  method: 'POST',
  path: 'leads/:id/notas',
  permission: 'lead.editar',
  limit: LIMITS.write,
  body: s.leadNote,
  handler: ({ tenant, member, params, body, actor }) =>
    leads.addLeadNote(tenant, member, params.id!, body.text, actor),
});

route({
  method: 'POST',
  path: 'leads/:id/asignar',
  permission: 'chat.asignar',
  limit: LIMITS.write,
  body: s.assignLead,
  handler: ({ tenant, member, params, body, actor }) =>
    leads.assignLead(tenant, member, params.id!, body, actor),
});

route({
  method: 'GET',
  path: 'leads/:id/chats',
  permission: 'lead.ver',
  limit: LIMITS.read,
  handler: async ({ tenant, member, params }) => {
    const lead = await leads.getVisibleLead(tenant.id, member, params.id!);
    const chats = (await runQuery<Conversation>(tenant.id, chatsOfLead(lead.id)))
      .filter((c) => c.status !== 'latente' && canSeeConversation(member, c))
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
      .map((c) => ({ id: c.id, status: c.status, channelId: c.channelId, at: c.lastMessageAt }));
    return { chats };
  },
});
