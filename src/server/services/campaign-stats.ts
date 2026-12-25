import 'server-only';
import { AggregateField } from 'firebase-admin/firestore';
import { defer } from '../defer';
import { tenantRefs } from '../refs';

/**
 * Las métricas de una campaña se cuentan sobre sus destinatarios, que son la
 * fuente real. Así no hay contadores que se desvíen ni un documento que reciba
 * miles de escrituras seguidas. Contar cuesta una lectura cada mil personas.
 */
export async function refreshCampaign(tenantId: string, campaignId: string): Promise<void> {
  const ref = tenantRefs(tenantId).campaigns.doc(campaignId);
  const recipients = ref.collection('recipients');
  const reached = (field: string) =>
    recipients
      .where(field, '>', 0)
      .count()
      .get()
      .then((s) => s.data().count);
  const equals = (field: string, value: unknown) =>
    recipients
      .where(field, '==', value)
      .count()
      .get()
      .then((s) => s.data().count);

  const [enviados, entregados, leidos, respondidos, convertidos, fallidos, bajas, sums] =
    await Promise.all([
      reached('sentAt'),
      reached('deliveredAt'),
      reached('readAt'),
      reached('repliedAt'),
      reached('convertedAt'),
      equals('status', 'fallido'),
      equals('optedOut', true),
      recipients
        .aggregate({ costo: AggregateField.sum('cost'), ingresos: AggregateField.sum('revenue') })
        .get()
        .then((s) => s.data()),
    ]);
  await ref.update({
    'stats.enviados': enviados,
    'stats.entregados': entregados,
    'stats.leidos': leidos,
    'stats.respondidos': respondidos,
    'stats.convertidos': convertidos,
    'stats.fallidos': fallidos,
    'stats.bajas': bajas,
    'stats.costo': Math.round((sums.costo ?? 0) * 10_000) / 10_000,
    'stats.ingresos': sums.ingresos ?? 0,
  });
}

const waiting = new Set<string>();

/** Junta varios avisos seguidos en un solo recuento. */
export function refreshCampaignSoon(tenantId: string, campaignId: string): void {
  const key = `${tenantId}/${campaignId}`;
  if (waiting.has(key)) return;
  waiting.add(key);
  defer(async () => {
    await new Promise((r) => setTimeout(r, 2500 * Number(process.env.SIM_SPEED ?? 1)));
    waiting.delete(key);
    await refreshCampaign(tenantId, campaignId);
  });
}
