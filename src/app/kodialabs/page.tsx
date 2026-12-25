'use client';

import { ArrowRight, Ban, Building2, CircleCheck, EllipsisVertical, LogOut, Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAction } from '@/client/action';
import { errorText, newId, send } from '@/client/api';
import { formatter } from '@/client/format';
import { useAccount } from '@/client/session';
import { Wordmark } from '@/components/brand';
import { currencyOptions, timezoneOptions } from '@/components/settings/business';
import { LinkDialog } from '@/components/settings/people';
import { Page, Section } from '@/components/shell/page';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, ErrorState, Notice, PageLoading, SkeletonRows } from '@/components/ui/feedback';
import { Field, Input, SearchInput, Select, Switch } from '@/components/ui/form';
import { Confirm, Dialog, Menu, Tabs } from '@/components/ui/overlay';
import { INDUSTRY_TEMPLATES } from '@/shared/industries';
import { COUNTRIES } from '@/shared/phone';
import { normalize } from '@/shared/text';
import { INDUSTRIES, type Industry, type Plan, type PlanLimits } from '@/shared/types';

interface Summary {
  id: string;
  name: string;
  industry: Industry;
  status: 'activo' | 'suspendido';
  planId: string;
  planName: string;
  limits: PlanLimits;
  country: string;
  demo: boolean;
  createdAt: number;
  usage: { members: number; channels: number; leads: number; openChats: number };
}

const format = formatter('America/Managua', 'USD', 'NI');
const LIMITS: { key: keyof PlanLimits; label: string }[] = [
  { key: 'members', label: 'Personas' },
  { key: 'channels', label: 'Números' },
  { key: 'leads', label: 'Leads' },
  { key: 'campaignMessagesPerMonth', label: 'Mensajes de campaña al mes' },
];
const api = <T,>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown) => send<T>(method, `/api/platform/${path}`, body);

function LimitFields({ value, onChange }: { value: PlanLimits; onChange: (value: PlanLimits) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {LIMITS.map(({ key, label }) => (
        <Field key={key} label={label}>
          {(p) => <Input {...p} type="number" min={key === 'campaignMessagesPerMonth' ? 0 : 1} value={value[key]} onChange={(e) => onChange({ ...value, [key]: Math.max(key === 'campaignMessagesPerMonth' ? 0 : 1, Math.round(Number(e.target.value) || 0)) })} />}
        </Field>
      ))}
    </div>
  );
}

function NewTenant({ plans, onClose, onCreated }: { plans: Plan[]; onClose: () => void; onCreated: (result: { name: string; link: string | null; existing: boolean }) => void }) {
  const { run, pending, error, field } = useAction({ quiet: true });
  const active = plans.filter((p) => p.active);
  const [form, setForm] = useState({ name: '', industry: 'otro' as Industry, planId: active[0]?.id ?? '', country: 'NI', timezone: 'America/Managua', currency: 'USD', adminName: '', adminEmail: '' });
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const zones = useMemo(() => timezoneOptions('America/Managua'), []);
  const currencies = useMemo(() => currencyOptions(), []);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Nuevo negocio"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="negocio" loading={pending}>
            Crear negocio
          </Button>
        </>
      }
    >
      <form
        id="negocio"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const r = await api<{ link: string | null; existing: boolean }>('POST', 'negocios', form);
            onCreated({ name: form.adminName, ...r });
            onClose();
          }, 'Negocio creado');
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        {error && (
          <Notice tone="error" className="sm:col-span-2">
            {error.message}
          </Notice>
        )}
        <Field label="Nombre comercial" error={field('name')}>
          {(p) => <Input {...p} required autoFocus value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />}
        </Field>
        <Field label="Rubro" hint={INDUSTRY_TEMPLATES[form.industry].description}>
          {(p) => <Select {...p} value={form.industry} onChange={(e) => set({ industry: e.target.value as Industry })} options={INDUSTRIES.map((i) => ({ value: i, label: INDUSTRY_TEMPLATES[i].label }))} />}
        </Field>
        <Field label="Plan" error={field('planId')}>
          {(p) => <Select {...p} required value={form.planId} onChange={(e) => set({ planId: e.target.value })} options={active.map((x) => ({ value: x.id, label: `${x.name}, ${format.money(x.price)} al mes` }))} />}
        </Field>
        <Field label="País">{(p) => <Select {...p} value={form.country} onChange={(e) => set({ country: e.target.value })} options={COUNTRIES.map((c) => ({ value: c.code, label: c.name }))} />}</Field>
        <Field label="Zona horaria">{(p) => <Select {...p} value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} options={zones} />}</Field>
        <Field label="Moneda">{(p) => <Select {...p} value={form.currency} onChange={(e) => set({ currency: e.target.value })} options={currencies} />}</Field>
        <Field label="Nombre del administrador" error={field('adminName')}>
          {(p) => <Input {...p} required value={form.adminName} maxLength={80} onChange={(e) => set({ adminName: e.target.value })} />}
        </Field>
        <Field label="Correo del administrador" hint="Con este correo entra al sistema" error={field('adminEmail')}>
          {(p) => <Input {...p} required type="email" value={form.adminEmail} onChange={(e) => set({ adminEmail: e.target.value })} />}
        </Field>
      </form>
    </Dialog>
  );
}

function PlanDialog({ tenant, plans, onClose, onSaved }: { tenant: Summary; plans: Plan[]; onClose: () => void; onSaved: () => void }) {
  const { run, pending, error } = useAction({ quiet: true });
  const [planId, setPlan] = useState(tenant.planId);
  const [limits, setLimits] = useState(tenant.limits);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Plan y límites de ${tenant.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            loading={pending}
            onClick={() =>
              void run(async () => {
                await api('PATCH', `negocios/${tenant.id}`, { planId, limits });
                onSaved();
                onClose();
              }, 'Plan actualizado')
            }
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Notice tone="error">{error.message}</Notice>}
        <Field label="Plan" hint="Al cambiarlo se cargan sus límites. Podés ajustarlos para este negocio">
          {(p) => (
            <Select
              {...p}
              value={planId}
              onChange={(e) => {
                setPlan(e.target.value);
                setLimits(plans.find((x) => x.id === e.target.value)?.limits ?? limits);
              }}
              options={plans.filter((x) => x.active || x.id === tenant.planId).map((x) => ({ value: x.id, label: `${x.name}, ${format.money(x.price)} al mes` }))}
            />
          )}
        </Field>
        <LimitFields value={limits} onChange={setLimits} />
      </div>
    </Dialog>
  );
}

function PlanForm({ plan, order, onClose, onSaved }: { plan: Plan | null; order: number; onClose: () => void; onSaved: () => void }) {
  const { run, pending, error, field } = useAction({ quiet: true });
  const [form, setForm] = useState<Plan>(plan ?? { id: newId(), name: '', price: 0, limits: { members: 3, channels: 1, leads: 2000, campaignMessagesPerMonth: 1000 }, active: true, order });
  return (
    <Dialog
      open
      onClose={onClose}
      title={plan ? `Editar ${plan.name}` : 'Nuevo plan'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            loading={pending}
            disabled={form.name.trim() === ''}
            onClick={() =>
              void run(async () => {
                await api('PUT', `planes/${form.id}`, form);
                onSaved();
                onClose();
              }, 'Plan guardado')
            }
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Notice tone="error">{error.message}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" error={field('name')}>
            {(p) => <Input {...p} autoFocus value={form.name} maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
          </Field>
          <Field label="Precio en dólares al mes" error={field('price')}>
            {(p) => <Input {...p} type="number" min={0} value={form.price} onChange={(e) => setForm({ ...form, price: Math.max(0, Number(e.target.value) || 0) })} />}
          </Field>
        </div>
        <LimitFields value={form.limits} onChange={(limits) => setForm({ ...form, limits })} />
        {plan && <p className="text-xs text-ink-3">Los negocios que ya lo tienen conservan sus límites hasta que les cambies el plan.</p>}
        <Switch label="Disponible para negocios nuevos" checked={form.active} onChange={(active) => setForm({ ...form, active })} />
      </div>
    </Dialog>
  );
}

function Usage({ label, value, limit }: { label: string; value: number; limit: number }) {
  const share = Math.min(100, (value / Math.max(1, limit)) * 100);
  const tone = share >= 100 ? 'var(--bad)' : share >= 85 ? 'var(--warn)' : 'var(--chart-1)';
  return (
    <div className="min-w-0">
      <p className="flex justify-between gap-2 text-xs">
        <span className="truncate text-ink-3">{label}</span>
        <span className="num shrink-0">
          {format.number(value)} / {format.number(limit)}
        </span>
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full" style={{ background: `color-mix(in oklab, ${tone} 20%, var(--panel))` }}>
        <div className="h-full rounded-full" style={{ width: `${share}%`, background: tone }} />
      </div>
    </div>
  );
}

export default function PlatformPage() {
  const { status, superadmin, tenantId, switchTenant, profile, logout } = useAccount();
  const router = useRouter();
  const [view, setView] = useState<'negocios' | 'planes'>('negocios');
  const [data, setData] = useState<{ tenants: Summary[]; plans: Plan[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<{ type: 'nuevo' } | { type: 'plan'; tenant: Summary } | { type: 'estado'; tenant: Summary } | { type: 'editar-plan'; plan: Plan | null } | { type: 'borrar-plan'; plan: Plan } | null>(null);
  const [link, setLink] = useState<{ name: string; link: string | null; existing: boolean } | null>(null);
  const { run } = useAction();

  useEffect(() => {
    if (status === 'fuera') router.replace('/login');
    else if (status === 'sin_configurar') router.replace('/instalacion');
    else if (status === 'dentro' && !superadmin) router.replace('/bandeja');
  }, [status, superadmin, router]);

  const load = useCallback(() => {
    api<{ tenants: Summary[]; plans: Plan[] }>('GET', 'negocios')
      .then((r) => {
        setData(r);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    if (status === 'dentro' && superadmin) load();
  }, [status, superadmin, load]);

  if (status !== 'dentro' || !superadmin) {
    return (
      <main className="h-dvh">
        <PageLoading />
      </main>
    );
  }
  const q = normalize(query);
  const tenants = (data?.tenants ?? []).filter((t) => !q || normalize(t.name).includes(q)).sort((a, b) => b.createdAt - a.createdAt);
  const demo = profile?.demo === true;
  const close = () => setDialog(null);

  return (
    <div className="flex h-dvh flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-2.5 md:px-6">
        <Wordmark />
        <span className="ml-auto truncate text-[0.8125rem] text-ink-3 max-sm:hidden">{profile?.name}</span>
        {tenantId && (
          <Button size="sm" icon={ArrowRight} onClick={() => router.push('/bandeja')} className="max-sm:ml-auto">
            Ir a mi negocio
          </Button>
        )}
        <IconButton label="Salir" icon={LogOut} onClick={() => void logout()} />
      </div>
      <main className="min-h-0 flex-1">
        <Page
          title="Kodialabs"
          subtitle="Negocios, planes y límites"
          actions={
            view === 'negocios' ? (
              <Button size="sm" variant="primary" icon={Plus} disabled={!data} onClick={() => setDialog({ type: 'nuevo' })}>
                Nuevo negocio
              </Button>
            ) : (
              !demo && (
                <Button size="sm" variant="primary" icon={Plus} disabled={!data} onClick={() => setDialog({ type: 'editar-plan', plan: null })}>
                  Nuevo plan
                </Button>
              )
            )
          }
        >
          <div className="flex flex-col gap-5">
            <Tabs
              label="Secciones"
              value={view}
              onChange={setView}
              tabs={[
                { value: 'negocios', label: 'Negocios', count: data?.tenants.length ?? null },
                { value: 'planes', label: 'Planes' },
              ]}
              className="!px-0"
            />
            {error ? (
              <ErrorState message={error} onRetry={load} />
            ) : !data ? (
              <SkeletonRows rows={4} />
            ) : view === 'negocios' ? (
              <>
                {data.tenants.length > 5 && <SearchInput label="Buscar negocio" value={query} onChange={setQuery} className="w-full sm:w-72" />}
                {tenants.length === 0 ? (
                  <Empty icon={Building2} title={data.tenants.length === 0 ? 'Todavía no hay negocios' : 'Ningún negocio con ese nombre'}>
                    {data.tenants.length === 0 && 'Creá el primero: queda listo con su equipo, etapas y un número de pruebas.'}
                  </Empty>
                ) : (
                  <ul className="grid gap-4 lg:grid-cols-2">
                    {tenants.map((t) => (
                      <li key={t.id} className="rounded-2xl border border-line bg-panel p-4 md:p-5">
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-2 font-semibold">
                              {t.name}
                              {t.status === 'suspendido' && <Chip color="rojo">Suspendido</Chip>}
                              {t.demo && <Chip>Demo</Chip>}
                            </p>
                            <p className="mt-0.5 text-xs text-ink-3">
                              {INDUSTRY_TEMPLATES[t.industry].label}. Plan {t.planName}. Desde el {format.day(t.createdAt)}
                            </p>
                          </div>
                          <Menu
                            trigger={<IconButton label={`Acciones para ${t.name}`} icon={EllipsisVertical} size="sm" />}
                            items={[
                              profile?.tenants[t.id]
                                ? {
                                    label: 'Entrar al negocio',
                                    icon: ArrowRight,
                                    onSelect: () => {
                                      switchTenant(t.id);
                                      router.push('/bandeja');
                                    },
                                  }
                                : null,
                              { label: 'Plan y límites', icon: SlidersHorizontal, onSelect: () => setDialog({ type: 'plan', tenant: t }) },
                              t.status === 'activo'
                                ? { label: 'Suspender', icon: Ban, danger: true, onSelect: () => setDialog({ type: 'estado', tenant: t }) }
                                : { label: 'Reactivar', icon: CircleCheck, onSelect: () => setDialog({ type: 'estado', tenant: t }) },
                            ]}
                          />
                        </div>
                        <div className="mt-4 grid grid-cols-3 gap-4">
                          <Usage label="Personas" value={t.usage.members} limit={t.limits.members} />
                          <Usage label="Números" value={t.usage.channels} limit={t.limits.channels} />
                          <Usage label="Leads" value={t.usage.leads} limit={t.limits.leads} />
                        </div>
                        <p className="mt-3 text-xs text-ink-3">
                          {t.usage.openChats === 1 ? '1 chat abierto' : `${format.number(t.usage.openChats)} chats abiertos`}. Hasta {format.number(t.limits.campaignMessagesPerMonth)} mensajes de campaña al mes.
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                {demo && <Notice tone="info">En la demo los planes son solo de consulta.</Notice>}
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {[...data.plans]
                    .sort((a, b) => a.order - b.order)
                    .map((p) => (
                      <Section
                        key={p.id}
                        title={p.name}
                        description={p.active ? `${format.money(p.price)} al mes` : 'No disponible para negocios nuevos'}
                        action={
                          !demo && (
                            <div className="flex">
                              <IconButton label={`Editar ${p.name}`} icon={Pencil} size="sm" onClick={() => setDialog({ type: 'editar-plan', plan: p })} />
                              <IconButton label={`Borrar ${p.name}`} icon={Trash2} size="sm" onClick={() => setDialog({ type: 'borrar-plan', plan: p })} />
                            </div>
                          )
                        }
                      >
                        <dl className="flex flex-col gap-2 text-[0.8125rem]">
                          {LIMITS.map(({ key, label }) => (
                            <div key={key} className="flex justify-between gap-3">
                              <dt className="text-ink-3">{label}</dt>
                              <dd className="num">{format.number(p.limits[key])}</dd>
                            </div>
                          ))}
                        </dl>
                      </Section>
                    ))}
                </div>
              </>
            )}
          </div>
        </Page>
      </main>
      {dialog?.type === 'nuevo' && data && (
        <NewTenant
          plans={data.plans}
          onClose={close}
          onCreated={(r) => {
            setLink(r);
            load();
          }}
        />
      )}
      {dialog?.type === 'plan' && data && <PlanDialog tenant={dialog.tenant} plans={data.plans} onClose={close} onSaved={load} />}
      {dialog?.type === 'editar-plan' && data && <PlanForm plan={dialog.plan} order={data.plans.length + 1} onClose={close} onSaved={load} />}
      {dialog?.type === 'estado' && (
        <Confirm
          open
          onClose={close}
          title={dialog.tenant.status === 'activo' ? `Suspender ${dialog.tenant.name}` : `Reactivar ${dialog.tenant.name}`}
          description={dialog.tenant.status === 'activo' ? 'Nadie del negocio puede entrar y no se envían mensajes. Sus datos se conservan y lo podés reactivar.' : 'Su equipo vuelve a entrar con los mismos datos y permisos.'}
          action={dialog.tenant.status === 'activo' ? 'Suspender' : 'Reactivar'}
          danger={dialog.tenant.status === 'activo'}
          onConfirm={async () => {
            const done = await run(() => api('PATCH', `negocios/${dialog.tenant.id}`, { status: dialog.tenant.status === 'activo' ? 'suspendido' : 'activo' }), dialog.tenant.status === 'activo' ? 'Negocio suspendido' : 'Negocio reactivado');
            if (done) load();
            return done;
          }}
        />
      )}
      {dialog?.type === 'borrar-plan' && (
        <Confirm
          open
          onClose={close}
          title={`Borrar ${dialog.plan.name}`}
          description="Solo se puede si ningún negocio lo tiene."
          action="Borrar"
          danger
          onConfirm={async () => {
            const done = await run(() => api('DELETE', `planes/${dialog.plan.id}`), 'Plan borrado');
            if (done) load();
            return done;
          }}
        />
      )}
      {link && <LinkDialog result={link} onClose={() => setLink(null)} />}
    </div>
  );
}
