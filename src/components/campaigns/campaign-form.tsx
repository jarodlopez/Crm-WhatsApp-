'use client';

import { useState } from 'react';
import { useAction } from '@/client/action';
import { now } from '@/client/clock';
import { fromLocalInput, toLocalInput } from '@/client/format';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { TemplatePreview } from '@/components/inbox/dialogs';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Field, Input, Segmented, Select } from '@/components/ui/form';
import { Confirm, Dialog } from '@/components/ui/overlay';
import { TEMPLATE_CATEGORY_LABEL } from '@/shared/labels';
import { segments, templates } from '@/shared/queries';
import { emptyFilters } from '@/shared/segments';
import { HOUR } from '@/shared/time';
import type { Campaign, MessageTemplate, Segment } from '@/shared/types';
import { AudienceSummary, FilterEditor, usePreview } from './filters';
import { exampleOf, VariableEditor } from './templates';

export function CampaignForm({ campaign, onClose, onSaved }: { campaign: Campaign | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { tenant, channels, teams, format, api } = useWorkspace();
  const allTemplates = useLive<MessageTemplate>(tenant.id, templates());
  const allSegments = useLive<Segment>(tenant.id, segments());
  const { run, pending, error, field } = useAction({ quiet: true });
  const usable = channels.filter((c) => c.active);
  const [form, setForm] = useState(() => ({
    name: campaign?.name ?? '',
    channelId: campaign?.channelId ?? usable[0]?.id ?? '',
    templateId: campaign?.templateId ?? '',
    segmentId: campaign?.segmentId ?? '',
    filters: campaign?.filters ?? emptyFilters(),
    variables: campaign?.variables ?? [],
    teamId: campaign?.teamId ?? tenant.defaultTeamId,
    when: (campaign?.scheduledAt ? 'fecha' : 'ahora') as 'ahora' | 'fecha',
    at: toLocalInput(campaign?.scheduledAt ?? Math.ceil((now() + 2 * HOUR) / HOUR) * HOUR, tenant.timezone),
  }));
  const [confirm, setConfirm] = useState(false);
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const audience = usePreview(form.filters);
  const options = allTemplates.data.filter((t) => t.channelId === form.channelId && t.status === 'aprobada');
  const template = allTemplates.data.find((t) => t.id === form.templateId);
  const cost = template && audience.preview ? (template.category === 'utilidad' ? audience.preview.cost.utilidad : audience.preview.cost.marketing) : null;
  const scheduledAt = form.when === 'fecha' ? fromLocalInput(form.at, tenant.timezone) : null;
  const ready = form.name.trim() !== '' && template !== undefined && (form.when === 'ahora' || scheduledAt !== null);

  const save = (launch: boolean) =>
    run(async () => {
      const body = {
        name: form.name,
        channelId: form.channelId,
        templateId: form.templateId,
        segmentId: form.segmentId || null,
        filters: form.filters,
        variables: form.variables,
        scheduledAt,
        teamId: form.teamId,
      };
      const { id } = await api.send<{ id: string }>(campaign ? 'PUT' : 'POST', campaign ? `campanas/${campaign.id}` : 'campanas', body);
      if (launch) await api.send('POST', `campanas/${id}/accion`, { action: 'lanzar' });
      onSaved(id);
      onClose();
    }, launch ? (scheduledAt ? 'Campaña programada' : 'La campaña empezó a enviarse') : 'Borrador guardado');

  return (
    <Dialog
      open
      onClose={onClose}
      title={campaign ? 'Editar campaña' : 'Nueva campaña'}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!ready} loading={pending} onClick={() => void save(false)}>
            Guardar borrador
          </Button>
          <Button variant="primary" disabled={!ready || !audience.preview?.eligible} loading={pending} onClick={() => setConfirm(true)}>
            {form.when === 'fecha' ? 'Programar' : 'Enviar ahora'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-7">
        {error && <Notice tone="error">{error.message}</Notice>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Nombre" error={field('name')}>
            {(p) => <Input {...p} autoFocus value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="Promoción de enero" />}
          </Field>
          <Field label="Sale desde">
            {(p) => <Select {...p} value={form.channelId} onChange={(e) => set({ channelId: e.target.value, templateId: '', variables: [] })} options={usable.map((c) => ({ value: c.id, label: c.name }))} />}
          </Field>
          <Field label="Equipo que atiende las respuestas">
            {(p) => <Select {...p} value={form.teamId} onChange={(e) => set({ teamId: e.target.value })} options={teams.map((t) => ({ value: t.id, label: t.name }))} />}
          </Field>
        </div>

        <section>
          <h3 className="mb-3 font-semibold">A quién</h3>
          <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
            <div className="flex flex-col gap-4">
              <Field label="Segmento guardado">
                {(p) => (
                  <Select
                    {...p}
                    placeholder="Elegir con filtros"
                    value={form.segmentId}
                    onChange={(e) => {
                      const segment = allSegments.data.find((s) => s.id === e.target.value);
                      set({ segmentId: e.target.value, filters: segment?.filters ?? emptyFilters() });
                    }}
                    options={allSegments.data.map((s) => ({ value: s.id, label: s.name }))}
                  />
                )}
              </Field>
              {!form.segmentId && <FilterEditor value={form.filters} onChange={(filters) => set({ filters })} />}
            </div>
            <AudienceSummary state={audience} />
          </div>
        </section>

        <section>
          <h3 className="mb-3 font-semibold">Qué mensaje</h3>
          <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
            <div className="flex flex-col gap-4">
              <Field label="Plantilla aprobada" error={field('templateId')} hint={allTemplates.status === 'listo' && options.length === 0 ? 'Este número no tiene plantillas aprobadas. Creá una en la pestaña Plantillas' : undefined}>
                {(p) => (
                  <Select
                    {...p}
                    placeholder="Elegí una plantilla"
                    value={form.templateId}
                    onChange={(e) => set({ templateId: e.target.value, variables: allTemplates.data.find((t) => t.id === e.target.value)?.variables ?? [] })}
                    options={options.map((t) => ({ value: t.id, label: `${t.name.replaceAll('_', ' ')} (${TEMPLATE_CATEGORY_LABEL[t.category]})` }))}
                  />
                )}
              </Field>
              <VariableEditor value={form.variables} onChange={(variables) => set({ variables })} />
            </div>
            {template && <TemplatePreview template={template} values={form.variables.map((v) => exampleOf(v, tenant.name))} />}
          </div>
        </section>

        <section>
          <h3 className="mb-3 font-semibold">Cuándo</h3>
          <div className="flex flex-wrap items-end gap-3">
            <Segmented label="Cuándo" value={form.when} onChange={(when) => set({ when })} options={[{ value: 'ahora', label: 'Ahora' }, { value: 'fecha', label: 'En una fecha' }]} />
            {form.when === 'fecha' && (
              <Field label="Fecha y hora" hideLabel>
                {(p) => <Input {...p} type="datetime-local" value={form.at} onChange={(e) => set({ at: e.target.value })} />}
              </Field>
            )}
          </div>
          {cost !== null && (
            <p className="mt-4 text-sm text-ink-2">
              Costo estimado de WhatsApp: <span className="num font-medium text-ink">US$ {format.number(cost, 2)}</span>. Sale de las tarifas que tenés en Ajustes; Meta cobra lo entregado.
            </p>
          )}
        </section>
      </div>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title={form.when === 'fecha' ? 'Programar campaña' : 'Enviar campaña'}
        description={
          <>
            {audience.preview?.eligible} personas recibirán “{template?.name.replaceAll('_', ' ')}”
            {scheduledAt ? ` el ${format.dayTime(scheduledAt)}` : ' desde ahora mismo'}. Costo estimado: US$ {format.number(cost ?? 0, 2)}. Podés pausarla mientras se envía.
          </>
        }
        action={form.when === 'fecha' ? 'Programar' : 'Enviar'}
        onConfirm={() => save(true)}
      />
    </Dialog>
  );
}
