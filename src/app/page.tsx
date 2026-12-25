'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAccount } from '@/client/session';
import { PageLoading } from '@/components/ui/feedback';

export default function Home() {
  const { status, superadmin, tenantId } = useAccount();
  const router = useRouter();
  useEffect(() => {
    if (status === 'cargando') return;
    if (status === 'sin_configurar') router.replace('/instalacion');
    else if (status === 'fuera') router.replace('/login');
    else router.replace(superadmin && !tenantId ? '/kodialabs' : '/bandeja');
  }, [status, superadmin, tenantId, router]);
  return (
    <main className="h-dvh">
      <PageLoading />
    </main>
  );
}
