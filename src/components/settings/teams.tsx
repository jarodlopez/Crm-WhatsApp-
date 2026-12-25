'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { useWorkspace } from '@/client/session';
import { Section } from '@/components/shell/page';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Notice } from '@/components/ui/feedback';
import { Field, Input, Select, Switch } from '@/components/ui/form';
import { Confirm, Dialog } from '@/components/ui/overlay';
import { STRATEGY_HINT, STRATEGY_LABEL } from '@/shared/labels';
import { STRATEGIES, type AssignmentPolicy, type SlaPolicy, type Strategy, type Team } from '@/shared/types';
import { ColorPicker, SaveBar, TextList, useDraft } from './draft';

const NEW_TEAM = {
  name: '',
  color: 'azul',
  assignment: { strategy: 'carga', maxOpen: 15, sticky: true, respectSchedule: true, requireOnline: false, reassignOnBreach: false, maxReassignments: 2 } as AssignmentPolicy,
  sla: { firstResponseMin: 10, nextResponseMin: 30, resolutionMin: 1440, warnPct: 70, businessHoursOnly: true, targetPct: 90 } as SlaPolicy,
};

const minutesText = (n: number) => (n === 0 ? 'sin meta' : n < 60 ? `${n} min` : n % 60 === 0 ? `${n / 60} h` : `${Math.floor(n / 60)} h ${n % 60} min`);

function TeamForm({ team, onClose }: { team: Team | null; onClose: () => void }) {
  const { api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [form, setForm] = useState(() => (team ? { name: team.name, color: team.color, assignment: team.assignment, sla: team.sla } : NEW_TEAM));
  const assignment = (change: Partial<AssignmentPolicy>) => setForm((f) => ({ ...f, assignment: { ...f.assignment, ...change } }));
  const sla = (change: Partial<SlaPolicy>) => setForm((f) => ({ ...f, sla: { ...f.sla, ...change } }));
  const whole = (text: string, max: number) => Math.min(max, Math.max(0, Math.round(Number(text) || 0)));
  const save = () =>
    run(async () => {
      await api.send(team ? 'PUT' : 'POST', team ? `equipos/${team.id}` : 'equipos', form);
      onClose();
    }, 'Equipo guardado');
  const goal = (key: 'firstResponseMin' | 'nextResponseMin' | 'resolutionMin', label: string) => (
    <Field label={label} hint={minutesText(form.sla[key])} error={field(`sla.${key}`)}>
      {(p) => <Input {...p} type="number" min={0} max={43200} value={form.sla[key]} onChange={(e) => sla({ [key]: whole(e.target.value, 43200) })} />}
    </Field>
  );

  return (
    <Dialog
      open
      onClose={onClose}
      title={team ? 'Editar equipo' : 'Nuevo equipo'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={pending} disabled={form.name.trim() === ''} onClick={() => void save()}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        {error && <Notice tone="error">{error.message}</Notice>}
        <div className="flex items-end gap-2">
          <ColorPicker label="Color del equipo" value={form.color} onChange={(color) => setForm({ ...form, color })} />
          <Field label="Nombre" className="flex-1" error={field('name')}>
            {(p) => <Input {...p} autoFocus value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
          </Field>
        </div>
        <section>
          <h3 className="mb-3 font-semibold">Asignación de chats</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cómo se reparten" hint={STRATEGY_HINT[form.assignment.strategy]}>
              {(p) => <Select {...p} value={form.assignment.strategy} onChange={(e) => assignment({ strategy: e.target.value as Strategy })} options={STRATEGIES.map((s) => ({ value: s, label: STRATEGY_LABEL[s] }))} />}
            </Field>
            <Field label="Máximo de chats abiertos por persona" hint={form.assignment.maxOpen === 0 ? 'Sin tope' : 'Al llegar, no recibe más. 0 quita el tope'}>
              {(p) => <Input {...p} type="number" min={0} max={500} value={form.assignment.maxOpen} onChange={(e) => assignment({ maxOpen: whole(e.target.value, 500) })} />}
            </Field>
          </div>
          <div className="mt-3 divide-y divide-line">
            <Switch label="Volver con la misma persona" hint="Si el cliente ya fue atendido, intenta primero con quien lo atendió" checked={form.assignment.sticky} onChange={(sticky) => assignment({ sticky })} />
            <Switch label="Respetar el horario de cada persona" checked={form.assignment.respectSchedule} onChange={(respectSchedule) => assignment({ respectSchedule })} />
            <Switch label="Solo a quienes estén conectados" hint="Exige tener la aplicación abierta en los últimos minutos" checked={form.assignment.requireOnline} onChange={(requireOnline) => assignment({ requireOnline })} />
            <Switch label="Reasignar si se vence el SLA" checked={form.assignment.reassignOnBreach} onChange={(reassignOnBreach) => assignment({ reassignOnBreach })} />
          </div>
          {form.assignment.reassignOnBreach && (
            <Field label="Veces que puede cambiar de manos" className="mt-3 sm:max-w-xs">
              {(p) => <Input {...p} type="number" min={1} max={20} value={form.assignment.maxReassignments} onChange={(e) => assignment({ maxReassignments: Math.max(1, whole(e.target.value, 20)) })} />}
            </Field>
          )}
        </section>
        <section>
          <h3 className="font-semibold">Metas de SLA</h3>
          <p className="mb-3 text-[0.8125rem] text-ink-3">En minutos. 0 deja esa métrica sin meta.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            {goal('firstResponseMin', 'Primera respuesta')}
            {goal('nextResponseMin', 'Respuestas siguientes')}
            {goal('resolutionMin', 'Resolución')}
            <Field label="Amarillo desde" hint={`Al ${form.sla.warnPct} % del tiempo`}>
              {(p) => <Input {...p} type="number" min={10} max={95} value={form.sla.warnPct} onChange={(e) => sla({ warnPct: whole(e.target.value, 95) })} />}
            </Field>
            <Field label="Meta de cumplimiento" hint={`${form.sla.targetPct} % de los casos a tiempo`}>
              {(p) => <Input {...p} type="number" min={1} max={100} value={form.sla.targetPct} onChange={(e) => sla({ targetPct: whole(e.target.value, 100) })} />}
            </Field>
          </div>
          <div className="mt-3">
            <Switch label="Contar solo el horario hábil" hint="Los relojes se detienen de noche, en feriados y fuera del horario" checked={form.sla.businessHoursOnly} onChange={(businessHoursOnly) => sla({ businessHoursOnly })} />
          </div>
        </section>
      </div>
    </Dialog>
  );
}

export function TeamsSettings() {
  const { tenant, teams, members, api } = useWorkspace();
  const [editing, setEditing] = useState<Team | 'nuevo' | null>(null);
  const [deleting, setDeleting] = useState<Team | null>(null);
  const draft = useDraft('defaultTeamId', 'skills');
  const { run } = useAction();
  return (
    <div className="flex flex-col gap-5">
      <Section
        title="Equipos"
        description="Cada equipo tiene su forma de repartir chats y sus metas de SLA"
        action={
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setEditing('nuevo')}>
            Nuevo equipo
          </Button>
        }
      >
        <ul className="-mx-1">
          {teams.map((t) => {
            const people = members.filter((m) => m.active && m.teamIds.includes(t.id)).length;
            return (
              <li key={t.id} className="flex items-center gap-3 border-b border-line px-1 py-3 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <Chip color={t.color}>{t.name}</Chip>
                    {t.id === tenant.defaultTeamId && <span className="text-xs font-normal text-ink-3">Principal</span>}
                  </p>
                  <p className="mt-1 text-xs text-ink-3">
                    {people === 1 ? '1 persona' : `${people} personas`}. {STRATEGY_LABEL[t.assignment.strategy]}. Primera respuesta: {minutesText(t.sla.firstResponseMin)}. Resolución: {minutesText(t.sla.resolutionMin)}.
                  </p>
                </div>
                <IconButton label={`Editar ${t.name}`} icon={Pencil} size="sm" onClick={() => setEditing(t)} />
                <IconButton label={`Borrar ${t.name}`} icon={Trash2} size="sm" disabled={t.id === tenant.defaultTeamId} onClick={() => setDeleting(t)} />
              </li>
            );
          })}
        </ul>
      </Section>
      <Section title="Equipo principal" description="Recibe los chats que no cumplen ninguna regla ni tienen equipo en su número">
        <Field label="Equipo" hideLabel className="sm:max-w-sm">
          {(p) => <Select {...p} value={draft.draft.defaultTeamId} onChange={(e) => draft.set({ defaultTeamId: e.target.value })} options={teams.map((t) => ({ value: t.id, label: t.name }))} />}
        </Field>
      </Section>
      <Section title="Habilidades" description="Se asignan a cada persona y las usan las reglas para elegir a quién mandarle el chat">
        <TextList label="Habilidad" max={50} placeholder="Inglés" value={draft.draft.skills} onChange={(skills) => draft.set({ skills })} />
      </Section>
      <SaveBar draft={draft} />
      {editing && <TeamForm team={editing === 'nuevo' ? null : editing} onClose={() => setEditing(null)} />}
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Borrar equipo"
        description={`Se borra ${deleting?.name}. Solo se puede si no tiene personas, números, leads ni chats abiertos.`}
        action="Borrar"
        danger
        onConfirm={() => run(() => api.send('DELETE', `equipos/${deleting!.id}`), 'Equipo borrado')}
      />
    </div>
  );
}
