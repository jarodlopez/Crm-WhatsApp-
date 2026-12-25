'use client';

import { Pencil, Plus, Trash2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { Button, IconButton } from '@/components/ui/button';
import { Empty, ErrorState, Notice, SkeletonRows } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/form';
import { Confirm, Dialog } from '@/components/ui/overlay';
import { SOURCE_LABEL } from '@/shared/labels';
import { segments } from '@/shared/queries';
import { emptyFilters } from '@/shared/segments';
import type { Segment, SegmentFilters } from '@/shared/types';
import { AudienceSummary, FilterEditor, usePreview } from './filters';

/** Los filtros en una frase, para reconocer el segmento sin abrirlo */
export function useFilterSummary() {
  const { tenant, teamOf, memberOf, format } = useWorkspace();
  return (f: SegmentFilters): string => {
    const names = (ids: string[], find: (id: string) => string | undefined) => ids.map((id) => find(id) ?? 'eliminado').join(', ');
    const parts = [
      f.stageIds.length > 0 && `en ${names(f.stageIds, (id) => tenant.stages.find((s) => s.id === id)?.name)}`,
      f.tagIds.length > 0 && `con etiqueta ${names(f.tagIds, (id) => tenant.tags.find((t) => t.id === id)?.name)}`,
      f.sources.length > 0 && `con origen ${f.sources.map((s) => SOURCE_LABEL[s]).join(', ')}`,
      f.teamIds.length > 0 && `de ${names(f.teamIds, (id) => teamOf(id)?.name)}`,
      f.ownerIds.length > 0 && `a cargo de ${names(f.ownerIds, (id) => memberOf(id)?.name)}`,
      f.cities.length > 0 && `de ${f.cities.join(', ')}`,
      f.interestContains && `interesados en “${f.interestContains}”`,
      f.createdFrom && `creados desde el ${format.day(f.createdFrom)}`,
      f.createdTo && `creados hasta el ${format.day(f.createdTo)}`,
      f.inactiveDays && `sin actividad hace ${f.inactiveDays} días`,
      f.valueMin !== null && `con valor desde ${format.money(f.valueMin)}`,
      f.valueMax !== null && `con valor hasta ${format.money(f.valueMax)}`,
    ].filter(Boolean);
    return parts.length > 0 ? `Leads ${parts.join('; ')}` : 'Todos los leads';
  };
}

function SegmentForm({ segment, onClose }: { segment: Segment | null; onClose: () => void }) {
  const { api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [name, setName] = useState(segment?.name ?? '');
  const [filters, setFilters] = useState(segment?.filters ?? emptyFilters());
  const audience = usePreview(filters);
  const save = () =>
    run(async () => {
      await api.send(segment ? 'PUT' : 'POST', segment ? `segmentos/${segment.id}` : 'segmentos', { name, filters });
      onClose();
    }, 'Segmento guardado');
  return (
    <Dialog
      open
      onClose={onClose}
      title={segment ? 'Editar segmento' : 'Nuevo segmento'}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={pending} disabled={name.trim() === ''} onClick={() => void save()}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <Notice tone="error">{error.message}</Notice>}
        <Field label="Nombre" error={field('name')}>
          {(p) => <Input {...p} autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Interesados en ortodoncia" />}
        </Field>
        <FilterEditor value={filters} onChange={setFilters} />
        <AudienceSummary state={audience} />
      </div>
    </Dialog>
  );
}

export function SegmentsTab() {
  const { tenant, api, allowed, format } = useWorkspace();
  const live = useLive<Segment>(tenant.id, segments());
  const { run } = useAction();
  const summary = useFilterSummary();
  const [editing, setEditing] = useState<Segment | 'nuevo' | null>(null);
  const [deleting, setDeleting] = useState<Segment | null>(null);
  const manage = allowed('campana.gestionar');

  if (live.status === 'error') return <ErrorState message={live.error ?? ''} onRetry={live.retry} />;
  if (live.status === 'cargando') return <SkeletonRows />;
  return (
    <div className="flex flex-col gap-4">
      {manage && (
        <Button size="sm" variant="primary" icon={Plus} className="self-end" onClick={() => setEditing('nuevo')}>
          Nuevo segmento
        </Button>
      )}
      {live.data.length === 0 ? (
        <Empty icon={UsersRound} title="Todavía no hay segmentos">
          Guardá un grupo de leads para reutilizarlo en tus campañas.
        </Empty>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-line bg-panel">
          {live.data.map((s) => (
            <li key={s.id} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{s.name}</p>
                <p className="mt-0.5 text-[0.8125rem] text-ink-2">{summary(s.filters)}</p>
                <p className="mt-0.5 text-xs text-ink-3">
                  {s.lastCount !== null && `${s.lastCount === 1 ? '1 persona' : `${format.number(s.lastCount)} personas`} al guardarlo. `}
                  Se recalcula en cada campaña.
                </p>
              </div>
              {manage && (
                <>
                  <IconButton label={`Editar ${s.name}`} icon={Pencil} size="sm" onClick={() => setEditing(s)} />
                  <IconButton label={`Borrar ${s.name}`} icon={Trash2} size="sm" onClick={() => setDeleting(s)} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <SegmentForm segment={editing === 'nuevo' ? null : editing} onClose={() => setEditing(null)} />}
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Borrar segmento"
        description="Las campañas que ya lo usaron conservan sus datos."
        action="Borrar"
        danger
        onConfirm={() => run(() => api.send('DELETE', `segmentos/${deleting!.id}`), 'Segmento borrado')}
      />
    </div>
  );
}
