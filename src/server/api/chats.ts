import 'server-only';
import { z } from 'zod';
import * as s from '@/shared/schemas';
import { LIMITS, route } from '../router';
import { assignChat, takeChat } from '../services/assign';
import { addNote, closeChat, markRead, reopenChat, searchChats, updateChat } from '../services/chats';
import { getVisibleLead } from '../services/leads';
import { retryMessage, sendReply, sendTemplateReply, startChat } from '../services/outbound';

route({
  method: 'POST',
  path: 'chats',
  permission: 'chat.responder',
  limit: LIMITS.send,
  body: s.startConversation,
  handler: async ({ tenant, member, body, actor }) =>
    startChat(tenant, member, await getVisibleLead(tenant.id, member, body.leadId), body, actor),
});

route({
  method: 'GET',
  path: 'chats/buscar',
  permission: 'chat.ver',
  limit: LIMITS.read,
  query: s.searchParams,
  handler: ({ tenant, member, query }) => searchChats(tenant, member, query.q),
});

route({
  method: 'PATCH',
  path: 'chats/:id',
  permission: 'chat.responder',
  limit: LIMITS.write,
  body: s.updateConversation,
  handler: ({ tenant, member, params, body }) => updateChat(tenant, member, params.id!, body),
});

route({
  method: 'POST',
  path: 'chats/:id/mensajes',
  permission: 'chat.responder',
  limit: LIMITS.send,
  body: s.sendMessage,
  handler: ({ tenant, member, params, body }) => sendReply(tenant, member, params.id!, body),
});

route({
  method: 'POST',
  path: 'chats/:id/plantilla',
  permission: 'chat.responder',
  limit: LIMITS.send,
  body: s.sendTemplate,
  handler: ({ tenant, member, params, body }) => sendTemplateReply(tenant, member, params.id!, body),
});

route({
  method: 'POST',
  path: 'chats/:id/mensajes/:mensaje/reintentar',
  permission: 'chat.responder',
  limit: LIMITS.send,
  handler: ({ tenant, member, params }) =>
    retryMessage(tenant, member, params.id!, params.mensaje!),
});

route({
  method: 'POST',
  path: 'chats/:id/notas',
  permission: 'chat.ver',
  limit: LIMITS.write,
  body: s.addNote,
  handler: ({ tenant, member, params, body, actor }) =>
    addNote(tenant, member, params.id!, body, actor),
});

route({
  method: 'POST',
  path: 'chats/:id/leido',
  permission: 'chat.ver',
  limit: LIMITS.read,
  handler: ({ tenant, member, params }) => markRead(tenant, member, params.id!),
});

route({
  method: 'POST',
  path: 'chats/:id/tomar',
  permission: 'chat.tomar',
  limit: LIMITS.write,
  handler: ({ tenant, member, params, actor }) => takeChat(tenant, member, params.id!, actor),
});

route({
  method: 'POST',
  path: 'chats/:id/asignar',
  permission: 'chat.transferir',
  limit: LIMITS.write,
  body: s.assign,
  handler: ({ tenant, member, params, body, actor }) =>
    assignChat(tenant, member, params.id!, body, actor),
});

route({
  method: 'POST',
  path: 'chats/:id/cerrar',
  permission: 'chat.responder',
  limit: LIMITS.write,
  body: s.closeConversation,
  handler: ({ tenant, member, params, body, actor }) =>
    closeChat(tenant, member, params.id!, body.reason, actor),
});

route({
  method: 'POST',
  path: 'chats/:id/reabrir',
  permission: 'chat.responder',
  limit: LIMITS.write,
  body: z.object({}),
  handler: ({ tenant, member, params, actor }) => reopenChat(tenant, member, params.id!, actor),
});
