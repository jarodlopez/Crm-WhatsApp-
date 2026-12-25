'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/feedback';

export default function RouteError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="grid min-h-dvh place-items-center">
      <ErrorState message="Algo falló al mostrar la página. Tus datos están a salvo." onRetry={reset} />
    </main>
  );
}
