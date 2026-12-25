import 'server-only';
import { canEditReply, canSeeReply } from '@/shared/permissions';
import type { Member, QuickReply, ReplyScope, Tenant } from '@/shared/types';
import { conflict, forbidden, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { read, tenantRefs } from '../refs';
import { readMedia } from './media';

export interface ReplyInput {
  shortcut: string;
  title: string;
  body: string;
  category: string;
  scope: ReplyScope;
  teamId: string | null;
  mediaId: string | null;
  keepMedia: boolean;
}

export async function saveQuickReply(
  tenant: Tenant,
  member: Member,
  id: string | null,
  input: ReplyInput,
): Promise<{ id: string }> {
  const refs = tenantRefs(tenant.id);
  const before = id ? read<QuickReply>(await refs.quickReplies.doc(id).get()) : null;
  if (id && (!before || !canSeeReply(member, before))) throw notFound('La respuesta');
  if (before && !canEditReply(member, before)) throw forbidden('No podés cambiar esta respuesta');

  const next = {
    scope: input.scope,
    teamId: input.scope === 'equipo' ? input.teamId : null,
    ownerId: before?.ownerId ?? member.id,
  };
  if (input.scope === 'equipo' && !input.teamId) throw invalid('Elegí el equipo');
  if (!canEditReply(member, next)) {
    throw forbidden(
      member.role === 'supervisor'
        ? 'Solo podés compartir respuestas con tus equipos'
        : 'Solo podés crear respuestas personales',
    );
  }

  const media = input.mediaId
    ? (await readMedia(tenant.id, input.mediaId, member)).ref
    : input.keepMedia
      ? (before?.media ?? null)
      : null;
  if (!input.body && !media) throw invalid('Escribí el texto o adjuntá un archivo');

  // El mismo atajo no puede apuntar a dos respuestas que alguien vea a la vez.
  const same = await refs.quickReplies.where('shortcut', '==', input.shortcut).get();
  const clash = same.docs
    .map((d) => read<QuickReply>(d)!)
    .find(
      (r) =>
        r.id !== id &&
        (r.scope === 'negocio' ||
          input.scope === 'negocio' ||
          (r.scope === next.scope && r.teamId === next.teamId && r.ownerId === next.ownerId)),
    );
  if (clash) throw conflict('atajo_repetido', `El atajo /${input.shortcut} ya lo usa "${clash.title}"`);

  const now = Date.now();
  const ref = id ? refs.quickReplies.doc(id) : refs.quickReplies.doc();
  const reply: Omit<QuickReply, 'id'> = {
    shortcut: input.shortcut,
    title: input.title,
    body: input.body,
    category: input.category,
    ...next,
    media,
    uses: before?.uses ?? 0,
    createdAt: before?.createdAt ?? now,
    updatedAt: now,
  };
  const batch = db().batch();
  batch.set(ref, reply);
  if (input.mediaId) batch.update(refs.media.doc(input.mediaId), { quickReplyId: ref.id });
  await batch.commit();
  return { id: ref.id };
}

export async function deleteQuickReply(tenant: Tenant, member: Member, id: string): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const reply = read<QuickReply>(await refs.quickReplies.doc(id).get());
  if (!reply || !canSeeReply(member, reply)) throw notFound('La respuesta');
  if (!canEditReply(member, reply)) throw forbidden('No podés eliminar esta respuesta');
  await refs.quickReplies.doc(id).delete();
}
