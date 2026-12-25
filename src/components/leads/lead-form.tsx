'use client';

import { useState } from 'react';
import { useAction } from '@/client/action';
import { ApiFailure } from '@/client/api';
import { useWorkspace } from '@/client/session';
import { Button } from '@/components/ui/button';
import { Chip, Notice } from '@/components/ui/feedback';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { SOURCE_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';
import { LEAD_SOURCES, type CustomField, type CustomValue, type Lead, type LeadSource } from '@/shared/types';

interface Duplicate {
  id: string;
  name: string;
  phone: string | null;
  email: string;
  visible: boolean;
}

export function CustomInput({
  field,
  value,
  onChange,
}: {
  field: CustomField;
  value: CustomValue;
  onChange: (value: CustomValue) => void;
}) {
  if (field.type === 'si_no') {
    return <Checkbox label={field.label} checked={value === true} onChange={(e) => onChange(e.target.checked)} className="self-end pb-2" />;
  }
  return (
    <Field label={field.label}>
      {(p) =>
        field.type === 'lista' ? (
          <Select {...p} placeholder="Sin dato" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)} options={field.options.map((o) => ({ value: o, label: o }))} />
        ) : (
          <Input
            {...p}
            type={field.type === 'fecha' ? 'date' : field.type === 'numero' ? 'number' : 'text'}
            value={String(value ?? '')}
            onChange={(e) => {
              const raw = e.target.value;
              onChange(raw === '' ? null : field.type === 'numero' ? Number(raw) : raw);
            }}
          />
        )
      }
    </Field>
  );
}

const amount = (text: string) => (text.trim() === '' ? null : Number(text.replace(/[^\d.,]/g, '').replace(',', '.')));

/** Crear o editar un lead. Avisa si ya existe alguien con el mismo teléfono o correo. */
export function LeadForm({
  lead,
  onClose,
  onSaved,
}: {
  /** null = nuevo */
  lead: Lead | null;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { tenant, api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [form, setForm] = useState({
    name: lead?.name ?? '',
    phone: lead?.phone ? formatPhone(lead.phone) : '',
    email: lead?.email ?? '',
    city: lead?.city ?? '',
    source: (lead?.source ?? 'manual') as LeadSource,
    interest: lead?.interest ?? '',
    budget: lead?.budget?.toString() ?? '',
    value: lead?.value?.toString() ?? '',
    tagIds: lead?.tagIds ?? [],
    custom: lead?.custom ?? {},
    consent: false,
    note: '',
  });
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const duplicates =
    error instanceof ApiFailure && error.code === 'duplicado'
      ? ((error.details as { duplicates?: Duplicate[] } | undefined)?.duplicates ?? [])
      : null;

  const save = (force = false) =>
    run(async () => {
      const { consent, note, budget, value, ...rest } = form;
      const body = { ...rest, budget: amount(budget), value: amount(value) };
      if (lead) {
        await api.send('PATCH', `leads/${lead.id}`, body);
        onSaved?.(lead.id);
      } else {
        const { id } = await api.send<{ id: string }>('POST', 'leads', { ...body, consent, force });
        if (note.trim()) await api.send('POST', `leads/${id}/notas`, { text: note });
        onSaved?.(id);
      }
      onClose();
    }, lead ? 'Cambios guardados' : 'Lead creado');

  return (
    <Dialog
      open
      onClose={onClose}
      title={lead ? 'Editar lead' : 'Nuevo lead'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="lead" loading={pending}>
            {lead ? 'Guardar cambios' : 'Crear lead'}
          </Button>
        </>
      }
    >
      <form
        id="lead"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        {error && (
          <Notice
            tone={duplicates ? 'aviso' : 'error'}
            title={error.message}
            className="sm:col-span-2"
            action={
              duplicates && !lead ? (
                <Button size="sm" onClick={() => void save(true)} loading={pending}>
                  Crear igual
                </Button>
              ) : undefined
            }
          >
            {duplicates?.map((d, i) => (
              <span key={i} className="block">
                {d.visible ? (
                  <a href={`/leads?id=${d.id}`} className="font-medium text-lime-text hover:underline">
                    {d.name}
                  </a>
                ) : (
                  d.name
                )}{' '}
                {d.phone ? formatPhone(d.phone) : d.email}
              </span>
            ))}
          </Notice>
        )}
        <Field label="Nombre" error={field('name')}>
          {(p) => <Input {...p} required autoFocus value={form.name} onChange={(e) => set({ name: e.target.value })} />}
        </Field>
        <Field label="Teléfono" error={field('phone')} hint={lead?.phone === null && lead.userId ? 'WhatsApp no lo comparte: el cliente usa nombre de usuario' : undefined}>
          {(p) => <Input {...p} type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+505 8800 0101" />}
        </Field>
        <Field label="Correo" error={field('email')}>
          {(p) => <Input {...p} type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />}
        </Field>
        <Field label="Ciudad" error={field('city')}>
          {(p) => <Input {...p} value={form.city} onChange={(e) => set({ city: e.target.value })} />}
        </Field>
        <Field label="Interés" error={field('interest')}>
          {(p) => (
            <>
              <Input {...p} list="catalogo" value={form.interest} onChange={(e) => {
                const item = tenant.catalog.find((c) => c.name === e.target.value);
                set({ interest: e.target.value, ...(item?.price && !form.value ? { value: String(item.price) } : {}) });
              }} />
              <datalist id="catalogo">
                {tenant.catalog.filter((c) => c.active).map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Origen">
          {(p) => <Select {...p} value={form.source} onChange={(e) => set({ source: e.target.value as LeadSource })} options={LEAD_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />}
        </Field>
        <Field label={`Presupuesto (${tenant.currency})`} error={field('budget')}>
          {(p) => <Input {...p} inputMode="decimal" value={form.budget} onChange={(e) => set({ budget: e.target.value })} />}
        </Field>
        <Field label={`Valor estimado (${tenant.currency})`} error={field('value')}>
          {(p) => <Input {...p} inputMode="decimal" value={form.value} onChange={(e) => set({ value: e.target.value })} />}
        </Field>
        {tenant.customFields.map((f) => (
          <CustomInput key={f.id} field={f} value={form.custom[f.id] ?? null} onChange={(v) => set({ custom: { ...form.custom, [f.id]: v } })} />
        ))}
        {tenant.tags.length > 0 && (
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-[0.8125rem] font-medium text-ink-2">Etiquetas</legend>
            <div className="flex flex-wrap gap-x-4">
              {tenant.tags.map((t) => (
                <Checkbox
                  key={t.id}
                  checked={form.tagIds.includes(t.id)}
                  onChange={(e) => set({ tagIds: e.target.checked ? [...form.tagIds, t.id] : form.tagIds.filter((x) => x !== t.id) })}
                  label={<Chip color={t.color}>{t.name}</Chip>}
                />
              ))}
            </div>
          </fieldset>
        )}
        {!lead && (
          <>
            <Field label="Nota" optional className="sm:col-span-2">
              {(p) => <Textarea {...p} value={form.note} maxLength={2000} onChange={(e) => set({ note: e.target.value })} />}
            </Field>
            <Checkbox
              className="sm:col-span-2"
              checked={form.consent}
              onChange={(e) => set({ consent: e.target.checked })}
              label="Aceptó recibir mensajes por WhatsApp"
              hint="Sin este permiso no entra en ninguna campaña"
            />
          </>
        )}
      </form>
    </Dialog>
  );
}
