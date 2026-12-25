'use client';

import clsx from 'clsx';
import { Copy, Download, FileUp, GitMerge, Plus, SearchX, Users } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useAction } from '@/client/action';
import { errorText } from '@/client/api';
import { useNow } from '@/client/clock';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { ImportDialog } from '@/components/leads/import-dialog';
import { LeadForm } from '@/components/leads/lead-form';
import { LeadPanel } from '@/components/leads/lead-panel';
import { StageDot } from '@/components/leads/stage';
import { Page } from '@/components/shell/page';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Empty, ErrorState, PageLoading, SkeletonRows } from '@/components/ui/feedback';
import { SearchInput, Select } from '@/components/ui/form';
import { Confirm, Sheet, Tabs } from '@/components/ui/overlay';
import { SOURCE_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';
import { leadList, type LeadSort } from '@/shared/queries';
import type { Lead } from '@/shared/types';

function LeadTable({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  const { tenant, format } = useWorkspace();
  const now = useNow(60_000);
  const stageOf = (id: string) => tenant.stages.find((s) => s.id === id);
  return (
    <>
      <table className="hidden w-full text-left text-[0.8125rem] md:table">
        <thead className="sticky top-0 z-10 bg-panel text-xs text-ink-3">
          <tr className="border-b border-line">
            {['Cliente', 'Etapa', 'Interés', 'Origen', 'Responsable'].map((h) => (
              <th key={h} scope="col" className="px-3 py-2.5 font-medium first:pl-6">
                {h}
              </th>
            ))}
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Valor
            </th>
            <th scope="col" className="py-2.5 pr-6 pl-3 text-right font-medium">
              Actividad
            </th>
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => {
            const stage = stageOf(l.stageId);
            return (
              <tr key={l.id} onClick={() => onOpen(l.id)} className="cursor-pointer border-b border-line hover:bg-raised">
                <td className="py-2.5 pr-3 pl-6">
                  <span className="flex items-center gap-3">
                    <Avatar name={l.name} seed={l.id} size={32} />
                    <span className="min-w-0">
                      <button type="button" className="block max-w-56 truncate text-left text-sm font-medium hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(l.id); }}>
                        {l.name}
                      </button>
                      <span className="num block text-xs text-ink-3">{l.phone ? formatPhone(l.phone) : l.email || 'Sin teléfono'}</span>
                    </span>
                  </span>
                </td>
                <td className="px-3">
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <StageDot stage={stage} />
                    {stage?.name ?? '—'}
                  </span>
                </td>
                <td className="max-w-44 truncate px-3 text-ink-2">{l.interest || '—'}</td>
                <td className="max-w-44 truncate px-3 text-ink-2" title={l.ad?.title}>
                  {SOURCE_LABEL[l.source]}
                </td>
                <td className="max-w-40 truncate px-3 text-ink-2">{l.ownerName ?? 'Sin asignar'}</td>
                <td className="num px-3 text-right">{format.money(l.value)}</td>
                <td className="num py-2.5 pr-6 pl-3 text-right whitespace-nowrap text-ink-3">{format.short(l.lastActivityAt, now)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul className="md:hidden">
        {leads.map((l) => {
          const stage = stageOf(l.stageId);
          return (
            <li key={l.id}>
              <button type="button" onClick={() => onOpen(l.id)} className="flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left hover:bg-raised">
                <Avatar name={l.name} seed={l.id} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-medium">{l.name}</span>
                    <span className="num shrink-0 text-[0.8125rem]">{format.money(l.value)}</span>
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                    <StageDot stage={stage} />
                    <span className="truncate">
                      {stage?.name} · {l.interest || SOURCE_LABEL[l.source]}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

interface Group {
  key: string;
  leads: Lead[];
}

function Duplicates({ onOpen }: { onOpen: (id: string) => void }) {
  const { api, format } = useWorkspace();
  const { run } = useAction();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keep, setKeep] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState<{ keep: Lead; merge: Lead } | null>(null);

  const load = useCallback(() => {
    api
      .send<{ groups: Group[] }>('GET', 'leads/duplicados')
      .then((r) => {
        setGroups(r.groups);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  }, [api]);
  useEffect(load, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!groups) return <SkeletonRows rows={4} />;
  if (groups.length === 0) {
    return (
      <Empty icon={Copy} title="No hay duplicados">
        Comparamos teléfono y correo cada vez que entra o cambia un lead.
      </Empty>
    );
  }
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-5">
      <p className="text-sm text-ink-2">Elegí la ficha que se queda. Hereda los datos que le falten, los chats, las tareas y el historial.</p>
      {groups.map((g) => {
        const chosen = keep[g.key] ?? g.leads[0]!.id;
        const main = g.leads.find((l) => l.id === chosen)!;
        const other = g.leads.find((l) => l.id !== chosen)!;
        return (
          <section key={g.key} className="rounded-2xl border border-line bg-panel p-4">
            <div role="radiogroup" aria-label="Ficha que se queda" className="grid gap-3 sm:grid-cols-2">
              {g.leads.map((l) => (
                <label key={l.id} className={clsx('cursor-pointer rounded-xl border p-3', l.id === chosen ? 'border-lime-text bg-lime-soft' : 'border-line hover:bg-hover')}>
                  <span className="flex items-center gap-2.5">
                    <input type="radio" name={g.key} checked={l.id === chosen} onChange={() => setKeep({ ...keep, [g.key]: l.id })} className="accent-lime" />
                    <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                    <button type="button" onClick={() => onOpen(l.id)} className="text-xs font-medium text-lime-text hover:underline">
                      Ver ficha
                    </button>
                  </span>
                  <span className="mt-1.5 block text-xs text-ink-2">
                    {l.phone ? formatPhone(l.phone) : 'Sin teléfono'} · {l.email || 'sin correo'}
                  </span>
                  <span className="block text-xs text-ink-3">
                    {SOURCE_LABEL[l.source]} · {format.day(l.createdAt)} · {l.ownerName ?? 'Sin asignar'}
                  </span>
                </label>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <Button size="sm" variant="primary" icon={GitMerge} onClick={() => setAsk({ keep: main, merge: other })}>
                Unir fichas
              </Button>
            </div>
          </section>
        );
      })}
      <Confirm
        open={ask !== null}
        onClose={() => setAsk(null)}
        title="Unir fichas"
        description={ask ? `Se queda la ficha de ${ask.keep.name}, creada el ${format.day(ask.keep.createdAt)}. La otra desaparece y no se puede separar después.` : ''}
        action="Unir"
        onConfirm={async () => {
          const done = await run(() => api.send('POST', 'leads/fusionar', { keepId: ask!.keep.id, mergeId: ask!.merge.id }), 'Fichas unidas');
          if (done) load();
          return done;
        }}
      />
    </div>
  );
}

function Leads() {
  const { tenant, me, members, allowed, api } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const selected = params.get('id');
  const view = params.get('vista') === 'duplicados' && allowed('lead.fusionar') ? 'duplicados' : 'todos';
  const [stageId, setStage] = useState('');
  const [ownerId, setOwner] = useState('');
  const [sort, setSort] = useState<LeadSort>('recientes');
  const [limit, setLimit] = useState(50);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ q: string; leads: Lead[]; error: string | null } | null>(null);
  const [dialog, setDialog] = useState<'nuevo' | 'importar' | null>(null);
  const { run, pending } = useAction();

  const q = query.trim();
  const searching = q.length >= 2;
  useEffect(() => {
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      api
        .send<{ leads: Lead[] }>('GET', `leads/buscar?q=${encodeURIComponent(q)}`)
        .then((r) => setFound({ q, leads: r.leads, error: null }))
        .catch((e) => setFound({ q, leads: [], error: errorText(e) }));
    }, 300);
    return () => clearTimeout(timer);
  }, [q, api]);

  const live = useLive<Lead>(tenant.id, view === 'todos' && !searching ? leadList(me, { stageId, ownerId, sort }, limit) : null);
  const go = (next: { id?: string | null; vista?: string }) => {
    const search = new URLSearchParams();
    const vista = next.vista ?? view;
    if (vista !== 'todos') search.set('vista', vista);
    if (next.id) search.set('id', next.id);
    router.replace(`/leads${search.size > 0 ? `?${search}` : ''}`, { scroll: false });
  };
  const filter = (apply: () => void) => {
    apply();
    setLimit(50);
  };

  const leads = searching ? (found?.q === q ? found.leads : []) : live.data;
  const loading = searching ? found?.q !== q : live.status === 'cargando';
  const error = searching ? (found?.q === q ? found.error : null) : live.error;

  return (
    <Page
      title="Leads"
      fill
      actions={
        <>
          {allowed('lead.exportar') && (
            <Button size="sm" icon={Download} loading={pending} onClick={() => void run(() => api.download('leads/exportar'), 'Archivo descargado')}>
              <span className="max-sm:sr-only">Exportar</span>
            </Button>
          )}
          {allowed('lead.importar') && (
            <Button size="sm" icon={FileUp} onClick={() => setDialog('importar')}>
              <span className="max-sm:sr-only">Importar</span>
            </Button>
          )}
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setDialog('nuevo')}>
            Nuevo lead
          </Button>
        </>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        {allowed('lead.fusionar') && (
          <Tabs
            label="Vistas de leads"
            value={view}
            onChange={(v) => go({ vista: v, id: null })}
            tabs={[
              { value: 'todos', label: 'Todos' },
              { value: 'duplicados', label: 'Duplicados' },
            ]}
            className="shrink-0 bg-panel md:px-3"
          />
        )}
        {view === 'duplicados' ? (
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            <Duplicates onOpen={(id) => go({ id })} />
          </div>
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap gap-2 border-b border-line bg-panel px-4 py-2.5 md:px-6">
              <SearchInput label="Buscar nombre, teléfono o correo" value={query} onChange={setQuery} className="w-full sm:w-72" />
              <Select aria-label="Etapa" className="!h-9 !w-auto max-w-44" placeholder="Todas las etapas" value={stageId} disabled={searching} onChange={(e) => filter(() => setStage(e.target.value))} options={tenant.stages.map((s) => ({ value: s.id, label: s.name }))} />
              {allowed('chat.asignar') && (
                <Select aria-label="Responsable" className="!h-9 !w-auto max-w-44" placeholder="Todos los responsables" value={ownerId} disabled={searching} onChange={(e) => filter(() => setOwner(e.target.value))} options={members.filter((m) => m.role !== 'lectura').map((m) => ({ value: m.id, label: m.name }))} />
              )}
              <Select aria-label="Orden" className="!h-9 !w-auto" value={sort} disabled={searching} onChange={(e) => filter(() => setSort(e.target.value as LeadSort))} options={[{ value: 'recientes', label: 'Más nuevos' }, { value: 'actividad', label: 'Última actividad' }, { value: 'valor', label: 'Mayor valor' }]} />
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
              {error ? (
                <ErrorState message={error} onRetry={searching ? undefined : live.retry} />
              ) : loading ? (
                <SkeletonRows rows={8} />
              ) : leads.length === 0 ? (
                searching ? (
                  <Empty icon={SearchX} title="Sin resultados">
                    Probá con el nombre, el correo o los últimos dígitos del teléfono.
                  </Empty>
                ) : (
                  <Empty icon={Users} title={stageId || ownerId ? 'Ningún lead con esos filtros' : 'Todavía no hay leads'} action={<Button size="sm" onClick={() => setDialog('nuevo')}>Crear lead</Button>}>
                    Quien te escriba por WhatsApp aparece aquí solo.
                  </Empty>
                )
              ) : (
                <>
                  <LeadTable leads={leads} onOpen={(id) => go({ id })} />
                  {!searching && live.more && (
                    <div className="flex justify-center p-5">
                      <Button size="sm" onClick={() => setLimit((n) => n + 50)}>
                        Ver más leads
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
      <Sheet open={selected !== null} onClose={() => go({ id: null })} title="Ficha del lead">
        {selected && <LeadPanel key={selected} leadId={selected} onDeleted={() => go({ id: null })} />}
      </Sheet>
      {dialog === 'nuevo' && <LeadForm lead={null} onClose={() => setDialog(null)} onSaved={(id) => go({ id })} />}
      {dialog === 'importar' && <ImportDialog onClose={() => setDialog(null)} />}
    </Page>
  );
}

export default function LeadsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Leads />
    </Suspense>
  );
}
