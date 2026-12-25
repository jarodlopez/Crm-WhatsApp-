'use client';

import { ExternalLink, RotateCcw, Send, Users } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useAction } from '@/client/action';
import { send } from '@/client/api';
import { DEMO } from '@/client/firebase';
import { useWorkspace } from '@/client/session';
import { Page, Section } from '@/components/shell/page';
import { Button } from '@/components/ui/button';
import { Empty, Notice } from '@/components/ui/feedback';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Confirm } from '@/components/ui/overlay';
import { MESSAGE_TYPE_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';

const PEOPLE = [
  { name: 'Mariela Duarte', phone: '+505 8800 0901' },
  { name: 'Rodrigo Hernández', phone: '+505 8800 0902' },
  { name: 'Tatiana Flores', phone: '+505 8800 0903' },
];

const IDEAS: Record<string, string[]> = {
  clinica: ['Hola, vi el anuncio de la limpieza dental', '¿Tienen cita para mañana?', 'Quiero información de brackets', 'BAJA'],
  dealer: ['Hola, ¿todavía tienen la pick-up?', '¿Qué piden para el crédito?', '¿Reciben mi carro usado?', 'BAJA'],
  tienda: ['Hola, ¿tienen la camisa en talla M?', '¿Hacen envíos?', 'Quiero comprar al por mayor', 'BAJA'],
  otro: ['Hola, quiero más información', '¿Cuál es el precio?', 'BAJA'],
};

const ERRORS = [
  { value: '', label: 'Sin error: los mensajes llegan' },
  { value: '131026', label: '131026: el número no tiene WhatsApp' },
  { value: '131047', label: '131047: pasaron más de 24 horas' },
  { value: '130429', label: '130429: demasiados mensajes, reintenta' },
];

export default function SimulatorPage() {
  const { tenant, channels, api, me } = useWorkspace();
  const simulators = channels.filter((c) => c.kind === 'simulador' && c.active);
  const [form, setForm] = useState({
    channelId: simulators[0]?.id ?? '',
    name: PEOPLE[0]!.name,
    phone: PEOPLE[0]!.phone,
    kind: 'texto',
    text: IDEAS[tenant.industry]![0]!,
    ad: '',
    hidePhone: false,
  });
  const [count, setCount] = useState('5');
  const [reset, setReset] = useState(false);
  const message = useAction();
  const burst = useAction();
  const failure = useAction();
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const channel = simulators.find((c) => c.id === form.channelId);

  if (simulators.length === 0) {
    return (
      <Page title="Simulador">
        <Empty icon={Send} title="No hay números de prueba">
          Un admin puede agregar un número de tipo simulador en Ajustes, Números.
        </Empty>
      </Page>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void message.run(async () => {
      await api.send('POST', 'simulador/mensaje', form);
      if (form.kind === 'texto') set({ text: '' });
    }, `Llegó el mensaje de ${form.name}`);
  };

  return (
    <Page
      title="Simulador"
      subtitle="Escribí como si fueras el cliente. Usa el mismo camino que un mensaje real de WhatsApp."
      actions={
        <Link href="/bandeja" className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-lime-text hover:underline">
          Ver bandeja <ExternalLink aria-hidden className="size-3.5" />
        </Link>
      }
    >
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <Section title="Mensaje de un cliente">
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-wrap gap-1.5 sm:col-span-2">
              {PEOPLE.map((p) => (
                <Button key={p.phone} size="sm" variant={form.phone === p.phone ? 'primary' : 'secondary'} onClick={() => set(p)}>
                  {p.name}
                </Button>
              ))}
            </div>
            <Field label="Nombre" error={message.field('name')}>
              {(p) => <Input {...p} required value={form.name} onChange={(e) => set({ name: e.target.value })} />}
            </Field>
            <Field label="Teléfono" error={message.field('phone')}>
              {(p) => <Input {...p} required type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} />}
            </Field>
            <Field label="Número del negocio">
              {(p) => <Select {...p} value={form.channelId} onChange={(e) => set({ channelId: e.target.value })} options={simulators.map((c) => ({ value: c.id, label: `${c.name}${c.phone ? ` ${formatPhone(c.phone)}` : ''}` }))} />}
            </Field>
            <Field label="Tipo de mensaje">
              {(p) => <Select {...p} value={form.kind} onChange={(e) => set({ kind: e.target.value })} options={(['texto', 'imagen', 'audio', 'documento', 'ubicacion'] as const).map((k) => ({ value: k, label: k === 'texto' ? 'Texto' : MESSAGE_TYPE_LABEL[k] }))} />}
            </Field>
            {(form.kind === 'texto' || form.kind === 'imagen' || form.kind === 'documento') && (
              <Field label={form.kind === 'texto' ? 'Mensaje' : 'Texto que acompaña'} className="sm:col-span-2" error={message.field('text')}>
                {(p) => <Textarea {...p} required={form.kind === 'texto'} value={form.text} maxLength={2000} onChange={(e) => set({ text: e.target.value })} />}
              </Field>
            )}
            {form.kind === 'texto' && (
              <div className="-mt-2 flex flex-wrap gap-1.5 sm:col-span-2">
                {IDEAS[tenant.industry]!.map((t) => (
                  <button key={t} type="button" onClick={() => set({ text: t })} className="rounded-full border border-line px-3 py-1 text-xs text-ink-2 hover:bg-hover hover:text-ink">
                    {t}
                  </button>
                ))}
              </div>
            )}
            <Field label="Cómo llegó">
              {(p) => <Select {...p} value={form.ad} onChange={(e) => set({ ad: e.target.value })} options={[{ value: '', label: 'Escribió directo' }, { value: 'a', label: 'Anuncio A' }, { value: 'b', label: 'Anuncio B' }, { value: 'c', label: 'Anuncio C' }]} />}
            </Field>
            <Checkbox className="self-end pb-2" checked={form.hidePhone} onChange={(e) => set({ hidePhone: e.target.checked })} label="Oculta su teléfono" hint="Usa nombre de usuario de WhatsApp" />
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" icon={Send} loading={message.pending}>
                Enviar como cliente
              </Button>
            </div>
          </form>
        </Section>

        <div className="flex flex-col gap-5">
          <Section title="Varios clientes a la vez" description="Para ver el reparto y el semáforo de SLA.">
            <div className="flex items-end gap-2">
              <Field label="Cantidad" className="flex-1">
                {(p) => <Select {...p} value={count} onChange={(e) => setCount(e.target.value)} options={['3', '5', '10', '15'].map((n) => ({ value: n, label: `${n} clientes` }))} />}
              </Field>
              <Button icon={Users} loading={burst.pending} onClick={() => void burst.run(() => api.send('POST', 'simulador/rafaga', { channelId: form.channelId, count: Number(count) }), `Escribieron ${count} clientes`)}>
                Simular
              </Button>
            </div>
          </Section>
          <Section title="Errores de WhatsApp" description="Los próximos envíos de este número fallan con el error que elijás.">
            <Field label="Error" hideLabel>
              {(p) => (
                <Select
                  {...p}
                  disabled={failure.pending}
                  value={String(channel?.simError ?? '')}
                  onChange={(e) => {
                    const code = e.target.value ? Number(e.target.value) : null;
                    void failure.run(() => api.send('POST', 'simulador/error', { channelId: form.channelId, code }), code ? 'Los próximos envíos van a fallar' : 'Los envíos vuelven a salir bien');
                  }}
                  options={ERRORS}
                />
              )}
            </Field>
            {channel?.simError && (
              <Notice tone="aviso" className="mt-3">
                Error activo en {channel.name}. Volvé a &quot;Sin error&quot; al terminar.
              </Notice>
            )}
          </Section>
          {DEMO && me.demo && me.role === 'admin' && (
            <Section title="Datos de la demo" description="Vuelve a dejar los tres negocios como al inicio. Tarda menos de un minuto.">
              <Button icon={RotateCcw} onClick={() => setReset(true)}>
                Reiniciar demo
              </Button>
              <Confirm
                open={reset}
                onClose={() => setReset(false)}
                title="Reiniciar la demo"
                description="Se borran los chats, leads y cambios hechos en los negocios de demostración, para todas las personas que la estén probando."
                action="Reiniciar"
                danger
                onConfirm={() => message.run(() => send('POST', '/api/demo/reiniciar'), 'La demo quedó como al inicio')}
              />
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}
