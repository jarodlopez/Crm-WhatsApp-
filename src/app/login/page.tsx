'use client';

import { sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { ArrowRight, Eye, Headset, KeyRound, Shield, UserCog, Users, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAction } from '@/client/action';
import { enterDemo } from '@/client/demo';
import { DEMO, firebase } from '@/client/firebase';
import { useAccount } from '@/client/session';
import { toast } from '@/client/toast';
import { Wordmark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Notice, PageLoading } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/form';
import { ROLE_HINT, ROLE_LABEL } from '@/shared/labels';
import type { Role } from '@/shared/types';

const DEMO_ROLES: { role: Role | 'superadmin'; icon: LucideIcon; name: string }[] = [
  { role: 'asesor', icon: Headset, name: 'Marcela Ruiz' },
  { role: 'supervisor', icon: Users, name: 'Diego Castillo' },
  { role: 'admin', icon: UserCog, name: 'Lucía Fernández' },
  { role: 'lectura', icon: Eye, name: 'Roberto Solís' },
  { role: 'superadmin', icon: Shield, name: 'Equipo Kodialabs' },
];

const LOGIN_ERRORS: Record<string, string> = {
  'auth/invalid-credential': 'El correo o la contraseña no coinciden',
  'auth/wrong-password': 'El correo o la contraseña no coinciden',
  'auth/user-not-found': 'El correo o la contraseña no coinciden',
  'auth/user-disabled': 'Esta cuenta está desactivada. Hablá con tu administrador',
  'auth/too-many-requests': 'Demasiados intentos. Esperá unos minutos o cambiá tu contraseña',
  'auth/network-request-failed': 'Sin conexión. Revisá tu internet y probá de nuevo',
  'auth/invalid-email': 'Escribí un correo válido',
};

function loginError(error: unknown): Error {
  const code = (error as { code?: string }).code ?? '';
  return new Error(LOGIN_ERRORS[code] ?? 'No pudimos iniciar sesión. Probá de nuevo');
}

function DemoAccess() {
  const [pendingRole, setPendingRole] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const { run } = useAction();

  const enter = async (role: Role | 'superadmin') => {
    setPendingRole(role);
    await run(async () => {
      try {
        await enterDemo(role, code || undefined);
      } catch (error) {
        if ((error as { code?: string }).code === 'codigo_demo') setNeedsCode(true);
        throw error;
      }
    });
    setPendingRole(null);
  };

  return (
    <section aria-labelledby="demo" className="flex flex-col gap-3">
      <div>
        <h2 id="demo" className="font-semibold">
          Entrar a la demo
        </h2>
        <p className="text-[0.8125rem] text-ink-3">
          Elegí un rol. Cada uno ve y puede hacer cosas distintas.
        </p>
      </div>
      {needsCode && (
        <Field label="Código de acceso" hint="Te lo dio quien te compartió esta demo">
          {(p) => (
            <Input {...p} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
          )}
        </Field>
      )}
      <ul className="overflow-hidden rounded-2xl border border-line bg-panel">
        {DEMO_ROLES.map(({ role, icon: Icon, name }) => (
          <li key={role} className="border-b border-line last:border-0">
            <button
              type="button"
              disabled={pendingRole !== null}
              aria-busy={pendingRole === role || undefined}
              onClick={() => void enter(role)}
              className="group flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-hover disabled:opacity-50"
            >
              <Icon aria-hidden className="size-[1.125rem] shrink-0 text-lime-text" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {role === 'superadmin' ? 'Superadmin' : ROLE_LABEL[role]}
                  <span className="font-normal text-ink-3"> · {name}</span>
                </span>
                <span className="block truncate text-xs text-ink-3">
                  {role === 'superadmin' ? 'Gestiona negocios, planes y límites' : ROLE_HINT[role]}
                </span>
              </span>
              <ArrowRight
                aria-hidden
                className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-lime-text"
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmailLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { run, pending, error } = useAction({ quiet: true });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try {
        await signInWithEmailAndPassword(firebase().auth, email.trim(), password);
      } catch (cause) {
        throw loginError(cause);
      }
    });
  };

  const forgot = () =>
    void run(async () => {
      if (!email.trim()) throw new Error('Escribí tu correo y te mandamos el enlace');
      await sendPasswordResetEmail(firebase().auth, email.trim()).catch((cause) => {
        // No se revela si el correo existe.
        if ((cause as { code?: string }).code !== 'auth/user-not-found') throw loginError(cause);
      });
      toast.ok('Si el correo tiene cuenta, te llegará un enlace para cambiar la contraseña');
    });

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Correo">
        {(p) => (
          <Input
            {...p}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Field label="Contraseña">
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      {error && <Notice tone="error">{error.message}</Notice>}
      <Button type="submit" variant="primary" loading={pending}>
        Entrar
      </Button>
      <button
        type="button"
        onClick={forgot}
        className="self-center text-[0.8125rem] text-ink-2 underline-offset-4 hover:text-ink hover:underline"
      >
        Olvidé mi contraseña
      </button>
    </form>
  );
}

export default function LoginPage() {
  const { status, superadmin, tenantId } = useAccount();
  const router = useRouter();
  const [withEmail, setWithEmail] = useState(!DEMO);

  useEffect(() => {
    if (status === 'sin_configurar') router.replace('/instalacion');
    if (status === 'dentro') router.replace(superadmin && !tenantId ? '/kodialabs' : '/bandeja');
  }, [status, superadmin, tenantId, router]);

  if (status !== 'fuera') {
    return (
      <main className="h-dvh">
        <PageLoading />
      </main>
    );
  }
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-9 px-5 py-10">
      <div className="flex flex-col gap-5">
        <Wordmark />
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight">
          Todos tus chats de WhatsApp, un solo equipo respondiendo a tiempo.
        </h1>
      </div>
      {DEMO && <DemoAccess />}
      {withEmail ? (
        <section aria-labelledby="correo" className="flex flex-col gap-4">
          <h2 id="correo" className={DEMO ? 'font-semibold' : 'sr-only'}>
            Entrar con tu cuenta
          </h2>
          <EmailLogin />
        </section>
      ) : (
        <Button variant="ghost" icon={KeyRound} onClick={() => setWithEmail(true)}>
          Entrar con correo y contraseña
        </Button>
      )}
    </main>
  );
}
