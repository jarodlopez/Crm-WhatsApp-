'use client';

import { Copy, EllipsisVertical, KeyRound, Pencil, Plug, Plus, RefreshCw, Smartphone, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAction } from '@/client/action';
import { errorText } from '@/client/api';
import { useNow } from '@/client/clock';
import { ago } from '@/client/format';
import { useWorkspace } from '@/client/session';
import { toast } from '@/client/toast';
import { DataTable } from '@/components/charts';
import { Section } from '@/components/shell/page';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, Notice, Spinner } from '@/components/ui/feedback';
import { Field, Input, Segmented, Select, Switch } from '@/components/ui/form';
import { Confirm, Dialog, Menu } from '@/components/ui/overlay';
import { FREE_SERVICE_MESSAGES, serviceCost } from '@/shared/campaigns';
import { CHANNEL_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';
import type { Channel, ChannelUsage } from '@/shared/types';
import { EMBEDDED_SIGNUP, EmbeddedSignup } from './embedded-signup';

const STATUS: Record<Channel['status'], { label: string; color: string }> = {
  conectado: { label: 'Conectado', color: 'verde' },
  pendiente: { label: 'Sin probar', color: 'ambar' },
  error: { label: 'Con error', color: 'rojo' },
  desconectado: { label: 'Desconectado', color: 'gris' },
};
const QUALITY: Record<string, string> = { GREEN: 'alta', YELLOW: 'media', RED: 'baja' };

function ChannelForm({ channel, onClose }: { channel: Channel | null; onClose: () => void }) {
  const { tenant, teams, api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [form, setForm] = useState({
    kind: (channel?.kind === 'simulador' || tenant.demo ? 'simulador' : 'whatsapp') as 'simulador' | 'whatsapp',
    name: channel?.name ?? '',
    phone: channel?.phone ?? '',
    teamId: channel?.teamId ?? tenant.defaultTeamId,
    active: channel?.active ?? true,
    dailyLimit: channel?.dailyLimit ?? 250,
    ratePerMinute: channel?.ratePerMinute ?? 60,
    phoneNumberId: channel?.kind === 'whatsapp' ? channel.phoneNumberId : '',
    wabaId: channel?.wabaId ?? '',
    token: '',
  });
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const real = form.kind === 'whatsapp';
  const save = () =>
    run(async () => {
      const result = await api.send<{ status: Channel['status']; lastError: string | null }>(channel ? 'PUT' : 'POST', channel ? `canales/${channel.id}` : 'canales', form);
      if (result.status === 'error') toast.error(`Quedó guardado, pero Meta respondió: ${result.lastError}`);
      else toast.ok('Número guardado');
      onClose();
    });

  return (
    <Dialog
      open
      onClose={onClose}
      title={channel ? `Editar ${channel.name}` : 'Agregar número'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={pending} disabled={form.name.trim() === ''} onClick={() => void save()}>
            {real ? 'Guardar y probar' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <Notice tone="error">{error.message}</Notice>}
        {!channel && !tenant.demo && (
          <Segmented label="Tipo" value={form.kind} onChange={(kind) => set({ kind })} options={[{ value: 'whatsapp', label: 'WhatsApp Cloud API' }, { value: 'simulador', label: 'Simulador' }]} className="self-start" />
        )}
        {tenant.demo && <Notice tone="info">El negocio de demostración solo usa números simulados.</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" hint="Para reconocerlo en la bandeja" error={field('name')}>
            {(p) => <Input {...p} autoFocus value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} placeholder="Ventas" />}
          </Field>
          <Field label="Teléfono" optional={real} hint={real ? 'Se completa solo al conectar' : undefined}>
            {(p) => <Input {...p} type="tel" value={form.phone} maxLength={30} onChange={(e) => set({ phone: e.target.value })} />}
          </Field>
          <Field label="Equipo que atiende">{(p) => <Select {...p} value={form.teamId} onChange={(e) => set({ teamId: e.target.value })} options={teams.map((t) => ({ value: t.id, label: t.name }))} />}</Field>
        </div>
        {real && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ID del número de teléfono" hint="En tu app de Meta: WhatsApp, Configuración de la API" error={field('phoneNumberId')}>
              {(p) => <Input {...p} inputMode="numeric" value={form.phoneNumberId} onChange={(e) => set({ phoneNumberId: e.target.value.replace(/\D/g, '') })} />}
            </Field>
            <Field label="ID de la cuenta de WhatsApp Business" error={field('wabaId')}>
              {(p) => <Input {...p} inputMode="numeric" value={form.wabaId} onChange={(e) => set({ wabaId: e.target.value.replace(/\D/g, '') })} />}
            </Field>
            <Field
              label={channel?.hasToken ? 'Cambiar token de acceso' : 'Token de acceso permanente'}
              className="sm:col-span-2"
              hint={channel?.hasToken ? 'Ya hay uno guardado. Dejalo vacío para conservarlo' : 'Se guarda cifrado y no se vuelve a mostrar'}
              error={field('token')}
            >
              {(p) => <Input {...p} type="password" autoComplete="off" value={form.token} onChange={(e) => set({ token: e.target.value })} />}
            </Field>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Personas nuevas por día" hint={real ? 'Se actualiza con el límite que informa Meta al probar' : 'Límite de Meta para campañas'} error={field('dailyLimit')}>
            {(p) => <Input {...p} type="number" min={1} value={form.dailyLimit} onChange={(e) => set({ dailyLimit: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />}
          </Field>
          <Field label="Mensajes de campaña por minuto" hint="Más lento cuida la calidad del número" error={field('ratePerMinute')}>
            {(p) => <Input {...p} type="number" min={1} max={4800} value={form.ratePerMinute} onChange={(e) => set({ ratePerMinute: Math.min(4800, Math.max(1, Math.round(Number(e.target.value) || 1))) })} />}
          </Field>
        </div>
        <Switch label="Activo" hint="Desactivado no envía mensajes ni campañas" checked={form.active} onChange={(active) => set({ active })} />
      </div>
    </Dialog>
  );
}

function RegisterDialog({ channel, onClose }: { channel: Channel; onClose: () => void }) {
  const { api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [pin, setPin] = useState('');
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Registrar ${channel.name}`}
      description="Meta lo pide una sola vez por número. El PIN activa la verificación en dos pasos: guardalo."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            loading={pending}
            disabled={pin.length !== 6}
            onClick={() =>
              void run(async () => {
                await api.send('POST', `canales/${channel.id}/registrar`, { pin });
                onClose();
              }, 'Número registrado')
            }
          >
            Registrar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Notice tone="error">{error.message}</Notice>}
        <Field label="PIN de 6 dígitos" hint="Si el número ya tenía uno, usá ese" error={field('pin')}>
          {(p) => <Input {...p} autoFocus inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />}
        </Field>
      </div>
    </Dialog>
  );
}

function Usage() {
  const { tenant, channelOf, format, api } = useWorkspace();
  const [state, setState] = useState<{ month: string; channels: ChannelUsage[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api
      .send<{ month: string; channels: ChannelUsage[] }>('GET', 'canales/consumo')
      .then((r) => active && setState(r))
      .catch((e) => active && setError(errorText(e)));
    return () => {
      active = false;
    };
  }, [api]);
  const cost = (u: ChannelUsage) => u.marketing * tenant.rates.marketing + u.utilidad * tenant.rates.utilidad + u.autenticacion * tenant.rates.autenticacion + serviceCost(u.servicio, tenant.rates);
  return (
    <Section title="Mensajes de este mes" description={`Entregados según Meta. Los primeros ${format.number(FREE_SERVICE_MESSAGES)} de servicio de cada número no se cobran.`}>
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !state ? (
        <Spinner label="Cargando consumo" />
      ) : state.channels.length === 0 ? (
        <p className="text-sm text-ink-3">Todavía no hay mensajes entregados este mes.</p>
      ) : (
        <DataTable
          caption="Mensajes entregados por número"
          headers={['Número', 'Servicio', 'Utilidad', 'Marketing', 'Gratis por anuncio', 'Costo estimado']}
          rows={state.channels.map((u) => [
            channelOf(u.channelId)?.name ?? 'Número eliminado',
            format.number(u.servicio),
            format.number(u.utilidad),
            format.number(u.marketing),
            format.number(u.gratis),
            `US$ ${format.number(cost(u), 2)}`,
          ])}
        />
      )}
    </Section>
  );
}

export function ChannelsSettings() {
  const { tenant, channels, teamOf, api } = useWorkspace();
  const now = useNow(60_000);
  const [editing, setEditing] = useState<Channel | 'nuevo' | null>(null);
  const [registering, setRegistering] = useState<Channel | null>(null);
  const [deleting, setDeleting] = useState<Channel | null>(null);
  const [embedded, setEmbedded] = useState(false);
  const { run, pending } = useAction();
  const webhook = `${window.location.origin}/api/webhooks/whatsapp`;
  const real = channels.some((c) => c.kind === 'whatsapp');

  const test = (c: Channel) =>
    run(async () => {
      const r = await api.send<{ status: Channel['status']; lastError: string | null }>('POST', `canales/${c.id}/probar`);
      if (r.status === 'conectado') toast.ok('El número responde bien');
      else toast.error(`Meta respondió: ${r.lastError ?? 'sin detalle'}`);
    });

  return (
    <div className="flex flex-col gap-5">
      <Section
        title="Números"
        description={`${channels.length} de ${tenant.limits.channels} incluidos en el plan ${tenant.planName}`}
        action={
          <div className="flex flex-wrap gap-2">
            {EMBEDDED_SIGNUP && !tenant.demo && (
              <Button size="sm" variant="primary" icon={Plug} onClick={() => setEmbedded(true)}>
                Conectar con Facebook
              </Button>
            )}
            <Button size="sm" variant={EMBEDDED_SIGNUP && !tenant.demo ? 'secondary' : 'primary'} icon={Plus} onClick={() => setEditing('nuevo')}>
              Agregar número
            </Button>
          </div>
        }
      >
        {channels.length === 0 ? (
          <Empty icon={Smartphone} title="Todavía no hay números">
            Agregá el primero para empezar a recibir mensajes.
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {channels.map((c) => (
              <li key={c.id} className="rounded-xl border border-line bg-bg p-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {c.name}
                      <Chip color={STATUS[c.status].color}>{STATUS[c.status].label}</Chip>
                      {!c.active && <Chip>Inactivo</Chip>}
                    </p>
                    <p className="mt-1 text-[0.8125rem] text-ink-2">
                      {CHANNEL_LABEL[c.kind]}
                      {c.phone && `, ${formatPhone(c.phone)}`}
                      {c.verifiedName && `, ${c.verifiedName}`}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      Atiende {teamOf(c.teamId)?.name ?? 'un equipo eliminado'}. Hasta {c.dailyLimit} personas nuevas por día.
                      {QUALITY[c.quality] && ` Calidad ${QUALITY[c.quality]}.`}
                      {c.lastInboundAt && ` Último mensaje ${ago(c.lastInboundAt, now)}.`}
                    </p>
                  </div>
                  <Menu
                    trigger={<IconButton label={`Acciones para ${c.name}`} icon={EllipsisVertical} size="sm" />}
                    items={[
                      { label: 'Editar', icon: Pencil, onSelect: () => setEditing(c) },
                      { label: 'Probar conexión', icon: RefreshCw, disabled: pending, onSelect: () => void test(c) },
                      c.kind === 'whatsapp' && { label: 'Registrar en Meta', icon: KeyRound, onSelect: () => setRegistering(c) },
                      { label: 'Borrar', icon: Trash2, danger: true, onSelect: () => setDeleting(c) },
                    ]}
                  />
                </div>
                {c.lastError && (
                  <Notice tone="error" className="mt-3">
                    {c.lastError}
                  </Notice>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {!tenant.demo && (
        <Section title="Recepción de mensajes" description={real ? 'Configurá esta dirección una sola vez en tu app de Meta' : 'La vas a necesitar al conectar tu primer número de WhatsApp'}>
          <div className="flex gap-2">
            <Input readOnly aria-label="Dirección del webhook" value={webhook} onFocus={(e) => e.target.select()} />
            <Button
              icon={Copy}
              onClick={() =>
                void navigator.clipboard.writeText(webhook).then(
                  () => toast.ok('Dirección copiada'),
                  () => toast.error('No pudimos copiarla. Seleccioná el texto'),
                )
              }
            >
              Copiar
            </Button>
          </div>
          <p className="mt-2 text-xs text-ink-3">
            En Meta va en WhatsApp, Configuración, Webhook. El token de verificación es el valor de META_VERIFY_TOKEN en Vercel. Suscribí el campo messages.
          </p>
        </Section>
      )}
      <Usage />
      {editing && <ChannelForm channel={editing === 'nuevo' ? null : editing} onClose={() => setEditing(null)} />}
      {registering && <RegisterDialog channel={registering} onClose={() => setRegistering(null)} />}
      {embedded && <EmbeddedSignup onClose={() => setEmbedded(false)} onConnected={() => undefined} />}
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Borrar ${deleting?.name ?? ''}`}
        description="Solo se puede si no tiene conversaciones. Si ya las tiene, desactivalo."
        action="Borrar"
        danger
        onConfirm={() => run(() => api.send('DELETE', `canales/${deleting!.id}`), 'Número borrado')}
      />
    </div>
  );
}
