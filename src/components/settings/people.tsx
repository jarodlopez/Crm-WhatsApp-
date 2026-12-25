'use client';

import clsx from 'clsx';
import { Copy, EllipsisVertical, KeyRound, Pencil, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { useWorkspace } from '@/client/session';
import { toast } from '@/client/toast';
import { ToggleChips } from '@/components/campaigns/filters';
import { Section } from '@/components/shell/page';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Notice } from '@/components/ui/feedback';
import { Field, Input, Select, Switch } from '@/components/ui/form';
import { Confirm, Dialog, Menu } from '@/components/ui/overlay';
import { ROLE_HINT, ROLE_LABEL } from '@/shared/labels';
import { ROLES, type Member, type Role } from '@/shared/types';
import { ScheduleEditor } from './schedule';

function MemberForm({ member, onClose, onLink }: { member: Member | null; onClose: () => void; onLink: (result: { name: string; link: string | null; existing: boolean }) => void }) {
  const { tenant, teams, api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [form, setForm] = useState({
    name: member?.name ?? '',
    email: member?.email ?? '',
    role: (member?.role ?? 'asesor') as Role,
    teamIds: member?.teamIds ?? [tenant.defaultTeamId],
    skills: member?.skills ?? [],
    maxOpen: member?.maxOpen ?? null,
    schedule: member?.schedule ?? null,
  });
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const attends = form.role === 'asesor' || form.role === 'supervisor';
  const save = () =>
    run(async () => {
      const { email, ...rest } = form;
      if (member) {
        await api.send('PATCH', `miembros/${member.id}`, rest);
      } else {
        const result = await api.send<{ link: string | null; existing: boolean }>('POST', 'miembros', { ...rest, email });
        onLink({ name: form.name, link: result.link, existing: result.existing });
      }
      onClose();
    }, member ? 'Persona actualizada' : 'Persona agregada');

  return (
    <Dialog
      open
      onClose={onClose}
      title={member ? `Editar a ${member.name}` : 'Agregar persona'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={pending} disabled={!form.name.trim() || !form.email.trim()} onClick={() => void save()}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <Notice tone="error">{error.message}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" error={field('name')}>
            {(p) => <Input {...p} autoFocus value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />}
          </Field>
          <Field label="Correo" hint={member ? 'El correo de acceso no se cambia' : undefined} error={field('email')}>
            {(p) => <Input {...p} type="email" value={form.email} disabled={member !== null} onChange={(e) => set({ email: e.target.value })} />}
          </Field>
          <Field label="Rol" hint={ROLE_HINT[form.role]} error={field('role')}>
            {(p) => <Select {...p} value={form.role} onChange={(e) => set({ role: e.target.value as Role })} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />}
          </Field>
          {attends && (
            <Field label="Máximo de chats abiertos" optional hint="Vacío usa el tope de su equipo">
              {(p) => <Input {...p} type="number" min={0} max={500} value={form.maxOpen ?? ''} onChange={(e) => set({ maxOpen: e.target.value === '' ? null : Math.min(500, Math.max(0, Number(e.target.value))) })} />}
            </Field>
          )}
        </div>
        <ToggleChips label="Equipos" options={teams.map((t) => ({ value: t.id, label: t.name }))} value={form.teamIds} onChange={(teamIds) => set({ teamIds })} />
        {attends && (
          <>
            <ToggleChips label="Habilidades" options={[...new Set([...tenant.skills, ...form.skills])].map((s) => ({ value: s, label: s }))} value={form.skills} onChange={(skills) => set({ skills })} />
            <div>
              <Switch label="Tiene su propio horario" hint="Si no, usa el del negocio" checked={form.schedule !== null} onChange={(own) => set({ schedule: own ? structuredClone(tenant.schedule) : null })} />
              {form.schedule && (
                <div className="mt-3 rounded-xl border border-line p-3">
                  <ScheduleEditor value={form.schedule} onChange={(schedule) => set({ schedule })} />
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

export function LinkDialog({ result, onClose }: { result: { name: string; link: string | null; existing: boolean }; onClose: () => void }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.link!);
      toast.ok('Enlace copiado');
    } catch {
      toast.error('No pudimos copiarlo. Seleccioná el texto y copialo a mano');
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={result.link ? `Acceso para ${result.name}` : result.existing ? `${result.name} ya tiene acceso` : `Se agregó a ${result.name}`}
      footer={
        <Button variant="primary" onClick={onClose}>
          Listo
        </Button>
      }
    >
      {result.link ? (
        <div className="flex flex-col gap-3 text-sm">
          <p>Mandale este enlace por un medio seguro. Con él crea su contraseña y entra. Sirve una sola vez y vence.</p>
          <div className="flex gap-2">
            <Input readOnly aria-label="Enlace de acceso" value={result.link} onFocus={(e) => e.target.select()} />
            <Button icon={Copy} onClick={() => void copy()}>
              Copiar
            </Button>
          </div>
        </div>
      ) : result.existing ? (
        <p className="text-sm">Ese correo ya tenía una cuenta. Entra con su contraseña de siempre y elige este negocio.</p>
      ) : (
        <p className="text-sm">En la demo se agrega la ficha para probar la asignación, sin crear una cuenta real.</p>
      )}
    </Dialog>
  );
}

export function PeopleSettings() {
  const { tenant, me, members, teamOf, api } = useWorkspace();
  const [editing, setEditing] = useState<Member | 'nueva' | null>(null);
  const [link, setLink] = useState<{ name: string; link: string | null; existing: boolean } | null>(null);
  const [off, setOff] = useState<Member | null>(null);
  const { run } = useAction();
  const active = members.filter((m) => m.active).length;
  const list = [...members].sort((a, b) => Number(b.active) - Number(a.active) || ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name));

  return (
    <Section
      title="Personas"
      description={`${active} de ${tenant.limits.members} incluidas en el plan ${tenant.planName}`}
      action={
        <Button size="sm" variant="primary" icon={UserPlus} onClick={() => setEditing('nueva')}>
          Agregar persona
        </Button>
      }
    >
      <ul className="-mx-1">
        {list.map((m) => (
          <li key={m.id} className={clsx('flex items-center gap-3 border-b border-line px-1 py-3 last:border-0', !m.active && 'opacity-55')}>
            <Avatar name={m.name} seed={m.id} size={36} status={m.active ? m.availability : undefined} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {m.name}
                {m.id === me.id && <span className="text-xs font-normal text-ink-3">vos</span>}
                {!m.active && <Chip>Sin acceso</Chip>}
              </p>
              <p className="truncate text-xs text-ink-3">{m.email}</p>
              <p className="mt-0.5 truncate text-xs text-ink-2">
                {ROLE_LABEL[m.role]}
                {m.teamIds.length > 0 && `, ${m.teamIds.map((id) => teamOf(id)?.name ?? 'equipo eliminado').join(' y ')}`}
                {m.skills.length > 0 && `. ${m.skills.join(', ')}`}
              </p>
            </div>
            <Menu
              trigger={<IconButton label={`Acciones para ${m.name}`} icon={EllipsisVertical} size="sm" />}
              items={[
                { label: 'Editar', icon: Pencil, onSelect: () => setEditing(m) },
                m.active && {
                  label: 'Enlace para cambiar contraseña',
                  icon: KeyRound,
                  onSelect: () =>
                    void run(async () => {
                      const r = await api.send<{ link: string }>('POST', `miembros/${m.id}/acceso`);
                      setLink({ name: m.name, link: r.link, existing: true });
                    }),
                },
                m.id !== me.id &&
                  (m.active
                    ? { label: 'Quitar acceso', icon: UserX, danger: true, onSelect: () => setOff(m) }
                    : { label: 'Devolver acceso', icon: UserCheck, onSelect: () => void run(() => api.send('PATCH', `miembros/${m.id}`, { active: true }), 'Acceso devuelto') }),
              ]}
            />
          </li>
        ))}
      </ul>
      {editing && <MemberForm member={editing === 'nueva' ? null : editing} onClose={() => setEditing(null)} onLink={setLink} />}
      {link && <LinkDialog result={link} onClose={() => setLink(null)} />}
      <Confirm
        open={off !== null}
        onClose={() => setOff(null)}
        title={`Quitar acceso a ${off?.name ?? ''}`}
        description="Deja de entrar al negocio y sus chats abiertos vuelven a repartirse. Su historial se conserva y podés devolverle el acceso."
        action="Quitar acceso"
        danger
        onConfirm={() => run(() => api.send('PATCH', `miembros/${off!.id}`, { active: false }), 'Acceso quitado')}
      />
    </Section>
  );
}
