'use client';

import { Megaphone, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useLive, useLiveDoc } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { CampaignDetail, CAMPAIGN_COLOR } from '@/components/campaigns/campaign-detail';
import { CampaignForm } from '@/components/campaigns/campaign-form';
import { SegmentsTab } from '@/components/campaigns/segments';
import { TemplatesTab } from '@/components/campaigns/templates';
import { Page } from '@/components/shell/page';
import { Button } from '@/components/ui/button';
import { Chip, Empty, ErrorState, PageLoading, SkeletonRows } from '@/components/ui/feedback';
import { Tabs } from '@/components/ui/overlay';
import { pct } from '@/shared/campaigns';
import { CAMPAIGN_STATUS_LABEL } from '@/shared/labels';
import { campaigns } from '@/shared/queries';
import type { Campaign } from '@/shared/types';

const VIEWS = ['campanas', 'plantillas', 'segmentos'] as const;

function CampaignList({ onOpen, onCreate }: { onOpen: (id: string) => void; onCreate: () => void }) {
  const { tenant, format, allowed } = useWorkspace();
  const [limit, setLimit] = useState(30);
  const live = useLive<Campaign>(tenant.id, campaigns(limit));
  if (live.status === 'error') return <ErrorState message={live.error ?? ''} onRetry={live.retry} />;
  if (live.status === 'cargando') return <SkeletonRows />;
  if (live.data.length === 0) {
    return (
      <Empty icon={Megaphone} title="Todavía no hay campañas" action={allowed('campana.gestionar') ? <Button size="sm" onClick={onCreate}>Crear campaña</Button> : undefined}>
        Escribiles a muchas personas a la vez con una plantilla aprobada. Solo les llega a quienes aceptaron.
      </Empty>
    );
  }
  return (
    <>
      <ul className="overflow-hidden rounded-2xl border border-line bg-panel">
        {live.data.map((c) => {
          const when = c.startedAt ?? c.scheduledAt;
          return (
            <li key={c.id} className="border-b border-line last:border-0">
              <button type="button" onClick={() => onOpen(c.id)} className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3.5 text-left hover:bg-hover">
                <span className="min-w-0 flex-[1_1_16rem]">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{c.name}</span>
                    <Chip color={CAMPAIGN_COLOR[c.status]}>{CAMPAIGN_STATUS_LABEL[c.status]}</Chip>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-ink-3">
                    {c.segmentName}
                    {when ? ` · ${format.dayTime(when)}` : ''}
                  </span>
                </span>
                {c.startedAt && (
                  <span className="grid flex-[0_1_24rem] grid-cols-4 gap-3 text-right">
                    {[
                      ['Enviados', format.number(c.stats.enviados)],
                      ['Leídos', `${format.number(pct(c.stats.leidos, c.stats.entregados))} %`],
                      ['Respuestas', `${format.number(pct(c.stats.respondidos, c.stats.entregados))} %`],
                      ['Ventas', format.money(c.stats.ingresos)],
                    ].map(([label, value]) => (
                      <span key={label}>
                        <span className="block text-2xs text-ink-3">{label}</span>
                        <span className="num block text-[0.8125rem] font-medium">{value}</span>
                      </span>
                    ))}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {live.more && (
        <div className="flex justify-center p-5">
          <Button size="sm" onClick={() => setLimit((n) => n + 30)}>
            Ver más
          </Button>
        </div>
      )}
    </>
  );
}

function OneCampaign({ id, onBack, onEdit }: { id: string; onBack: () => void; onEdit: (campaign: Campaign) => void }) {
  const { tenant } = useWorkspace();
  const doc = useLiveDoc<Campaign>(`tenants/${tenant.id}/campaigns/${id}`);
  if (doc.status === 'cargando') return <SkeletonRows />;
  if (doc.status === 'error') return <ErrorState message={doc.error ?? ''} />;
  if (!doc.data) return <Empty icon={Megaphone} title="Esta campaña ya no existe" action={<Button size="sm" onClick={onBack}>Volver</Button>} />;
  return <CampaignDetail campaign={doc.data} onBack={onBack} onEdit={() => onEdit(doc.data!)} />;
}

function Campaigns() {
  const { allowed } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get('id');
  const view = VIEWS.find((v) => v === params.get('vista')) ?? 'campanas';
  const [form, setForm] = useState<Campaign | 'nueva' | null>(null);
  const open = (next: string) => router.push(`/campanas?id=${next}`, { scroll: false });

  return (
    <Page
      title="Campañas"
      actions={
        allowed('campana.gestionar') && (
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setForm('nueva')}>
            Nueva campaña
          </Button>
        )
      }
    >
      {id ? (
        <OneCampaign key={id} id={id} onBack={() => router.push('/campanas', { scroll: false })} onEdit={setForm} />
      ) : (
        <div className="flex flex-col gap-5">
          <Tabs
            label="Secciones de campañas"
            value={view}
            onChange={(v) => router.replace(v === 'campanas' ? '/campanas' : `/campanas?vista=${v}`, { scroll: false })}
            tabs={[
              { value: 'campanas', label: 'Campañas' },
              { value: 'plantillas', label: 'Plantillas' },
              { value: 'segmentos', label: 'Segmentos' },
            ]}
            className="!px-0"
          />
          {view === 'plantillas' ? <TemplatesTab /> : view === 'segmentos' ? <SegmentsTab /> : <CampaignList onOpen={open} onCreate={() => setForm('nueva')} />}
        </div>
      )}
      {form && <CampaignForm campaign={form === 'nueva' ? null : form} onClose={() => setForm(null)} onSaved={open} />}
    </Page>
  );
}

export default function CampaignsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Campaigns />
    </Suspense>
  );
}
