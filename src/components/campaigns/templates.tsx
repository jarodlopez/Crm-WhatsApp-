'use client';

import { LayoutTemplate, Pencil, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { TemplatePreview } from '@/components/inbox/dialogs';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, ErrorState, Notice, SkeletonRows } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Confirm, Dialog } from '@/components/ui/overlay';
import { TEMPLATE_CATEGORY_LABEL, TEMPLATE_STATUS_LABEL } from '@/shared/labels';
import { templates } from '@/shared/queries';
import { templateIndexes } from '@/shared/text';
import type { MessageTemplate, TemplateCategory, TemplateStatus, TemplateVariable } from '@/shared/types';

const VARIABLE_LABEL: Record<TemplateVariable['source'], string> = {
  primer_nombre: 'Primer nombre',
  nombre: 'Nombre completo',
  ciudad: 'Ciudad',
  interes: 'Interés',
  asesor: 'Responsable',
  negocio: 'Nombre del negocio',
  fijo: 'Texto fijo',
};

const STATUS_COLOR: Record<TemplateStatus, string> = {
  borrador: 'gris',
  pendiente: 'ambar',
  aprobada: 'verde',
  rechazada: 'rojo',
  pausada: 'naranja',
};

export const exampleOf = (v: TemplateVariable, business: string) =>
  ({ primer_nombre: 'Karla', nombre: 'Karla Rivas', ciudad: 'Managua', interes: 'el servicio', asesor: 'Marcela', negocio: business, fijo: v.value })[v.source] ||
  v.value;

export function VariableEditor({ value, onChange }: { value: TemplateVariable[]; onChange: (value: TemplateVariable[]) => void }) {
  if (value.length === 0) return null;
  const set = (i: number, change: Partial<TemplateVariable>) => onChange(value.map((v, n) => (n === i ? { ...v, ...change } : v)));
  return (
    <div className="flex flex-col gap-3">
      {value.map((v, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-2">
          <Field label={`Dato {{${i + 1}}}`}>
            {(p) => (
              <Select {...p} value={v.source} onChange={(e) => set(i, { source: e.target.value as TemplateVariable['source'] })} options={Object.entries(VARIABLE_LABEL).map(([value, label]) => ({ value, label }))} />
            )}
          </Field>
          <Field label={v.source === 'fijo' ? 'Texto' : 'Si el lead no lo tiene'}>
            {(p) => <Input {...p} required value={v.value} maxLength={200} onChange={(e) => set(i, { value: e.target.value })} />}
          </Field>
        </div>
      ))}
    </div>
  );
}

function TemplateForm({ template, onClose }: { template: MessageTemplate | null; onClose: () => void }) {
  const { tenant, channels, api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [form, setForm] = useState({
    name: template?.name ?? '',
    language: template?.language ?? 'es',
    category: (template?.category ?? 'utilidad') as TemplateCategory,
    header: template?.header ?? '',
    body: template?.body ?? '',
    footer: template?.footer ?? '',
    buttons: [0, 1, 2].map((i) => template?.buttons[i] ?? ''),
    variables: template?.variables ?? [],
    channelId: template?.channelId ?? channels[0]?.id ?? '',
  });
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const setBody = (body: string) => {
    const count = templateIndexes(body).length;
    const variables = Array.from({ length: count }, (_, i) => form.variables[i] ?? { source: 'primer_nombre' as const, value: 'cliente' });
    set({ body, variables });
  };
  const save = (submit: boolean) =>
    run(async () => {
      const body = { ...form, buttons: form.buttons.map((b) => b.trim()).filter(Boolean) };
      const { id } = await api.send<{ id: string }>(template ? 'PUT' : 'POST', template ? `plantillas/${template.id}` : 'plantillas', body);
      if (submit) await api.send('POST', `plantillas/${id}/enviar`);
      onClose();
    }, submit ? 'Plantilla enviada a revisión' : 'Borrador guardado');

  return (
    <Dialog
      open
      onClose={onClose}
      title={template ? 'Editar plantilla' : 'Nueva plantilla'}
      description="WhatsApp revisa cada plantilla antes de que puedas usarla."
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={pending} onClick={() => void save(false)}>
            Guardar borrador
          </Button>
          <Button variant="primary" loading={pending} onClick={() => void save(true)}>
            Enviar a revisión
          </Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          {error && (
            <Notice tone="error" className="sm:col-span-2">
              {error.message}
            </Notice>
          )}
          <Field label="Nombre interno" hint="Minúsculas, números y guion bajo" error={field('name')}>
            {(p) => <Input {...p} value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} placeholder="recordatorio_cita" />}
          </Field>
          <Field label="Categoría" hint={form.category === 'marketing' ? 'Promociones. Es la más cara' : form.category === 'utilidad' ? 'Avisos de algo que el cliente pidió' : 'Códigos de acceso'}>
            {(p) => <Select {...p} value={form.category} onChange={(e) => set({ category: e.target.value as TemplateCategory })} options={Object.entries(TEMPLATE_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />}
          </Field>
          <Field label="Número" error={field('channelId')}>
            {(p) => <Select {...p} value={form.channelId} onChange={(e) => set({ channelId: e.target.value })} options={channels.map((c) => ({ value: c.id, label: c.name }))} />}
          </Field>
          <Field label="Idioma" error={field('language')}>
            {(p) => <Select {...p} value={form.language} onChange={(e) => set({ language: e.target.value })} options={[{ value: 'es', label: 'Español' }, { value: 'es_MX', label: 'Español (México)' }, { value: 'es_AR', label: 'Español (Argentina)' }, { value: 'en', label: 'Inglés' }]} />}
          </Field>
          <Field label="Encabezado" optional className="sm:col-span-2" error={field('header')}>
            {(p) => <Input {...p} value={form.header} maxLength={60} onChange={(e) => set({ header: e.target.value })} />}
          </Field>
          <Field label="Mensaje" className="sm:col-span-2" hint="Usá {{1}}, {{2}}… donde va un dato del cliente" error={field('body')}>
            {(p) => <Textarea {...p} className="min-h-28" value={form.body} maxLength={1024} onChange={(e) => setBody(e.target.value)} placeholder="Hola, {{1}}. Te recordamos tu cita de mañana." />}
          </Field>
          <div className="sm:col-span-2">
            <VariableEditor value={form.variables} onChange={(variables) => set({ variables })} />
          </div>
          <Field label="Pie" optional className="sm:col-span-2" error={field('footer')} hint={form.category === 'marketing' ? 'Buena idea: "Respondé BAJA para no recibir más"' : undefined}>
            {(p) => <Input {...p} value={form.footer} maxLength={60} onChange={(e) => set({ footer: e.target.value })} />}
          </Field>
          <div className="grid gap-2 sm:col-span-2 sm:grid-cols-3">
            {form.buttons.map((b, i) => (
              <Field key={i} label={`Botón ${i + 1}`} optional>
                {(p) => <Input {...p} value={b} maxLength={25} onChange={(e) => set({ buttons: form.buttons.map((x, n) => (n === i ? e.target.value : x)) })} />}
              </Field>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs text-ink-3">Vista previa</p>
          <TemplatePreview template={form} values={form.variables.map((v) => exampleOf(v, tenant.name))} />
        </div>
      </div>
    </Dialog>
  );
}

export function TemplatesTab() {
  const { tenant, channelOf, channels, api, allowed } = useWorkspace();
  const live = useLive<MessageTemplate>(tenant.id, templates());
  const { run, pending } = useAction();
  const [editing, setEditing] = useState<MessageTemplate | 'nueva' | null>(null);
  const [deleting, setDeleting] = useState<MessageTemplate | null>(null);
  const manage = allowed('campana.gestionar');
  const real = channels.filter((c) => c.kind === 'whatsapp' && c.status === 'conectado');
  const list = [...live.data].sort((a, b) => b.updatedAt - a.updatedAt);

  if (live.status === 'error') return <ErrorState message={live.error ?? ''} onRetry={live.retry} />;
  if (live.status === 'cargando') return <SkeletonRows />;
  return (
    <div className="flex flex-col gap-4">
      {manage && (
        <div className="flex flex-wrap justify-end gap-2">
          {real.length > 0 && (
            <Button
              size="sm"
              icon={RefreshCw}
              loading={pending}
              onClick={() =>
                void run(async () => {
                  for (const c of real) await api.send('POST', 'plantillas/sincronizar', { channelId: c.id });
                }, 'Plantillas al día con Meta')
              }
            >
              Traer de Meta
            </Button>
          )}
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setEditing('nueva')}>
            Nueva plantilla
          </Button>
        </div>
      )}
      {list.length === 0 ? (
        <Empty icon={LayoutTemplate} title="Todavía no hay plantillas">
          Hacen falta para escribirle a alguien fuera de la ventana de 24 horas.
        </Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((t) => (
            <li key={t.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{t.name.replaceAll('_', ' ')}</p>
                  <p className="truncate text-xs text-ink-3">
                    {TEMPLATE_CATEGORY_LABEL[t.category]} · {channelOf(t.channelId)?.name ?? 'Número eliminado'}
                  </p>
                </div>
                <Chip color={STATUS_COLOR[t.status]}>{TEMPLATE_STATUS_LABEL[t.status]}</Chip>
              </div>
              <TemplatePreview template={t} values={t.variables.map((v) => exampleOf(v, tenant.name))} />
              {t.rejectedReason && <Notice tone="error">Meta la rechazó: {t.rejectedReason}</Notice>}
              {manage && (
                <div className="mt-auto flex justify-end gap-1">
                  {(t.status === 'borrador' || t.status === 'rechazada') && (
                    <>
                      <Button size="sm" icon={Send} loading={pending} onClick={() => void run(() => api.send('POST', `plantillas/${t.id}/enviar`), 'Plantilla enviada a revisión')}>
                        Enviar a revisión
                      </Button>
                      <IconButton label={`Editar ${t.name}`} icon={Pencil} size="sm" onClick={() => setEditing(t)} />
                    </>
                  )}
                  <IconButton label={`Borrar ${t.name}`} icon={Trash2} size="sm" onClick={() => setDeleting(t)} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <TemplateForm template={editing === 'nueva' ? null : editing} onClose={() => setEditing(null)} />}
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Borrar plantilla"
        description="Se quita del CRM. Si ya está en WhatsApp Manager, ahí se borra aparte."
        action="Borrar"
        danger
        onConfirm={() => run(() => api.send('DELETE', `plantillas/${deleting!.id}`), 'Plantilla borrada')}
      />
    </div>
  );
}
