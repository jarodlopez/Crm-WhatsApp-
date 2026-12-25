import 'server-only';
import type { UserRecord } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import type { Member, Role, Tenant, UserProfile, WeekSchedule } from '@/shared/types';
import { conflict, invalid, notFound } from '../errors';
import { auth, db } from '../firebase';
import { runQuery } from '../query';
import { getTeams, read, tenantRefs } from '../refs';
import { audit, type ActorInfo } from '../writers';
import { assignChat } from './assign';
import { myChats } from '@/shared/queries';
import type { Conversation } from '@/shared/types';

/** Cuentas de Firebase Auth y membresías por negocio. */

export interface MemberInput {
  name: string;
  email: string;
  role: Role;
  teamIds: string[];
  skills: string[];
  schedule: WeekSchedule | null;
  maxOpen: number | null;
}

async function findUser(email: string): Promise<UserRecord | null> {
  try {
    return await auth().getUserByEmail(email);
  } catch (error) {
    if ((error as { code?: string }).code === 'auth/user-not-found') return null;
    throw error;
  }
}

/**
 * Enlace para crear o cambiar la contraseña. Solo si la cuenta pertenece
 * únicamente a este negocio: si no, un admin podría tomar la cuenta que alguien
 * usa en otra empresa.
 */
async function accessLink(tenantId: string, user: UserRecord): Promise<string | null> {
  if (user.customClaims?.superadmin) return null;
  const profile = (await db().collection('users').doc(user.uid).get()).data() as
    | UserProfile
    | undefined;
  const elsewhere = Object.keys(profile?.tenants ?? {}).some((id) => id !== tenantId);
  if (elsewhere || !user.email) return null;
  return auth().generatePasswordResetLink(user.email);
}

function newMember(id: string, input: MemberInput, tenant: Tenant, now: number): Member {
  return {
    id,
    name: input.name,
    email: input.email,
    role: input.role,
    teamIds: input.teamIds,
    skills: input.skills,
    active: true,
    tenantActive: tenant.status === 'activo',
    availability: 'disponible',
    schedule: input.schedule,
    maxOpen: input.maxOpen,
    openCount: 0,
    lastAssignedAt: null,
    lastSeenAt: null,
    demo: tenant.demo,
    createdAt: now,
  };
}

export async function addMember(
  tenant: Tenant,
  input: MemberInput,
  actor: ActorInfo,
): Promise<{ id: string; link: string | null; existing: boolean }> {
  const refs = tenantRefs(tenant.id);
  await checkTeams(tenant.id, input.role, input.teamIds);
  const active = (await refs.members.where('active', '==', true).count().get()).data().count;
  if (active >= tenant.limits.members) {
    throw conflict('limite_plan', `Tu plan permite ${tenant.limits.members} usuarios`);
  }
  const same = await refs.members.where('email', '==', input.email).limit(1).get();
  if (!same.empty) throw conflict('miembro_repetido', 'Ya hay alguien del equipo con ese correo');

  const now = Date.now();
  // En la demo no se crean cuentas reales: solo la ficha, para probar la pantalla.
  if (tenant.demo) {
    const ref = refs.members.doc();
    await ref.set(newMember(ref.id, input, tenant, now));
    return { id: ref.id, link: null, existing: false };
  }

  const found = await findUser(input.email);
  const user =
    found ?? (await auth().createUser({ email: input.email, displayName: input.name }));
  const batch = db().batch();
  batch.set(refs.members.doc(user.uid), newMember(user.uid, input, tenant, now));
  batch.set(
    db().collection('users').doc(user.uid),
    {
      email: input.email,
      ...(found ? {} : { name: input.name, superadmin: false, demo: false, createdAt: now }),
      tenants: { [tenant.id]: input.role },
      tenantNames: { [tenant.id]: tenant.name },
    },
    { merge: true },
  );
  audit(batch, tenant.id, actor, {
    action: 'crear',
    entity: 'miembro',
    entityId: user.uid,
    summary: `${input.name} (${input.role})`,
  });
  await batch.commit();
  return { id: user.uid, link: await accessLink(tenant.id, user), existing: Boolean(found) };
}

async function checkTeams(tenantId: string, role: Role, teamIds: string[]): Promise<void> {
  const teams = await getTeams(tenantId);
  if (teamIds.some((id) => !teams.has(id))) throw invalid('Uno de los equipos ya no existe');
  if ((role === 'asesor' || role === 'supervisor') && teamIds.length === 0) {
    throw invalid('Elegí al menos un equipo');
  }
}

export async function updateMember(
  tenant: Tenant,
  id: string,
  input: Partial<Omit<MemberInput, 'email'>> & { active?: boolean },
  self: Member,
  actor: ActorInfo,
): Promise<{ moved: number }> {
  const refs = tenantRefs(tenant.id);
  const member = read<Member>(await refs.members.doc(id).get());
  if (!member) throw notFound('Esa persona');
  const next = { ...member, ...input };
  await checkTeams(tenant.id, next.role, next.teamIds);

  if (member.role === 'admin' && member.active && (next.role !== 'admin' || !next.active)) {
    const admins = await refs.members.where('role', '==', 'admin').where('active', '==', true).get();
    if (admins.size <= 1) throw conflict('ultimo_admin', 'El negocio necesita al menos un admin activo');
  }
  if (!member.active && next.active) {
    const active = (await refs.members.where('active', '==', true).count().get()).data().count;
    if (active >= tenant.limits.members) {
      throw conflict('limite_plan', `Tu plan permite ${tenant.limits.members} usuarios`);
    }
  }

  const batch = db().batch();
  batch.update(refs.members.doc(id), { ...input });
  const profile = db().collection('users').doc(id);
  if ((await profile.get()).exists) {
    batch.update(
      profile,
      next.active
        ? { [`tenants.${tenant.id}`]: next.role, [`tenantNames.${tenant.id}`]: tenant.name }
        : {
            [`tenants.${tenant.id}`]: FieldValue.delete(),
            [`tenantNames.${tenant.id}`]: FieldValue.delete(),
          },
    );
  }
  audit(batch, tenant.id, actor, {
    action: input.active === false ? 'desactivar' : 'editar',
    entity: 'miembro',
    entityId: id,
    summary: `${next.name} (${next.role})`,
  });
  await batch.commit();

  // Sus chats no quedan huérfanos: vuelven a la cola y se reparten.
  let moved = 0;
  if (member.active && (!next.active || next.role === 'lectura')) {
    const open = await runQuery<Conversation>(tenant.id, myChats(member, 200));
    for (const chat of open) {
      await assignChat(
        tenant,
        { ...self, role: 'admin' },
        chat.id,
        { memberId: null, teamId: chat.teamId, note: '' },
        actor,
      );
      moved++;
    }
  }
  return { moved };
}

export async function memberAccessLink(
  tenant: Tenant,
  id: string,
  actor: ActorInfo,
): Promise<{ link: string }> {
  if (tenant.demo) throw conflict('demo', 'En el modo demo no hay contraseñas');
  const member = read<Member>(await tenantRefs(tenant.id).members.doc(id).get());
  if (!member || !member.active) throw notFound('Esa persona');
  const link = await accessLink(tenant.id, await auth().getUser(id));
  if (!link) {
    throw conflict(
      'cuenta_compartida',
      'Esa cuenta también se usa en otro negocio. La persona debe cambiar su contraseña desde la pantalla de acceso',
    );
  }
  const batch = db().batch();
  audit(batch, tenant.id, actor, {
    action: 'enlace_acceso',
    entity: 'miembro',
    entityId: id,
    summary: member.name,
  });
  await batch.commit();
  return { link };
}
