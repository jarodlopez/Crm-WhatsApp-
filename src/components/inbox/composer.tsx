'use client';

import clsx from 'clsx';
import { FileText, LayoutTemplate, Paperclip, SendHorizontal, StickyNote, X, Zap } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { errorText, newId } from '@/client/api';
import { useNow } from '@/client/clock';
import { duration } from '@/client/format';
import { useLive } from '@/client/live';
import { ACCEPTED_FILES, uploadMedia } from '@/client/media';
import { useWorkspace } from '@/client/session';
import { toast } from '@/client/toast';
import { Button, IconButton } from '@/components/ui/button';
import { quickReplies } from '@/shared/queries';
import { fillVariables, normalize, truncate, type ReplyContext } from '@/shared/text';
import type { Conversation, Lead, MediaRef, Message, QuickReply } from '@/shared/types';

export interface Outgoing {
  id: string;
  note: boolean;
  text: string;
  media: MediaRef | null;
  replyTo: Message | null;
  quickReplyId: string | null;
}

/** Lo escrito se conserva al cambiar de chat. */
const drafts = new Map<string, string>();

const SLASH = /(^|\s)\/([a-z0-9ñ_-]*)$/i;

export function Composer({
  chat,
  lead,
  replyTo,
  onClearReply,
  onSend,
  onTyping,
  onTemplate,
}: {
  chat: Conversation;
  lead: Lead | null;
  replyTo: Message | null;
  onClearReply: () => void;
  onSend: (message: Outgoing) => void;
  onTyping: () => void;
  onTemplate: () => void;
}) {
  const { tenant, me, api } = useWorkspace();
  const now = useNow(10_000);
  const [text, setText] = useState(() => drafts.get(chat.id) ?? '');
  const [note, setNote] = useState(false);
  const [media, setMedia] = useState<MediaRef | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [caret, setCaret] = useState(0);
  const [index, setIndex] = useState(0);
  const [closedMenu, setClosedMenu] = useState('');
  const [quickId, setQuickId] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const replies = useLive<QuickReply>(tenant.id, quickReplies(me));

  const windowOpen = chat.windowExpiresAt !== null && chat.windowExpiresAt > now;
  const blocked = !windowOpen && !note;

  useEffect(() => {
    if (text) drafts.set(chat.id, text);
    else drafts.delete(chat.id);
  }, [chat.id, text]);

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [text, note, blocked]);

  useEffect(() => {
    if (replyTo) field.current?.focus();
  }, [replyTo]);

  const context: ReplyContext = {
    nombre: chat.contact.name,
    primer_nombre: chat.contact.name.split(' ')[0] ?? '',
    asesor: me.name,
    negocio: tenant.name,
    ciudad: lead?.city ?? '',
    interes: lead?.interest ?? '',
  };

  const slash = note ? null : SLASH.exec(text.slice(0, caret));
  const term = slash ? normalize(slash[2]!) : null;
  const options = useMemo(() => {
    if (term === null) return [];
    return replies.data
      .map((r) => ({
        r,
        rank: r.shortcut.startsWith(term) ? 0 : normalize(`${r.title} ${r.category} ${r.shortcut}`).includes(term) ? 1 : 9,
      }))
      .filter((x) => x.rank < 9)
      .sort((a, b) => a.rank - b.rank || b.r.uses - a.r.uses)
      .slice(0, 30)
      .map((x) => x.r);
  }, [replies.data, term]);
  const menu = slash !== null && closedMenu !== slash[0];
  const current = Math.min(index, Math.max(0, options.length - 1));

  const pick = (r: QuickReply) => {
    const before = text.slice(0, caret).replace(SLASH, '$1');
    const body = fillVariables(r.body, context);
    setText(before + body + text.slice(caret));
    setQuickId(r.id);
    if (r.media) setMedia(r.media);
    setIndex(0);
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el) return;
      const at = before.length + body.length;
      el.focus();
      el.setSelectionRange(at, at);
      setCaret(at);
    });
  };

  const attach = async (picked: File | undefined) => {
    if (!picked) return;
    setUpload(0);
    try {
      setMedia(await uploadMedia(api, picked, setUpload));
      field.current?.focus();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setUpload(null);
      if (file.current) file.current.value = '';
    }
  };

  const submit = () => {
    const body = text.trim();
    if (blocked || upload !== null || (!body && (!media || note))) return;
    if (!note && /\{\{\s*[a-z_]+\s*\}\}/i.test(body)) {
      toast.warn('Falta completar un dato entre llaves. Revisalo antes de enviar');
      return;
    }
    onSend({ id: newId(), note, text: body, media: note ? null : media, replyTo: note ? null : replyTo, quickReplyId: note ? null : quickId });
    setText('');
    setMedia(null);
    setQuickId(null);
    setCaret(0);
    onClearReply();
    field.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu && options.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setIndex((current + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(options[current]!);
        return;
      }
    }
    if (menu && e.key === 'Escape') {
      e.preventDefault();
      setClosedMenu(slash![0]);
      return;
    }
    // En celular, Enter hace salto de línea: se envía con el botón.
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !touch) {
      e.preventDefault();
      submit();
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    const picked = [...e.clipboardData.files][0];
    if (!picked || note) return;
    e.preventDefault();
    void attach(picked);
  };

  return (
    <div className={clsx('relative shrink-0 border-t border-line', note ? 'bg-note' : 'bg-panel')}>
      {menu && (
        <div className="absolute inset-x-3 bottom-full mb-2 max-h-72 overflow-hidden rounded-xl border border-line-strong bg-raised shadow-pop md:right-auto md:w-[26rem]">
          <p className="border-b border-line px-3 py-2 text-xs text-ink-3">Respuestas rápidas · flechas para elegir, Enter para usar</p>
          {options.length === 0 ? (
            <p className="px-3 py-4 text-sm text-ink-3">Ninguna respuesta coincide con /{slash![2]}</p>
          ) : (
            <ul role="listbox" aria-label="Respuestas rápidas" className="scroll-thin max-h-60 overflow-y-auto p-1">
              {options.map((r, i) => (
                <li key={r.id} role="option" aria-selected={i === current}>
                  <button
                    type="button"
                    tabIndex={-1}
                    ref={(el) => {
                      if (i === current) el?.scrollIntoView({ block: 'nearest' });
                    }}
                    onMouseEnter={() => setIndex(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(r);
                    }}
                    className={clsx('block w-full rounded-lg px-2.5 py-2 text-left', i === current && 'bg-hover')}
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="num text-[0.8125rem] font-medium text-lime-text">/{r.shortcut}</span>
                      <span className="truncate text-[0.8125rem]">{r.title}</span>
                      {r.media && <Paperclip aria-label="Con adjunto" className="size-3 text-ink-3" />}
                    </span>
                    <span className="block truncate text-xs text-ink-3">{truncate(fillVariables(r.body, context), 90)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {blocked ? (
        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">La ventana de 24 horas está cerrada</p>
            <p className="text-[0.8125rem] text-ink-3">
              WhatsApp solo permite plantillas aprobadas hasta que el cliente vuelva a escribir.
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" icon={StickyNote} onClick={() => setNote(true)}>
              Dejar nota
            </Button>
            <Button size="sm" variant="primary" icon={LayoutTemplate} onClick={onTemplate}>
              Enviar plantilla
            </Button>
          </div>
        </div>
      ) : (
        <div className="px-3 pt-2 pb-3">
          {replyTo && !note && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border-l-2 border-lime-text bg-raised px-3 py-1.5 text-xs">
              <span className="min-w-0 flex-1 truncate text-ink-2">
                <span className="text-ink-3">Respondés a: </span>
                {replyTo.text || replyTo.type}
              </span>
              <IconButton label="Cancelar respuesta" icon={X} size="sm" onClick={onClearReply} />
            </div>
          )}
          {(media || upload !== null) && !note && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-[0.8125rem]">
              <FileText aria-hidden className="size-4 text-lime-text" />
              <span className="min-w-0 flex-1 truncate">{upload !== null ? `Subiendo archivo… ${upload} %` : media!.name}</span>
              {media && <IconButton label="Quitar archivo" icon={X} size="sm" onClick={() => setMedia(null)} />}
            </div>
          )}
          <textarea
            ref={field}
            rows={1}
            value={text}
            maxLength={note ? 2000 : 4096}
            aria-label={note ? 'Nota interna' : 'Mensaje'}
            placeholder={note ? 'Nota interna: solo la ve tu equipo' : 'Escribí un mensaje, o "/" para respuestas rápidas'}
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
              setClosedMenu('');
              if (!e.target.value) setQuickId(null);
              if (!note) onTyping();
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKey}
            onPaste={onPaste}
            className="scroll-thin block max-h-42 min-h-10 w-full resize-none bg-transparent px-1 py-2 text-sm outline-none focus-visible:outline-none"
          />
          <div className="flex items-center gap-0.5">
            <input ref={file} type="file" hidden accept={ACCEPTED_FILES} onChange={(e) => void attach(e.target.files?.[0])} />
            <IconButton label="Adjuntar archivo" icon={Paperclip} disabled={note || upload !== null} onClick={() => file.current?.click()} />
            <IconButton
              label="Respuestas rápidas"
              icon={Zap}
              disabled={note}
              onClick={() => {
                const el = field.current;
                const next = text && !/\s$/.test(text) ? `${text} /` : `${text}/`;
                setText(next);
                setCaret(next.length);
                setClosedMenu('');
                el?.focus();
              }}
            />
            <IconButton label="Enviar plantilla" icon={LayoutTemplate} disabled={note} onClick={onTemplate} />
            <IconButton label={note ? 'Volver a mensaje' : 'Escribir nota interna'} icon={StickyNote} active={note} aria-pressed={note} onClick={() => setNote((v) => !v)} />
            <span className="num ml-auto hidden px-2 text-2xs text-ink-3 sm:inline">
              {windowOpen ? `Ventana: ${duration(chat.windowExpiresAt! - now)}` : 'Ventana cerrada'}
            </span>
            <Button
              variant="primary"
              size="sm"
              icon={note ? StickyNote : SendHorizontal}
              disabled={upload !== null || (!text.trim() && (!media || note))}
              onClick={submit}
              className="ml-auto sm:ml-0"
            >
              {note ? 'Guardar nota' : 'Enviar'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
