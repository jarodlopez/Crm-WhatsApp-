'use client';

import clsx from 'clsx';
import {
  Bell,
  BellOff,
  CircleAlert,
  Clock,
  Info,
  ListTodo,
  Megaphone,
  MessageCircle,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAction } from '@/client/action';
import { useNow } from '@/client/clock';
import { ago } from '@/client/format';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { toast } from '@/client/toast';
import { notifications } from '@/shared/queries';
import type { AppNotification } from '@/shared/types';
import { Button, IconButton } from '../ui/button';
import { Empty } from '../ui/feedback';
import { Popover } from '../ui/overlay';

const ICON: Record<AppNotification['type'], { icon: LucideIcon; color: string }> = {
  asignacion: { icon: UserPlus, color: 'text-lime-text' },
  mensaje: { icon: MessageCircle, color: 'text-info' },
  sla_aviso: { icon: Clock, color: 'text-warn' },
  sla_vencido: { icon: CircleAlert, color: 'text-bad' },
  tarea: { icon: ListTodo, color: 'text-info' },
  campana: { icon: Megaphone, color: 'text-lime-text' },
  sistema: { icon: Info, color: 'text-ink-2' },
};

export function useNotifications() {
  const { tenant, me } = useWorkspace();
  return useLive<AppNotification>(tenant.id, notifications(me.id, 40));
}

export function NotificationBell({ side = 'right' }: { side?: 'right' | 'bottom' }) {
  const { data, status } = useNotifications();
  const { api } = useWorkspace();
  const { run, pending } = useAction();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const now = useNow(30_000);
  const unread = data.filter((n) => !n.read);

  // Avisa solo de lo que llega con la aplicación ya abierta.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (status !== 'listo') return;
    if (seen.current === null) {
      seen.current = new Set(data.map((n) => n.id));
      return;
    }
    for (const n of data) {
      if (seen.current.has(n.id)) continue;
      seen.current.add(n.id);
      if (n.read) continue;
      const go = () => router.push(n.link);
      if (n.type === 'sla_vencido') toast.warn(`${n.title}. ${n.body}`, { label: 'Ver', run: go });
      else toast.info(`${n.title}. ${n.body}`, { label: 'Ver', run: go });
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        const popup = new Notification(n.title, { body: n.body, tag: n.id, icon: '/icon.svg' });
        popup.onclick = () => {
          window.focus();
          go();
        };
      }
    }
  }, [data, status, router]);

  const openItem = (n: AppNotification) => {
    setOpen(false);
    if (!n.read) void api.send('POST', 'avisos/leidos', { ids: [n.id] }).catch(() => undefined);
    router.push(n.link);
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      side={side}
      align="end"
      trigger={
        <IconButton
          label={unread.length > 0 ? `Avisos: ${unread.length} sin leer` : 'Avisos'}
          icon={Bell}
          badge={unread.length}
          className="relative"
        />
      }
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-sm font-semibold">Avisos</h2>
        <Button
          size="sm"
          variant="ghost"
          disabled={unread.length === 0}
          loading={pending}
          onClick={() => run(() => api.send('POST', 'avisos/leidos', { all: true }))}
        >
          Marcar todo leído
        </Button>
      </div>
      {data.length === 0 ? (
        <Empty icon={BellOff} title="Sin avisos" className="py-10">
          Aquí verás asignaciones, SLA por vencer y recordatorios.
        </Empty>
      ) : (
        <ul className="scroll-thin max-h-96 overflow-y-auto p-1">
          {data.map((n) => {
            const { icon: Icon, color } = ICON[n.type];
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => openItem(n)}
                  className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-hover"
                >
                  <Icon aria-hidden className={clsx('mt-0.5 size-4 shrink-0', color)} />
                  <span className="min-w-0 flex-1">
                    <span className={clsx('block text-[0.8125rem]', !n.read && 'font-semibold')}>
                      {n.title}
                    </span>
                    <span className="block truncate text-xs text-ink-3">{n.body}</span>
                  </span>
                  <span className="shrink-0 text-2xs text-ink-3">{ago(n.at, now)}</span>
                  {!n.read && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-lime" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
  );
}
