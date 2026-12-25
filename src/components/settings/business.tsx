'use client';

import { useMemo, useState } from 'react';
import { useAction } from '@/client/action';
import { newId } from '@/client/api';
import { useWorkspace } from '@/client/session';
import { Section } from '@/components/shell/page';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Confirm } from '@/components/ui/overlay';
import { INDUSTRY_TEMPLATES } from '@/shared/industries';
import { FIELD_TYPE_LABEL } from '@/shared/labels';
import { COUNTRIES } from '@/shared/phone';
import { FIELD_TYPES, INDUSTRIES, type CatalogItem, type CustomField, type FieldType, type Industry, type Stage, type StageKind } from '@/shared/types';
import { ColorPicker, Rows, SaveBar, TextList, useDraft } from './draft';

const CURRENCIES = ['USD', 'NIO', 'CRC', 'HNL', 'GTQ', 'PAB', 'DOP', 'MXN', 'COP', 'PEN', 'CLP', 'ARS', 'UYU', 'BOB', 'PYG', 'EUR'];

const money = (text: string) => (text.trim() === '' || Number.isNaN(Number(text)) ? null : Math.max(0, Number(text)));

/** Nombre de la moneda en español, sin mantener una lista a mano */
export const currencyOptions = () => {
  const names = new Intl.DisplayNames('es', { type: 'currency' });
  return CURRENCIES.map((c) => ({ value: c, label: `${c}, ${names.of(c)}` }));
};

export const timezoneOptions = (current: string) =>
  [...new Set([current, ...Intl.supportedValuesOf('timeZone').filter((z) => z.startsWith('America/') || z === 'Europe/Madrid')])].map((z) => ({
    value: z,
    label: z.replace('America/', '').replaceAll('_', ' ').replaceAll('/', ', '),
  }));

export function BusinessSettings() {
  const { tenant, api } = useWorkspace();
  const draft = useDraft('name', 'legalName', 'country', 'timezone', 'currency', 'contact', 'branches');
  const { draft: d, set, field } = draft;
  const contact = (change: Partial<typeof d.contact>) => set({ contact: { ...d.contact, ...change } });
  const [industry, setIndustry] = useState<Industry>(tenant.industry);
  const [ask, setAsk] = useState(false);
  const { run } = useAction();
  const zones = useMemo(() => timezoneOptions(tenant.timezone), [tenant.timezone]);
  const currencies = useMemo(() => currencyOptions(), []);

  return (
    <div className="flex flex-col gap-5">
      <Section title="Datos del negocio">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre comercial" hint="Lo ven tus clientes en las respuestas" error={field('name')}>
            {(p) => <Input {...p} value={d.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />}
          </Field>
          <Field label="Razón social" optional error={field('legalName')}>
            {(p) => <Input {...p} value={d.legalName} maxLength={120} onChange={(e) => set({ legalName: e.target.value })} />}
          </Field>
          <Field label="País" hint="Se usa para completar teléfonos sin código">
            {(p) => <Select {...p} value={d.country} onChange={(e) => set({ country: e.target.value })} options={COUNTRIES.map((c) => ({ value: c.code, label: c.name }))} />}
          </Field>
          <Field label="Zona horaria">{(p) => <Select {...p} value={d.timezone} onChange={(e) => set({ timezone: e.target.value })} options={zones} />}</Field>
          <Field label="Moneda">{(p) => <Select {...p} value={d.currency} onChange={(e) => set({ currency: e.target.value })} options={currencies} />}</Field>
        </div>
      </Section>
      <Section title="Contacto">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Persona encargada">{(p) => <Input {...p} value={d.contact.person} maxLength={80} onChange={(e) => contact({ person: e.target.value })} />}</Field>
          <Field label="Correo" error={field('contact.email')}>
            {(p) => <Input {...p} type="email" value={d.contact.email} onChange={(e) => contact({ email: e.target.value })} />}
          </Field>
          <Field label="Teléfono">{(p) => <Input {...p} type="tel" value={d.contact.phone} maxLength={30} onChange={(e) => contact({ phone: e.target.value })} />}</Field>
          <Field label="Sitio web">{(p) => <Input {...p} type="url" value={d.contact.website} maxLength={160} onChange={(e) => contact({ website: e.target.value })} />}</Field>
          <Field label="Dirección" className="sm:col-span-2">
            {(p) => <Input {...p} value={d.contact.address} maxLength={200} onChange={(e) => contact({ address: e.target.value })} />}
          </Field>
        </div>
      </Section>
      <Section title="Sucursales">
        <Rows
          items={d.branches}
          onChange={(branches) => set({ branches })}
          max={50}
          addLabel="Agregar sucursal"
          empty="Sin sucursales cargadas."
          nameOf={(b) => b.name || 'sucursal'}
          create={() => ({ id: newId(), name: '', address: '', phone: '' })}
        >
          {(b, change) => (
            <div className="grid gap-2 sm:grid-cols-3">
              <Input aria-label="Nombre de la sucursal" placeholder="Nombre" maxLength={80} value={b.name} onChange={(e) => change({ name: e.target.value })} />
              <Input aria-label="Dirección de la sucursal" placeholder="Dirección" maxLength={200} value={b.address} onChange={(e) => change({ address: e.target.value })} />
              <Input aria-label="Teléfono de la sucursal" placeholder="Teléfono" maxLength={30} value={b.phone} onChange={(e) => change({ phone: e.target.value })} />
            </div>
          )}
        </Rows>
      </Section>
      <SaveBar draft={draft} />
      <Section title="Plantilla por rubro" description="Suma campos, etiquetas, catálogo, respuestas y plantillas de mensaje. No borra lo que ya tenés.">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Rubro" className="w-full sm:w-72" hint={INDUSTRY_TEMPLATES[industry].description}>
            {(p) => <Select {...p} value={industry} onChange={(e) => setIndustry(e.target.value as Industry)} options={INDUSTRIES.map((i) => ({ value: i, label: INDUSTRY_TEMPLATES[i].label }))} />}
          </Field>
          <Button className="sm:mb-[1.4rem]" onClick={() => setAsk(true)} disabled={draft.dirty}>
            Aplicar plantilla
          </Button>
        </div>
        {draft.dirty && <p className="mt-2 text-xs text-ink-3">Guardá o descartá los cambios de arriba antes de aplicarla.</p>}
      </Section>
      <Confirm
        open={ask}
        onClose={() => setAsk(false)}
        title={`Aplicar ${INDUSTRY_TEMPLATES[industry].label}`}
        description="Se agregan campos, etiquetas, productos, respuestas rápidas y plantillas en borrador. Las etapas del pipeline solo cambian si todavía no hay leads."
        action="Aplicar"
        onConfirm={() => run(() => api.send('POST', 'ajustes/rubro', { industry }), 'Plantilla aplicada')}
      />
    </div>
  );
}

export function CatalogSettings() {
  const { tenant } = useWorkspace();
  const draft = useDraft('catalog');
  return (
    <div className="flex flex-col gap-5">
      <Section title="Productos y servicios" description="Aparecen como sugerencias en el interés de cada lead">
        <Rows<CatalogItem>
          items={draft.draft.catalog}
          onChange={(catalog) => draft.set({ catalog })}
          max={300}
          addLabel="Agregar producto o servicio"
          empty="Todavía no hay productos ni servicios."
          nameOf={(c) => c.name || 'producto'}
          create={() => ({ id: newId(), name: '', kind: 'servicio', price: null, description: '', active: true })}
        >
          {(c, set) => (
            <div className="grid gap-2 sm:grid-cols-[1fr_8rem_8rem]">
              <Input aria-label="Nombre" placeholder="Nombre" maxLength={120} value={c.name} onChange={(e) => set({ name: e.target.value })} />
              <Select aria-label="Tipo" value={c.kind} onChange={(e) => set({ kind: e.target.value as 'producto' | 'servicio' })} options={[{ value: 'servicio', label: 'Servicio' }, { value: 'producto', label: 'Producto' }]} />
              <Input aria-label={`Precio en ${tenant.currency}`} placeholder={`Precio ${tenant.currency}`} type="number" min={0} value={c.price ?? ''} onChange={(e) => set({ price: money(e.target.value) })} />
              <Input aria-label="Descripción" placeholder="Descripción (opcional)" maxLength={300} className="sm:col-span-2" value={c.description} onChange={(e) => set({ description: e.target.value })} />
              <Checkbox label="Se ofrece" checked={c.active} onChange={(e) => set({ active: e.target.checked })} className="items-center" />
            </div>
          )}
        </Rows>
      </Section>
      <SaveBar draft={draft} />
    </div>
  );
}

const STAGE_KINDS: { value: StageKind; label: string }[] = [
  { value: 'abierta', label: 'En proceso' },
  { value: 'ganada', label: 'Venta ganada' },
  { value: 'perdida', label: 'Venta perdida' },
];

export function PipelineSettings() {
  const draft = useDraft('stages', 'lostReasons');
  return (
    <div className="flex flex-col gap-5">
      <Section title="Etapas" description="En el orden en que avanza un lead. Hace falta al menos una de cada tipo.">
        <Rows<Stage>
          items={draft.draft.stages}
          onChange={(stages) => draft.set({ stages })}
          sortable
          max={20}
          addLabel="Agregar etapa"
          empty=""
          nameOf={(s) => s.name || 'etapa'}
          create={() => ({ id: newId(), name: '', color: 'azul', kind: 'abierta' })}
        >
          {(s, set) => (
            <div className="flex gap-2 max-sm:flex-wrap">
              <ColorPicker label="Color de la etapa" value={s.color} onChange={(color) => set({ color })} />
              <Input aria-label="Nombre de la etapa" placeholder="Nombre" maxLength={40} className="min-w-0 flex-1" value={s.name} onChange={(e) => set({ name: e.target.value })} />
              <Select aria-label="Tipo de etapa" className="sm:!w-40" value={s.kind} onChange={(e) => set({ kind: e.target.value as StageKind })} options={STAGE_KINDS} />
            </div>
          )}
        </Rows>
      </Section>
      <Section title="Motivos de pérdida" description="Se eligen al mover un lead a una etapa perdida">
        <TextList label="Motivo" max={30} placeholder="Precio" value={draft.draft.lostReasons} onChange={(lostReasons) => draft.set({ lostReasons })} />
      </Section>
      <SaveBar draft={draft} />
    </div>
  );
}

export function FieldsSettings() {
  const draft = useDraft('customFields', 'tags', 'replyCategories');
  return (
    <div className="flex flex-col gap-5">
      <Section title="Campos propios" description="Datos de tu rubro en la ficha de cada lead">
        <Rows<CustomField>
          items={draft.draft.customFields}
          onChange={(customFields) => draft.set({ customFields })}
          sortable
          max={40}
          addLabel="Agregar campo"
          empty="Sin campos propios."
          nameOf={(f) => f.label || 'campo'}
          create={() => ({ id: newId(), label: '', type: 'texto', options: [] })}
        >
          {(f, set) => (
            <div className="grid gap-2 sm:grid-cols-[1fr_11rem]">
              <Input aria-label="Nombre del campo" placeholder="Nombre" maxLength={60} value={f.label} onChange={(e) => set({ label: e.target.value })} />
              <Select aria-label="Tipo de campo" value={f.type} onChange={(e) => set({ type: e.target.value as FieldType })} options={FIELD_TYPES.map((t) => ({ value: t, label: FIELD_TYPE_LABEL[t] }))} />
              {f.type === 'lista' && (
                <div className="sm:col-span-2">
                  <TextList label="Opciones" max={50} value={f.options} onChange={(options) => set({ options })} />
                </div>
              )}
            </div>
          )}
        </Rows>
      </Section>
      <Section title="Etiquetas" description="Para clasificar chats y leads">
        <Rows
          items={draft.draft.tags}
          onChange={(tags) => draft.set({ tags })}
          max={100}
          addLabel="Agregar etiqueta"
          empty="Sin etiquetas."
          nameOf={(t) => t.name || 'etiqueta'}
          create={() => ({ id: newId(), name: '', color: 'azul' })}
        >
          {(t, set) => (
            <div className="flex gap-2">
              <ColorPicker label="Color de la etiqueta" value={t.color} onChange={(color) => set({ color })} />
              <Input aria-label="Nombre de la etiqueta" placeholder="Nombre" maxLength={40} value={t.name} onChange={(e) => set({ name: e.target.value })} />
            </div>
          )}
        </Rows>
      </Section>
      <Section title="Categorías de respuestas rápidas">
        <TextList label="Categoría" max={30} value={draft.draft.replyCategories} onChange={(replyCategories) => draft.set({ replyCategories })} />
      </Section>
      <SaveBar draft={draft} />
    </div>
  );
}

export function MessagingSettings() {
  const draft = useDraft('optOut', 'optIn', 'rates', 'attributionDays');
  const { draft: d, set } = draft;
  const rate = (key: keyof typeof d.rates, text: string) => set({ rates: { ...d.rates, [key]: money(text) ?? 0 } });
  return (
    <div className="flex flex-col gap-5">
      <Section title="Baja automática" description="Si alguien escribe solo una de estas palabras, no vuelve a recibir campañas">
        <div className="flex flex-col gap-4">
          <TextList label="Palabras" max={20} value={d.optOut.keywords} onChange={(keywords) => set({ optOut: { ...d.optOut, keywords } })} />
          <Field label="Respuesta">{(p) => <Textarea {...p} maxLength={500} value={d.optOut.reply} onChange={(e) => set({ optOut: { ...d.optOut, reply: e.target.value } })} />}</Field>
        </div>
      </Section>
      <Section title="Alta" description="Si alguien escribe solo una de estas palabras, acepta recibir campañas">
        <div className="flex flex-col gap-4">
          <TextList label="Palabras" max={20} value={d.optIn.keywords} onChange={(keywords) => set({ optIn: { ...d.optIn, keywords } })} />
          <Field label="Respuesta">{(p) => <Textarea {...p} maxLength={500} value={d.optIn.reply} onChange={(e) => set({ optIn: { ...d.optIn, reply: e.target.value } })} />}</Field>
        </div>
      </Section>
      <Section title="Tarifas de WhatsApp" description="En dólares por mensaje entregado. Solo se usan para estimar costos.">
        <Notice tone="aviso" className="mb-4">
          Son valores de referencia. Meta cambia sus precios por país: confirmalos en WhatsApp Manager antes de lanzar una campaña grande.
        </Notice>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ['marketing', 'Marketing'],
              ['utilidad', 'Utilidad'],
              ['autenticacion', 'Autenticación'],
              ['servicio', 'Servicio'],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              {(p) => <Input {...p} type="number" min={0} max={5} step="0.0001" value={d.rates[key]} onChange={(e) => rate(key, e.target.value)} />}
            </Field>
          ))}
        </div>
      </Section>
      <Section title="Atribución de campañas">
        <Field label="Días para contar una respuesta o una venta" hint="Si alguien compra dentro de este plazo, la venta se suma a la campaña" className="sm:max-w-sm">
          {(p) => <Input {...p} type="number" min={1} max={60} value={d.attributionDays} onChange={(e) => set({ attributionDays: Math.min(60, Math.max(1, Number(e.target.value) || 1)) })} />}
        </Field>
      </Section>
      <SaveBar draft={draft} />
    </div>
  );
}
