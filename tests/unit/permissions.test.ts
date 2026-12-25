import { describe, expect, it } from 'vitest';
import { INDUSTRY_TEMPLATES } from '@/shared/industries';
import {
  can,
  canEditReply,
  canReply,
  canSeeConversation,
  canSeeLead,
  canSeeReply,
  canSeeTask,
  permissionsOf,
  teamsInReports,
  type Actor,
} from '@/shared/permissions';
import * as schemas from '@/shared/schemas';
import { emptyWeek } from '@/shared/schedule';
import { templateIndexes } from '@/shared/text';

const admin: Actor = { id: 'admin', role: 'admin', teamIds: [] };
const boss: Actor = { id: 'jefe', role: 'supervisor', teamIds: ['ventas'] };
const agent: Actor = { id: 'ana', role: 'asesor', teamIds: ['ventas'] };
const reader: Actor = { id: 'leo', role: 'lectura', teamIds: ['ventas'] };

const mine = { teamId: 'ventas', assigneeId: 'ana' };
const queue = { teamId: 'ventas', assigneeId: null };
const colleague = { teamId: 'ventas', assigneeId: 'luis' };
const otherTeam = { teamId: 'soporte', assigneeId: null };

describe('matriz de permisos', () => {
  it('cada rol tiene lo que le toca', () => {
    expect(can('admin', 'ajustes.gestionar')).toBe(true);
    expect(can('supervisor', 'ajustes.gestionar')).toBe(false);
    expect(can('supervisor', 'chat.asignar')).toBe(true);
    expect(can('asesor', 'chat.asignar')).toBe(false);
    expect(can('asesor', 'analitica.ver')).toBe(false);
    expect(can('supervisor', 'campana.gestionar')).toBe(false);
    expect(can(null, 'chat.ver')).toBe(false);
  });

  it('lectura solo consulta reportes', () => {
    expect(permissionsOf('lectura')).toEqual(['analitica.ver', 'campana.ver']);
  });

  it('solo admin ve la auditoría', () => {
    for (const role of ['supervisor', 'asesor', 'lectura'] as const) {
      expect(can(role, 'auditoria.ver')).toBe(false);
    }
  });
});

describe('alcance', () => {
  const visible = (a: Actor) =>
    [mine, queue, colleague, otherTeam].map((c) => canSeeConversation(a, c));

  it('chats visibles por rol', () => {
    expect(visible(admin)).toEqual([true, true, true, true]);
    expect(visible(boss)).toEqual([true, true, true, false]);
    expect(visible(agent)).toEqual([true, true, false, false]);
    expect(visible(reader)).toEqual([false, false, false, false]);
  });

  it('un chat propio se ve aunque sea de otro equipo', () => {
    expect(canSeeConversation(agent, { teamId: 'soporte', assigneeId: 'ana' })).toBe(true);
  });

  it('el asesor debe tomar el chat antes de responder', () => {
    expect(canReply(agent, queue)).toBe(false);
    expect(canReply(agent, mine)).toBe(true);
    expect(canReply(boss, colleague)).toBe(true);
    expect(canReply(reader, mine)).toBe(false);
  });

  it('leads y tareas siguen la misma regla', () => {
    expect(canSeeLead(agent, { teamId: 'ventas', ownerId: 'luis' })).toBe(false);
    expect(canSeeLead(boss, { teamId: 'ventas', ownerId: 'luis' })).toBe(true);
    expect(canSeeTask(agent, { teamId: 'ventas', assigneeId: 'luis' })).toBe(false);
    expect(canSeeTask(boss, { teamId: 'soporte', assigneeId: 'x' })).toBe(false);
  });

  it('respuestas rápidas según alcance', () => {
    const team = { scope: 'equipo', teamId: 'ventas', ownerId: 'jefe' } as const;
    const personal = { scope: 'personal', teamId: null, ownerId: 'ana' } as const;
    const business = { scope: 'negocio', teamId: null, ownerId: 'admin' } as const;
    expect(canSeeReply(agent, team)).toBe(true);
    expect(canEditReply(agent, team)).toBe(false);
    expect(canEditReply(boss, team)).toBe(true);
    expect(canEditReply(boss, business)).toBe(false);
    expect(canSeeReply(admin, personal)).toBe(false);
    expect(canEditReply(agent, personal)).toBe(true);
  });

  it('reportes: el supervisor queda limitado a sus equipos', () => {
    expect(teamsInReports(boss)).toEqual(['ventas']);
    expect(teamsInReports(admin)).toBeNull();
    expect(teamsInReports(reader)).toBeNull();
  });
});

describe('plantillas por rubro', () => {
  it.each(Object.values(INDUSTRY_TEMPLATES))('$label es válida', (t) => {
    const settings = {
      stages: t.stages,
      customFields: t.customFields,
      tags: t.tags,
      skills: t.skills,
      lostReasons: t.lostReasons,
      replyCategories: t.replyCategories,
      catalog: t.catalog.map((c) => ({ ...c, active: true })),
    };
    expect(schemas.updateSettings.safeParse(settings).error).toBeUndefined();
    for (const tpl of t.templates) {
      expect(templateIndexes(tpl.body)).toHaveLength(tpl.variables.length);
      expect(schemas.saveTemplate.safeParse({ ...tpl, language: 'es', channelId: 'c' }).error).toBeUndefined();
    }
    for (const r of t.quickReplies) {
      expect(t.replyCategories).toContain(r.category);
      expect(schemas.saveQuickReply.safeParse({ ...r, scope: 'negocio' }).error).toBeUndefined();
    }
  });
});

describe('validación', () => {
  it('rechaza ajustes incoherentes', () => {
    const stages = INDUSTRY_TEMPLATES.otro.stages;
    const bad = (s: unknown) => schemas.updateSettings.safeParse(s).success;
    expect(bad({ stages: stages.filter((s) => s.kind !== 'ganada') })).toBe(false);
    expect(bad({ stages: [...stages, stages[0]] })).toBe(false);
    expect(bad({ timezone: 'Marte/Olimpo' })).toBe(false);
    expect(bad({ schedule: { ...emptyWeek(), '1': [{ start: '09:00', end: '09:00' }] } })).toBe(false);
    expect(bad({ schedule: { ...emptyWeek(), '1': [{ start: '9am', end: '17:00' }] } })).toBe(false);
    expect(bad({ schedule: emptyWeek() })).toBe(true);
  });

  it('un mensaje necesita texto o adjunto', () => {
    expect(schemas.sendMessage.safeParse({ id: 'm1', text: '   ' }).success).toBe(false);
    expect(schemas.sendMessage.safeParse({ id: 'm1', text: 'hola' }).success).toBe(true);
    expect(schemas.sendMessage.safeParse({ id: 'm1', mediaId: 'x' }).success).toBe(true);
    expect(schemas.sendMessage.safeParse({ id: '../otro', text: 'x' }).success).toBe(false);
  });
});
