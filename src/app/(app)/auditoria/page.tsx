'use client';

import { Download, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { Page } from '@/components/shell/page';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Chip, Empty, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Select } from '@/components/ui/form';
import { auditLog } from '@/shared/queries';
import type { AuditEntry } from '@/shared/types';

const ENTITIES: Record<string, string> = {
  conversacion: 'Chats',
  lead: 'Leads',
  tarea: 'Tareas',
  campana: 'Campañas',
  plantilla: 'Plantillas',
  miembro: 'Personas',
  equipo: 'Equipos',
  canal: 'Números',
  ajustes: 'Ajustes',
  negocio: 'Negocio',
};

const sentence = (text: string) => (text.charAt(0).toUpperCase() + text.slice(1)).replaceAll('_', ' ');

export default function AuditPage() {
  const { tenant, members, format, api } = useWorkspace();
  const [actorId, setActor] = useState('');
  const [entity, setEntity] = useState('');
  const [limit, setLimit] = useState(60);
  const live = useLive<AuditEntry>(tenant.id, auditLog({ actorId, entity }, limit));
  const { run, pending } = useAction();

  return (
    <Page
      title="Auditoría"
      subtitle="Quién hizo qué y cuándo. No se puede editar ni borrar."
      narrow
      actions={
        <Button size="sm" icon={Download} loading={pending} onClick={() => void run(() => api.download('auditoria/exportar'), 'Archivo descargado')}>
          Exportar
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Persona" className="!h-9 !w-auto max-w-52" placeholder="Todas las personas" value={actorId} onChange={(e) => setActor(e.target.value)} options={members.map((m) => ({ value: m.id, label: m.name }))} />
          <Select aria-label="Tipo" className="!h-9 !w-auto" placeholder="Todo" value={entity} onChange={(e) => setEntity(e.target.value)} options={Object.entries(ENTITIES).map(([value, label]) => ({ value, label }))} />
        </div>
      }
    >
      {live.status === 'error' ? (
        <ErrorState message={live.error ?? ''} onRetry={live.retry} />
      ) : live.status === 'cargando' ? (
        <SkeletonRows />
      ) : live.data.length === 0 ? (
        <Empty icon={ScrollText} title="Sin registros con esos filtros" />
      ) : (
        <>
          <ul className="overflow-hidden rounded-2xl border border-line bg-panel">
            {live.data.map((a) => (
              <li key={a.id} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0">
                <Avatar name={a.actorName} seed={a.actorId} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <span className="font-medium">{a.actorName}</span> <Chip className="mx-1 align-middle">{sentence(a.action)}</Chip>
                    <span className="text-ink-3">{ENTITIES[a.entity] ?? sentence(a.entity)}</span>
                  </p>
                  {a.summary && <p className="mt-0.5 text-[0.8125rem] break-words text-ink-2">{a.summary}</p>}
                </div>
                <time className="num shrink-0 text-xs text-ink-3">{format.dayTime(a.at)}</time>
              </li>
            ))}
          </ul>
          {live.more && (
            <div className="flex justify-center p-5">
              <Button size="sm" onClick={() => setLimit((n) => n + 60)}>
                Ver más
              </Button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
