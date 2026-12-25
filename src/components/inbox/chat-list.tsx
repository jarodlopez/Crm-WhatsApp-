'use client';

import clsx from 'clsx';
import { CircleCheckBig, Inbox, ListFilter, SearchX, StickyNote, Timer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { errorText } from '@/client/api';
import { useNow } from '@/client/clock';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { slaText, ringOf, LIGHT_TEXT } from '@/components/sla';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Checkbox, Field, SearchInput, Select } from '@/components/ui/form';
import { Popover, Tabs } from '@/components/ui/overlay';
import { MESSAGE_TYPE_LABEL, PRIORITY_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';
import { chatsByStatus, myChats, queuedChats, waitingChats } from '@/shared/queries';
import { firstName } from '@/shared/text';
import { PRIORITIES, type Conversation } from '@/shared/types';
import { DeliveryMark } from './message';

export type View = 'mios' | 'cola' | 'todos' | 'vencidos' | 'cerrados';

interface Filters {
  channelId: string;
  teamId: string;
  memberId: string;
  tagId: string;
  priority: string;
  unread: boolean;
}
const NO_FILTERS: Filters = { channelId: '', teamId: '', memberId: '', tagId: '', priority: '', unread: false };

const matches = (c: Conversation, f: Filters) =>
  (!f.channelId || c.channelId === f.channelId) &&
  (!f.teamId || c.teamId === f.teamId) &&
  (!f.memberId || c.assigneeId === f.memberId) &&
  (!f.tagId || c.tagIds.includes(f.tagId)) &&
  (!f.priority || c.priority === f.priority) &&
  (!f.unread || c.unread > 0);

function Row({
  chat,
  active,
  now,
  onOpen,
}: {
  chat: Conversation;
  active: boolean;
  now: number;
  onOpen: () => void;
}) {
  const { me, tenant, format, channels, channelOf } = useWorkspace();
  const waiting = chat.status === 'abierta' && chat.sla.waitingSince !== null;
  const ring = ringOf(chat.sla, now);
  const preview = chat.last.text || MESSAGE_TYPE_LABEL[chat.last.type];
  const tags = tenant.tags.filter((t) => chat.tagIds.includes(t.id)).slice(0, 2);
  const owner =
    chat.assigneeId === me.id ? null : chat.assigneeName ? firstName(chat.assigneeName) : 'Sin asignar';

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active || undefined}
        className={clsx(
          'relative flex w-full items-start gap-3 border-b border-line px-3.5 py-3 text-left transition-colors',
          active ? 'bg-hover' : 'hover:bg-raised',
        )}
      >
        {active && <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-lime" />}
        <Avatar name={chat.contact.name} seed={chat.leadId} size={42} ring={chat.status === 'abierta' ? ring : undefined} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={clsx('min-w-0 flex-1 truncate', chat.unread > 0 ? 'font-semibold' : 'font-medium')}>
              {chat.contact.name}
            </span>
            <span className="num shrink-0 text-2xs text-ink-3">{format.short(chat.lastMessageAt, now)}</span>
          </span>
          <span className="mt-0.5 flex items-center gap-1.5">
            {chat.last.direction === 'saliente' && chat.last.status && <DeliveryMark status={chat.last.status} />}
            {chat.last.direction === 'nota' && <StickyNote aria-hidden className="size-3.5 shrink-0 text-warn" />}
            <span className={clsx('min-w-0 flex-1 truncate text-[0.8125rem]', chat.unread > 0 ? 'text-ink' : 'text-ink-2')}>
              {preview}
            </span>
            {chat.unread > 0 && (
              <span className="num min-w-5 rounded-full bg-lime px-1.5 text-center text-2xs font-semibold text-lime-ink">
                {chat.unread}
                <span className="sr-only"> sin leer</span>
              </span>
            )}
          </span>
          <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-2xs">
            {waiting && <span className={clsx('num shrink-0 font-medium', LIGHT_TEXT[ring.light])}>{slaText(chat.sla, now)}</span>}
            {chat.priority !== 'normal' && (
              <Chip color={chat.priority === 'urgente' ? 'rojo' : 'naranja'} className="!text-2xs">
                {PRIORITY_LABEL[chat.priority]}
              </Chip>
            )}
            {tags.map((t) => (
              <Chip key={t.id} color={t.color} className="!text-2xs">
                {t.name}
              </Chip>
            ))}
            <span className="ml-auto truncate pl-1 text-ink-3">
              {owner ?? (channels.length > 1 ? channelOf(chat.channelId)?.name : '')}
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

export function ChatList({
  selected,
  onOpen,
}: {
  selected: string | null;
  onOpen: (id: string) => void;
}) {
  const { me, tenant, members, teams, channels, allowed, api } = useWorkspace();
  const now = useNow(5000);
  const [view, setView] = useState<View>(me.role === 'asesor' ? 'mios' : 'todos');
  const [limit, setLimit] = useState(40);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ q: string; chats: Conversation[]; error: string | null } | null>(null);

  const mine = useLive<Conversation>(tenant.id, myChats(me, view === 'mios' ? limit : 40));
  const queue = useLive<Conversation>(tenant.id, queuedChats(me, view === 'cola' ? limit : 40));
  const waiting = useLive<Conversation>(tenant.id, waitingChats(me, 60));
  const all = useLive<Conversation>(tenant.id, view === 'todos' ? chatsByStatus(me, 'abierta', limit) : null);
  const closed = useLive<Conversation>(tenant.id, view === 'cerrados' ? chatsByStatus(me, 'cerrada', limit) : null);

  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      api
        .send<{ chats: Conversation[] }>('GET', `chats/buscar?q=${encodeURIComponent(q)}`)
        .then((r) => setFound({ q, chats: r.chats, error: null }))
        .catch((e) => setFound({ q, chats: [], error: errorText(e) }));
    }, 300);
    return () => clearTimeout(timer);
  }, [q, api]);

  const overdue = useMemo(
    () => waiting.data.filter((c) => c.sla.dueAt !== null && c.sla.dueAt <= now),
    [waiting.data, now],
  );
  const source = { mios: mine, cola: queue, todos: all, vencidos: waiting, cerrados: closed }[view];
  const searching = q.length >= 2;
  const list = searching
    ? (found?.q === q ? found.chats : [])
    : (view === 'vencidos' ? overdue : source.data).filter((c) => matches(c, filters));
  const loading = searching ? found?.q !== q : source.status === 'cargando';
  const error = searching ? (found?.q === q ? found.error : null) : source.error;
  const active = Object.values(filters).filter(Boolean).length;
  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change }));

  const tabs: { value: View; label: string; count?: number }[] = [
    { value: 'mios', label: 'Míos', count: mine.data.length },
    { value: 'cola', label: 'Sin asignar', count: queue.data.length },
    { value: 'todos', label: 'Todos' },
    { value: 'vencidos', label: 'Vencidos', count: overdue.length },
    { value: 'cerrados', label: 'Cerrados' },
  ];
  const empty = {
    mios: { icon: CircleCheckBig, title: 'No tenés chats abiertos', text: 'Tomá uno de "Sin asignar" o esperá a que te llegue.' },
    cola: { icon: Inbox, title: 'La cola está vacía', text: 'Todos los clientes ya tienen quien los atienda.' },
    todos: { icon: Inbox, title: 'Todavía no hay chats', text: 'Cuando un cliente escriba, aparecerá aquí al instante.' },
    vencidos: { icon: Timer, title: 'Nada vencido', text: 'Nadie está esperando más de lo acordado.' },
    cerrados: { icon: CircleCheckBig, title: 'Sin chats cerrados', text: 'Los chats que cierren quedan guardados aquí.' },
  }[view];

  return (
    <section aria-label="Chats" className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-1.5">
        <h1 className="sr-only">Bandeja</h1>
        <SearchInput label="Buscar nombre, teléfono o correo" value={query} onChange={setQuery} className="flex-1" />
        <Popover
          trigger={<IconButton label="Filtros" icon={ListFilter} active={active > 0} badge={active} className="relative" />}
          className="p-4"
        >
          <div className="flex flex-col gap-3">
            {channels.length > 1 && (
              <Field label="Número">
                {(p) => (
                  <Select {...p} placeholder="Todos" value={filters.channelId} onChange={(e) => set({ channelId: e.target.value })} options={channels.map((c) => ({ value: c.id, label: c.name }))} />
                )}
              </Field>
            )}
            {teams.length > 1 && (
              <Field label="Equipo">
                {(p) => (
                  <Select {...p} placeholder="Todos" value={filters.teamId} onChange={(e) => set({ teamId: e.target.value })} options={teams.map((t) => ({ value: t.id, label: t.name }))} />
                )}
              </Field>
            )}
            {allowed('chat.asignar') && (
              <Field label="Responsable">
                {(p) => (
                  <Select {...p} placeholder="Todos" value={filters.memberId} onChange={(e) => set({ memberId: e.target.value })} options={members.filter((m) => m.role !== 'lectura').map((m) => ({ value: m.id, label: m.name }))} />
                )}
              </Field>
            )}
            <Field label="Etiqueta">
              {(p) => (
                <Select {...p} placeholder="Todas" value={filters.tagId} onChange={(e) => set({ tagId: e.target.value })} options={tenant.tags.map((t) => ({ value: t.id, label: t.name }))} />
              )}
            </Field>
            <Field label="Prioridad">
              {(p) => (
                <Select {...p} placeholder="Todas" value={filters.priority} onChange={(e) => set({ priority: e.target.value })} options={PRIORITIES.map((x) => ({ value: x, label: PRIORITY_LABEL[x] }))} />
              )}
            </Field>
            <Checkbox label="Solo sin leer" checked={filters.unread} onChange={(e) => set({ unread: e.target.checked })} />
            <Button size="sm" disabled={active === 0} onClick={() => setFilters(NO_FILTERS)}>
              Quitar filtros
            </Button>
          </div>
        </Popover>
      </div>
      {searching ? (
        <p className="border-b border-line px-4 py-2.5 text-xs text-ink-3">Resultados en todos los chats que podés ver</p>
      ) : (
        <Tabs
          label="Vistas de la bandeja"
          tabs={tabs}
          value={view}
          onChange={(v) => {
            setView(v);
            setLimit(40);
          }}
        />
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <ErrorState message={error} onRetry={searching ? undefined : source.retry} />
        ) : loading ? (
          <SkeletonRows rows={7} />
        ) : list.length === 0 ? (
          searching ? (
            <Empty icon={SearchX} title="Sin resultados">
              Probá con el nombre o los últimos dígitos del teléfono. {formatPhone('50588000101')} también sirve.
            </Empty>
          ) : active > 0 ? (
            <Empty icon={ListFilter} title="Ningún chat cumple los filtros" action={<Button size="sm" onClick={() => setFilters(NO_FILTERS)}>Quitar filtros</Button>} />
          ) : (
            <Empty icon={empty.icon} title={empty.title}>
              {empty.text}
            </Empty>
          )
        ) : (
          <>
            <ul>
              {list.map((c) => (
                <Row key={c.id} chat={c} active={c.id === selected} now={now} onOpen={() => onOpen(c.id)} />
              ))}
            </ul>
            {!searching && source.more && view !== 'vencidos' && (
              <div className="flex justify-center p-4">
                <Button size="sm" onClick={() => setLimit((n) => n + 40)}>
                  Ver más chats
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
