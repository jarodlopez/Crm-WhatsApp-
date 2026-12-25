'use client';

import { useState } from 'react';
import { useAction } from '@/client/action';
import { useWorkspace } from '@/client/session';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { colorVar } from '@/shared/colors';
import type { Lead, Stage } from '@/shared/types';

export function StageDot({ stage }: { stage: Stage | undefined }) {
  return <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: colorVar(stage?.color ?? 'gris') }} />;
}

/**
 * Mueve un lead de etapa. Al ganar pide el valor de la venta y al perder, el
 * motivo: sin esos datos los reportes no sirven.
 */
export function useMoveLead(events: { onStart?: (lead: Lead, stageId: string) => void; onEnd?: (lead: Lead) => void } = {}) {
  const { tenant, api } = useWorkspace();
  const { run, pending, field } = useAction();
  const [ask, setAsk] = useState<{ lead: Lead; stage: Stage } | null>(null);
  const [reason, setReason] = useState('');
  const [value, setValue] = useState('');

  const save = async (lead: Lead, stage: Stage, extra: object) => {
    const done = await run(
      () => api.send('POST', `leads/${lead.id}/etapa`, { stageId: stage.id, ...extra }),
      `${lead.name} pasó a ${stage.name}`,
    );
    events.onEnd?.(lead);
    return done;
  };

  const move = (lead: Lead, stageId: string) => {
    const stage = tenant.stages.find((s) => s.id === stageId);
    if (!stage || stageId === lead.stageId) return;
    events.onStart?.(lead, stageId);
    if (stage.kind === 'abierta') {
      void save(lead, stage, {});
      return;
    }
    setReason('');
    setValue(lead.value === null ? '' : String(lead.value));
    setAsk({ lead, stage });
  };

  const cancel = () => {
    if (ask) events.onEnd?.(ask.lead);
    setAsk(null);
  };
  const won = ask?.stage.kind === 'ganada';
  const amount = value.trim() === '' ? null : Number(value.replace(',', '.'));
  const valid = won ? amount === null || (Number.isFinite(amount) && amount >= 0) : reason !== '';

  const dialog = (
    <Dialog
      open={ask !== null}
      onClose={cancel}
      title={won ? 'Registrar venta' : 'Marcar como perdido'}
      description={ask ? `${ask.lead.name} pasa a ${ask.stage.name}.` : undefined}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={cancel}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={!valid}
            loading={pending}
            onClick={async () => {
              if (ask && (await save(ask.lead, ask.stage, won ? { value: amount } : { lostReason: reason }))) setAsk(null);
            }}
          >
            {won ? 'Guardar venta' : 'Marcar perdido'}
          </Button>
        </>
      }
    >
      {won ? (
        <Field label={`Valor de la venta (${tenant.currency})`} error={field('value')} optional>
          {(p) => <Input {...p} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />}
        </Field>
      ) : (
        <Field label="Motivo" hint="Ayuda a entender por qué se pierden ventas">
          {(p) => (
            <Select {...p} placeholder="Elegí un motivo" value={reason} onChange={(e) => setReason(e.target.value)} options={tenant.lostReasons.map((r) => ({ value: r, label: r }))} />
          )}
        </Field>
      )}
    </Dialog>
  );
  return { move, dialog, pending };
}
