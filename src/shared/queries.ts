import type { Actor } from './permissions';

/**
 * Consultas de Firestore como datos. Navegador y servidor usan las mismas, y
 * tests/unit/queries.test.ts comprueba que cada una tenga su índice en
 * firestore.indexes.json: el emulador no avisa cuando falta uno.
 */

export type Op = '==' | 'in' | '<' | '<=' | '>' | '>=' | 'array-contains' | 'array-contains-any';
export type Where = [field: string, op: Op, value: unknown];
export type Order = [field: string, direction: 'asc' | 'desc'];

export interface QuerySpec {
  /** Colección dentro del negocio. Puede incluir subcolecciones: "leads/x/timeline" */
  collection: string;
  where: Where[];
  orderBy: Order[];
  limit: number;
  /**
   * Alternativas que se suman a `where`: el resultado es la unión. Se usa para el
   * asesor, que ve lo propio más la cola de sus equipos.
   */
  any?: Where[][];
}

const spec = (
  collection: string,
  where: Where[],
  orderBy: Order[],
  limit: number,
  any?: Where[][],
): QuerySpec => ({ collection, where, orderBy, limit, ...(any ? { any } : {}) });

/** Firestore admite 30 combinaciones por consulta; se deja margen para las ramas de `any` */
const MAX_IN = 25;

/** Filtro de alcance por rol. null = no puede ver nada con esta consulta. */
function scope(actor: Actor, ownerField: string): { where: Where[]; any?: Where[][] } | null {
  const teams = actor.teamIds.slice(0, MAX_IN);
  switch (actor.role) {
    case 'admin':
      return { where: [] };
    case 'supervisor':
      return teams.length > 0
        ? { where: [['teamId', 'in', teams]] }
        : { where: [[ownerField, '==', actor.id]] };
    case 'asesor':
      return teams.length > 0
        ? {
            where: [],
            any: [
              [[ownerField, '==', actor.id]],
              [
                [ownerField, '==', null],
                ['teamId', 'in', teams],
              ],
            ],
          }
        : { where: [[ownerField, '==', actor.id]] };
    case 'lectura':
      return null;
  }
}

// ───────────────────────── Bandeja

const byRecent: Order[] = [['lastMessageAt', 'desc']];
const byDue: Order[] = [['sla.dueAt', 'asc']];

export function myChats(actor: Actor, limit: number): QuerySpec {
  return spec(
    'conversations',
    [
      ['status', '==', 'abierta'],
      ['assigneeId', '==', actor.id],
    ],
    byRecent,
    limit,
  );
}

export function queuedChats(actor: Actor, limit: number): QuerySpec | null {
  const where: Where[] = [
    ['status', '==', 'abierta'],
    ['assigneeId', '==', null],
  ];
  if (actor.role === 'admin') return spec('conversations', where, byRecent, limit);
  if (actor.role === 'lectura' || actor.teamIds.length === 0) return null;
  return spec(
    'conversations',
    [...where, ['teamId', 'in', actor.teamIds.slice(0, MAX_IN)]],
    byRecent,
    limit,
  );
}

export function chatsByStatus(
  actor: Actor,
  status: 'abierta' | 'cerrada',
  limit: number,
): QuerySpec | null {
  const s = scope(actor, 'assigneeId');
  if (!s) return null;
  return spec('conversations', [['status', '==', status], ...s.where], byRecent, limit, s.any);
}

/** Clientes esperando respuesta, del más urgente al menos urgente. */
export function waitingChats(actor: Actor, limit: number): QuerySpec | null {
  const s = scope(actor, 'assigneeId');
  if (!s) return null;
  return spec(
    'conversations',
    [['status', '==', 'abierta'], ...s.where, ['sla.dueAt', '>', 0]],
    byDue,
    limit,
    s.any,
  );
}

export function messages(conversationId: string, limit: number): QuerySpec {
  return spec(`conversations/${conversationId}/messages`, [], [['at', 'desc']], limit);
}

export function assignments(conversationId: string): QuerySpec {
  return spec(`conversations/${conversationId}/assignments`, [], [['at', 'desc']], 50);
}

export function presence(conversationId: string): QuerySpec {
  return spec(`conversations/${conversationId}/presence`, [], [], 30);
}

export function openChatsOfLead(leadId: string): QuerySpec {
  return spec(
    'conversations',
    [
      ['leadId', '==', leadId],
      ['status', '==', 'abierta'],
    ],
    [],
    20,
  );
}

export function chatsOfLead(leadId: string): QuerySpec {
  return spec('conversations', [['leadId', '==', leadId]], [], 50);
}

// ───────────────────────── Leads

export type LeadSort = 'recientes' | 'actividad' | 'valor';

export interface LeadListFilter {
  stageId?: string;
  ownerId?: string;
  sort: LeadSort;
}

const LEAD_ORDER: Record<LeadSort, Order[]> = {
  recientes: [['createdAt', 'desc']],
  actividad: [['lastActivityAt', 'desc']],
  valor: [['value', 'desc']],
};

export function leadList(actor: Actor, filter: LeadListFilter, limit: number): QuerySpec | null {
  const s = scope(actor, 'ownerId');
  if (!s) return null;
  const where: Where[] = [['archived', '==', false]];
  if (filter.stageId) where.push(['stageId', '==', filter.stageId]);
  if (filter.ownerId) {
    // Un responsable concreto ya acota más que el alcance del rol.
    where.push(['ownerId', '==', filter.ownerId]);
    if (actor.role === 'supervisor') where.push(...s.where.filter(([f]) => f === 'teamId'));
    if (actor.role === 'asesor' && filter.ownerId !== actor.id) return null;
    return spec('leads', where, LEAD_ORDER[filter.sort], limit);
  }
  return spec('leads', [...where, ...s.where], LEAD_ORDER[filter.sort], limit, s.any);
}

/** Columna del pipeline */
export function stageLeads(
  actor: Actor,
  stageId: string,
  ownerId: string | null,
  limit: number,
): QuerySpec | null {
  const s = scope(actor, 'ownerId');
  if (!s) return null;
  const where: Where[] = [
    ['archived', '==', false],
    ['stageId', '==', stageId],
  ];
  const order: Order[] = [['stageChangedAt', 'desc']];
  if (ownerId) {
    where.push(['ownerId', '==', ownerId]);
    if (actor.role === 'supervisor') where.push(...s.where.filter(([f]) => f === 'teamId'));
    if (actor.role === 'asesor' && ownerId !== actor.id) return null;
    return spec('leads', where, order, limit);
  }
  return spec('leads', [...where, ...s.where], order, limit, s.any);
}

export function timeline(leadId: string, limit: number): QuerySpec {
  return spec(`leads/${leadId}/timeline`, [], [['at', 'desc']], limit);
}

export function leadTasks(actor: Actor, leadId: string): QuerySpec {
  const where: Where[] = [['leadId', '==', leadId]];
  if (actor.role === 'asesor') where.push(['assigneeId', '==', actor.id]);
  if (actor.role === 'supervisor') {
    where.push(
      actor.teamIds.length > 0
        ? ['teamId', 'in', actor.teamIds.slice(0, MAX_IN)]
        : ['assigneeId', '==', actor.id],
    );
  }
  return spec('tasks', where, [['dueAt', 'asc']], 50);
}

// ───────────────────────── Tareas

export function openTasks(actor: Actor, mine: boolean, limit: number): QuerySpec {
  const where: Where[] = [['done', '==', false]];
  if (mine || actor.role === 'asesor') where.push(['assigneeId', '==', actor.id]);
  else if (actor.role === 'supervisor') {
    where.push(
      actor.teamIds.length > 0
        ? ['teamId', 'in', actor.teamIds.slice(0, MAX_IN)]
        : ['assigneeId', '==', actor.id],
    );
  }
  return spec('tasks', where, [['dueAt', 'asc']], limit);
}

export function doneTasks(actor: Actor, mine: boolean, limit: number): QuerySpec {
  const open = openTasks(actor, mine, limit);
  return {
    ...open,
    where: [['done', '==', true], ...open.where.slice(1)],
    orderBy: [['doneAt', 'desc']],
  };
}

// ───────────────────────── Respuestas, plantillas y campañas

export function quickReplies(actor: Actor): QuerySpec {
  const any: Where[][] = [
    [['scope', '==', 'negocio']],
    [
      ['scope', '==', 'personal'],
      ['ownerId', '==', actor.id],
    ],
  ];
  if (actor.role === 'admin') any.push([['scope', '==', 'equipo']]);
  else if (actor.teamIds.length > 0) {
    any.push([
      ['scope', '==', 'equipo'],
      ['teamId', 'in', actor.teamIds.slice(0, MAX_IN)],
    ]);
  }
  return spec('quickReplies', [], [], 500, any);
}

export const templates = (): QuerySpec => spec('templates', [], [], 300);
export const segments = (): QuerySpec => spec('segments', [], [], 200);
export const campaigns = (limit: number): QuerySpec =>
  spec('campaigns', [], [['createdAt', 'desc']], limit);

export function recipients(campaignId: string, status: string | null, limit: number): QuerySpec {
  return spec(
    `campaigns/${campaignId}/recipients`,
    status ? [['status', '==', status]] : [],
    status ? [] : [['nextAttemptAt', 'desc']],
    limit,
  );
}

// ───────────────────────── Avisos y auditoría

export function notifications(uid: string, limit: number): QuerySpec {
  return spec('notifications', [['uid', '==', uid]], [['at', 'desc']], limit);
}

export function auditLog(filter: { actorId?: string; entity?: string }, limit: number): QuerySpec {
  const where: Where[] = [];
  if (filter.actorId) where.push(['actorId', '==', filter.actorId]);
  if (filter.entity) where.push(['entity', '==', filter.entity]);
  return spec('audit', where, [['at', 'desc']], limit);
}

// ───────────────────────── Servidor

export const slaToWarn = (now: number, limit: number): QuerySpec =>
  spec('conversations', [['sla.alert', '==', 'pendiente'], ['sla.warnAt', '<=', now]], [['sla.warnAt', 'asc']], limit);

export const slaToBreach = (now: number, limit: number): QuerySpec =>
  spec(
    'conversations',
    [
      ['sla.alert', 'in', ['pendiente', 'aviso']],
      ['sla.dueAt', '<=', now],
    ],
    [['sla.dueAt', 'asc']],
    limit,
  );

export const queueToDistribute = (limit: number): QuerySpec =>
  spec(
    'conversations',
    [
      ['status', '==', 'abierta'],
      ['assigneeId', '==', null],
    ],
    [['lastMessageAt', 'asc']],
    limit,
  );

export const tasksToRemind = (now: number, limit: number): QuerySpec =>
  spec('tasks', [['reminded', '==', false], ['remindAt', '<=', now]], [['remindAt', 'asc']], limit);

export const recipientsDue = (campaignId: string, now: number, limit: number): QuerySpec =>
  spec(
    `campaigns/${campaignId}/recipients`,
    [
      ['status', '==', 'pendiente'],
      ['nextAttemptAt', '<=', now],
    ],
    [['nextAttemptAt', 'asc']],
    limit,
  );

export const recipientsStuck = (campaignId: string, before: number): QuerySpec =>
  spec(
    `campaigns/${campaignId}/recipients`,
    [
      ['status', '==', 'enviando'],
      ['claimedAt', '<=', before],
    ],
    [['claimedAt', 'asc']],
    100,
  );

export const activeCampaigns = (): QuerySpec =>
  spec('campaigns', [['status', 'in', ['programada', 'enviando']]], [], 50);

export const campaignsBetween = (from: number, to: number): QuerySpec =>
  spec('campaigns', [['startedAt', '>=', from], ['startedAt', '<', to]], [], 500);

export const statsBetween = (from: string, to: string): QuerySpec =>
  spec('stats', [['date', '>=', from], ['date', '<=', to]], [], 20_000);

export const leadSearch = (token: string, limit: number): QuerySpec =>
  spec('leads', [['search', 'array-contains', token]], [], limit);

export const leadsWithKeys = (keys: string[], limit: number): QuerySpec =>
  spec('leads', [['dupKeys', 'array-contains-any', keys.slice(0, MAX_IN)]], [], limit);

export const possibleDuplicates = (limit: number): QuerySpec =>
  spec('leads', [['archived', '==', false], ['duplicated', '==', true]], [], limit);

// ───────────────────────── Índices

export interface IndexField {
  fieldPath: string;
  order?: 'ASCENDING' | 'DESCENDING';
  arrayConfig?: 'CONTAINS';
}

export interface CompositeIndex {
  collectionGroup: string;
  fields: IndexField[];
}

const isRange = (op: Op) => op === '<' || op === '<=' || op === '>' || op === '>=';

/** Cada rama de `any` es una consulta aparte para Firestore. */
function branches(q: QuerySpec): Where[][] {
  return q.any ? q.any.map((extra) => [...q.where, ...extra]) : [q.where];
}

/**
 * Comprueba que Firestore pueda resolver la consulta. Solo igualdades, o un único
 * campo ordenado, usan índices automáticos. Lo demás exige un índice compuesto, y
 * Firestore puede combinar varios si comparten el mismo orden.
 */
export function missingIndex(q: QuerySpec, indexes: CompositeIndex[]): string | null {
  const group = q.collection.split('/').at(-1)!;
  for (const where of branches(q)) {
    const equal = new Set(where.filter(([, op]) => !isRange(op)).map(([f]) => f));
    const sort: Order[] = [...q.orderBy];
    for (const [field, op] of where) {
      if (isRange(op) && !sort.some(([f]) => f === field)) sort.unshift([field, 'asc']);
    }
    if (sort.length === 0 || (equal.size === 0 && sort.length === 1)) continue;

    const covered = new Set<string>();
    let found = false;
    for (const index of indexes) {
      if (index.collectionGroup !== group) continue;
      const head = index.fields.slice(0, index.fields.length - sort.length);
      const tail = index.fields.slice(index.fields.length - sort.length);
      const direction = (d: 'asc' | 'desc') => (d === 'asc' ? 'ASCENDING' : 'DESCENDING');
      const same = tail.every(
        (f, i) => f.fieldPath === sort[i]![0] && f.order === direction(sort[i]![1]),
      );
      if (!same || !head.every((f) => equal.has(f.fieldPath))) continue;
      found = true;
      for (const f of head) covered.add(f.fieldPath);
    }
    if (!found || covered.size < equal.size) {
      const fields = [...equal, ...sort.map(([f, d]) => `${f} ${d}`)].join(', ');
      return `${group}: ${fields}`;
    }
  }
  return null;
}
