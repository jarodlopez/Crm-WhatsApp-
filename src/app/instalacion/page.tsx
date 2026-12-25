'use client';

import { CircleAlert, CircleCheck, CircleDashed, CircleX, CloudUpload, Copy, Database, KeyRound, RefreshCw, Shield, Trash2, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useAction } from '@/client/action';
import { errorText, send } from '@/client/api';
import { copyText } from '@/client/clipboard';
import { Wordmark } from '@/components/brand';
import { LinkDialog } from '@/components/settings/people';
import { Section } from '@/components/shell/page';
import { Button } from '@/components/ui/button';
import { ErrorState, Notice, PageLoading } from '@/components/ui/feedback';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Confirm } from '@/components/ui/overlay';

interface Status {
  client: boolean;
  server: boolean;
  demo: boolean;
  open: boolean;
}
type State = 'ok' | 'falta' | 'aviso' | 'opcional';
interface Check {
  id: string;
  label: string;
  state: State;
  detail: string;
}

const LOOK: Record<State, { icon: LucideIcon; tone: string; label: string }> = {
  ok: { icon: CircleCheck, tone: 'text-ok', label: 'Listo' },
  falta: { icon: CircleX, tone: 'text-bad', label: 'Falta' },
  aviso: { icon: CircleAlert, tone: 'text-warn', label: 'Revisar' },
  opcional: { icon: CircleDashed, tone: 'text-ink-3', label: 'Para después' },
};

function Row({ check }: { check: Check }) {
  const { icon: Icon, tone, label } = LOOK[check.state];
  return (
    <li className="flex items-start gap-3 border-b border-line py-3 last:border-0">
      <Icon aria-hidden className={`mt-0.5 size-[1.125rem] shrink-0 ${tone}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium break-words">{check.label}</p>
        <p className="mt-0.5 text-[0.8125rem] break-words text-ink-2">{check.detail}</p>
      </div>
      <span className={`shrink-0 text-xs ${tone}`}>{label}</span>
    </li>
  );
}

const random = (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes));
const hex = (bytes: number) => Array.from(random(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

/** Claves al azar hechas en este navegador. No viajan ni se guardan en ningún lado. */
const makeKeys = () =>
  [
    `ENCRYPTION_KEY=${btoa(String.fromCharCode(...random(32)))}`,
    `CRON_SECRET=${hex(24)}`,
    `SETUP_KEY=${hex(12)}`,
    `META_VERIFY_TOKEN=${hex(16)}`,
    'NEXT_PUBLIC_DEMO_MODE=true',
  ].join('\n');

function KeyMaker() {
  const [keys] = useState(makeKeys);
  return (
    <Section title="Claves para Vercel" description="Se crearon en tu navegador. No se guardan aquí">
      <p className="mb-3 text-[0.8125rem] text-ink-2">
        Pegalas todas juntas en Vercel, en Settings, Environment Variables. Guardalas también en un lugar seguro: si
        perdés ENCRYPTION_KEY, hay que volver a conectar los números.
      </p>
      <Textarea readOnly rows={5} aria-label="Claves para Vercel" value={keys} onFocus={(e) => e.target.select()} className="font-mono text-xs break-all" />
      <Button icon={Copy} className="mt-3" onClick={() => void copyText(keys, 'Claves copiadas')}>
        Copiar todas
      </Button>
    </Section>
  );
}

export default function SetupPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [admin, setAdmin] = useState({ name: '', email: '' });
  const [link, setLink] = useState<string | null>(null);
  const review = useAction({ quiet: true });
  const create = useAction({ quiet: true });
  const demo = useAction({ quiet: true });
  const publish = useAction({ quiet: true });
  const [removing, setRemoving] = useState(false);

  const load = () => {
    send<Status>('GET', '/api/instalacion', undefined, { anonymous: true })
      .then((s) => {
        setStatus(s);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  };
  useEffect(load, []);

  const post = <T,>(body: object) => send<T>('POST', '/api/instalacion', { key, ...body }, { anonymous: true });
  const check = (e?: FormEvent) => {
    e?.preventDefault();
    void review.run(async () => setChecks((await post<{ checks: Check[] }>({ action: 'revisar' })).checks));
  };

  if (error) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <ErrorState message={error} onRetry={load} />
      </main>
    );
  }
  if (!status) {
    return (
      <main className="h-dvh">
        <PageLoading />
      </main>
    );
  }
  const connected = status.client && status.server;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-5 py-10">
      <Wordmark />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Instalación</h1>
        <p className="mt-1 text-sm text-ink-2">
          {connected ? 'Firebase está conectado. Revisá qué falta y creá tu cuenta.' : 'Falta conectar Firebase. Seguí los pasos de SETUP.md, en el repositorio, y volvé a esta página.'}
        </p>
      </div>

      {!checks && (
        <Section title="Conexión">
          <ul>
            <Row check={{ id: 'c', label: 'NEXT_PUBLIC_FIREBASE_CONFIG', state: status.client ? 'ok' : 'falta', detail: status.client ? 'La aplicación sabe a qué proyecto conectarse' : 'Configuración web de Firebase. Después de ponerla en Vercel hay que volver a desplegar' }} />
            <Row check={{ id: 's', label: 'FIREBASE_SERVICE_ACCOUNT', state: status.server ? 'ok' : 'falta', detail: status.server ? 'El servidor puede leer y escribir' : 'Archivo JSON de la cuenta de servicio, completo' }} />
            <Row check={{ id: 'k', label: 'SETUP_KEY', state: status.open ? 'ok' : 'aviso', detail: status.open ? 'Usala abajo. Borrala de Vercel al terminar' : 'Sin ella no se puede revisar ni crear cuentas desde aquí. Si ya terminaste, está bien así' }} />
          </ul>
        </Section>
      )}

      {!connected && !status.open && <KeyMaker />}

      {status.open && (
        <Section title="Revisión completa">
          <form onSubmit={check} className="flex flex-col gap-4">
            {review.error && <Notice tone="error">{review.error.message}</Notice>}
            <div className="flex items-end gap-2">
              <Field label="Clave de instalación" className="flex-1">
                {(p) => <Input {...p} type="password" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} />}
              </Field>
              <Button type="submit" variant="primary" icon={checks ? RefreshCw : KeyRound} loading={review.pending}>
                Revisar
              </Button>
            </div>
          </form>
          {checks && (
            <ul className="mt-4 border-t border-line">
              {checks.map((c) => (
                <Row key={c.id} check={c} />
              ))}
            </ul>
          )}
        </Section>
      )}

      {checks && connected && (
        <>
          <Section title="Reglas e índices" description="Las reglas deciden quién lee cada dato. Los índices permiten buscar y ordenar">
            {publish.error && (
              <Notice tone="error" className="mb-3">
                {publish.error.message}
              </Notice>
            )}
            <p className="mb-3 text-[0.8125rem] text-ink-2">
              Hacelo la primera vez y cuando la revisión diga que son de una versión anterior. Los índices nuevos tardan unos minutos.
            </p>
            <Button
              icon={CloudUpload}
              loading={publish.pending}
              onClick={() => void publish.run(async () => setChecks((await post<{ checks: Check[] }>({ action: 'publicar' })).checks), 'Reglas publicadas. Los índices se están creando')}
            >
              Publicar en Firebase
            </Button>
          </Section>
          <Section title="Tu cuenta de superadmin" description="Gestiona negocios, planes y límites">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void create.run(async () => {
                  const r = await post<{ link: string }>({ action: 'superadmin', ...admin });
                  setLink(r.link);
                  check();
                });
              }}
              className="flex flex-col gap-4"
            >
              {create.error && <Notice tone="error">{create.error.message}</Notice>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nombre">{(p) => <Input {...p} required maxLength={80} value={admin.name} onChange={(e) => setAdmin({ ...admin, name: e.target.value })} />}</Field>
                <Field label="Correo">{(p) => <Input {...p} required type="email" value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} />}</Field>
              </div>
              <Button type="submit" icon={Shield} loading={create.pending} className="self-start">
                Crear superadmin
              </Button>
            </form>
          </Section>
          {status.demo && (
            <Section title="Datos de demostración" description="Tres negocios de ejemplo con chats, leads y reportes. Se renuevan solos cada día.">
              {demo.error && (
                <Notice tone="error" className="mb-3">
                  {demo.error.message}
                </Notice>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button icon={Database} loading={demo.pending} onClick={() => void demo.run(async () => setChecks((await post<{ checks: Check[] }>({ action: 'demo' })).checks), 'Datos de demostración cargados')}>
                  Cargar demo
                </Button>
                <Link href="/login" className="text-sm font-medium text-lime-text hover:underline">
                  Ir a la pantalla de acceso
                </Link>
              </div>
            </Section>
          )}
        </>
      )}
      {!status.demo && checks?.some((c) => c.id === 'demo' && c.state === 'aviso') && (
        <Section title="Datos de demostración" description="La demo está apagada y nadie puede entrar a ella, pero sus datos siguen guardados.">
          <Button icon={Trash2} onClick={() => setRemoving(true)}>
            Borrar datos de demostración
          </Button>
        </Section>
      )}
      <Confirm
        open={removing}
        onClose={() => setRemoving(false)}
        title="Borrar datos de demostración"
        description="Se borran los negocios de ejemplo con sus chats, leads y cuentas. Los negocios reales no se tocan. No se puede deshacer."
        action="Borrar"
        danger
        onConfirm={() => demo.run(async () => setChecks((await post<{ checks: Check[] }>({ action: 'borrar_demo' })).checks), 'Datos de demostración borrados')}
      />
      {link && <LinkDialog result={{ name: admin.name, link, existing: true }} onClose={() => setLink(null)} />}
    </main>
  );
}
