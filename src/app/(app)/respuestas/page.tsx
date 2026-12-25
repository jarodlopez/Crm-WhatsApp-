'use client';

import { FileText, Paperclip, Pencil, Plus, SearchX, Trash2, X, Zap } from 'lucide-react';
import { useRef, useState } from 'react';
import { useAction } from '@/client/action';
import { errorText } from '@/client/api';
import { useLive } from '@/client/live';
import { ACCEPTED_FILES, uploadMedia } from '@/client/media';
import { useWorkspace } from '@/client/session';
import { toast } from '@/client/toast';
import { Page } from '@/components/shell/page';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, ErrorState, Notice, SkeletonRows } from '@/components/ui/feedback';
import { Field, Input, SearchInput, Select, Textarea } from '@/components/ui/form';
import { Confirm, Dialog } from '@/components/ui/overlay';
import { SCOPE_LABEL } from '@/shared/labels';
import { canEditReply } from '@/shared/permissions';
import { quickReplies } from '@/shared/queries';
import { fillVariables, normalize, REPLY_VARIABLES } from '@/shared/text';
import type { MediaRef, QuickReply, ReplyScope } from '@/shared/types';

function ReplyForm({ reply, onClose }: { reply: QuickReply | null; onClose: () => void }) {
  const { tenant, me, teams, api, allowed } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const share = allowed('respuesta.compartir');
  const [form, setForm] = useState({
    shortcut: reply?.shortcut ?? '',
    title: reply?.title ?? '',
    body: reply?.body ?? '',
    category: reply?.category ?? '',
    scope: (reply?.scope ?? (me.role === 'admin' ? 'negocio' : 'personal')) as ReplyScope,
    teamId: reply?.teamId ?? '',
  });
  const [media, setMedia] = useState<MediaRef | null>(reply?.media ?? null);
  const [upload, setUpload] = useState<number | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const myTeams = me.role === 'admin' ? teams : teams.filter((t) => me.teamIds.includes(t.id));

  const insert = (key: string) => {
    const el = body.current;
    const at = el?.selectionStart ?? form.body.length;
    set({ body: `${form.body.slice(0, at)}{{${key}}}${form.body.slice(at)}` });
    el?.focus();
  };
  const attach = async (picked: File | undefined) => {
    if (!picked) return;
    setUpload(0);
    try {
      setMedia(await uploadMedia(api, picked, setUpload));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setUpload(null);
      if (file.current) file.current.value = '';
    }
  };
  const save = () =>
    run(async () => {
      const same = media !== null && media.id === reply?.media?.id;
      await api.send(reply ? 'PUT' : 'POST', reply ? `respuestas/${reply.id}` : 'respuestas', {
        ...form,
        teamId: form.scope === 'equipo' ? form.teamId || null : null,
        mediaId: same ? null : (media?.id ?? null),
        keepMedia: same,
      });
      onClose();
    }, 'Respuesta guardada');

  const sample = fillVariables(form.body, {
    nombre: 'Karla Rivas',
    primer_nombre: 'Karla',
    asesor: me.name,
    negocio: tenant.name,
    ciudad: 'Managua',
    interes: tenant.catalog[0]?.name ?? 'el producto',
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={reply ? 'Editar respuesta' : 'Nueva respuesta rápida'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="respuesta" loading={pending} disabled={upload !== null}>
            Guardar
          </Button>
        </>
      }
    >
      <form
        id="respuesta"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        {error && (
          <Notice tone="error" className="sm:col-span-2">
            {error.message}
          </Notice>
        )}
        <Field label="Atajo" hint="Se usa escribiendo / en el chat" error={field('shortcut')}>
          {(p) => <Input {...p} required autoFocus value={form.shortcut} maxLength={24} onChange={(e) => set({ shortcut: e.target.value.replace(/^\//, '').toLowerCase() })} placeholder="horario" />}
        </Field>
        <Field label="Título" error={field('title')}>
          {(p) => <Input {...p} required value={form.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} />}
        </Field>
        <div className="sm:col-span-2">
          <Field label="Mensaje" error={field('body')}>
            {(p) => <Textarea {...p} ref={body} className="min-h-28" value={form.body} maxLength={4096} onChange={(e) => set({ body: e.target.value })} />}
          </Field>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {REPLY_VARIABLES.map((v) => (
              <button key={v.key} type="button" title={v.label} onClick={() => insert(v.key)} className="num rounded-full border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-hover hover:text-ink">
                {v.key}
              </button>
            ))}
          </div>
        </div>
        {form.body && (
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs text-ink-3">Así la verá el cliente</p>
            <p className="rounded-2xl rounded-br-md border border-bubble-line bg-bubble px-3 py-2 text-sm break-words whitespace-pre-wrap">{sample}</p>
          </div>
        )}
        <Field label="Categoría">
          {(p) => <Select {...p} placeholder="Sin categoría" value={form.category} onChange={(e) => set({ category: e.target.value })} options={[...new Set([...tenant.replyCategories, form.category].filter(Boolean))].map((c) => ({ value: c, label: c }))} />}
        </Field>
        <Field label="Quién la usa" error={field('scope')} hint={share ? undefined : 'Solo un admin o supervisor comparte respuestas'}>
          {(p) => (
            <Select
              {...p}
              value={form.scope}
              disabled={!share}
              onChange={(e) => set({ scope: e.target.value as ReplyScope })}
              options={(['negocio', 'equipo', 'personal'] as const).map((s) => ({ value: s, label: SCOPE_LABEL[s], disabled: s === 'negocio' && me.role !== 'admin' }))}
            />
          )}
        </Field>
        {form.scope === 'equipo' && (
          <Field label="Equipo" error={field('teamId')}>
            {(p) => <Select {...p} required placeholder="Elegí un equipo" value={form.teamId} onChange={(e) => set({ teamId: e.target.value })} options={myTeams.map((t) => ({ value: t.id, label: t.name }))} />}
          </Field>
        )}
        <div className="sm:col-span-2">
          <input ref={file} type="file" hidden accept={ACCEPTED_FILES} onChange={(e) => void attach(e.target.files?.[0])} />
          {media ? (
            <p className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[0.8125rem]">
              <FileText aria-hidden className="size-4 text-lime-text" />
              <span className="min-w-0 flex-1 truncate">{media.name}</span>
              <IconButton label="Quitar adjunto" icon={X} size="sm" onClick={() => setMedia(null)} />
            </p>
          ) : (
            <Button size="sm" icon={Paperclip} loading={upload !== null} onClick={() => file.current?.click()}>
              {upload !== null ? `Subiendo ${upload} %` : 'Adjuntar archivo'}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export default function RepliesPage() {
  const { tenant, me, api, teamOf } = useWorkspace();
  const live = useLive<QuickReply>(tenant.id, quickReplies(me));
  const { run } = useAction();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<QuickReply | 'nueva' | null>(null);
  const [deleting, setDeleting] = useState<QuickReply | null>(null);
  const q = normalize(query);
  const list = live.data
    .filter((r) => (!category || r.category === category) && (!q || normalize(`${r.shortcut} ${r.title} ${r.body}`).includes(q)))
    .sort((a, b) => b.uses - a.uses || a.shortcut.localeCompare(b.shortcut));
  const categories = [...new Set(live.data.map((r) => r.category).filter(Boolean))].sort();

  return (
    <Page
      title="Respuestas rápidas"
      subtitle="Escribí / en un chat para usarlas"
      narrow
      actions={
        <Button size="sm" variant="primary" icon={Plus} onClick={() => setEditing('nueva')}>
          Nueva respuesta
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap gap-2">
          <SearchInput label="Buscar respuesta" value={query} onChange={setQuery} className="w-full sm:w-64" />
          <Select aria-label="Categoría" className="!h-9 !w-auto" placeholder="Todas las categorías" value={category} onChange={(e) => setCategory(e.target.value)} options={categories.map((c) => ({ value: c, label: c }))} />
        </div>
      }
    >
      {live.status === 'error' ? (
        <ErrorState message={live.error ?? ''} onRetry={live.retry} />
      ) : live.status === 'cargando' ? (
        <SkeletonRows />
      ) : list.length === 0 ? (
        live.data.length === 0 ? (
          <Empty icon={Zap} title="Todavía no hay respuestas" action={<Button size="sm" onClick={() => setEditing('nueva')}>Crear la primera</Button>}>
            Guardá lo que más escribís: precios, horario, ubicación.
          </Empty>
        ) : (
          <Empty icon={SearchX} title="Ninguna respuesta coincide" />
        )
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-line bg-panel">
          {list.map((r) => {
            const editable = canEditReply(me, r);
            return (
              <li key={r.id} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="num text-sm font-medium text-lime-text">/{r.shortcut}</span>
                    <span className="text-sm font-medium">{r.title}</span>
                    {r.category && <Chip>{r.category}</Chip>}
                    {r.media && <Paperclip aria-label="Con adjunto" className="size-3.5 text-ink-3" />}
                  </p>
                  <p className="mt-1 line-clamp-2 text-[0.8125rem] whitespace-pre-wrap text-ink-2">{r.body}</p>
                  <p className="mt-1 text-xs text-ink-3">
                    {r.scope === 'equipo' ? (teamOf(r.teamId)?.name ?? SCOPE_LABEL.equipo) : SCOPE_LABEL[r.scope]} · {r.uses === 1 ? '1 uso' : `${r.uses} usos`}
                  </p>
                </div>
                {editable && (
                  <>
                    <IconButton label={`Editar /${r.shortcut}`} icon={Pencil} size="sm" onClick={() => setEditing(r)} />
                    <IconButton label={`Borrar /${r.shortcut}`} icon={Trash2} size="sm" onClick={() => setDeleting(r)} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editing && <ReplyForm reply={editing === 'nueva' ? null : editing} onClose={() => setEditing(null)} />}
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Borrar respuesta"
        description={`/${deleting?.shortcut} deja de estar disponible para quienes la usan.`}
        action="Borrar"
        danger
        onConfirm={() => run(() => api.send('DELETE', `respuestas/${deleting!.id}`), 'Respuesta borrada')}
      />
    </Page>
  );
}
