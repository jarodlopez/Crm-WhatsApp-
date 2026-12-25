import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { buttonClass } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <SearchX aria-hidden className="size-8 text-ink-3" />
        <h1 className="text-xl font-semibold">Esta página no existe</h1>
        <p className="text-ink-2">Puede que el enlace esté incompleto o que la hayan movido.</p>
        <Link href="/" className={buttonClass('primary')}>
          Ir a la bandeja
        </Link>
      </div>
    </main>
  );
}
