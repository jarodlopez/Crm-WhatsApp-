import 'server-only';
import { z } from 'zod';
import { toCsv } from '@/shared/csv';
import * as s from '@/shared/schemas';
import type { AuditEntry } from '@/shared/types';
import { invalid } from '../errors';
import { db } from '../firebase';
import { read, tenantRefs } from '../refs';
import { LIMITS, route } from '../router';
import * as campaigns from '../services/campaigns';
import { createUpload, finishUpload, mediaResponse, putChunk } from '../services/media';
import { deleteQuickReply, saveQuickReply } from '../services/replies';
import { exportReport, getReport } from '../services/reports';
import { simulateBurst, simulateMessage, simulateMetaError } from '../services/simulate';
import { createTask, deleteTask, updateTask } from '../services/tasks';
import { tick, touchPresence } from '../services/tick';

// ───────────────────────── Tareas y respuestas rápidas

route({
  method: 'POST',
  path: 'tareas',
  permission: 'tarea.usar',
  limit: LIMITS.write,
  body: s.createTask,
  handler: ({ tenant, member, body, actor }) => createTask(tenant, member, body, actor),
});
route({
  method: 'PATCH',
  path: 'tareas/:id',
  permission: 'tarea.usar',
  limit: LIMITS.write,
  body: s.updateTask,
  handler: ({ tenant, member, params, body, actor }) =>
    updateTask(tenant, member, params.id!, body, actor),
});
route({
  method: 'DELETE',
  path: 'tareas/:id',
  permission: 'tarea.usar',
  limit: LIMITS.write,
  handler: ({ tenant, member, params }) => deleteTask(tenant, member, params.id!),
});

route({
  method: 'POST',
  path: 'respuestas',
  permission: 'respuesta.usar',
  limit: LIMITS.write,
  body: s.saveQuickReply,
  handler: ({ tenant, member, body }) => saveQuickReply(tenant, member, null, body),
});
route({
  method: 'PUT',
  path: 'respuestas/:id',
  permission: 'respuesta.usar',
  limit: LIMITS.write,
  body: s.saveQuickReply,
  handler: ({ tenant, member, params, body }) => saveQuickReply(tenant, member, params.id!, body),
});
route({
  method: 'DELETE',
  path: 'respuestas/:id',
  permission: 'respuesta.usar',
  limit: LIMITS.write,
  handler: ({ tenant, member, params }) => deleteQuickReply(tenant, member, params.id!),
});

// ───────────────────────── Plantillas, segmentos y campañas

route({
  method: 'POST',
  path: 'plantillas',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  body: s.saveTemplate,
  handler: ({ tenant, body, actor }) => campaigns.saveTemplate(tenant, null, body, actor),
});
route({
  method: 'POST',
  path: 'plantillas/sincronizar',
  permission: 'campana.gestionar',
  limit: LIMITS.heavy,
  body: z.object({ channelId: s.id }),
  handler: ({ tenant, body }) => campaigns.syncTemplates(tenant, body.channelId),
});
route({
  method: 'PUT',
  path: 'plantillas/:id',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  body: s.saveTemplate,
  handler: ({ tenant, params, body, actor }) =>
    campaigns.saveTemplate(tenant, params.id!, body, actor),
});
route({
  method: 'POST',
  path: 'plantillas/:id/enviar',
  permission: 'campana.gestionar',
  limit: LIMITS.heavy,
  handler: ({ tenant, params, actor }) => campaigns.submitTemplate(tenant, params.id!, actor),
});
route({
  method: 'DELETE',
  path: 'plantillas/:id',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  handler: ({ tenant, params, actor }) => campaigns.deleteTemplate(tenant, params.id!, actor),
});

route({
  method: 'POST',
  path: 'segmentos',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  body: s.saveSegment,
  handler: ({ tenant, body }) => campaigns.saveSegment(tenant, null, body),
});
route({
  method: 'POST',
  path: 'segmentos/vista',
  permission: 'campana.gestionar',
  limit: { max: 30, windowSec: 60 },
  body: s.previewSegment,
  handler: ({ tenant, body }) => campaigns.previewSegment(tenant, body.filters),
});
route({
  method: 'PUT',
  path: 'segmentos/:id',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  body: s.saveSegment,
  handler: ({ tenant, params, body }) => campaigns.saveSegment(tenant, params.id!, body),
});
route({
  method: 'DELETE',
  path: 'segmentos/:id',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  handler: ({ tenant, params }) => campaigns.deleteSegment(tenant, params.id!),
});

route({
  method: 'POST',
  path: 'campanas',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  body: s.saveCampaign,
  handler: ({ tenant, body, actor }) => campaigns.saveCampaign(tenant, null, body, actor),
});
route({
  method: 'PUT',
  path: 'campanas/:id',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  body: s.saveCampaign,
  handler: ({ tenant, params, body, actor }) =>
    campaigns.saveCampaign(tenant, params.id!, body, actor),
});
route({
  method: 'POST',
  path: 'campanas/:id/accion',
  permission: 'campana.gestionar',
  limit: LIMITS.heavy,
  body: s.campaignAction,
  handler: ({ tenant, params, body, actor }) =>
    campaigns.runCampaignAction(tenant, params.id!, body.action, actor),
});
route({
  method: 'GET',
  path: 'campanas/:id/exportar',
  permission: 'campana.gestionar',
  limit: LIMITS.heavy,
  handler: ({ tenant, params }) => campaigns.exportRecipients(tenant, params.id!),
});
route({
  method: 'DELETE',
  path: 'campanas/:id',
  permission: 'campana.gestionar',
  limit: LIMITS.write,
  handler: ({ tenant, params, actor }) => campaigns.deleteCampaign(tenant, params.id!, actor),
});

// ───────────────────────── Archivos

route({
  method: 'POST',
  path: 'archivos',
  permission: 'chat.responder',
  limit: { max: 30, windowSec: 60 },
  body: s.createMedia,
  handler: ({ tenant, member, body }) => createUpload(tenant.id, member, body),
});
route({
  method: 'PUT',
  path: 'archivos/:id/partes/:n',
  permission: 'chat.responder',
  limit: { max: 200, windowSec: 60 },
  handler: async ({ tenant, member, params, request }) => {
    const data = Buffer.from(await request.arrayBuffer());
    if (data.length > 1_000_000) throw invalid('Parte demasiado grande');
    await putChunk(tenant.id, member, params.id!, Number(params.n), data);
  },
});
route({
  method: 'POST',
  path: 'archivos/:id/listo',
  permission: 'chat.responder',
  limit: { max: 30, windowSec: 60 },
  handler: ({ tenant, member, params }) => finishUpload(tenant.id, member, params.id!),
});
route({
  method: 'GET',
  path: 'archivos/:id',
  permission: 'chat.ver',
  limit: { max: 200, windowSec: 60 },
  handler: ({ tenant, member, params }) => mediaResponse(tenant.id, params.id!, member),
});

// ───────────────────────── Reportes, auditoría, avisos y reloj

route({
  method: 'GET',
  path: 'reportes',
  permission: 'analitica.ver',
  limit: { max: 40, windowSec: 60 },
  query: s.reportQuery,
  handler: ({ tenant, member, query }) => getReport(tenant, member, query),
});
route({
  method: 'GET',
  path: 'reportes/exportar',
  permission: 'analitica.ver',
  limit: LIMITS.heavy,
  query: s.reportQuery,
  handler: ({ tenant, member, query }) => exportReport(tenant, member, query),
});

route({
  method: 'GET',
  path: 'auditoria/exportar',
  permission: 'auditoria.ver',
  limit: LIMITS.heavy,
  handler: async ({ tenant }) => {
    const snap = await tenantRefs(tenant.id).audit.orderBy('at', 'desc').limit(10_000).get();
    const date = new Intl.DateTimeFormat('es-NI', {
      timeZone: tenant.timezone,
      dateStyle: 'short',
      timeStyle: 'medium',
    });
    const rows = snap.docs.map((d) => {
      const a = read<AuditEntry>(d)!;
      return [date.format(a.at), a.actorName, a.actorRole, a.action, a.entity, a.summary];
    });
    return new Response(
      toCsv(['Fecha', 'Persona', 'Rol', 'Acción', 'Sobre', 'Detalle'], rows),
      {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="auditoria.csv"',
        },
      },
    );
  },
});

route({
  method: 'POST',
  path: 'avisos/leidos',
  permission: 'miembro.propio',
  limit: LIMITS.write,
  body: s.markNotifications,
  handler: async ({ tenant, member, body }) => {
    const { notifications } = tenantRefs(tenant.id);
    const docs = body.all
      ? (await notifications.where('uid', '==', member.id).where('read', '==', false).limit(400).get()).docs
      : (await Promise.all(body.ids.map((id) => notifications.doc(id).get()))).filter(
          (d) => d.exists && d.data()?.uid === member.id,
        );
    if (docs.length === 0) return;
    const batch = db().batch();
    for (const d of docs) batch.update(d.ref, { read: true });
    await batch.commit();
  },
});

route({
  method: 'POST',
  path: 'tick',
  permission: 'chat.ver',
  limit: { max: 20, windowSec: 60 },
  handler: async ({ tenant, member }) => {
    await touchPresence(tenant, member);
    return tick(tenant);
  },
});

// ───────────────────────── Simulador

route({
  method: 'POST',
  path: 'simulador/mensaje',
  permission: 'simulador.usar',
  limit: { max: 40, windowSec: 60, durable: true },
  body: s.simulateInbound,
  handler: ({ tenant, body }) => simulateMessage(tenant, body),
});
route({
  method: 'POST',
  path: 'simulador/rafaga',
  permission: 'simulador.usar',
  limit: { max: 6, windowSec: 60, durable: true },
  body: s.simulateBurst,
  handler: ({ tenant, body }) => simulateBurst(tenant, body),
});
route({
  method: 'POST',
  path: 'simulador/error',
  permission: 'simulador.usar',
  limit: LIMITS.write,
  body: s.simulateMetaError.extend({ channelId: s.id }),
  handler: ({ tenant, body }) => simulateMetaError(tenant, body.channelId, body.code),
});
