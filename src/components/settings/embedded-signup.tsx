'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAction } from '@/client/action';
import { useWorkspace } from '@/client/session';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { GRAPH_VERSION } from '@/shared/meta';

/**
 * Embedded Signup de Meta: el cliente conecta su número sin copiar tokens.
 * Está apagado hasta poner NEXT_PUBLIC_META_EMBEDDED_SIGNUP=true.
 */
const APP_ID = process.env.NEXT_PUBLIC_META_APP_ID ?? '';
const CONFIG_ID = process.env.NEXT_PUBLIC_META_CONFIG_ID ?? '';
export const EMBEDDED_SIGNUP = process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP === 'true' && APP_ID !== '' && CONFIG_ID !== '';

interface FacebookSdk {
  init: (options: { appId: string; version: string; autoLogAppEvents: boolean; xfbml: boolean }) => void;
  login: (callback: (response: { authResponse?: { code?: string } | null }) => void, options: Record<string, unknown>) => void;
}
declare global {
  interface Window {
    FB?: FacebookSdk;
  }
}

function loadSdk(): Promise<FacebookSdk> {
  if (window.FB) return Promise.resolve(window.FB);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/es_LA/sdk.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      if (!window.FB) return reject(new Error('Facebook no respondió. Probá de nuevo'));
      window.FB.init({ appId: APP_ID, version: GRAPH_VERSION, autoLogAppEvents: false, xfbml: false });
      resolve(window.FB);
    };
    script.onerror = () => reject(new Error('No pudimos abrir Facebook. Revisá si un bloqueador lo impide'));
    document.head.appendChild(script);
  });
}

function fromFacebook(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === 'https:' && (hostname === 'facebook.com' || hostname.endsWith('.facebook.com'));
  } catch {
    return false;
  }
}

export function EmbeddedSignup({ onClose, onConnected }: { onClose: () => void; onConnected: (id: string) => void }) {
  const { tenant, teams, api } = useWorkspace();
  const { run, pending, error } = useAction({ quiet: true });
  const [name, setName] = useState('');
  const [teamId, setTeam] = useState(tenant.defaultTeamId);
  const [sdk, setSdk] = useState<{ ready: boolean; error: string | null }>({ ready: false, error: null });
  const account = useRef<{ phoneNumberId: string; wabaId: string } | null>(null);

  // Se carga antes: el navegador solo abre la ventana si el clic la abre al instante.
  useEffect(() => {
    loadSdk().then(
      () => setSdk({ ready: true, error: null }),
      (e: Error) => setSdk({ ready: false, error: e.message }),
    );
    const listen = (event: MessageEvent) => {
      if (!fromFacebook(event.origin) || typeof event.data !== 'string') return;
      try {
        const message = JSON.parse(event.data) as { type?: string; data?: { phone_number_id?: string; waba_id?: string } };
        if (message.type !== 'WA_EMBEDDED_SIGNUP' || !message.data?.phone_number_id || !message.data.waba_id) return;
        account.current = { phoneNumberId: message.data.phone_number_id, wabaId: message.data.waba_id };
      } catch {
        // Facebook manda otros mensajes que no son JSON.
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  const connect = useCallback(() => {
    void run(async () => {
      const code = await new Promise<string>((resolve, reject) => {
        window.FB!.login(
          (response) => (response.authResponse?.code ? resolve(response.authResponse.code) : reject(new Error('Cerraste la ventana antes de terminar'))),
          { config_id: CONFIG_ID, response_type: 'code', override_default_response_type: true, extras: { setup: {} } },
        );
      });
      if (!account.current) throw new Error('Facebook no informó qué número elegiste. Repetí la conexión');
      const { id } = await api.send<{ id: string }>('POST', 'canales/conectar', { code, ...account.current, teamId, name });
      onConnected(id);
      onClose();
    }, 'Número conectado');
  }, [run, api, teamId, name, onConnected, onClose]);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Conectar con Facebook"
      description="Se abre una ventana de Meta para elegir la cuenta y el número."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={pending} disabled={!sdk.ready} onClick={connect}>
            Continuar en Facebook
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || sdk.error) && <Notice tone="error">{error?.message ?? sdk.error}</Notice>}
        <Field label="Nombre para reconocerlo">
          {(p) => <Input {...p} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Ventas" />}
        </Field>
        <Field label="Equipo que atiende">{(p) => <Select {...p} value={teamId} onChange={(e) => setTeam(e.target.value)} options={teams.map((t) => ({ value: t.id, label: t.name }))} />}</Field>
      </div>
    </Dialog>
  );
}
