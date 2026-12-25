import { describe, expect, it } from 'vitest';
import {
  chooseAssignee,
  DEFAULT_ASSIGNMENT,
  exclusionOf,
  type AssignInput,
  type Candidate,
} from '@/shared/assignment';
import { officeWeek, type Calendar } from '@/shared/schedule';
import { MINUTE, zonedToUtc } from '@/shared/time';
import type { Strategy } from '@/shared/types';

const TZ = 'America/Managua';
const NOW = zonedToUtc('2026-12-21', 10, 0, TZ);
const calendar: Calendar = {
  timezone: TZ,
  schedule: officeWeek({ start: '08:00', end: '17:00' }),
  holidays: [],
};

function agent(id: string, extra: Partial<Candidate> = {}): Candidate {
  return {
    id,
    name: id.toUpperCase(),
    role: 'asesor',
    teamIds: ['ventas'],
    skills: [],
    active: true,
    availability: 'disponible',
    schedule: null,
    maxOpen: null,
    openCount: 0,
    lastAssignedAt: null,
    lastSeenAt: NOW,
    ...extra,
  };
}

function input(strategy: Strategy, members: Candidate[], extra: Partial<AssignInput> = {}): AssignInput {
  return {
    teamId: 'ventas',
    policy: { ...DEFAULT_ASSIGNMENT, strategy, sticky: false },
    members,
    calendar,
    now: NOW,
    cursor: null,
    ...extra,
  };
}

describe('estrategias', () => {
  it('manual deja el chat en la cola', () => {
    expect(chooseAssignee(input('manual', [agent('a')])).id).toBeNull();
  });

  it('por turno recorre a todos y vuelve a empezar', () => {
    const members = [agent('c'), agent('a'), agent('b')];
    const order: (string | null)[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 4; i++) {
      const r = chooseAssignee(input('turno', members, { cursor }));
      order.push(r.id);
      cursor = r.cursor;
    }
    expect(order).toEqual(['a', 'b', 'c', 'a']);
  });

  it('por turno sigue aunque el último ya no esté', () => {
    const r = chooseAssignee(input('turno', [agent('a'), agent('d')], { cursor: 'b' }));
    expect(r.id).toBe('d');
  });

  it('por carga elige al de menos chats y desempata por antigüedad', () => {
    const members = [
      agent('a', { openCount: 3 }),
      agent('b', { openCount: 1, lastAssignedAt: NOW - 1000 }),
      agent('c', { openCount: 1, lastAssignedAt: NOW - 9000 }),
    ];
    const r = chooseAssignee(input('carga', members));
    expect(r.id).toBe('c');
    expect(r.reason).toContain('1 chat abierto');
  });

  it('por habilidad prefiere a quien la tiene, aunque esté más cargado', () => {
    const members = [agent('a'), agent('b', { skills: ['Ortodoncia'], openCount: 5 })];
    const r = chooseAssignee(input('habilidad', members, { skill: 'Ortodoncia' }));
    expect(r).toMatchObject({ id: 'b', reason: 'Por habilidad: Ortodoncia' });
  });

  it('por habilidad sin nadie capacitado usa la carga y lo explica', () => {
    const r = chooseAssignee(input('habilidad', [agent('a')], { skill: 'Implantes' }));
    expect(r.id).toBe('a');
    expect(r.reason).toContain('Nadie libre con la habilidad Implantes');
  });

  it('una campaña puede limitar a ciertos asesores', () => {
    const members = [agent('a'), agent('b', { openCount: 9 })];
    expect(chooseAssignee(input('carga', members, { onlyIds: ['b'] })).id).toBe('b');
    // Si ninguno de ellos está libre, atiende el resto del equipo
    const busy = [agent('a'), agent('b', { availability: 'ausente' })];
    expect(chooseAssignee(input('carga', busy, { onlyIds: ['b'] })).id).toBe('a');
  });

  it('vuelve con quien lo atendió antes si está libre', () => {
    const base = input('carga', [agent('a'), agent('b', { openCount: 4 })], { previousId: 'b' });
    const sticky = { ...base, policy: { ...base.policy, sticky: true } };
    expect(chooseAssignee(sticky).id).toBe('b');
    expect(chooseAssignee(base).id).toBe('a');
  });

  it('vuelve con la misma persona también con reparto manual o si es supervisor', () => {
    const members = [agent('a'), agent('jefe', { role: 'supervisor' })];
    const manual = input('manual', members, { previousId: 'jefe' });
    const sticky = { ...manual, policy: { ...manual.policy, sticky: true } };
    expect(chooseAssignee(sticky)).toMatchObject({ id: 'jefe', reason: 'Ya lo había atendido' });
    expect(chooseAssignee({ ...sticky, previousId: 'otro' }).id).toBeNull();
    expect(chooseAssignee({ ...sticky, excludeIds: ['jefe'] }).id).toBeNull();
  });

  it('una regla que fija a un supervisor le gana a los asesores libres', () => {
    const members = [agent('a'), agent('jefe', { role: 'supervisor' })];
    expect(chooseAssignee(input('carga', members, { onlyIds: ['jefe'] })).id).toBe('jefe');
  });

  it('usa supervisores solo si no hay asesores libres', () => {
    const boss = agent('jefe', { role: 'supervisor' });
    expect(chooseAssignee(input('carga', [boss, agent('a', { openCount: 8 })])).id).toBe('a');
    expect(chooseAssignee(input('carga', [boss])).id).toBe('jefe');
  });
});

describe('quién puede recibir', () => {
  const check = (c: Candidate, extra: Partial<AssignInput> = {}) =>
    exclusionOf(c, input('carga', [c], extra));

  it('descarta por estado, equipo, rol y tope', () => {
    expect(check(agent('a'))).toBeNull();
    expect(check(agent('a', { active: false }))).toBe('inactivo');
    expect(check(agent('a', { teamIds: ['soporte'] }))).toBe('otro_equipo');
    expect(check(agent('a', { role: 'admin' }))).toBe('no_atiende');
    expect(check(agent('a', { role: 'lectura' }))).toBe('no_atiende');
    expect(check(agent('a', { availability: 'ocupado' }))).toBe('no_disponible');
    expect(check(agent('a', { openCount: 15 }))).toBe('al_tope');
    expect(check(agent('a', { openCount: 2, maxOpen: 2 }))).toBe('al_tope');
    expect(check(agent('a', { openCount: 99, maxOpen: 0 }))).toBeNull();
    expect(check(agent('a'), { excludeIds: ['a'] })).toBe('excluido');
  });

  it('respeta el horario propio por encima del horario del negocio', () => {
    const evening = agent('a', { schedule: officeWeek({ start: '14:00', end: '22:00' }) });
    expect(check(evening)).toBe('fuera_de_horario');
    expect(check(evening, { now: zonedToUtc('2026-12-21', 20, 0, TZ) })).toBeNull();
    expect(check(agent('b'), { now: zonedToUtc('2026-12-20', 10, 0, TZ) })).toBe('fuera_de_horario');
  });

  it('puede exigir conexión reciente', () => {
    const base = input('carga', []);
    const strict = { ...base, policy: { ...base.policy, requireOnline: true } };
    expect(exclusionOf(agent('a', { lastSeenAt: NOW - 30 * MINUTE }), strict)).toBe('sin_conexion');
    expect(exclusionOf(agent('a', { lastSeenAt: null }), strict)).toBe('sin_conexion');
    expect(exclusionOf(agent('a'), strict)).toBeNull();
  });

  it('sin nadie disponible deja el chat en la cola', () => {
    const r = chooseAssignee(input('turno', [agent('a', { availability: 'ausente' })], { cursor: 'x' }));
    expect(r).toMatchObject({ id: null, cursor: 'x' });
  });
});
