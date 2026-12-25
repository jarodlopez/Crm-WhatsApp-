import 'server-only';
import { getStorage } from 'firebase-admin/storage';
import { canSeeConversation, canSeeReply } from '@/shared/permissions';
import type { Conversation, MediaRef, Member, QuickReply } from '@/shared/types';
import { env } from '../env';
import { ApiError, forbidden, invalid, notFound } from '../errors';
import { db, firebaseApp } from '../firebase';
import { read, tenantRefs } from '../refs';

/**
 * Archivos. Sin FIREBASE_STORAGE_BUCKET se guardan por trozos en Firestore, lo
 * que permite la demo sin tarjeta. Con el bucket van a Cloud Storage.
 */

/** Un documento de Firestore admite 1 MiB: se deja margen. */
export const CHUNK_BYTES = 900_000;
const MB = 1024 * 1024;

/** Tipos que acepta WhatsApp para enviar */
const ALLOWED: Record<string, number> = {
  'image/jpeg': 5 * MB,
  'image/png': 5 * MB,
  'audio/aac': 16 * MB,
  'audio/mp4': 16 * MB,
  'audio/mpeg': 16 * MB,
  'audio/amr': 16 * MB,
  'audio/ogg': 16 * MB,
  'video/mp4': 16 * MB,
  'video/3gpp': 16 * MB,
  'application/pdf': 16 * MB,
  'text/plain': 16 * MB,
  'application/msword': 16 * MB,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 16 * MB,
  'application/vnd.ms-excel': 16 * MB,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 16 * MB,
  'application/vnd.ms-powerpoint': 16 * MB,
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 16 * MB,
};

/** Tope al guardar en Firestore */
const FIRESTORE_MAX = 5 * MB;

interface MediaDoc {
  id: string;
  name: string;
  mime: string;
  size: number;
  chunks: number;
  state: 'subiendo' | 'lista';
  where: 'firestore' | 'bucket';
  createdBy: string;
  conversationId: string | null;
  quickReplyId: string | null;
  createdAt: number;
}

const useBucket = () => Boolean(env.mediaBucket);
const bucketFile = (tenantId: string, id: string) =>
  getStorage(firebaseApp()).bucket(env.mediaBucket).file(`negocios/${tenantId}/${id}`);

export function maxSize(mime: string): number | null {
  const limit = ALLOWED[mime];
  if (!limit) return null;
  return useBucket() ? limit : Math.min(limit, FIRESTORE_MAX);
}

export async function createUpload(
  tenantId: string,
  member: Member,
  file: { name: string; mime: string; size: number },
): Promise<{ id: string; chunkBytes: number; chunks: number }> {
  const limit = maxSize(file.mime);
  if (limit === null) throw invalid('WhatsApp no acepta ese tipo de archivo');
  if (file.size > limit) {
    throw invalid(`El archivo supera el máximo de ${Math.round(limit / MB)} MB`);
  }
  const ref = tenantRefs(tenantId).media.doc();
  const chunks = Math.ceil(file.size / CHUNK_BYTES);
  const media: Omit<MediaDoc, 'id'> = {
    name: file.name.replace(/[\\/\r\n"]/g, '_'),
    mime: file.mime,
    size: file.size,
    chunks,
    state: 'subiendo',
    where: 'firestore',
    createdBy: member.id,
    conversationId: null,
    quickReplyId: null,
    createdAt: Date.now(),
  };
  await ref.set(media);
  return { id: ref.id, chunkBytes: CHUNK_BYTES, chunks };
}

export async function putChunk(
  tenantId: string,
  member: Member,
  id: string,
  index: number,
  data: Buffer,
): Promise<void> {
  const ref = tenantRefs(tenantId).media.doc(id);
  const media = read<MediaDoc>(await ref.get());
  if (!media || media.createdBy !== member.id) throw notFound('El archivo');
  if (media.state !== 'subiendo') throw invalid('Ese archivo ya se subió');
  if (!Number.isInteger(index) || index < 0 || index >= media.chunks) throw invalid('Parte no válida');
  const expected = Math.min(CHUNK_BYTES, media.size - index * CHUNK_BYTES);
  if (data.length !== expected) throw invalid('El archivo llegó incompleto. Volvé a subirlo');
  await ref.collection('chunks').doc(String(index)).set({ data });
}

/** Primeros bytes de cada tipo: evita que un archivo se haga pasar por otro. */
export function looksLike(mime: string, head: Buffer): boolean {
  const hex = head.subarray(0, 12).toString('hex');
  const ascii = head.subarray(0, 12).toString('latin1');
  switch (mime) {
    case 'image/jpeg':
      return hex.startsWith('ffd8ff');
    case 'image/png':
      return hex.startsWith('89504e470d0a1a0a');
    case 'application/pdf':
      return ascii.startsWith('%PDF');
    case 'audio/ogg':
      return ascii.startsWith('OggS');
    case 'video/mp4':
    case 'audio/mp4':
    case 'video/3gpp':
      return ascii.slice(4, 8) === 'ftyp';
    default:
      return !/^\s*<(?:!doctype|html|script|svg)/i.test(head.toString('latin1'));
  }
}

async function readChunks(tenantId: string, media: MediaDoc): Promise<Buffer> {
  const col = tenantRefs(tenantId).media.doc(media.id).collection('chunks');
  const snaps = await db().getAll(
    ...Array.from({ length: media.chunks }, (_, i) => col.doc(String(i))),
  );
  return Buffer.concat(
    snaps.map((s) => {
      const data = s.data()?.data as Uint8Array | undefined;
      if (!data) throw new ApiError(410, 'archivo_incompleto', 'El archivo está incompleto');
      return Buffer.from(data);
    }),
  );
}

export async function finishUpload(tenantId: string, member: Member, id: string): Promise<MediaRef> {
  const ref = tenantRefs(tenantId).media.doc(id);
  const media = read<MediaDoc>(await ref.get());
  if (!media || media.createdBy !== member.id) throw notFound('El archivo');
  const data = await readChunks(tenantId, media);
  if (!looksLike(media.mime, data)) {
    await db().recursiveDelete(ref);
    throw invalid('El contenido del archivo no corresponde a su tipo');
  }
  if (useBucket()) {
    await bucketFile(tenantId, id).save(data, { contentType: media.mime, resumable: false });
    await ref.update({ state: 'lista', where: 'bucket' });
    const chunks = await ref.collection('chunks').listDocuments();
    await Promise.all(chunks.map((c) => c.delete()));
  } else {
    await ref.update({ state: 'lista' });
  }
  return refOf({ ...media, state: 'lista' });
}

function refOf(m: MediaDoc): MediaRef {
  return { id: m.id, url: null, mime: m.mime, name: m.name, size: m.size, state: 'lista' };
}

/** Guarda un archivo que el servidor ya tiene (lo mandó el cliente por WhatsApp). */
export async function storeMedia(
  tenantId: string,
  id: string,
  file: { name: string; mime: string; data: Buffer; conversationId: string },
): Promise<MediaRef> {
  if (!useBucket() && file.data.length > FIRESTORE_MAX) {
    throw invalid('El archivo supera los 5 MB. Activá Cloud Storage para recibirlo');
  }
  const ref = tenantRefs(tenantId).media.doc(id);
  const chunks = Math.max(1, Math.ceil(file.data.length / CHUNK_BYTES));
  const media: Omit<MediaDoc, 'id'> = {
    name: file.name,
    mime: file.mime,
    size: file.data.length,
    chunks,
    state: 'lista',
    where: useBucket() ? 'bucket' : 'firestore',
    createdBy: '',
    conversationId: file.conversationId,
    quickReplyId: null,
    createdAt: Date.now(),
  };
  if (useBucket()) {
    await bucketFile(tenantId, id).save(file.data, { contentType: file.mime, resumable: false });
  } else {
    for (let i = 0; i < chunks; i++) {
      await ref
        .collection('chunks')
        .doc(String(i))
        .set({ data: file.data.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES) });
    }
  }
  await ref.set(media);
  return refOf({ ...media, id });
}

async function mayRead(tenantId: string, media: MediaDoc, member: Member): Promise<boolean> {
  if (media.createdBy === member.id || member.role === 'admin') return true;
  const refs = tenantRefs(tenantId);
  if (media.conversationId) {
    const chat = read<Conversation>(await refs.conversations.doc(media.conversationId).get());
    if (chat && canSeeConversation(member, chat)) return true;
  }
  if (media.quickReplyId) {
    const reply = read<QuickReply>(await refs.quickReplies.doc(media.quickReplyId).get());
    if (reply && canSeeReply(member, reply)) return true;
  }
  return false;
}

export async function readMedia(
  tenantId: string,
  id: string,
  member: Member,
): Promise<{ ref: MediaRef; media: MediaDoc }> {
  const media = read<MediaDoc>(await tenantRefs(tenantId).media.doc(id).get());
  if (!media || media.state !== 'lista') throw notFound('El archivo');
  if (!(await mayRead(tenantId, media, member))) throw forbidden('No tenés acceso a este archivo');
  return { ref: refOf(media), media };
}

/** Contenido de un archivo para mandarlo por el canal. */
export async function loadMedia(tenantId: string, ref: MediaRef): Promise<Buffer> {
  if (!ref.id) throw invalid('Ese archivo de demostración no se puede reenviar');
  const media = read<MediaDoc>(await tenantRefs(tenantId).media.doc(ref.id).get());
  if (!media) throw notFound('El archivo');
  if (media.where === 'bucket') return (await bucketFile(tenantId, media.id).download())[0];
  return readChunks(tenantId, media);
}

/** Respuesta por partes: Vercel limita a 4,5 MB las que van completas. */
export async function mediaResponse(tenantId: string, id: string, member: Member): Promise<Response> {
  const { media } = await readMedia(tenantId, id, member);
  const headers = {
    'Content-Type': media.mime,
    'Content-Length': String(media.size),
    'Content-Disposition': `attachment; filename="${encodeURIComponent(media.name)}"`,
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  };
  if (media.where === 'bucket') {
    const [data] = await bucketFile(tenantId, id).download();
    return new Response(streamOf(chunked(data)), { headers });
  }
  const col = tenantRefs(tenantId).media.doc(id).collection('chunks');
  async function* parts() {
    for (let i = 0; i < media.chunks; i++) {
      const data = (await col.doc(String(i)).get()).data()?.data as Uint8Array | undefined;
      if (!data) return;
      yield Buffer.from(data);
    }
  }
  return new Response(streamOf(parts()), { headers });
}

async function* chunked(data: Buffer) {
  for (let i = 0; i < data.length; i += CHUNK_BYTES) yield data.subarray(i, i + CHUNK_BYTES);
}

function streamOf(parts: AsyncIterable<Buffer>): ReadableStream<Uint8Array> {
  const iterator = parts[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(controller) {
      const { value, done } = await iterator.next();
      if (done) controller.close();
      else controller.enqueue(new Uint8Array(value));
    },
  });
}
