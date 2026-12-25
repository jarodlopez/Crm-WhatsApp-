'use client';

import { newId } from '@/client/api';
import { useWorkspace } from '@/client/session';
import { ToggleChips } from '@/components/campaigns/filters';
import { Section } from '@/components/shell/page';
import { Field, Input, Select, Switch } from '@/components/ui/form';
import type { RoutingRule } from '@/shared/types';
import { Rows, SaveBar, TextList, useDraft } from './draft';

export function RulesSettings() {
  const { tenant, teams, members, channels } = useWorkspace();
  const draft = useDraft('routingRules');
  return (
    <div className="flex flex-col gap-5">
      <Section
        title="Reglas de asignación"
        description="Deciden a qué equipo va cada chat nuevo según el anuncio, la campaña, el número o lo que escribe. Se usa la primera que se cumpla, de arriba hacia abajo."
      >
        <Rows<RoutingRule>
          items={draft.draft.routingRules}
          onChange={(routingRules) => draft.set({ routingRules })}
          sortable
          max={50}
          addLabel="Agregar regla"
          empty="Sin reglas: cada chat va al equipo de su número."
          nameOf={(r) => r.name || 'regla'}
          create={() => ({
            id: newId(),
            name: '',
            active: true,
            when: { channelIds: [], adIds: [], campaignContains: [], keywords: [] },
            then: { teamId: tenant.defaultTeamId, skill: null, memberIds: [], tagIds: [] },
          })}
        >
          {(r, set) => {
            const when = (change: Partial<RoutingRule['when']>) => set({ when: { ...r.when, ...change } });
            const then = (change: Partial<RoutingRule['then']>) => set({ then: { ...r.then, ...change } });
            const people = members.filter((m) => m.active && m.role !== 'lectura' && m.teamIds.includes(r.then.teamId));
            return (
              <div className="flex flex-col gap-4">
                <div className="grid items-center gap-x-6 gap-y-2 sm:grid-cols-[1fr_9rem]">
                  <Input aria-label="Nombre de la regla" placeholder="Nombre, por ejemplo: Ortodoncia" maxLength={60} value={r.name} onChange={(e) => set({ name: e.target.value })} />
                  <Switch label="Activa" checked={r.active} onChange={(active) => set({ active })} />
                </div>
                <div className="grid gap-5 lg:grid-cols-2">
                  <div className="flex flex-col gap-3">
                    <p className="text-xs font-medium text-ink-3">Cuando se cumplan todas</p>
                    <TextList label="El mensaje contiene" hint="Basta con una palabra" max={50} value={r.when.keywords} onChange={(keywords) => when({ keywords })} />
                    <TextList label="La campaña del anuncio contiene" max={20} value={r.when.campaignContains} onChange={(campaignContains) => when({ campaignContains })} />
                    <TextList label="ID del anuncio" max={50} value={r.when.adIds} onChange={(adIds) => when({ adIds })} />
                    {channels.length > 1 && <ToggleChips label="Llega al número" options={channels.map((c) => ({ value: c.id, label: c.name }))} value={r.when.channelIds} onChange={(channelIds) => when({ channelIds })} />}
                  </div>
                  <div className="flex flex-col gap-3">
                    <p className="text-xs font-medium text-ink-3">Entonces</p>
                    <Field label="Va al equipo">
                      {(p) => <Select {...p} value={r.then.teamId} onChange={(e) => then({ teamId: e.target.value, memberIds: [] })} options={teams.map((t) => ({ value: t.id, label: t.name }))} />}
                    </Field>
                    <Field label="Preferir a quien tenga la habilidad">
                      {(p) => <Select {...p} placeholder="Cualquiera" value={r.then.skill ?? ''} onChange={(e) => then({ skill: e.target.value || null })} options={tenant.skills.map((s) => ({ value: s, label: s }))} />}
                    </Field>
                    {people.length > 0 && <ToggleChips label="Solo entre estas personas" options={people.map((m) => ({ value: m.id, label: m.name }))} value={r.then.memberIds} onChange={(memberIds) => then({ memberIds })} />}
                    <ToggleChips label="Poner etiquetas" options={tenant.tags.map((t) => ({ value: t.id, label: t.name }))} value={r.then.tagIds} onChange={(tagIds) => then({ tagIds })} />
                  </div>
                </div>
              </div>
            );
          }}
        </Rows>
      </Section>
      <SaveBar draft={draft} />
    </div>
  );
}
