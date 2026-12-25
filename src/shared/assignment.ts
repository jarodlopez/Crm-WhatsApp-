import type { AssignmentPolicy, Member } from './types';
import { isOpenAt, type Calendar } from './schedule';
import { MINUTE } from './time';

/**
 * Elige a quién asignar un chat. Es pura y devuelve también el motivo, que se
 * guarda en el historial para que nadie tenga que adivinar por qué le tocó.
 */

export const ONLINE_WINDOW = 10 * MINUTE;

export const DEFAULT_ASSIGNMENT: AssignmentPolicy = {
  strategy: 'carga',
  maxOpen: 15,
  sticky: true,
  respectSchedule: true,
  requireOnline: false,
  reassignOnBreach: true,
  maxReassignments: 2,
};

export type Candidate = Pick<
  Member,
  | 'id'
  | 'name'
  | 'role'
  | 'teamIds'
  | 'skills'
  | 'active'
  | 'availability'
  | 'schedule'
  | 'maxOpen'
  | 'openCount'
  | 'lastAssignedAt'
  | 'lastSeenAt'
>;

export interface AssignInput {
  teamId: string;
  policy: AssignmentPolicy;
  members: Candidate[];
  calendar: Calendar;
  now: number;
  cursor: string | null;
  skill?: string | null;
  /** Asesores fijados por una regla (por ejemplo, los de una campaña) */
  onlyIds?: string[];
  /** Quien lo atendió antes */
  previousId?: string | null;
  excludeIds?: string[];
}

export type Exclusion =
  | 'inactivo'
  | 'otro_equipo'
  | 'no_atiende'
  | 'no_disponible'
  | 'fuera_de_horario'
  | 'sin_conexion'
  | 'al_tope'
  | 'excluido';

export interface AssignResult {
  id: string | null;
  name: string | null;
  reason: string;
  /** Avanza el turno solo cuando se usó esa estrategia */
  cursor: string | null;
}

/** Motivo por el que alguien no puede recibir chats ahora, o null si puede. */
export function exclusionOf(c: Candidate, input: AssignInput): Exclusion | null {
  const { policy, calendar, now } = input;
  if (!c.active) return 'inactivo';
  if (c.role !== 'asesor' && c.role !== 'supervisor') return 'no_atiende';
  if (!c.teamIds.includes(input.teamId)) return 'otro_equipo';
  if (input.excludeIds?.includes(c.id)) return 'excluido';
  if (c.availability !== 'disponible') return 'no_disponible';
  if (policy.respectSchedule) {
    const own: Calendar = c.schedule ? { ...calendar, schedule: c.schedule } : calendar;
    if (!isOpenAt(now, own)) return 'fuera_de_horario';
  }
  if (policy.requireOnline && now - (c.lastSeenAt ?? 0) > ONLINE_WINDOW) return 'sin_conexion';
  const cap = c.maxOpen ?? policy.maxOpen;
  if (cap > 0 && c.openCount >= cap) return 'al_tope';
  return null;
}

function byId(a: Candidate, b: Candidate): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Menos chats abiertos; en empate, quien lleva más tiempo sin recibir. */
function leastLoaded(pool: Candidate[]): Candidate {
  return [...pool].sort(
    (a, b) =>
      a.openCount - b.openCount || (a.lastAssignedAt ?? 0) - (b.lastAssignedAt ?? 0) || byId(a, b),
  )[0]!;
}

function plural(n: number): string {
  return n === 1 ? '1 chat abierto' : `${n} chats abiertos`;
}

export function chooseAssignee(input: AssignInput): AssignResult {
  const { policy, cursor } = input;
  const none = (reason: string): AssignResult => ({ id: null, name: null, reason, cursor });

  // Si una regla fija personas y alguna está libre, solo cuentan ellas.
  const free = input.members.filter((m) => exclusionOf(m, input) === null);
  const fixed = free.filter((m) => input.onlyIds?.includes(m.id));
  const eligible = fixed.length > 0 ? fixed : free;

  const pick = (c: Candidate, reason: string, next = cursor): AssignResult => ({
    id: c.id,
    name: c.name,
    reason,
    cursor: next,
  });

  // Vale también con reparto manual: es una opción aparte de cada equipo.
  if (policy.sticky && input.previousId) {
    const previous = eligible.find((m) => m.id === input.previousId);
    if (previous) return pick(previous, 'Ya lo había atendido');
  }
  if (policy.strategy === 'manual') return none('Asignación manual: queda en la cola');
  if (eligible.length === 0) return none('Nadie disponible: queda en la cola');

  // Los supervisores reciben solo si no hay asesores libres.
  const agents = eligible.filter((m) => m.role === 'asesor');
  const pool = agents.length > 0 ? agents : eligible;

  if (input.skill) {
    const skilled = pool.filter((m) => m.skills.includes(input.skill!));
    if (skilled.length > 0) {
      const chosen = leastLoaded(skilled);
      return pick(chosen, `Por habilidad: ${input.skill}`);
    }
    if (policy.strategy === 'habilidad') {
      const chosen = leastLoaded(pool);
      return pick(
        chosen,
        `Nadie libre con la habilidad ${input.skill}: por carga, tenía ${plural(chosen.openCount)}`,
      );
    }
  }

  if (policy.strategy === 'turno') {
    const ordered = [...pool].sort(byId);
    const next = ordered.find((m) => cursor === null || m.id > cursor) ?? ordered[0]!;
    return pick(next, 'Por turno: era quien seguía', next.id);
  }

  const chosen = leastLoaded(pool);
  return pick(chosen, `Por carga: tenía ${plural(chosen.openCount)}`);
}
