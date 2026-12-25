import 'server-only';
import { MESSAGE_TYPE_LABEL } from '@/shared/labels';
import { startSla } from '@/shared/sla';
import { truncate } from '@/shared/text';
import type { Channel, Conversation, Lead, Message, Team, Tenant } from '@/shared/types';
import { calendarOf } from '../refs';

/** Construcción de conversaciones y resumen de mensajes. */

export function preview(m: Pick<Message, 'type' | 'text' | 'location'>): string {
  if (m.text) return truncate(m.text, 120);
  if (m.type === 'ubicacion' && m.location?.name) return `Ubicación: ${truncate(m.location.name, 80)}`;
  return MESSAGE_TYPE_LABEL[m.type];
}

export function lastOf(m: Message): Conversation['last'] {
  return {
    text: preview(m),
    direction: m.direction,
    type: m.type,
    status: m.status,
    messageId: m.id,
  };
}

export function emptyMessage(id: string, at: number): Message {
  return {
    id,
    direction: 'saliente',
    type: 'texto',
    text: '',
    media: null,
    location: null,
    template: null,
    replyTo: null,
    ad: null,
    authorId: null,
    authorName: null,
    auto: false,
    status: null,
    statusAt: {},
    error: null,
    externalId: null,
    campaignId: null,
    reaction: null,
    at,
  };
}

export function buildConversation(input: {
  id: string;
  tenant: Tenant;
  channel: Channel;
  lead: Pick<Lead, 'id' | 'name' | 'phone' | 'userId' | 'username'>;
  team: Team;
  status: Conversation['status'];
  owner: { id: string; name: string } | null;
  at: number;
}): Conversation {
  const { id, tenant, channel, lead, team, status, owner, at } = input;
  return {
    id,
    channelId: channel.id,
    channelKind: channel.kind,
    leadId: lead.id,
    contact: {
      name: lead.name,
      phone: lead.phone,
      userId: lead.userId,
      username: lead.username,
    },
    status,
    teamId: team.id,
    assigneeId: owner?.id ?? null,
    assigneeName: owner?.name ?? null,
    assignedAt: owner ? at : null,
    tagIds: [],
    priority: 'normal',
    unread: 0,
    last: { text: '', direction: 'evento', type: 'texto', status: null, messageId: '' },
    lastMessageAt: at,
    lastInboundAt: null,
    windowExpiresAt: null,
    freeEntryUntil: null,
    ad: null,
    skill: null,
    memberIds: [],
    sla: startSla(at, team.sla, calendarOf(tenant)),
    cycle: 1,
    reassignments: 0,
    lastAssigneeId: null,
    releasedBy: [],
    openedAt: at,
    closedAt: null,
    closedBy: null,
    closeReason: null,
    createdAt: at,
    updatedAt: at,
  };
}
