'use client';

import clsx from 'clsx';
import {
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  Download,
  FileText,
  ImageOff,
  MapPin,
  Megaphone,
  Play,
  Reply,
  RotateCw,
  StickyNote,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { fileSize } from '@/client/format';
import { useMedia } from '@/client/media';
import { useWorkspace } from '@/client/session';
import { Dialog } from '@/components/ui/overlay';
import { Spinner } from '@/components/ui/feedback';
import { DELIVERY_LABEL, MESSAGE_TYPE_LABEL } from '@/shared/labels';
import type { AdInfo, DeliveryStatus, MediaRef, Message } from '@/shared/types';

export function DeliveryMark({ status }: { status: DeliveryStatus }) {
  const Icon = { en_cola: Clock, enviado: Check, entregado: CheckCheck, leido: CheckCheck, fallido: CircleAlert }[status];
  return (
    <span title={DELIVERY_LABEL[status]} className="inline-flex">
      <Icon
        aria-hidden
        className={clsx('size-3.5', status === 'leido' ? 'text-info' : status === 'fallido' ? 'text-bad' : 'text-ink-3')}
      />
      <span className="sr-only">{DELIVERY_LABEL[status]}</span>
    </span>
  );
}

function Media({ media, type }: { media: MediaRef; type: Message['type'] }) {
  const auto = type === 'imagen' || type === 'sticker' || type === 'audio';
  const { src, failed, loading, request } = useMedia(media, auto);
  const [zoom, setZoom] = useState(false);

  if (media.state === 'descargando') {
    return (
      <p className="flex items-center gap-2 text-xs text-ink-3">
        <Spinner label="Recibiendo archivo" /> Recibiendo {MESSAGE_TYPE_LABEL[type].toLowerCase()}…
      </p>
    );
  }
  if (media.state === 'error' || failed) {
    return (
      <p className="flex items-center gap-2 text-xs text-ink-2">
        <ImageOff aria-hidden className="size-4" /> No se pudo abrir el archivo
        {failed && (
          <button type="button" onClick={request} className="font-medium text-lime-text hover:underline">
            Reintentar
          </button>
        )}
      </p>
    );
  }
  if (type === 'imagen' || type === 'sticker') {
    if (!src) return <div className="h-40 w-60 max-w-full animate-shimmer rounded-lg bg-hover" />;
    return (
      <>
        <button type="button" onClick={() => setZoom(true)} aria-label="Ampliar foto" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={media.name || 'Foto recibida'}
            className={clsx('max-h-72 rounded-lg object-cover', type === 'sticker' ? 'w-32' : 'w-64 max-w-full')}
          />
        </button>
        <Dialog open={zoom} onClose={() => setZoom(false)} title={media.name || 'Foto'} size="xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={media.name || 'Foto recibida'} className="mx-auto max-h-[70dvh] rounded-lg" />
        </Dialog>
      </>
    );
  }
  if (type === 'audio') {
    return src ? (
      <audio controls src={src} className="h-10 w-64 max-w-full" />
    ) : (
      <div className="h-10 w-64 max-w-full animate-shimmer rounded-full bg-hover" />
    );
  }
  if (type === 'video' && src) return <video controls src={src} className="max-h-80 w-72 max-w-full rounded-lg" />;

  const Icon = type === 'video' ? Play : FileText;
  const body = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-hover">
        <Icon aria-hidden className="size-4 text-lime-text" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[0.8125rem] font-medium">{media.name || MESSAGE_TYPE_LABEL[type]}</span>
        <span className="block text-xs text-ink-3">
          {loading ? 'Descargando…' : media.size > 0 ? fileSize(media.size) : 'Abrir'}
        </span>
      </span>
      <Download aria-hidden className="size-4 shrink-0 text-ink-3" />
    </>
  );
  const box = 'flex w-64 max-w-full items-center gap-3 rounded-lg border border-line p-2 hover:bg-hover';
  return src ? (
    <a href={src} download={media.name || 'archivo'} className={box}>
      {body}
    </a>
  ) : (
    <button type="button" onClick={request} className={box}>
      {body}
    </button>
  );
}

export function AdCard({ ad }: { ad: AdInfo }) {
  return (
    <div className="mb-2 rounded-lg border border-line bg-bg/60 p-2.5">
      <p className="flex items-center gap-1.5 text-2xs font-medium text-lime-text">
        <Megaphone aria-hidden className="size-3" /> Llegó desde un anuncio
      </p>
      <p className="mt-1 text-[0.8125rem] font-medium">{ad.title || 'Anuncio sin título'}</p>
      {ad.body && <p className="text-xs text-ink-2">{ad.body}</p>}
      {ad.campaign && <p className="mt-1 text-2xs text-ink-3">Campaña: {ad.campaign}</p>}
    </div>
  );
}

/** Enlaces tocables sin insertar HTML del cliente */
function RichText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="break-all text-lime-text underline underline-offset-2">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function MessageItem({
  message,
  grouped,
  onReply,
  onRetry,
}: {
  message: Message;
  /** Sigue a otro del mismo autor: se junta */
  grouped: boolean;
  onReply?: () => void;
  onRetry?: () => void;
}) {
  const { format } = useWorkspace();
  const time = format.time(message.at);

  if (message.direction === 'evento') {
    return (
      <li className="my-2.5 flex justify-center px-6">
        <p className="rounded-full bg-raised px-3 py-1 text-center text-xs text-ink-3">
          {message.text} · {time}
        </p>
      </li>
    );
  }
  const own = message.direction === 'saliente';
  const note = message.direction === 'nota';
  const failed = message.status === 'fallido';

  return (
    <li className={clsx('group flex items-end gap-1.5 px-3 md:px-5', own || note ? 'flex-row-reverse' : '', grouped ? 'mt-1' : 'mt-3')}>
      <div
        className={clsx(
          'max-w-[85%] min-w-20 rounded-2xl border px-3 py-2 md:max-w-[70%]',
          note
            ? 'rounded-br-md border-note-line bg-note'
            : own
              ? 'rounded-br-md border-bubble-line bg-bubble'
              : 'rounded-bl-md border-line bg-raised',
          failed && 'border-bad/50',
        )}
      >
        {note && (
          <p className="mb-1 flex items-center gap-1.5 text-2xs font-medium text-warn">
            <StickyNote aria-hidden className="size-3" /> Nota interna de {message.authorName}
          </p>
        )}
        {message.ad && <AdCard ad={message.ad} />}
        {message.replyTo && (
          <p className="mb-1.5 truncate border-l-2 border-lime-text pl-2 text-xs text-ink-2">{message.replyTo.text}</p>
        )}
        {message.media && (
          <div className={message.text ? 'mb-1.5' : ''}>
            <Media media={message.media} type={message.type} />
          </div>
        )}
        {message.location && (
          <a
            href={`https://www.google.com/maps?q=${message.location.lat},${message.location.lng}`}
            target="_blank"
            rel="noreferrer noopener"
            className="flex items-center gap-2.5 rounded-lg border border-line p-2 hover:bg-hover"
          >
            <MapPin aria-hidden className="size-4 shrink-0 text-lime-text" />
            <span className="min-w-0">
              <span className="block truncate text-[0.8125rem] font-medium">{message.location.name || 'Ubicación compartida'}</span>
              <span className="block truncate text-xs text-ink-3">{message.location.address || 'Abrir en el mapa'}</span>
            </span>
          </a>
        )}
        {message.type === 'contacto' && <UserRound aria-hidden className="mb-1 size-4 text-lime-text" />}
        {message.text && (
          <p className="text-sm break-words whitespace-pre-wrap">
            <RichText text={message.text} />
          </p>
        )}
        {message.type === 'no_soportado' && !message.text && (
          <p className="text-sm text-ink-3 italic">Este tipo de mensaje solo se ve en WhatsApp</p>
        )}
        {message.template && message.template.buttons.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {message.template.buttons.map((b) => (
              <span key={b} className="rounded-full border border-line-strong px-2.5 py-0.5 text-xs text-ink-2">
                {b}
              </span>
            ))}
          </div>
        )}
        <p className={clsx('mt-1 flex items-center justify-end gap-1.5 text-2xs', own || note ? 'text-ink-2' : 'text-ink-3')}>
          {message.type === 'plantilla' && <span>Plantilla</span>}
          {own && !grouped && message.authorName && <span className="truncate">{message.authorName}</span>}
          <time className="num">{time}</time>
          {own && message.status && <DeliveryMark status={message.status} />}
        </p>
        {failed && (
          <div role="alert" className="mt-1.5 border-t border-bad/30 pt-1.5 text-xs text-bad">
            {message.error?.message ?? 'No se pudo enviar'}
            {onRetry && message.error?.retryable !== false && (
              <button type="button" onClick={onRetry} className="ml-2 inline-flex items-center gap-1 font-medium underline underline-offset-2">
                <RotateCw aria-hidden className="size-3" /> Reintentar
              </button>
            )}
          </div>
        )}
      </div>
      {message.reaction && (
        <span className="-ml-3 rounded-full border border-line bg-raised px-1.5 text-sm" aria-label={`Reaccionó con ${message.reaction}`}>
          {message.reaction}
        </span>
      )}
      {onReply && !note && (
        <button
          type="button"
          onClick={onReply}
          aria-label="Responder a este mensaje"
          className="tap mb-1 rounded-full p-1.5 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-60"
        >
          <Reply aria-hidden className="size-3.5" />
        </button>
      )}
    </li>
  );
}
