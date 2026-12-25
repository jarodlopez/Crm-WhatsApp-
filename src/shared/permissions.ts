import type { Conversation, Lead, Member, QuickReply, Role, Task } from './types';

/**
 * Única fuente de permisos. La usan la API para autorizar y la interfaz para
 * mostrar u ocultar. firestore.rules repite la parte de lectura en su lenguaje.
 */

export type Permission =
  | 'chat.ver'
  | 'chat.responder'
  | 'chat.tomar'
  | 'chat.asignar'
  | 'chat.transferir'
  | 'lead.ver'
  | 'lead.editar'
  | 'lead.importar'
  | 'lead.exportar'
  | 'lead.fusionar'
  | 'tarea.usar'
  | 'respuesta.usar'
  | 'respuesta.compartir'
  | 'campana.ver'
  | 'campana.gestionar'
  | 'monitoreo.ver'
  | 'analitica.ver'
  | 'auditoria.ver'
  | 'ajustes.gestionar'
  | 'miembro.propio'
  | 'simulador.usar';

const MATRIX: Record<Role, Permission[]> = {
  admin: [
    'chat.ver',
    'chat.responder',
    'chat.tomar',
    'chat.asignar',
    'chat.transferir',
    'lead.ver',
    'lead.editar',
    'lead.importar',
    'lead.exportar',
    'lead.fusionar',
    'tarea.usar',
    'respuesta.usar',
    'respuesta.compartir',
    'campana.ver',
    'campana.gestionar',
    'monitoreo.ver',
    'analitica.ver',
    'auditoria.ver',
    'ajustes.gestionar',
    'miembro.propio',
    'simulador.usar',
  ],
  supervisor: [
    'chat.ver',
    'chat.responder',
    'chat.tomar',
    'chat.asignar',
    'chat.transferir',
    'lead.ver',
    'lead.editar',
    'lead.importar',
    'lead.exportar',
    'lead.fusionar',
    'tarea.usar',
    'respuesta.usar',
    'respuesta.compartir',
    'campana.ver',
    'monitoreo.ver',
    'analitica.ver',
    'miembro.propio',
    'simulador.usar',
  ],
  asesor: [
    'chat.ver',
    'chat.responder',
    'chat.tomar',
    'chat.transferir',
    'lead.ver',
    'lead.editar',
    'tarea.usar',
    'respuesta.usar',
    'miembro.propio',
    'simulador.usar',
  ],
  lectura: ['analitica.ver', 'campana.ver'],
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  return role ? MATRIX[role].includes(permission) : false;
}

export function permissionsOf(role: Role): readonly Permission[] {
  return MATRIX[role];
}

/** Lo mínimo del miembro que hace falta para decidir alcance */
export type Actor = Pick<Member, 'id' | 'role' | 'teamIds'>;

interface Owned {
  teamId: string;
  owner: string | null;
}

/**
 * Regla de alcance para chats y leads: admin ve todo; supervisor, sus equipos;
 * asesor, lo propio y la cola (sin responsable) de sus equipos.
 */
function inScope(actor: Actor, item: Owned): boolean {
  if (actor.role === 'admin') return true;
  if (actor.role === 'lectura') return false;
  if (item.owner === actor.id) return true;
  const sameTeam = actor.teamIds.includes(item.teamId);
  return actor.role === 'supervisor' ? sameTeam : sameTeam && item.owner === null;
}

export function canSeeConversation(
  actor: Actor,
  c: Pick<Conversation, 'teamId' | 'assigneeId'>,
): boolean {
  return inScope(actor, { teamId: c.teamId, owner: c.assigneeId });
}

/** El asesor primero toma el chat: así nadie responde dos veces en la cola. */
export function canReply(actor: Actor, c: Pick<Conversation, 'teamId' | 'assigneeId'>): boolean {
  if (!canSeeConversation(actor, c)) return false;
  return actor.role === 'asesor' ? c.assigneeId === actor.id : true;
}

export function canSeeLead(actor: Actor, l: Pick<Lead, 'teamId' | 'ownerId'>): boolean {
  return inScope(actor, { teamId: l.teamId, owner: l.ownerId });
}

export function canSeeTask(actor: Actor, t: Pick<Task, 'teamId' | 'assigneeId'>): boolean {
  if (actor.role === 'admin' || t.assigneeId === actor.id) return actor.role !== 'lectura';
  return actor.role === 'supervisor' && actor.teamIds.includes(t.teamId);
}

export function canSeeReply(
  actor: Actor,
  r: Pick<QuickReply, 'scope' | 'teamId' | 'ownerId'>,
): boolean {
  if (r.scope === 'negocio') return true;
  if (r.scope === 'personal') return r.ownerId === actor.id;
  return actor.role === 'admin' || (r.teamId !== null && actor.teamIds.includes(r.teamId));
}

export function canEditReply(
  actor: Actor,
  r: Pick<QuickReply, 'scope' | 'teamId' | 'ownerId'>,
): boolean {
  if (r.scope === 'personal') return r.ownerId === actor.id;
  if (actor.role === 'admin') return true;
  return (
    actor.role === 'supervisor' &&
    r.scope === 'equipo' &&
    r.teamId !== null &&
    actor.teamIds.includes(r.teamId)
  );
}

/** Equipos que puede filtrar en reportes: null significa todos. */
export function teamsInReports(actor: Actor): string[] | null {
  return actor.role === 'admin' || actor.role === 'lectura' ? null : actor.teamIds;
}
