'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAccount, useWorkspaceState, WorkspaceProvider } from '@/client/session';
import { AppShell } from '@/components/shell/app-shell';
import { NAV, SIMULATOR } from '@/components/shell/nav';
import { Button } from '@/components/ui/button';
import { ErrorState, PageLoading } from '@/components/ui/feedback';
import { can } from '@/shared/permissions';

export default function AppLayout({ children }: { children: ReactNode }) {
  const account = useAccount();
  const { status, superadmin, tenantId, user, logout } = account;
  const router = useRouter();
  const pathname = usePathname();
  const state = useWorkspaceState(
    status === 'dentro' ? tenantId : null,
    status === 'dentro' ? (user?.uid ?? null) : null,
  );

  const role = state.status === 'listo' ? state.workspace.me.role : null;
  const item = [...NAV, SIMULATOR].find((n) => pathname.startsWith(n.href));
  const blocked = role !== null && item !== undefined && !can(role, item.permission);

  useEffect(() => {
    if (status === 'sin_configurar') router.replace('/instalacion');
    else if (status === 'fuera') router.replace('/login');
    else if (status === 'dentro' && !tenantId && superadmin) router.replace('/kodialabs');
    else if (blocked) {
      // Cada rol entra a la primera pantalla que sí puede ver.
      router.replace(NAV.find((n) => can(role, n.permission))?.href ?? '/login');
    }
  }, [status, tenantId, superadmin, blocked, role, router]);

  if (status === 'dentro' && !tenantId && !superadmin) {
    return (
      <main className="grid h-dvh place-items-center">
        <div className="flex flex-col items-center gap-2">
          <ErrorState message="Tu cuenta todavía no pertenece a ningún negocio. Pedile a tu administrador que te agregue." />
          <Button onClick={() => void logout()}>Cerrar sesión</Button>
        </div>
      </main>
    );
  }
  if (state.status === 'error') {
    return (
      <main className="grid h-dvh place-items-center">
        <div className="flex flex-col items-center gap-2">
          <ErrorState message={state.message} onRetry={() => location.reload()} />
          <Button onClick={() => void logout()}>Cerrar sesión</Button>
        </div>
      </main>
    );
  }
  if (state.status === 'cargando' || blocked) {
    return (
      <main className="h-dvh">
        <PageLoading />
      </main>
    );
  }
  return (
    <WorkspaceProvider value={state.workspace}>
      <AppShell key={state.workspace.tenant.id}>{children}</AppShell>
    </WorkspaceProvider>
  );
}
