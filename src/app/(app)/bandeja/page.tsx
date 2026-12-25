'use client';

import clsx from 'clsx';
import { MessagesSquare } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useLiveDoc } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { ChatList } from '@/components/inbox/chat-list';
import { ChatView } from '@/components/inbox/chat-view';
import { LeadPanel } from '@/components/leads/lead-panel';
import { Empty, PageLoading } from '@/components/ui/feedback';
import { Sheet } from '@/components/ui/overlay';
import type { Conversation } from '@/shared/types';

function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 80rem)');
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

function Inbox() {
  const { tenant } = useWorkspace();
  const router = useRouter();
  const chatId = useSearchParams().get('c');
  const wide = useWide();
  const [column, setColumn] = useState(true);
  const [sheet, setSheet] = useState(false);
  const leadId =
    useLiveDoc<Conversation>(chatId ? `tenants/${tenant.id}/conversations/${chatId}` : null).data?.leadId ?? null;

  // En móvil el chat ocupa toda la pantalla: se esconden el encabezado y el menú.
  useEffect(() => {
    const root = document.documentElement;
    if (chatId) root.dataset.chatOpen = '';
    return () => {
      delete root.dataset.chatOpen;
    };
  }, [chatId]);

  const open = (id: string | null) => {
    setSheet(false);
    const url = id ? `/bandeja?c=${id}` : '/bandeja';
    if (id && !chatId) router.push(url, { scroll: false });
    else router.replace(url, { scroll: false });
  };

  return (
    <div className="flex h-full min-h-0">
      <div className={clsx('h-full w-full shrink-0 border-r border-line lg:block lg:w-[21.5rem]', chatId && 'hidden')}>
        <ChatList selected={chatId} onOpen={open} />
      </div>
      <div className={clsx('h-full min-w-0 flex-1 lg:block', !chatId && 'hidden')}>
        {chatId ? (
          <ChatView
            key={chatId}
            chatId={chatId}
            onBack={() => open(null)}
            leadOpen={wide && column}
            onToggleLead={() => (wide ? setColumn((v) => !v) : setSheet(true))}
          />
        ) : (
          <div className="grid h-full place-items-center">
            <Empty icon={MessagesSquare} title="Elegí un chat para empezar">
              El anillo alrededor de cada foto se vacía mientras el cliente espera.
            </Empty>
          </div>
        )}
      </div>
      {wide && column && leadId && (
        <aside aria-label="Ficha del lead" className="scroll-thin h-full w-[21rem] shrink-0 overflow-y-auto border-l border-line bg-panel">
          <LeadPanel key={leadId} leadId={leadId} inChat />
        </aside>
      )}
      {!wide && leadId && (
        <Sheet open={sheet} onClose={() => setSheet(false)} title="Ficha del lead">
          <LeadPanel key={leadId} leadId={leadId} inChat />
        </Sheet>
      )}
    </div>
  );
}

export default function InboxPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Inbox />
    </Suspense>
  );
}
