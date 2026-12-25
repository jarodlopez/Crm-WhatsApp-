'use client';

import clsx from 'clsx';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, type ComponentType } from 'react';
import { BusinessSettings, CatalogSettings, FieldsSettings, MessagingSettings, PipelineSettings } from '@/components/settings/business';
import { ChannelsSettings } from '@/components/settings/channels';
import { PeopleSettings } from '@/components/settings/people';
import { RulesSettings } from '@/components/settings/rules';
import { ScheduleSettings } from '@/components/settings/schedule';
import { TeamsSettings } from '@/components/settings/teams';
import { Page } from '@/components/shell/page';
import { PageLoading } from '@/components/ui/feedback';
import { Select } from '@/components/ui/form';

const SECTIONS: { id: string; label: string; view: ComponentType }[] = [
  { id: 'negocio', label: 'Negocio', view: BusinessSettings },
  { id: 'horario', label: 'Horario y feriados', view: ScheduleSettings },
  { id: 'personas', label: 'Personas', view: PeopleSettings },
  { id: 'equipos', label: 'Equipos y SLA', view: TeamsSettings },
  { id: 'numeros', label: 'Números', view: ChannelsSettings },
  { id: 'reglas', label: 'Reglas de asignación', view: RulesSettings },
  { id: 'pipeline', label: 'Etapas del pipeline', view: PipelineSettings },
  { id: 'fichas', label: 'Campos y etiquetas', view: FieldsSettings },
  { id: 'catalogo', label: 'Productos y servicios', view: CatalogSettings },
  { id: 'mensajes', label: 'Bajas y tarifas', view: MessagingSettings },
];

function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const current = SECTIONS.find((s) => s.id === params.get('seccion')) ?? SECTIONS[0]!;
  const go = (id: string) => router.replace(`/ajustes?seccion=${id}`, { scroll: false });
  const View = current.view;
  return (
    <Page title="Ajustes">
      <div className="mx-auto grid max-w-5xl gap-5 lg:grid-cols-[13rem_1fr]">
        <Select aria-label="Sección" className="lg:!hidden" value={current.id} onChange={(e) => go(e.target.value)} options={SECTIONS.map((s) => ({ value: s.id, label: s.label }))} />
        <nav aria-label="Secciones de ajustes" className="sticky top-0 hidden flex-col gap-0.5 self-start lg:flex">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === current.id ? 'page' : undefined}
              onClick={() => go(s.id)}
              className={clsx('rounded-lg px-3 py-2 text-left text-[0.8125rem] font-medium transition-colors', s.id === current.id ? 'bg-lime-soft text-lime-text' : 'text-ink-2 hover:bg-hover hover:text-ink')}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          <View key={current.id} />
        </div>
      </div>
    </Page>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Settings />
    </Suspense>
  );
}
