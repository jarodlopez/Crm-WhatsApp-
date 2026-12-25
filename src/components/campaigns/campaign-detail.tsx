'use client';

import clsx from 'clsx';
import { ArrowLeft, Ban, Download, Pause, Pencil, Play, Rocket, Trash2, UsersRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { Section } from '@/components/shell/page';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, ErrorState, Notice, SkeletonRows } from '@/components/ui/feedback';
import { Select } from '@/components/ui/form';
import { Confirm } from '@/components/ui/overlay';
import { pct } from '@/shared/campaigns';
import { CAMPAIGN_STATUS_LABEL, RECIPIENT_LABEL, TEMPLATE_CATEGORY_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';
import { recipients } from '@/shared/queries';
import type { Campaign, CampaignRecipient, CampaignStatus, RecipientStatus } from '@/shared/types';
import { useFilterSummary } from './segments';

export const CAMPAIGN_COLOR: Record<CampaignStatus, string> = {
  borrador: 'gris',
  programada: 'azul',
  enviando: 'lima',
  pausada: 'naranja',
  terminada: 'verde',
  cancelada: 'gris',
};

type Action = 'lanzar' | 'pausar' | 'reanudar' | 'cancelar';
const DONE: Record<Action, string> = {
  lanzar: 'Campaña en marcha',
  pausar: 'Campaña en pausa',
  reanudar: 'La campaña sigue enviando',
  cancelar: 'Campaña cancelada',
};

function Step({ label, value, total, hint }: { label: string; value: number; total: number; hint?: string }) {
  const { format } = useWorkspace();
  const share = pct(value, total);
  return (
    <li className="grid grid-cols-[7.5rem_1fr_6.5rem] items-center gap-3 py-1.5 text-[0.8125rem]">
      <span className="truncate text-ink-2" title={hint}>
        {label}
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-hover">
        <span className="block h-full rounded-full bg-[var(--chart-1)] transition-[width]" style={{ width: `${Math.min(100, share)}%` }} />
      </span>
      <span className="num text-right">
        {format.number(value)} <span className="text-ink-3">{format.number(share, 0)} %</span>
      </span>
    </li>
  );
}

export function CampaignDetail({ campaign, onBack, onEdit }: { campaign: Campaign; onBack: () => void; onEdit: () => void }) {
  const { tenant, api, allowed, format, channelOf, teamOf } = useWorkspace();
  const router = useRouter();
  const { run, pending } = useAction();
  const summary = useFilterSummary();
  const [status, setStatus] = useState('');
  const [limit, setLimit] = useState(50);
  const [ask, setAsk] = useState<'lanzar' | 'cancelar' | 'borrar' | null>(null);
  const live = useLive<CampaignRecipient>(tenant.id, campaign.startedAt ? recipients(campaign.id, status || null, limit) : null);
  const s = campaign.stats;
  const manage = allowed('campana.gestionar');
  const act = (action: Action) => run(() => api.send('POST', `campanas/${campaign.id}/accion`, { action }), DONE[action]);
  const pendingCount = Math.max(0, s.audiencia - s.enviados - s.fallidos);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <IconButton label="Volver a campañas" icon={ArrowLeft} onClick={onBack} />
        <h2 className="min-w-0 truncate text-lg font-semibold">{campaign.name}</h2>
        <Chip color={CAMPAIGN_COLOR[campaign.status]}>{CAMPAIGN_STATUS_LABEL[campaign.status]}</Chip>
        <div className="ml-auto flex flex-wrap gap-2">
          {manage && campaign.status === 'borrador' && (
            <>
              <Button size="sm" icon={Pencil} onClick={onEdit}>
                Editar
              </Button>
              <Button size="sm" variant="primary" icon={Rocket} onClick={() => setAsk('lanzar')}>
                {campaign.scheduledAt ? 'Programar' : 'Enviar'}
              </Button>
            </>
          )}
          {manage && (campaign.status === 'enviando' || campaign.status === 'programada') && (
            <Button size="sm" icon={Pause} loading={pending} onClick={() => void act('pausar')}>
              Pausar
            </Button>
          )}
          {manage && campaign.status === 'pausada' && (
            <Button size="sm" variant="primary" icon={Play} loading={pending} onClick={() => void act('reanudar')}>
              Reanudar
            </Button>
          )}
          {manage && ['enviando', 'programada', 'pausada'].includes(campaign.status) && (
            <Button size="sm" variant="danger" icon={Ban} onClick={() => setAsk('cancelar')}>
              Cancelar
            </Button>
          )}
          {campaign.startedAt && (
            <Button size="sm" icon={Download} loading={pending} onClick={() => void run(() => api.download(`campanas/${campaign.id}/exportar`), 'Archivo descargado')}>
              Exportar
            </Button>
          )}
          {manage && ['borrador', 'terminada', 'cancelada'].includes(campaign.status) && <IconButton label="Borrar campaña" icon={Trash2} onClick={() => setAsk('borrar')} />}
        </div>
      </div>
      {campaign.note && campaign.status !== 'terminada' && <Notice tone={campaign.status === 'pausada' ? 'aviso' : 'info'}>{campaign.note}</Notice>}

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <Section title="Resultados" description={campaign.startedAt ? `Desde el ${format.dayTime(campaign.startedAt)}` : 'Aparecen cuando empiece el envío'}>
          <ul>
            <Step label="Enviados" value={s.enviados} total={s.audiencia} />
            <Step label="Entregados" value={s.entregados} total={s.enviados} hint="Sobre los enviados" />
            <Step label="Leídos" value={s.leidos} total={s.entregados} hint="Sobre los entregados. No cuenta a quien ocultó la lectura" />
            <Step label="Respondieron" value={s.respondidos} total={s.entregados} hint="Sobre los entregados" />
            <Step label="Compraron" value={s.convertidos} total={s.entregados} hint="Pasaron a una etapa ganada después de recibirla" />
          </ul>
          <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
            {[
              ['Costo estimado', `US$ ${format.number(s.costo, 2)}`],
              ['Ventas', format.money(s.ingresos)],
              ['Se dieron de baja', format.number(s.bajas)],
              ['Fallaron', format.number(s.fallidos)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-ink-3">{label}</dt>
                <dd className="mt-0.5 text-lg font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </Section>
        <Section title="Detalle">
          <dl className="flex flex-col gap-3 text-[0.8125rem]">
            {[
              ['A quién', `${campaign.segmentName}. ${summary(campaign.filters)}`],
              ['Personas', campaign.startedAt || campaign.status === 'programada' ? `${format.number(s.audiencia)}. Quedaron fuera ${format.number(s.sinConsentimiento)} sin consentimiento` : 'Se calculan al enviar'],
              ['Plantilla', `${campaign.templateName.replaceAll('_', ' ')} (${TEMPLATE_CATEGORY_LABEL[campaign.category]})`],
              ['Sale desde', channelOf(campaign.channelId)?.name ?? 'Número eliminado'],
              ['Atiende', teamOf(campaign.teamId)?.name ?? 'Equipo eliminado'],
              ['Programada', campaign.scheduledAt ? format.dayTime(campaign.scheduledAt) : 'Apenas se envíe'],
              ['Creó', `${campaign.createdByName}, ${format.day(campaign.createdAt)}`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-ink-3">{label}</dt>
                <dd className="mt-0.5">{value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>

      {campaign.startedAt && (
        <Section
          title="Personas"
          description={pendingCount > 0 ? `${format.number(pendingCount)} en cola` : undefined}
          action={
            <Select
              aria-label="Estado"
              className="!h-8 !w-auto"
              placeholder="Todos los estados"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setLimit(50);
              }}
              options={(['pendiente', 'enviado', 'entregado', 'leido', 'fallido'] as RecipientStatus[]).map((v) => ({ value: v, label: RECIPIENT_LABEL[v] }))}
            />
          }
        >
          {live.status === 'error' ? (
            <ErrorState message={live.error ?? ''} onRetry={live.retry} />
          ) : live.status === 'cargando' ? (
            <SkeletonRows rows={5} />
          ) : live.data.length === 0 ? (
            <Empty icon={UsersRound} title="Nadie en ese estado" />
          ) : (
            <ul className="-mx-1">
              {live.data.map((r) => (
                <li key={r.id} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    onClick={() => router.push(r.repliedAt && r.conversationId ? `/bandeja?c=${r.conversationId}` : `/leads?id=${r.leadId}`)}
                    className="flex w-full items-center gap-3 px-1 py-2 text-left hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.name}</span>
                      <span className="num block truncate text-xs text-ink-3">{r.phone ? formatPhone(r.phone) : 'Sin teléfono'}</span>
                    </span>
                    {r.repliedAt && <Chip color="lima">Respondió</Chip>}
                    {r.convertedAt && <Chip color="verde">Compró</Chip>}
                    {r.optedOut && <Chip color="rojo">Baja</Chip>}
                    <span className={clsx('max-w-[45%] truncate text-right text-xs', r.status === 'fallido' ? 'text-bad' : 'text-ink-3')} title={r.error?.message}>
                      {r.status === 'fallido' ? (r.error?.message ?? RECIPIENT_LABEL.fallido) : RECIPIENT_LABEL[r.status]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {live.more && (
            <Button size="sm" variant="ghost" className="mt-2 w-full" onClick={() => setLimit((n) => n + 50)}>
              Ver más
            </Button>
          )}
        </Section>
      )}

      <Confirm
        open={ask === 'lanzar'}
        onClose={() => setAsk(null)}
        title={campaign.scheduledAt ? 'Programar campaña' : 'Enviar campaña'}
        description="Calculamos de nuevo a quién le llega y solo entran personas que aceptaron recibir mensajes. Podés pausarla mientras se envía."
        action={campaign.scheduledAt ? 'Programar' : 'Enviar'}
        onConfirm={() => act('lanzar')}
      />
      <Confirm
        open={ask === 'cancelar'}
        onClose={() => setAsk(null)}
        title="Cancelar campaña"
        description="Lo que falta no se envía y no se puede reanudar. Los mensajes que ya salieron no se pueden retirar."
        action="Cancelar campaña"
        danger
        onConfirm={() => act('cancelar')}
      />
      <Confirm
        open={ask === 'borrar'}
        onClose={() => setAsk(null)}
        title="Borrar campaña"
        description="Se pierden sus resultados por persona. Los chats y las ventas se conservan."
        action="Borrar"
        danger
        onConfirm={async () => {
          const done = await run(() => api.send('DELETE', `campanas/${campaign.id}`), 'Campaña borrada');
          if (done) onBack();
          return done;
        }}
      />
    </div>
  );
}
