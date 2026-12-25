import 'server-only';
import type { Member, Tenant, UserProfile } from '@/shared/types';
import { env } from './env';
import { forbidden, unauthorized } from './errors';
import { auth, db } from './firebase';
import { getTenant, read, tenantRefs } from './refs';
import type { ActorInfo } from './writers';

export interface SessionUser {
  uid: string;
  email: string;
  superadmin: boolean;
  /** Cuenta de demostración: nunca alcanza negocios reales */
  demo: boolean;
}

/** Verifica el ID token de Firebase que manda el navegador. */
export async function authenticate(request: Request): Promise<SessionUser> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw unauthorized();
  let claims;
  try {
    claims = await auth().verifyIdToken(token);
  } catch {
    throw unauthorized();
  }
  // Al apagar el modo demo, sus cuentas dejan de servir aunque sigan existiendo.
  if (claims.demo === true && !env.demo) throw forbidden('El modo demo está apagado');
  return {
    uid: claims.uid,
    email: claims.email ?? '',
    superadmin: claims.superadmin === true,
    demo: claims.demo === true,
  };
}

export async function requireSuperadmin(request: Request): Promise<ActorInfo & { demo: boolean }> {
  const user = await authenticate(request);
  if (!user.superadmin) throw forbidden();
  const profile = await getProfile(user.uid);
  return {
    id: user.uid,
    name: profile?.name ?? user.email,
    role: 'superadmin',
    demo: user.demo,
  };
}

/**
 * Rol, equipos y estado salen siempre de la base de datos, nunca de lo que mande
 * el navegador: un cambio de permisos aplica en la siguiente petición.
 */
export async function loadMember(
  tenantId: string,
  uid: string,
): Promise<{ tenant: Tenant; member: Member }> {
  const [tenant, snap] = await Promise.all([
    getTenant(tenantId).catch(() => null),
    tenantRefs(tenantId).members.doc(uid).get(),
  ]);
  const member = read<Member>(snap);
  // Mismo mensaje si no existe o no pertenece: no se confirma qué negocios hay.
  if (!tenant || !member || !member.active) throw forbidden('No pertenecés a este negocio');
  if (tenant.status !== 'activo') {
    throw forbidden('Este negocio está suspendido. Escribí a Kodialabs para reactivarlo');
  }
  return { tenant, member };
}

export async function getProfile(uid: string): Promise<UserProfile | null> {
  const snap = await db().collection('users').doc(uid).get();
  return snap.exists ? ({ ...snap.data(), uid } as UserProfile) : null;
}

export function actorOf(member: Member): ActorInfo {
  return { id: member.id, name: member.name, role: member.role };
}
