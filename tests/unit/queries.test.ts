import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Actor } from '@/shared/permissions';
import * as q from '@/shared/queries';

const { indexes } = JSON.parse(
  readFileSync(new URL('../../firestore.indexes.json', import.meta.url), 'utf8'),
) as { indexes: q.CompositeIndex[] };

const actors: Actor[] = [
  { id: 'a', role: 'admin', teamIds: [] },
  { id: 's', role: 'supervisor', teamIds: ['t1', 't2'] },
  { id: 's0', role: 'supervisor', teamIds: [] },
  { id: 'g', role: 'asesor', teamIds: ['t1'] },
  { id: 'g0', role: 'asesor', teamIds: [] },
  { id: 'l', role: 'lectura', teamIds: [] },
];

function everyQuery(): q.QuerySpec[] {
  const out: (q.QuerySpec | null)[] = [
    q.messages('c', 40),
    q.assignments('c'),
    q.presence('c'),
    q.openChatsOfLead('l'),
    q.chatsOfLead('l'),
    q.timeline('l', 50),
    q.templates(),
    q.segments(),
    q.campaigns(50),
    q.recipients('c', null, 50),
    q.recipients('c', 'fallido', 50),
    q.notifications('u', 30),
    q.auditLog({}, 50),
    q.auditLog({ actorId: 'a' }, 50),
    q.auditLog({ entity: 'lead' }, 50),
    q.auditLog({ actorId: 'a', entity: 'lead' }, 50),
    q.slaToWarn(1, 50),
    q.slaToBreach(1, 50),
    q.queueToDistribute(50),
    q.tasksToRemind(1, 50),
    q.recipientsDue('c', 1, 50),
    q.recipientsStuck('c', 1),
    q.activeCampaigns(),
    q.statsBetween('2026-01-01', '2026-01-31'),
    q.campaignsBetween(1, 2),
    q.leadSearch('ana', 50),
    q.leadsWithKeys(['t:1'], 10),
    q.possibleDuplicates(100),
  ];
  for (const actor of actors) {
    out.push(
      q.myChats(actor, 50),
      q.queuedChats(actor, 50),
      q.chatsByStatus(actor, 'abierta', 50),
      q.chatsByStatus(actor, 'cerrada', 50),
      q.waitingChats(actor, 50),
      q.leadTasks(actor, 'l'),
      q.openTasks(actor, true, 50),
      q.openTasks(actor, false, 50),
      q.doneTasks(actor, true, 50),
      q.doneTasks(actor, false, 50),
      q.quickReplies(actor),
    );
    for (const ownerId of [undefined, actor.id, 'otro']) {
      out.push(q.stageLeads(actor, 'nuevo', ownerId ?? null, 50));
      for (const sort of ['recientes', 'actividad', 'valor'] as const) {
        for (const stageId of [undefined, 'nuevo']) {
          out.push(q.leadList(actor, { sort, stageId, ownerId }, 50));
        }
      }
    }
  }
  return out.filter((x) => x !== null);
}

describe('índices de Firestore', () => {
  it('cada consulta tiene un índice que la resuelve', () => {
    const missing = [...new Set(everyQuery().map((spec) => q.missingIndex(spec, indexes)))].filter(
      Boolean,
    );
    expect(missing).toEqual([]);
  });

  it('detecta cuando falta un índice', () => {
    const spec: q.QuerySpec = {
      collection: 'leads',
      where: [['city', '==', 'León']],
      orderBy: [['createdAt', 'desc']],
      limit: 10,
    };
    expect(q.missingIndex(spec, indexes)).toBe('leads: city, createdAt desc');
  });

  it('no repite índices', () => {
    const keys = indexes.map((i) => JSON.stringify([i.collectionGroup, i.fields]));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('alcance de las consultas', () => {
  it('solo lectura no consulta chats ni leads', () => {
    const reader = actors[5]!;
    expect(q.chatsByStatus(reader, 'abierta', 10)).toBeNull();
    expect(q.queuedChats(reader, 10)).toBeNull();
    expect(q.leadList(reader, { sort: 'recientes' }, 10)).toBeNull();
  });

  it('un asesor no puede listar los leads de otra persona', () => {
    expect(q.leadList(actors[3]!, { sort: 'valor', ownerId: 'otro' }, 10)).toBeNull();
    expect(q.stageLeads(actors[3]!, 'nuevo', 'otro', 10)).toBeNull();
  });

  it('un supervisor siempre queda acotado a sus equipos', () => {
    const spec = q.leadList(actors[1]!, { sort: 'valor', ownerId: 'otro' }, 10);
    expect(spec?.where).toContainEqual(['teamId', 'in', ['t1', 't2']]);
  });
});
