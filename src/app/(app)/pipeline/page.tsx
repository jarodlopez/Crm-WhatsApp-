'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import clsx from 'clsx';
import { CalendarClock, EllipsisVertical, Megaphone, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNow } from '@/client/clock';
import { countAndSum, useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { LeadForm } from '@/components/leads/lead-form';
import { LeadPanel } from '@/components/leads/lead-panel';
import { StageDot, useMoveLead } from '@/components/leads/stage';
import { Page } from '@/components/shell/page';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { Select } from '@/components/ui/form';
import { Menu, Sheet } from '@/components/ui/overlay';
import { stageLeads } from '@/shared/queries';
import { firstName } from '@/shared/text';
import type { Lead, Stage } from '@/shared/types';

const PAGE = 25;

/** Con teclado, cada flecha pasa la tarjeta a la etapa vecina. */
const byStage: KeyboardCoordinateGetter = (event, { currentCoordinates: at, context }) => {
  const step = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
  if (step === 0) return undefined;
  event.preventDefault();
  const columns = [...context.droppableRects.values()].sort((a, b) => a.left - b.left);
  const current = columns.findIndex((c) => at.x >= c.left && at.x < c.right);
  const next = columns[current + step];
  return current >= 0 && next ? { x: next.left + at.x - columns[current]!.left, y: at.y } : undefined;
};

function CardBody({ lead, now }: { lead: Lead; now: number }) {
  const { format } = useWorkspace();
  const next = lead.nextAction;
  return (
    <>
      <span className="flex items-start justify-between gap-2 pr-6">
        <span className="min-w-0 truncate text-sm font-medium">{lead.name}</span>
      </span>
      <span className="mt-0.5 block truncate text-xs text-ink-3">{lead.interest || 'Sin interés registrado'}</span>
      <span className="mt-2.5 flex items-center gap-2 text-xs">
        <span className="num font-medium">{format.money(lead.value)}</span>
        {lead.ad && <Megaphone aria-label="Llegó por anuncio" className="size-3.5 text-ink-3" />}
        <span className="ml-auto flex min-w-0 items-center gap-1.5 text-ink-3">
          <span className="truncate">{lead.ownerName ? firstName(lead.ownerName) : 'Sin asignar'}</span>
          {lead.ownerName && <Avatar name={lead.ownerName} seed={lead.ownerId ?? undefined} size={20} />}
        </span>
      </span>
      {next && (
        <span className={clsx('mt-2 flex items-center gap-1.5 text-2xs', next.at < now ? 'text-bad' : 'text-ink-3')}>
          <CalendarClock aria-hidden className="size-3 shrink-0" />
          <span className="truncate">
            {format.short(next.at, now)} · {next.text}
          </span>
        </span>
      )}
    </>
  );
}

function Card({
  lead,
  stages,
  now,
  editable,
  onOpen,
  onMove,
}: {
  lead: Lead;
  stages: Stage[];
  now: number;
  editable: boolean;
  onOpen: () => void;
  onMove: (stageId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id, data: { lead }, disabled: !editable });
  return (
    <li ref={setNodeRef} className={clsx('relative', isDragging && 'opacity-35')}>
      <button
        type="button"
        {...attributes}
        {...listeners}
        onClick={onOpen}
        className="block w-full touch-manipulation rounded-xl border border-line bg-raised p-3 text-left transition-colors hover:border-line-strong"
      >
        <CardBody lead={lead} now={now} />
      </button>
      {editable && (
        <div className="absolute top-1.5 right-1.5">
          <Menu
            trigger={<IconButton label={`Mover a ${lead.name}`} icon={EllipsisVertical} size="sm" className="!size-7" />}
            items={[
              { heading: 'Mover a' },
              ...stages.map((s) => ({ label: s.name, checked: s.id === lead.stageId, disabled: s.id === lead.stageId, onSelect: () => onMove(s.id) })),
            ]}
          />
        </div>
      )}
    </li>
  );
}

function Column({
  stage,
  stages,
  ownerId,
  moved,
  hidden,
  now,
  onOpen,
  onMove,
}: {
  stage: Stage;
  stages: Stage[];
  ownerId: string | null;
  /** Tarjetas en camino a esta columna */
  moved: Lead[];
  /** Tarjetas en camino a otra */
  hidden: Set<string>;
  now: number;
  onOpen: (id: string) => void;
  onMove: (lead: Lead, stageId: string) => void;
}) {
  const { tenant, me, format, allowed } = useWorkspace();
  const [limit, setLimit] = useState(PAGE);
  const live = useLive<Lead>(tenant.id, stageLeads(me, stage.id, ownerId, limit));
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const [totals, setTotals] = useState<{ count: number; sum: number } | null>(null);
  const first = live.data[0]?.id;
  const size = live.data.length;

  // El total sale de un agregado: no hace falta leer todas las fichas.
  useEffect(() => {
    const spec = stageLeads(me, stage.id, ownerId, 1);
    if (!spec || !live.more) return;
    let active = true;
    countAndSum(tenant.id, spec, 'value').then(
      (t) => active && setTotals(t),
      () => active && setTotals(null),
    );
    return () => {
      active = false;
    };
  }, [tenant.id, me, stage.id, ownerId, first, size, live.more]);

  const leads = [...moved.filter((m) => !live.data.some((l) => l.id === m.id)), ...live.data.filter((l) => !hidden.has(l.id) || moved.some((m) => m.id === l.id))];
  const count = live.more && totals ? totals.count : leads.length;
  const sum = live.more && totals ? totals.sum : leads.reduce((n, l) => n + (l.value ?? 0), 0);

  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={clsx(
        'flex h-full w-[17.5rem] shrink-0 snap-center flex-col rounded-2xl border bg-panel transition-colors',
        isOver ? 'border-lime-text' : 'border-line',
      )}
    >
      <header className="flex items-center gap-2 px-3.5 pt-3 pb-2">
        <StageDot stage={stage} />
        <h2 className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">{stage.name}</h2>
        <span className="num text-xs text-ink-3">{count}</span>
      </header>
      <p className="num border-b border-line px-3.5 pb-2.5 text-xs text-ink-2">{format.money(sum)}</p>
      <div tabIndex={0} className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
        {live.status === 'error' ? (
          <ErrorState message={live.error ?? ''} onRetry={live.retry} />
        ) : live.status === 'cargando' ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
        ) : leads.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-ink-3">Arrastrá aquí los leads que lleguen a {stage.name.toLowerCase()}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {leads.map((l) => (
              <Card key={l.id} lead={l} stages={stages} now={now} editable={allowed('lead.editar')} onOpen={() => onOpen(l.id)} onMove={(id) => onMove(l, id)} />
            ))}
          </ul>
        )}
        {live.more && (
          <Button size="sm" variant="ghost" className="mt-2 w-full" onClick={() => setLimit((n) => n + PAGE)}>
            Ver más
          </Button>
        )}
      </div>
    </section>
  );
}

export default function PipelinePage() {
  const { tenant, me, members, allowed } = useWorkspace();
  const now = useNow(60_000);
  const [ownerId, setOwner] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [dragging, setDragging] = useState<Lead | null>(null);
  const [moves, setMoves] = useState<Record<string, { lead: Lead; to: string }>>({});
  const mover = useMoveLead({
    onStart: (lead, to) => setMoves((m) => ({ ...m, [lead.id]: { lead, to } })),
    onEnd: (lead) =>
      setMoves((m) => {
        const next = { ...m };
        delete next[lead.id];
        return next;
      }),
  });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: byStage,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
      scrollBehavior: 'auto',
    }),
  );
  const list = useMemo(() => Object.values(moves), [moves]);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const lead = active.data.current?.lead as Lead | undefined;
    if (lead && over) mover.move(lead, String(over.id));
  };

  return (
    <Page
      title="Pipeline"
      fill
      actions={
        <>
          {allowed('chat.asignar') && (
            <Select aria-label="Responsable" className="!h-8 !w-auto max-w-44" placeholder="Todos" value={ownerId} onChange={(e) => setOwner(e.target.value)} options={members.filter((m) => m.role !== 'lectura').map((m) => ({ value: m.id, label: m.id === me.id ? `${m.name} (vos)` : m.name }))} />
          )}
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setCreating(true)}>
            Nuevo lead
          </Button>
        </>
      }
    >
      <DndContext
        sensors={sensors}
        onDragStart={(e) => setDragging((e.active.data.current?.lead as Lead) ?? null)}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          screenReaderInstructions: { draggable: 'Enter abre la ficha. Espacio toma la tarjeta, las flechas izquierda y derecha la cambian de etapa y espacio la suelta.' },
          announcements: {
            onDragStart: () => 'Tarjeta tomada',
            onDragOver: ({ over }) => (over ? `Sobre ${tenant.stages.find((s) => s.id === over.id)?.name ?? ''}` : 'Fuera de las etapas'),
            onDragEnd: ({ over }) => (over ? `Soltada en ${tenant.stages.find((s) => s.id === over.id)?.name ?? ''}` : 'Movimiento cancelado'),
            onDragCancel: () => 'Movimiento cancelado',
          },
        }}
      >
        <div tabIndex={0} className="scroll-thin flex h-full snap-x snap-proximity gap-3 overflow-x-auto p-3 md:p-4">
          {tenant.stages.map((s) => (
            <Column
              key={`${s.id}-${ownerId}`}
              stage={s}
              stages={tenant.stages}
              ownerId={ownerId || null}
              moved={list.filter((m) => m.to === s.id).map((m) => m.lead)}
              hidden={new Set(list.filter((m) => m.to !== s.id).map((m) => m.lead.id))}
              now={now}
              onOpen={setSelected}
              onMove={mover.move}
            />
          ))}
        </div>
        <DragOverlay>
          {dragging && (
            <div className="w-[16.5rem] rotate-2 rounded-xl border border-lime-text bg-raised p-3 shadow-pop">
              <CardBody lead={dragging} now={now} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      <Sheet open={selected !== null} onClose={() => setSelected(null)} title="Ficha del lead">
        {selected && <LeadPanel key={selected} leadId={selected} onDeleted={() => setSelected(null)} />}
      </Sheet>
      {creating && <LeadForm lead={null} onClose={() => setCreating(false)} onSaved={setSelected} />}
      {mover.dialog}
    </Page>
  );
}
