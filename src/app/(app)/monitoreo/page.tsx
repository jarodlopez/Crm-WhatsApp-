'use client';

import clsx from 'clsx';
import { ArrowRightLeft, CircleCheckBig } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAction } from '@/client/action';
import { errorText } from '@/client/api';
import { useNow } from '@/client/clock';
import { duration, percent } from '@/client/format';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { AssignDialog } from '@/components/inbox/dialogs';
import { Page, Section } from '@/components/shell/page';
import { ringOf, SlaTag } from '@/components/sla';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Empty, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Select } from '@/components/ui/form';
import { AVAILABILITY_LABEL } from '@/shared/labels';
import { chatsByStatus, waitingChats } from '@/shared/queries';
import { lightOf } from '@/shared/sla';
import type { Report } from '@/shared/stats';
import { dateKey } from '@/shared/time';
import { AVAILABILITY, type Availability, type Conversation } from '@/shared/types';

function Figure({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="min-w-0 px-4 py-3.5">
      <p className="truncate text-xs text-ink-3">{label}</p>
      <p className={clsx('mt-1 truncate text-2xl font-semibold tracking-tight', tone)}>{value}</p>
      {hint && <p className="truncate text-2xs text-ink-3">{hint}</p>}
    </div>
  );
}

export default function MonitorPage() {
  const { tenant, me, members, teams, teamOf, api } = useWorkspace();
  const now = useNow(1000);
  const [teamId, setTeam] = useState('');
  const [moving, setMoving] = useState<Conversation | null>(null);
  const [today, setToday] = useState<{ report: Report | null; error: string | null }>({ report: null, error: null });
  const { run } = useAction();
  const waiting = useLive<Conversation>(tenant.id, waitingChats(me, 200));
  const open = useLive<Conversation>(tenant.id, chatsByStatus(me, 'abierta', 300));
  const day = dateKey(now, tenant.timezone);

  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .send<{ current: Report }>('GET', `reportes?from=${day}&to=${day}&teamId=${teamId}`)
        .then((r) => active && setToday({ report: r.current, error: null }))
        .catch((e) => active && setToday({ report: null, error: errorText(e) }));
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, day, teamId]);

  const inTeam = (c: Conversation) => !teamId || c.teamId === teamId;
  const list = waiting.data.filter(inTeam);
  const chats = open.data.filter(inTeam);
  const lights = { rojo: 0, amarillo: 0, verde: 0, al_dia: 0 };
  for (const c of list) lights[lightOf(c.sla, now)]++;
  const queue = chats.filter((c) => c.assigneeId === null).length;
  const myTeams = me.role === 'admin' ? teams : teams.filter((t) => me.teamIds.includes(t.id));
  const agents = members
    .filter((m) => m.active && (m.role === 'asesor' || m.role === 'supervisor'))
    .filter((m) => (teamId ? m.teamIds.includes(teamId) : me.role === 'admin' || m.teamIds.some((t) => me.teamIds.includes(t))))
    .map((m) => {
      const own = chats.filter((c) => c.assigneeId === m.id);
      const late = own.filter((c) => lightOf(c.sla, now) === 'rojo').length;
      return { m, open: own.length, waiting: own.filter((c) => c.sla.waitingSince !== null).length, late };
    })
    .sort((a, b) => b.late - a.late || b.open - a.open);
  const t = today.report?.totals;

  return (
    <Page
      title="Monitoreo"
      subtitle="En vivo"
      actions={
        myTeams.length > 1 && <Select aria-label="Equipo" className="!h-8 !w-auto" placeholder="Todos los equipos" value={teamId} onChange={(e) => setTeam(e.target.value)} options={myTeams.map((x) => ({ value: x.id, label: x.name }))} />
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 divide-line overflow-hidden rounded-2xl border border-line bg-panel sm:grid-cols-4 lg:grid-cols-7 lg:divide-x">
          <Figure label="Vencidos" value={String(lights.rojo)} tone={lights.rojo > 0 ? 'text-bad' : undefined} />
          <Figure label="Por vencer" value={String(lights.amarillo)} tone={lights.amarillo > 0 ? 'text-warn' : undefined} />
          <Figure label="A tiempo" value={String(lights.verde)} tone="text-ok" />
          <Figure label="Sin asignar" value={String(queue)} />
          <Figure label="Abiertos" value={String(chats.length)} />
          <Figure label="Primera respuesta hoy" value={t ? duration(t.first.avgMs) : '—'} hint={t ? `${percent(t.first.compliance)} dentro de la meta` : undefined} />
          <Figure label="Respuesta promedio hoy" value={t ? duration(t.next.avgMs) : '—'} hint={t ? `${percent(t.next.compliance)} dentro de la meta` : undefined} />
        </div>
        {today.error && <p className="text-xs text-ink-3">Los tiempos de hoy no cargaron: {today.error}</p>}

        <div className="grid items-start gap-5 xl:grid-cols-[1fr_26rem]">
          <Section title="Esperando respuesta" description="Del más urgente al menos urgente">
            {waiting.status === 'error' ? (
              <ErrorState message={waiting.error ?? ''} onRetry={waiting.retry} />
            ) : waiting.status === 'cargando' ? (
              <SkeletonRows rows={5} />
            ) : list.length === 0 ? (
              <Empty icon={CircleCheckBig} title="Nadie está esperando" />
            ) : (
              <ul className="-mx-1">
                {list.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 border-b border-line px-1 py-2.5 last:border-0">
                    <Avatar name={c.contact.name} seed={c.leadId} size={36} ring={ringOf(c.sla, now)} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/bandeja?c=${c.id}`} className="block truncate text-sm font-medium hover:underline">
                        {c.contact.name}
                      </Link>
                      <p className="truncate text-xs text-ink-3">
                        {c.assigneeName ?? 'Sin asignar'} · {teamOf(c.teamId)?.name}
                      </p>
                    </div>
                    <SlaTag sla={c.sla} now={now} />
                    <Button size="sm" variant="ghost" icon={ArrowRightLeft} aria-label={`Reasignar a ${c.contact.name}`} onClick={() => setMoving(c)}>
                      <span className="hidden sm:inline">Reasignar</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Equipo" description="Chats abiertos y disponibilidad">
            {agents.length === 0 ? (
              <p className="text-sm text-ink-3">Este equipo no tiene asesores.</p>
            ) : (
              <ul className="-mx-1">
                {agents.map(({ m, open: total, waiting: wait, late }) => (
                  <li key={m.id} className="flex items-center gap-3 border-b border-line px-1 py-2.5 last:border-0">
                    <Avatar name={m.name} seed={m.id} size={34} status={m.availability} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{m.name}</p>
                      <p className="text-xs text-ink-3">
                        {total === 1 ? '1 abierto' : `${total} abiertos`}, {wait === 1 ? '1 espera' : `${wait} esperan`}
                        {late > 0 && <span className="block text-bad">{late === 1 ? '1 vencido' : `${late} vencidos`}</span>}
                      </p>
                    </div>
                    <Select
                      aria-label={`Disponibilidad de ${m.name}`}
                      className="!h-8 !w-32 !text-xs"
                      value={m.availability}
                      onChange={(e) => void run(() => api.send('POST', `miembros/${m.id}/disponibilidad`, { availability: e.target.value }), 'Disponibilidad actualizada')}
                      options={AVAILABILITY.map((a: Availability) => ({ value: a, label: AVAILABILITY_LABEL[a] }))}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
      {moving && <AssignDialog chat={moving} open onClose={() => setMoving(null)} />}
    </Page>
  );
}
