'use client';

import clsx from 'clsx';
import { Ellipsis, FlaskConical } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { DEMO } from '@/client/firebase';
import { useWorkspace } from '@/client/session';
import { Logo } from '../brand';
import { Sheet } from '../ui/overlay';
import { NAV, SIMULATOR, type NavItem } from './nav';
import { NotificationBell } from './notifications';
import { UserMenu } from './user-menu';

const TICK_EVERY = 60_000;

/**
 * Con una pantalla abierta, el SLA, la cola y las campañas avanzan cada minuto
 * sin depender del cron. El servidor usa un candado: da igual cuántas haya.
 */
function useTick() {
  const { api, allowed } = useWorkspace();
  const enabled = allowed('chat.ver');
  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      if (!document.hidden) void api.send('POST', 'tick').catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, TICK_EVERY);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [api, enabled]);
}

function RailLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'group flex w-full flex-col items-center gap-1 rounded-xl py-2 text-2xs font-medium transition-colors',
        active ? 'bg-lime-soft text-lime-text' : 'text-ink-3 hover:bg-hover hover:text-ink',
      )}
    >
      <Icon aria-hidden className="size-[1.1875rem]" strokeWidth={active ? 2.25 : 1.9} />
      {item.label}
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { allowed, tenant, channels } = useWorkspace();
  const [more, setMore] = useState(false);
  useTick();

  const hasSimulator = channels.some((c) => c.kind === 'simulador');
  const items = NAV.filter((i) => allowed(i.permission));
  const extra = hasSimulator && allowed(SIMULATOR.permission) ? [SIMULATOR] : [];
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const all = [...items, ...extra];
  const primary = all.slice(0, all.length > 5 ? 4 : 5);
  const secondary = all.slice(primary.length);

  return (
    <div className="flex h-dvh flex-col md:flex-row">
      <a
        href="#contenido"
        className="sr-only z-80 rounded-lg bg-lime px-4 py-2 font-medium text-lime-ink focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Saltar al contenido
      </a>

      <aside className="hidden w-20 shrink-0 flex-col items-center border-r border-line bg-panel md:flex">
        <Link href="/bandeja" aria-label={`Kodialabs CRM, ${tenant.name}`} className="my-3.5">
          <Logo size={34} />
        </Link>
        <nav aria-label="Principal" className="scroll-none flex w-full flex-1 flex-col gap-0.5 overflow-y-auto px-2">
          {all.map((item) => (
            <RailLink key={item.href} item={item} active={isActive(item.href)} />
          ))}
        </nav>
        <div className="flex flex-col items-center gap-2.5 py-3.5">
          <NotificationBell />
          <UserMenu />
        </div>
      </aside>

      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line bg-panel px-3 in-data-chat-open:hidden md:hidden">
        <Logo size={26} />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{tenant.name}</p>
        <NotificationBell side="bottom" />
        <UserMenu side="bottom" />
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {DEMO && tenant.demo && (
          <p className="hidden shrink-0 items-center justify-center gap-2 border-b border-line bg-lime-soft px-3 py-1 text-xs text-ink-2 md:flex">
            <FlaskConical aria-hidden className="size-3.5 text-lime-text" />
            Modo demo: personas y mensajes ficticios. Probá escribir como cliente desde el simulador.
          </p>
        )}
        <main id="contenido" className="min-h-0 flex-1">
          {children}
        </main>
      </div>

      <nav
        aria-label="Principal"
        className="pb-safe grid shrink-0 auto-cols-fr grid-flow-col border-t border-line bg-panel in-data-chat-open:hidden md:hidden"
      >
        {primary.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={clsx(
                'flex h-14 flex-col items-center justify-center gap-0.5 text-2xs font-medium',
                active ? 'text-lime-text' : 'text-ink-3',
              )}
            >
              <Icon aria-hidden className="size-5" strokeWidth={active ? 2.25 : 1.9} />
              {item.label}
            </Link>
          );
        })}
        {secondary.length > 0 && (
          <button
            type="button"
            onClick={() => setMore(true)}
            className={clsx(
              'flex h-14 flex-col items-center justify-center gap-0.5 text-2xs font-medium',
              secondary.some((i) => isActive(i.href)) ? 'text-lime-text' : 'text-ink-3',
            )}
          >
            <Ellipsis aria-hidden className="size-5" />
            Más
          </button>
        )}
      </nav>

      <Sheet open={more} onClose={() => setMore(false)} title="Más opciones">
        <ul className="p-2">
          {secondary.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setMore(false)}
                  aria-current={isActive(item.href) ? 'page' : undefined}
                  className={clsx(
                    'flex h-13 items-center gap-3 rounded-xl px-3 text-[0.9375rem]',
                    isActive(item.href) ? 'bg-lime-soft text-lime-text' : 'hover:bg-hover',
                  )}
                >
                  <Icon aria-hidden className="size-5" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </div>
  );
}
