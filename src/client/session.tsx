'use client';

import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { can, type Permission } from '@/shared/permissions';
import type { Channel, Member, Team, Tenant, UserProfile } from '@/shared/types';
import { download, send, type Method } from './api';
import { CONFIGURED, firebase } from './firebase';
import { formatter, type Formatter } from './format';
import { useLive, useLiveDoc } from './live';

/** Sesión global: quién es y a qué negocios entra. */

interface Account {
  status: 'cargando' | 'fuera' | 'dentro' | 'sin_configurar';
  user: User | null;
  superadmin: boolean;
  profile: UserProfile | null;
  tenantId: string | null;
  switchTenant: (id: string) => void;
  logout: () => Promise<void>;
}

const AccountContext = createContext<Account | null>(null);
const TENANT_KEY = 'kodialabs.negocio';

function savedTenant(): string | null {
  try {
    return localStorage.getItem(TENANT_KEY);
  } catch {
    return null;
  }
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<{ ready: boolean; user: User | null; superadmin: boolean }>({
    ready: false,
    user: null,
    superadmin: false,
  });
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    if (!CONFIGURED) return;
    return onIdTokenChanged(firebase().auth, async (user) => {
      const claims = user ? (await user.getIdTokenResult()).claims : {};
      setAuth({ ready: true, user, superadmin: claims.superadmin === true });
    });
  }, []);

  const uid = auth.user?.uid ?? null;
  const profileDoc = useLiveDoc<UserProfile>(uid ? `users/${uid}` : null);

  const switchTenant = useCallback((id: string) => {
    try {
      localStorage.setItem(TENANT_KEY, id);
    } catch {
      // Sin almacenamiento, la elección dura lo que dure la pestaña.
    }
    setChosen(id);
  }, []);

  const logout = useCallback(async () => {
    setChosen(null);
    await signOut(firebase().auth);
  }, []);

  const value = useMemo<Account>(() => {
    const profile = profileDoc.data;
    const ids = Object.keys(profile?.tenants ?? {}).sort();
    const preferred = chosen ?? (auth.ready ? savedTenant() : null);
    const tenantId = preferred && ids.includes(preferred) ? preferred : (ids[0] ?? null);
    const loading = !auth.ready || (auth.user !== null && profileDoc.status === 'cargando');
    return {
      status: !CONFIGURED
        ? 'sin_configurar'
        : loading
          ? 'cargando'
          : auth.user
            ? 'dentro'
            : 'fuera',
      user: auth.user,
      superadmin: auth.superadmin,
      profile,
      tenantId,
      switchTenant,
      logout,
    };
  }, [auth, profileDoc, chosen, switchTenant, logout]);

  return <AccountContext value={value}>{children}</AccountContext>;
}

export function useAccount(): Account {
  const value = useContext(AccountContext);
  if (!value) throw new Error('Falta AccountProvider');
  return value;
}

/** Todo lo del negocio activo que usan casi todas las pantallas. */
export interface Workspace {
  tenant: Tenant;
  me: Member;
  members: Member[];
  teams: Team[];
  channels: Channel[];
  memberOf: (id: string | null | undefined) => Member | undefined;
  teamOf: (id: string | null | undefined) => Team | undefined;
  channelOf: (id: string | null | undefined) => Channel | undefined;
  allowed: (permission: Permission) => boolean;
  format: Formatter;
  api: {
    send: <T = { ok: true }>(method: Method, path: string, body?: unknown) => Promise<T>;
    download: (path: string) => Promise<void>;
    url: (path: string) => string;
  };
}

const WorkspaceContext = createContext<Workspace | null>(null);

const list = (collection: string) => ({ collection, where: [], orderBy: [], limit: 500 });

export type WorkspaceState =
  | { status: 'cargando' }
  | { status: 'error'; message: string }
  | { status: 'listo'; workspace: Workspace };

/** Se usa una sola vez, en la estructura de la aplicación. */
export function useWorkspaceState(tenantId: string | null, uid: string | null): WorkspaceState {
  const tenant = useLiveDoc<Tenant>(tenantId ? `tenants/${tenantId}` : null);
  const me = useLiveDoc<Member>(tenantId && uid ? `tenants/${tenantId}/members/${uid}` : null);
  const members = useLive<Member>(tenantId, list('members'));
  const teams = useLive<Team>(tenantId, list('teams'));
  const channels = useLive<Channel>(tenantId, list('channels'));

  return useMemo<WorkspaceState>(() => {
    const parts = [tenant, me, members, teams, channels];
    if (parts.some((p) => p.status === 'error' || p.status === 'no_existe')) {
      return {
        status: 'error',
        message:
          'Tu acceso a este negocio está desactivado o el negocio está suspendido. Hablá con tu administrador',
      };
    }
    if (!tenant.data || !me.data || parts.some((p) => p.status === 'cargando')) {
      return { status: 'cargando' };
    }
    const t = tenant.data;
    const self = me.data;
    const base = `/api/t/${t.id}/`;
    const find =
      <T extends { id: string }>(items: T[]) =>
      (id: string | null | undefined) =>
        items.find((x) => x.id === id);
    const byName = <T extends { name: string }>(items: T[]) =>
      [...items].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return {
      status: 'listo',
      workspace: {
        tenant: t,
        me: self,
        members: byName(members.data),
        teams: byName(teams.data),
        // Primero los del equipo principal: son la opción inicial de cada formulario.
        channels: byName(channels.data).sort(
          (a, b) => Number(b.teamId === t.defaultTeamId) - Number(a.teamId === t.defaultTeamId),
        ),
        memberOf: find(members.data),
        teamOf: find(teams.data),
        channelOf: find(channels.data),
        allowed: (p) => can(self.role, p),
        format: formatter(t.timezone, t.currency, t.country),
        api: {
          send: (method, path, body) => send(method, base + path, body),
          download: (path) => download(base + path),
          url: (path) => base + path,
        },
      },
    };
  }, [tenant, me, members, teams, channels]);
}

export function WorkspaceProvider({ value, children }: { value: Workspace; children: ReactNode }) {
  return <WorkspaceContext value={value}>{children}</WorkspaceContext>;
}

export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('Falta WorkspaceProvider');
  return value;
}
