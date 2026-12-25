import 'server-only';
import type { DocumentReference, WriteBatch } from 'firebase-admin/firestore';
import { emptyCampaignStats, resolveVariables, WINDOW_MS } from '@/shared/campaigns';
import { INDUSTRY_TEMPLATES } from '@/shared/industries';
import { officeWeek } from '@/shared/schedule';
import { buildAudience, emptyFilters } from '@/shared/segments';
import { DEFAULT_SLA, onAgentReply, onClose, onCustomerMessage, startSla } from '@/shared/sla';
import { combine, newlyReached, stat, type StatDelta } from '@/shared/stats';
import { fillIndexes, normalize } from '@/shared/text';
import { DAY, HOUR, MINUTE, addDays, dateKey, weekdayOf, zoned, zonedToUtc } from '@/shared/time';
import type {
  Campaign,
  CampaignRecipient,
  Channel,
  Conversation,
  Industry,
  Lead,
  LeadSource,
  Member,
  MessageTemplate,
  QuickReply,
  Role,
  Segment,
  Task,
  Team,
  Tenant,
  TimelineEvent,
  UserProfile,
} from '@/shared/types';
import { env } from '../env';
import { auth, db } from '../firebase';
import { lostRace } from '../lease';
import { calendarOf, forget, tenantRefs } from '../refs';
import { eventMessage } from '../services/assign';
import { buildConversation, emptyMessage, lastOf } from '../services/chat-doc';
import { buildLead, derived } from '../services/lead-doc';
import { buildTenant, DEFAULT_ASSIGNMENT, DEFAULT_PLANS } from '../services/platform';
import { DEMO_ADS } from '../services/simulate';
import { recountOpenChats } from '../services/tick';
import { SYSTEM } from '../writers';
import { adOf, CITIES, FIRST_NAMES, LAST_NAMES, SCRIPTS, type Script } from './content';

/**
 * Datos de demostración. Cada historia pasa por las mismas funciones que un
 * mensaje real, así los reportes cuadran con los chats y las fichas.
 */

export const DEMO_USERS: Record<Role | 'superadmin', { uid: string; name: string }> = {
  asesor: { uid: 'demo-asesor', name: 'Marcela Ruiz' },
  supervisor: { uid: 'demo-supervisor', name: 'Diego Castillo' },
  admin: { uid: 'demo-admin', name: 'Lucía Fernández' },
  lectura: { uid: 'demo-lectura', name: 'Roberto Solís' },
  superadmin: { uid: 'demo-superadmin', name: 'Equipo Kodialabs' },
};

type Doc = { path: string; data: object };

/** Números repetibles: la demo sale igual cada vez que se reinicia. */
function random(seed: number) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    chance: (p: number) => next() < p,
  };
}

interface Person {
  id: string;
  name: string;
  role: Role;
  teams: string[];
  skills?: string[];
  availability?: Member['availability'];
}

interface Business {
  id: string;
  name: string;
  legalName: string;
  industry: Exclude<Industry, 'otro'>;
  planId: string;
  seed: number;
  /** Leads repartidos en los últimos 60 días */
  leads: number;
  phoneBase: number;
  contact: Tenant['contact'];
  branches: Tenant['branches'];
  teams: { id: string; name: string; color: string; strategy: Team['assignment']['strategy'] }[];
  people: Person[];
  channels: { id: string; name: string; phone: string; team: string }[];
}

const { asesor, supervisor, admin, lectura } = DEMO_USERS;

const BUSINESSES: Business[] = [
  {
    id: 'demo-clinica',
    name: 'Clínica Sonrisa Viva',
    legalName: 'Sonrisa Viva, S. A.',
    industry: 'clinica',
    planId: 'crecimiento',
    seed: 7,
    leads: 120,
    phoneBase: 50588000100,
    contact: {
      person: admin.name,
      email: 'hola@sonrisaviva.example',
      phone: '+505 2200 0100',
      website: 'sonrisaviva.example',
      address: 'Plaza Las Colinas, módulo 12, Managua',
    },
    branches: [
      { id: 'colinas', name: 'Las Colinas', address: 'Plaza Las Colinas, módulo 12', phone: '+505 2200 0100' },
      { id: 'masaya', name: 'Masaya', address: 'Frente al parque central', phone: '+505 2200 0101' },
    ],
    teams: [
      { id: 'citas', name: 'Citas y recepción', color: 'lima', strategy: 'carga' },
      { id: 'tratamientos', name: 'Tratamientos', color: 'violeta', strategy: 'habilidad' },
      { id: 'masaya', name: 'Sucursal Masaya', color: 'cian', strategy: 'manual' },
    ],
    people: [
      { id: admin.uid, name: admin.name, role: 'admin', teams: ['citas', 'tratamientos', 'masaya'] },
      { id: supervisor.uid, name: supervisor.name, role: 'supervisor', teams: ['citas', 'tratamientos', 'masaya'] },
      { id: asesor.uid, name: asesor.name, role: 'asesor', teams: ['citas', 'masaya'] },
      { id: 'demo-kevin', name: 'Kevin Torres', role: 'asesor', teams: ['citas', 'masaya'] },
      { id: 'demo-ana', name: 'Ana Pineda', role: 'asesor', teams: ['tratamientos'], skills: ['Ortodoncia', 'Implantes'] },
      { id: 'demo-josue', name: 'Josué Lacayo', role: 'asesor', teams: ['tratamientos', 'citas'], availability: 'ocupado' },
      { id: lectura.uid, name: lectura.name, role: 'lectura', teams: [] },
    ],
    channels: [
      { id: 'principal', name: 'WhatsApp principal', phone: '50522000100', team: 'citas' },
      { id: 'masaya', name: 'Sucursal Masaya', phone: '50522000101', team: 'masaya' },
    ],
  },
  {
    id: 'demo-dealer',
    name: 'AutoNorte Dealer',
    legalName: 'AutoNorte, S. A.',
    industry: 'dealer',
    planId: 'empresa',
    seed: 21,
    leads: 36,
    phoneBase: 50588000400,
    contact: {
      person: admin.name,
      email: 'ventas@autonorte.example',
      phone: '+505 2200 0200',
      website: 'autonorte.example',
      address: 'Carretera Norte, km 5, Managua',
    },
    branches: [{ id: 'norte', name: 'Carretera Norte', address: 'Km 5', phone: '+505 2200 0200' }],
    teams: [
      { id: 'ventas', name: 'Ventas', color: 'lima', strategy: 'turno' },
      { id: 'credito', name: 'Crédito', color: 'azul', strategy: 'manual' },
    ],
    people: [
      { id: admin.uid, name: admin.name, role: 'admin', teams: ['ventas', 'credito'] },
      { id: 'demo-rene', name: 'René Aguilar', role: 'asesor', teams: ['ventas'] },
      { id: 'demo-silvia', name: 'Silvia Mora', role: 'asesor', teams: ['ventas'], availability: 'ausente' },
      { id: 'demo-hugo', name: 'Hugo Real', role: 'asesor', teams: ['credito'] },
    ],
    channels: [{ id: 'principal', name: 'Ventas AutoNorte', phone: '50522000200', team: 'ventas' }],
  },
  {
    id: 'demo-tienda',
    name: 'Tienda Luna',
    legalName: 'Luna Moda, S. A.',
    industry: 'tienda',
    planId: 'inicio',
    seed: 33,
    leads: 36,
    phoneBase: 50588000600,
    contact: {
      person: admin.name,
      email: 'hola@tiendaluna.example',
      phone: '+505 2200 0300',
      website: 'tiendaluna.example',
      address: 'Galerías, local 14, Managua',
    },
    branches: [{ id: 'galerias', name: 'Galerías', address: 'Local 14', phone: '+505 2200 0300' }],
    teams: [{ id: 'ventas', name: 'Ventas en línea', color: 'rosa', strategy: 'manual' }],
    people: [
      { id: admin.uid, name: admin.name, role: 'admin', teams: ['ventas'] },
      { id: 'demo-elena', name: 'Elena Cano', role: 'asesor', teams: ['ventas'] },
      { id: 'demo-pablo', name: 'Pablo Jirón', role: 'asesor', teams: ['ventas'], availability: 'ausente' },
    ],
    channels: [{ id: 'principal', name: 'Tienda Luna', phone: '50522000300', team: 'ventas' }],
  },
];

/** Cómo queda cada chat abierto: quién lo atiende y hace cuántos minutos espera respuesta. */
type OpenPlan = {
  owner: 'demo' | 'otro' | 'cola';
  waitingMin: number | null;
  /** El cliente escribió hace más de 24 h: solo se le puede mandar una plantilla */
  windowClosed?: boolean;
};

const OPEN_PLAN: OpenPlan[] = [
  { owner: 'cola', waitingMin: 2 },
  { owner: 'demo', waitingMin: 3 },
  { owner: 'otro', waitingMin: 4 },
  { owner: 'demo', waitingMin: 9 },
  { owner: 'cola', waitingMin: 8 },
  { owner: 'demo', waitingMin: null },
  { owner: 'otro', waitingMin: 26 },
  { owner: 'cola', waitingMin: 13 },
  { owner: 'demo', waitingMin: 38 },
  { owner: 'demo', waitingMin: null },
  { owner: 'otro', waitingMin: null },
  { owner: 'cola', waitingMin: 31 },
  { owner: 'otro', waitingMin: 12 },
  { owner: 'demo', waitingMin: null, windowClosed: true },
  { owner: 'otro', waitingMin: null },
  { owner: 'demo', waitingMin: null },
  { owner: 'otro', waitingMin: null },
  { owner: 'otro', waitingMin: null },
];

const WHY: Record<Team['assignment']['strategy'], string> = {
  carga: 'Por carga: tenía menos chats abiertos',
  turno: 'Por turno: era quien seguía',
  habilidad: 'Por habilidad',
  manual: 'Lo tomó de la cola',
};

const openPlanOf = (b: Business) => (b.leads > 100 ? OPEN_PLAN : OPEN_PLAN.slice(0, 7));

const SOURCES: [LeadSource, number][] = [
  ['anuncio', 0.46],
  ['whatsapp', 0.27],
  ['referido', 0.12],
  ['redes', 0.09],
  ['web', 0.06],
];

function build(b: Business, now: number): Doc[] {
  const rnd = random(b.seed);
  const plan = DEFAULT_PLANS.find((p) => p.id === b.planId)!;
  const root = `tenants/${b.id}`;
  const docs: Doc[] = [];
  const put = (path: string, data: object) => docs.push({ path: `${root}/${path}`, data });
  const start = now - 200 * DAY;

  const tenant: Tenant = {
    ...buildTenant({
      id: b.id,
      name: b.name,
      industry: b.industry,
      plan,
      country: 'NI',
      timezone: 'America/Managua',
      currency: 'USD',
      defaultTeamId: b.teams[0]!.id,
      demo: true,
      at: start,
    }),
    legalName: b.legalName,
    contact: b.contact,
    branches: b.branches,
    schedule: officeWeek({ start: '08:00', end: '18:00' }, { start: '08:00', end: '13:00' }),
    holidays: [
      { date: '2027-01-01', name: 'Año Nuevo', yearly: true },
      { date: '2027-05-01', name: 'Día del Trabajo', yearly: true },
      { date: '2027-09-14', name: 'Batalla de San Jacinto', yearly: true },
      { date: '2027-09-15', name: 'Independencia', yearly: true },
      { date: '2027-12-08', name: 'Inmaculada Concepción', yearly: true },
      { date: '2027-12-25', name: 'Navidad', yearly: true },
    ],
  };
  if (b.id === 'demo-clinica') {
    tenant.routingRules = [
      {
        id: 'ortodoncia',
        name: 'Ortodoncia e implantes a Tratamientos',
        active: true,
        when: { channelIds: [], adIds: [], campaignContains: [], keywords: ['ortodoncia', 'brackets', 'implante'] },
        then: { teamId: 'tratamientos', skill: 'Ortodoncia', memberIds: [], tagIds: ['estetica'] },
      },
    ];
  }
  const calendar = calendarOf(tenant);

  // ── Equipos. La demo se abre a cualquier hora: el SLA y el reparto no esperan al horario.
  const teams = new Map<string, Team>();
  for (const t of b.teams) {
    const team: Team = {
      id: t.id,
      name: t.name,
      color: t.color,
      assignment: {
        ...DEFAULT_ASSIGNMENT,
        strategy: t.strategy,
        respectSchedule: false,
        reassignOnBreach: t.id === 'tratamientos',
      },
      sla: { ...DEFAULT_SLA, firstResponseMin: 15, nextResponseMin: 30, businessHoursOnly: false },
      cursor: null,
      createdAt: start,
    };
    teams.set(t.id, team);
    const { id, ...data } = team;
    put(`teams/${id}`, data);
  }

  const channels = b.channels.map((c): Channel => ({
    id: c.id,
    kind: 'simulador',
    name: c.name,
    phone: c.phone,
    phoneNumberId: `sim_${b.id}_${c.id}`,
    wabaId: '',
    verifiedName: b.name,
    status: 'conectado',
    active: true,
    teamId: c.team,
    hasToken: false,
    dailyLimit: 1000,
    ratePerMinute: 120,
    quality: 'GREEN',
    lastInboundAt: now - 2 * MINUTE,
    lastError: null,
    simError: null,
    createdAt: start,
  }));
  for (const { id, ...data } of channels) {
    put(`channels/${id}`, data);
    docs.push({
      path: `channelIndex/${data.phoneNumberId}`,
      data: { tenantId: b.id, channelId: id, kind: 'simulador' },
    });
  }

  const agents = b.people.filter((p) => p.role === 'asesor');
  /** Quien usa el visitante de la demo, o la primera persona del equipo */
  const host = agents.find((a) => a.id === asesor.uid) ?? agents[0]!;
  const open = new Map<string, number>();
  const stats = new Map<string, StatDelta>();
  const record = (teamId: string, at: number, ...deltas: (StatDelta | null)[]) => {
    const key = `${dateKey(at, tenant.timezone)}_${teamId}`;
    stats.set(key, combine(stats.get(key), ...deltas));
  };
  const hourOf = (at: number) => zoned(at, tenant.timezone).hour;

  /** Una hora del negocio, contando los días desde hoy */
  const onDay = (days: number, hour: number, minute = 0) =>
    zonedToUtc(addDays(dateKey(now, tenant.timezone), days), hour, minute, tenant.timezone);
  /** Envío de la campaña que ya terminó */
  const sentAt = onDay(-9, 10, 5);
  let prospects = 0;

  // ── Historias, de la más reciente a la más antigua
  const leads: Lead[] = [];
  const conversations: Conversation[] = [];
  const openPlan = openPlanOf(b);
  /** Los chats en cola van al equipo manual: en los demás se repartirían solos al minuto. */
  const queue = b.teams.find((t) => t.strategy === 'manual') ?? b.teams[0]!;

  const saveStory = (i: number) => {
    const script = rnd.pick(SCRIPTS[b.industry]) as Script;
    const live = openPlan[i];
    const item = tenant.catalog.find((c) => c.id === script.item);
    const first = FIRST_NAMES[(i * 7 + b.seed) % FIRST_NAMES.length]!;
    const last = LAST_NAMES[(i * 5 + b.seed) % LAST_NAMES.length]!;
    const name = `${first} ${last}`;
    const phone = String(b.phoneBase + i);
    const roll = rnd.next();
    let acc = 0;
    const source = SOURCES.find(([, p]) => (acc += p) > roll)?.[0] ?? 'whatsapp';
    const ad = source === 'anuncio' ? adOf(DEMO_ADS[b.industry][rnd.pick(['a', 'a', 'b', 'c'] as const)]) : null;

    const treats = b.id === 'demo-clinica' && ['ortodoncia', 'implante'].includes(script.item);
    const teamId =
      live?.owner === 'demo'
        ? host.teams[0]!
        : live?.owner === 'cola'
          ? queue.id
          : treats
            ? 'tratamientos'
            : b.teams.length > 1 && i % 3 === 2
              ? b.teams[1 + (Math.floor(i / 3) % (b.teams.length - 1))]!.id
              : b.teams[0]!.id;
    const team = teams.get(teamId)!;
    const channel = channels.find((c) => c.teamId === teamId) ?? channels[0]!;
    const crew = agents.filter((a) => a.teams.includes(teamId));
    const agent =
      live?.owner === 'demo'
        ? host
        : live
          ? (crew.find((a) => a.id !== host.id) ?? crew[0]!)
          : rnd.pick(crew);

    // Un chat en espera termina en un mensaje del cliente; uno al día, en el del asesor.
    let lines = script.lines;
    if (live) {
      const wantCustomer = live.waitingMin !== null;
      const keep = live.owner === 'cola' ? 1 : rnd.int(2, Math.max(2, lines.length - 2));
      let end = Math.min(lines.length, keep);
      while (end < lines.length && (lines[end - 1]![0] === 'c') !== wantCustomer) end++;
      if ((lines[end - 1]![0] === 'c') !== wantCustomer) end--;
      lines = lines.slice(0, end);
    }
    // Casi siempre se responde rápido; de vez en cuando, tarde.
    const gaps = lines.map(([who], n) => {
      if (n === 0) return 0;
      const r = rnd.next();
      const slow = live ? rnd.int(8, 14) : r < 0.95 ? rnd.int(14, 34) : rnd.int(40, 120);
      const minutes = who === 'c' ? rnd.int(1, 14) : r < 0.82 ? rnd.int(1, 12) : slow;
      return minutes * MINUTE + rnd.int(0, 50) * 1000;
    });

    // Hora de inicio: las historias cerradas caen en horario y más entre semana.
    let begin: number;
    if (live) {
      const quietFor = live.windowClosed ? 26 * HOUR : (live.waitingMin ?? rnd.int(4, 70)) * MINUTE;
      begin = now - quietFor - gaps.reduce((sum, g) => sum + g, 0);
    } else {
      const daysAgo = 1 + Math.floor(((i - openPlan.length) / (b.leads - openPlan.length)) * 60);
      let day = addDays(dateKey(now, tenant.timezone), -daysAgo);
      if (weekdayOf(day) === 0 && rnd.chance(0.75)) day = addDays(day, -1);
      begin = zonedToUtc(day, rnd.pick([8, 9, 10, 10, 11, 12, 14, 15, 15, 16, 17, 19]), rnd.int(0, 59), tenant.timezone);
    }

    // Casi todos los chats abiertos son de gente que ya había escrito antes.
    const returning = live !== undefined && i % 5 !== 0;
    const firstAt = returning
      ? zonedToUtc(addDays(dateKey(begin, tenant.timezone), -rnd.int(2, 45)), rnd.pick([9, 10, 11, 14, 15, 16]), rnd.int(0, 59), tenant.timezone)
      : begin;

    const leadId = `lead-${i}`;
    const chatId = `chat-${i}`;
    const consented = i % 5 !== 4;
    let lead = buildLead(
      leadId,
      tenant,
      {
        name,
        phone,
        email: i % 3 === 0 ? `${normalize(first)}.${normalize(last)}@correo.example` : '',
        city: rnd.pick(CITIES),
        source,
        ad,
        interest: script.interest,
        budget: rnd.chance(0.35) ? Math.round((item?.price ?? 50) * (0.8 + rnd.next() * 0.5)) : null,
        value: item?.price ?? null,
        custom: customFor(b.industry, script, rnd),
        tagIds: script.tag ? [script.tag] : [],
        teamId,
        owner: live?.owner === 'cola' ? null : { id: agent.id, name: agent.name },
        consent: consented
          ? { status: 'otorgado', at: firstAt + 5 * MINUTE, source: 'Aceptó por WhatsApp' }
          : undefined,
      },
      firstAt,
    );
    const timeline: Omit<TimelineEvent, 'id'>[] = [
      { type: 'creado', text: ad ? 'Escribió por primera vez desde un anuncio' : 'Escribió por primera vez', actorId: null, actorName: 'Sistema', at: firstAt },
    ];
    if (ad) timeline.push({ type: 'anuncio', text: `Llegó del anuncio "${ad.title}", campaña ${ad.campaign}`, actorId: null, actorName: 'Sistema', at: firstAt + 1 });

    let chat = buildConversation({
      id: chatId,
      tenant,
      channel,
      lead,
      team,
      status: 'abierta',
      owner: live?.owner === 'cola' ? null : { id: agent.id, name: agent.name },
      at: begin,
    });
    record(teamId, firstAt, stat.newLead(source, ad), stat.stage([lead.stageId]), stat.opened(false));
    if (returning) {
      const answerAt = firstAt + rnd.int(2, 11) * MINUTE;
      const closedAt = answerAt + rnd.int(20, 90) * MINUTE;
      const hello = {
        ...emptyMessage('p1', firstAt),
        direction: 'entrante' as const,
        text: 'Hola, buenas. ¿Me dan información?',
        ad,
        authorName: name,
        externalId: `wamid.DEMO.${b.id}.${i}.p1`,
      };
      const answer = {
        ...emptyMessage('p2', answerAt),
        text: `¡Hola, ${first}! Con gusto. Te comparto los detalles y quedo pendiente.`,
        authorId: agent.id,
        authorName: agent.name,
        status: 'leido' as const,
        statusAt: { enviado: answerAt + 900, entregado: answerAt + 1800, leido: answerAt + 60_000 },
        externalId: `wamid.DEMO.${b.id}.${i}.p2`,
        billed: true,
      };
      const closing = eventMessage('ev-cierre-1', `${agent.name} cerró el chat`, closedAt, { id: agent.id, name: agent.name, role: 'asesor' });
      for (const m of [hello, answer, closing]) put(`conversations/${chatId}/messages/${m.id}`, m);
      const asked = onCustomerMessage(startSla(firstAt, team.sla, calendar), firstAt, team.sla, calendar);
      const replied = onAgentReply(asked, answerAt, team.sla, calendar);
      record(teamId, firstAt, stat.incoming(hourOf(firstAt)), stat.assigned(agent.id));
      record(teamId, answerAt, stat.outgoing(hourOf(answerAt), agent.id), replied.metric && stat.metric(replied.metric, agent.id));
      record(teamId, closedAt, stat.closed(agent.id), stat.metric(onClose(replied.state, closedAt, team.sla, calendar).metric, agent.id));
      record(teamId, begin, stat.opened(true));
      timeline.push({ type: 'conversacion', text: 'Cerró el chat', actorId: agent.id, actorName: agent.name, at: closedAt });
      chat = { ...chat, cycle: 2, createdAt: firstAt };
    }
    if (chat.assigneeId) {
      record(teamId, begin, stat.assigned(agent.id));
      const reason = WHY[team.assignment.strategy];
      timeline.push({ type: 'asignacion', text: `Asignado a ${agent.name}. ${reason}`, actorId: null, actorName: 'Sistema', at: begin + 2 });
      put(`conversations/${chatId}/assignments/a1`, {
        conversationId: chatId, leadId, fromId: null, fromName: null, toId: agent.id, toName: agent.name,
        teamId, reason, note: '', actorId: null, actorName: 'Sistema', at: begin + 2,
      });
      const ev = eventMessage('ev-asignado', `Asignado a ${agent.name} · ${reason}`, begin + 2, SYSTEM);
      put(`conversations/${chatId}/messages/${ev.id}`, ev);
    }

    let at = begin;
    let lastInbound = begin;
    let unread = 0;
    lines.forEach(([who, text], n) => {
      at += gaps[n]!;
      const id = `m${n + 1}`;
      if (who === 'c') {
        const message = {
          ...emptyMessage(id, at),
          direction: 'entrante' as const,
          text,
          ad: n === 0 && !returning ? ad : null,
          authorName: name,
          externalId: `wamid.DEMO.${b.id}.${i}.${n}`,
        };
        put(`conversations/${chatId}/messages/${id}`, message);
        chat = { ...chat, last: lastOf(message), lastMessageAt: at, sla: onCustomerMessage(chat.sla, at, team.sla, calendar) };
        lastInbound = at;
        unread++;
        record(teamId, at, stat.incoming(hourOf(at)));
      } else {
        const message = {
          ...emptyMessage(id, at),
          text,
          authorId: agent.id,
          authorName: agent.name,
          status: 'leido' as const,
          statusAt: { enviado: at + 900, entregado: at + 1800, leido: at + 40_000 },
          externalId: `wamid.DEMO.${b.id}.${i}.${n}`,
          billed: true,
        };
        put(`conversations/${chatId}/messages/${id}`, message);
        const { state, metric } = onAgentReply(chat.sla, at, team.sla, calendar);
        chat = { ...chat, last: lastOf(message), lastMessageAt: at, sla: state };
        unread = 0;
        record(teamId, at, stat.outgoing(hourOf(at), agent.id), metric && stat.metric(metric, agent.id));
      }
    });
    if (live && chat.sla.dueAt !== null && chat.sla.dueAt <= now) {
      chat.sla = { ...chat.sla, alert: 'vencida', breaches: 1 };
    } else if (live && chat.sla.warnAt !== null && chat.sla.warnAt <= now) {
      chat.sla = { ...chat.sla, alert: 'aviso' };
    }
    if (live && i % 6 === 1) {
      const note = { ...eventMessage('nota1', 'Prefiere que la atiendan por la tarde. Ya vino el año pasado.', at - 2 * MINUTE, { id: supervisor.uid, name: supervisor.name, role: 'supervisor' }), direction: 'nota' as const, auto: false };
      put(`conversations/${chatId}/messages/${note.id}`, note);
    }

    // ── Avance en el pipeline
    const path = tenant.stages.filter((s) => s.kind === 'abierta');
    const won = tenant.stages.find((s) => s.kind === 'ganada')!;
    const lost = tenant.stages.find((s) => s.kind === 'perdida')!;
    // De quienes venían de un anuncio, uno de cada tres compra en los días que siguen a la campaña.
    const prospect = !live && source === 'anuncio' && consented && at < sentAt && at > sentAt - 25 * DAY;
    const nudged = prospect && prospects++ % 3 === 0;
    const outcome = live ? 'abierta' : nudged || rnd.chance(0.3) ? 'ganada' : rnd.chance(0.42) ? 'perdida' : 'abierta';
    const steps =
      outcome === 'ganada'
        ? [...path.slice(1).map((s) => s.id), won.id]
        : outcome === 'perdida'
          ? [...path.slice(1, 1 + rnd.int(0, path.length - 1)).map((s) => s.id), lost.id]
          : path.slice(1, 1 + (live ? rnd.int(0, 1) : rnd.int(0, path.length - 1))).map((s) => s.id);
    let when = at;
    for (const [n, stageId] of steps.entries()) {
      when = Math.min(now - 5 * MINUTE, when + (live ? 5 * MINUTE : rnd.int(3, 40) * HOUR));
      if (nudged && n === steps.length - 1) when = Math.max(when, sentAt + (6 + ((i * 7) % 60)) * HOUR);
      const stage = tenant.stages.find((s) => s.id === stageId)!;
      const from = tenant.stages.find((s) => s.id === lead.stageId)!;
      const reached = newlyReached(tenant.stages, lead.reached, stageId);
      const reason = stage.kind === 'perdida' ? rnd.pick(tenant.lostReasons) : null;
      record(
        teamId,
        when,
        reached.length > 0 ? stat.stage(reached) : null,
        stage.kind === 'ganada' ? stat.won(lead.value ?? 0, source, ad, agent.id) : null,
        reason ? stat.lost(reason) : null,
      );
      lead = {
        ...lead,
        stageId,
        stageKind: stage.kind,
        stageChangedAt: when,
        lostReason: reason,
        reached: { ...lead.reached, ...Object.fromEntries(reached.map((r) => [r, when])) },
      };
      timeline.push({ type: 'etapa', text: `Pasó de ${from.name} a ${stage.name}${reason ? `: ${reason}` : ''}`, actorId: agent.id, actorName: agent.name, at: when });
    }
    if (consented) timeline.push({ type: 'consentimiento', text: 'Aceptó recibir mensajes por WhatsApp', actorId: agent.id, actorName: agent.name, at: firstAt + 5 * MINUTE });

    if (!live) {
      const closedAt = Math.min(now - HOUR, at + rnd.int(3, 90) * MINUTE);
      const { state, metric } = onClose(chat.sla, closedAt, team.sla, calendar);
      const event = eventMessage('ev-cierre', `${agent.name} cerró el chat`, closedAt, { id: agent.id, name: agent.name, role: 'asesor' });
      put(`conversations/${chatId}/messages/${event.id}`, event);
      record(teamId, closedAt, stat.closed(agent.id), stat.metric(metric, agent.id));
      chat = { ...chat, status: 'cerrada', sla: state, closedAt, closedBy: agent.id, closeReason: '', unread: 0 };
      timeline.push({ type: 'conversacion', text: 'Cerró el chat', actorId: agent.id, actorName: agent.name, at: closedAt });
    } else {
      chat = { ...chat, unread, priority: script.tag === 'urgente' ? 'urgente' : 'normal', tagIds: script.tag ? [script.tag] : [] };
      if (chat.assigneeId) open.set(chat.assigneeId, (open.get(chat.assigneeId) ?? 0) + 1);
    }
    chat = {
      ...chat,
      lastInboundAt: lastInbound,
      windowExpiresAt: lastInbound + WINDOW_MS,
      ad,
      freeEntryUntil: ad ? firstAt + 72 * HOUR : null,
    };
    lead = { ...lead, lastActivityAt: Math.max(at, when), updatedAt: Math.max(at, when) };
    leads.push(lead);
    conversations.push(chat);
    timeline.forEach((event, n) => put(`leads/${leadId}/timeline/t${n}`, event));
    put(`identities/tel_${phone}`, { leadId, conversations: { [channel.id]: chatId } });
  };
  for (let i = 0; i < b.leads; i++) saveStory(i);

  // ── Un par de duplicados
  const twin = leads[openPlan.length + 4]!;
  const copy: Lead = {
    ...twin,
    id: 'lead-duplicado',
    phone: null,
    email: twin.email || 'cliente.repetido@correo.example',
    source: 'importado',
    ad: null,
    duplicated: true,
    createdAt: now - 3 * DAY,
  };
  Object.assign(twin, { email: copy.email, duplicated: true, ...derived({ ...twin, email: copy.email }) });
  leads.push({ ...copy, ...derived(copy) });
  put('leads/lead-duplicado/timeline/t0', { type: 'creado', text: 'Creó la ficha desde un archivo', actorId: admin.uid, actorName: admin.name, at: copy.createdAt });

  // ── Personas
  for (const p of b.people) {
    const member: Omit<Member, 'id'> = {
      name: p.name,
      email: `${normalize(p.name).replace(/ /g, '.')}@kodialabs.example`,
      role: p.role,
      teamIds: p.teams,
      skills: p.skills ?? [],
      active: true,
      tenantActive: true,
      availability: p.availability ?? 'disponible',
      schedule: null,
      maxOpen: null,
      openCount: open.get(p.id) ?? 0,
      lastAssignedAt: now - rnd.int(5, 200) * MINUTE,
      lastSeenAt: now - rnd.int(1, 20) * MINUTE,
      demo: true,
      createdAt: start,
    };
    put(`members/${p.id}`, member);
  }

  // ── Respuestas rápidas, plantillas y segmentos
  const industry = INDUSTRY_TEMPLATES[b.industry];
  industry.quickReplies.forEach((r, n) =>
    put(`quickReplies/r${n}`, {
      ...r, scope: 'negocio', teamId: null, ownerId: admin.uid, media: null, uses: rnd.int(4, 90), createdAt: start, updatedAt: start,
    } satisfies Omit<QuickReply, 'id'>),
  );
  put('quickReplies/personal', {
    shortcut: 'firma', title: 'Mi despedida', body: 'Quedo pendiente, {{primer_nombre}}. Soy {{asesor}}, cualquier cosa me escribís por aquí.',
    category: 'Cierre', scope: 'personal', teamId: null, ownerId: host.id, media: null, uses: 12, createdAt: start, updatedAt: start,
  } satisfies Omit<QuickReply, 'id'>);
  const templates = industry.templates.map((t, n): MessageTemplate => ({
    id: `p${n}`, ...t, language: 'es', status: 'aprobada', channelId: 'principal', externalId: `sim_${n}`, rejectedReason: '', createdAt: start, updatedAt: start,
  }));
  for (const { id, ...data } of templates) put(`templates/${id}`, data);
  put('templates/revision', {
    name: 'encuesta_servicio', language: 'es', category: 'utilidad', status: 'pendiente', header: '',
    body: 'Hola, {{1}}. ¿Cómo calificás la atención que recibiste? Tu opinión nos ayuda a mejorar.', footer: '',
    buttons: ['Buena', 'Regular', 'Mala'], variables: [{ source: 'primer_nombre', value: 'hola' }], channelId: 'principal',
    externalId: 'sim_rev', rejectedReason: '', createdAt: now - DAY, updatedAt: now - DAY,
  } satisfies Omit<MessageTemplate, 'id'>);
  const segments: [string, string, Partial<Segment['filters']>][] = [
    ['inactivos', 'Sin actividad hace 30 días', { inactiveDays: 30 }],
    ['anuncios', 'Llegaron por anuncios', { sources: ['anuncio'] }],
    ['managua', 'Clientes de Managua', { cities: ['Managua'] }],
  ];
  for (const [id, name, filters] of segments) {
    const all = { ...emptyFilters(), ...filters };
    put(`segments/${id}`, { name, filters: all, lastCount: buildAudience(leads, all, now).eligible.length, createdAt: start, updatedAt: start });
  }

  // ── Campañas
  const marketing = templates.find((t) => t.category === 'marketing') ?? templates[0]!;
  const base = {
    channelId: 'principal', templateId: marketing.id, templateName: marketing.name, category: marketing.category,
    filters: { ...emptyFilters(), sources: ['anuncio' as const] }, segmentId: 'anuncios', segmentName: 'Llegaron por anuncios',
    variables: marketing.variables, teamId: b.teams[0]!.id, unitCost: tenant.rates.marketing, note: '',
    createdBy: admin.uid, createdByName: admin.name,
  };
  const reachedLeads = leads.filter((l) => l.consent.status === 'otorgado' && l.phone && l.source === 'anuncio' && l.createdAt < sentAt);
  const totals = { ...emptyCampaignStats(), audiencia: reachedLeads.length, sinConsentimiento: 11 };
  const text = `${marketing.header}\n\n${marketing.body}\n\n${marketing.footer}`;
  reachedLeads.forEach((lead, n) => {
    const failed = n % 23 === 22;
    const at = sentAt + n * 1500;
    // Compró después de recibirla: el mismo criterio que usa el CRM.
    const converted = !failed && lead.stageKind === 'ganada' && lead.stageChangedAt > at;
    const read = converted || (!failed && n % 4 !== 3);
    const replied = converted || (read && n % 5 === 1);
    const recipient: Omit<CampaignRecipient, 'id'> = {
      leadId: lead.id, name: lead.name, phone: lead.phone, userId: null,
      status: failed ? 'fallido' : read ? 'leido' : 'entregado', attempts: 1, nextAttemptAt: at, claimedAt: at,
      conversationId: null, messageId: null,
      error: failed ? { code: 131026, message: 'El número no tiene WhatsApp o no puede recibir este mensaje', retryable: false } : null,
      sentAt: at, deliveredAt: failed ? null : at + 4000, readAt: read ? at + 9 * MINUTE : null,
      repliedAt: replied ? at + 25 * MINUTE : null, convertedAt: converted ? lead.stageChangedAt : null, optedOut: n % 31 === 30,
      cost: failed ? 0 : tenant.rates.marketing, revenue: converted ? (lead.value ?? 0) : 0,
    };
    put(`campaigns/terminada/recipients/${lead.id}`, recipient);
    lead.lastCampaign = { id: 'terminada', at, replied, converted };
    totals.enviados++;
    totals.entregados += failed ? 0 : 1;
    totals.leidos += read ? 1 : 0;
    totals.respondidos += replied ? 1 : 0;
    totals.convertidos += converted ? 1 : 0;
    totals.fallidos += failed ? 1 : 0;
    totals.bajas += recipient.optedOut ? 1 : 0;
    totals.costo += recipient.cost;
    totals.ingresos += recipient.revenue;
    // En su chat queda el mensaje que recibió, como en un envío real.
    const chat = conversations.find((c) => c.leadId === lead.id);
    if (chat && n < 25) {
      put(`conversations/${chat.id}/messages/camp_terminada`, {
        ...emptyMessage('camp_terminada', at), type: 'plantilla', text: fillIndexes(text, resolveVariables(marketing.variables, lead, b.name)),
        template: { id: marketing.id, name: marketing.name, values: [], buttons: marketing.buttons }, auto: true, authorName: 'Promoción de temporada',
        status: failed ? 'fallido' : read ? 'leido' : 'entregado', error: recipient.error, campaignId: 'terminada', billed: true,
      });
    }
  });
  totals.costo = Math.round(totals.costo * 10_000) / 10_000;
  put('campaigns/terminada', {
    ...base, name: 'Promoción de temporada', status: 'terminada', scheduledAt: null, startedAt: sentAt, finishedAt: sentAt + 6 * MINUTE,
    stats: totals, createdAt: sentAt - DAY, updatedAt: sentAt + 6 * MINUTE,
  } satisfies Omit<Campaign, 'id'>);
  put('campaigns/programada', {
    ...base, name: 'Recordatorio de fin de mes', status: 'programada', scheduledAt: onDay(2, 10), startedAt: null, finishedAt: null,
    stats: { ...emptyCampaignStats(), audiencia: reachedLeads.length }, createdAt: now - DAY, updatedAt: now - DAY,
  } satisfies Omit<Campaign, 'id'>);
  put('campaigns/borrador', {
    ...base, name: 'Clientes que no volvieron', status: 'borrador', segmentId: 'inactivos', segmentName: 'Sin actividad hace 30 días',
    filters: { ...emptyFilters(), inactiveDays: 30 }, scheduledAt: null, startedAt: null, finishedAt: null,
    stats: emptyCampaignStats(), createdAt: now - 3 * HOUR, updatedAt: now - 3 * HOUR,
  } satisfies Omit<Campaign, 'id'>);

  // ── Tareas
  const taskPlans: [string, number, Task['priority']][] = [
    ['Llamar para confirmar la cita', -3, 'alta'],
    ['Enviar cotización actualizada', 2, 'normal'],
    ['Dar seguimiento a la propuesta', 5, 'normal'],
    ['Pedir documentos pendientes', 26, 'normal'],
    ['Preguntar cómo le fue con el servicio', 50, 'normal'],
    ['Confirmar forma de pago', -20, 'urgente'],
  ];
  const owners = agents.flatMap((a) => leads.filter((l) => l.ownerId === a.id && l.stageKind === 'abierta').slice(0, 5).map((l) => ({ a, l })));
  owners.forEach(({ a, l }, n) => {
    const [title, hours, priority] = taskPlans[n % taskPlans.length]!;
    const dueAt = Math.round((now + hours * HOUR + n * 7 * MINUTE) / (15 * MINUTE)) * 15 * MINUTE;
    const id = `tarea-${n}`;
    put(`tasks/${id}`, {
      title, notes: '', dueAt, remindAt: dueAt - 15 * MINUTE, reminded: dueAt - 15 * MINUTE < now, done: false, doneAt: null, priority,
      assigneeId: a.id, assigneeName: a.name, teamId: l.teamId, leadId: l.id, leadName: l.name, createdBy: a.id, createdAt: now - 2 * DAY,
    } satisfies Omit<Task, 'id'>);
    if (n % 2 === 0) l.nextAction = { taskId: id, text: title, at: dueAt };
  });

  // ── Avisos y auditoría
  const alert = conversations.find((c) => c.status === 'abierta' && c.sla.alert === 'vencida');
  for (const uid of new Set([host.id, admin.uid, ...(b.id === 'demo-clinica' ? [supervisor.uid] : [])])) {
    if (alert) {
      put(`notifications/${uid}-1`, { uid, type: 'sla_vencido', title: `SLA vencido: ${alert.contact.name}`, body: alert.assigneeName ? `Lo atiende ${alert.assigneeName}` : 'Sigue sin asignar', link: `/bandeja?c=${alert.id}`, read: false, at: now - 6 * MINUTE });
    }
    put(`notifications/${uid}-2`, { uid, type: 'campana', title: 'Campaña terminada: Promoción de temporada', body: 'Ya podés ver entregas, lecturas y respuestas', link: '/campanas?id=terminada', read: true, at: sentAt + 6 * MINUTE });
  }
  const log: [string, string, string, number][] = [
    ['editar', 'ajustes', 'Cambió horario, feriados', 40],
    ['crear', 'miembro', `${agents.at(-1)!.name} (asesor)`, 33],
    ['editar', 'equipo', b.teams[0]!.name, 21],
    ['exportar', 'lead', 'Exportó leads a CSV', 12],
    ['lanzar', 'campana', 'Promoción de temporada', 9],
    ['crear', 'plantilla', 'encuesta_servicio', 1],
  ];
  log.forEach(([action, entity, summary, days], n) =>
    put(`audit/a${n}`, { at: action === 'lanzar' ? sentAt : onDay(-days, 9 + (n % 4) * 2, (n * 13) % 60), actorId: admin.uid, actorName: admin.name, actorRole: 'admin', action, entity, entityId: '', summary }),
  );

  // ── Consumo del mes y agregados
  const month = dateKey(now, tenant.timezone).slice(0, 7);
  put(`usage/principal_${month}_0`, { channelId: 'principal', month, servicio: 412 * (b.leads > 100 ? 2 : 1), utilidad: 58, marketing: totals.entregados, autenticacion: 0, gratis: 133 });
  for (const [key, delta] of stats) {
    const [date, teamId] = key.split('_') as [string, string];
    put(`stats/${key}_0`, { date, teamId, ...delta });
  }

  for (const { id, ...data } of leads) put(`leads/${id}`, data);
  for (const { id, ...data } of conversations) put(`conversations/${id}`, data);
  const { id: _id, ...tenantData } = tenant;
  docs.push({ path: root, data: tenantData });
  return docs;
}

function customFor(industry: Business['industry'], script: Script, rnd: ReturnType<typeof random>): Lead['custom'] {
  if (industry === 'clinica') {
    return { motivo: script.interest, seguro: rnd.pick(['Ninguno', 'INSS', 'Privado']), primera_vez: rnd.chance(0.6) };
  }
  if (industry === 'dealer') {
    return { modelo: script.interest, forma_pago: rnd.pick(['Contado', 'Crédito', 'Leasing']), prima: rnd.int(2, 12) * 500, recibe_usado: rnd.chance(0.3) };
  }
  return { talla: rnd.pick(['S', 'M', 'L', 'XL']), direccion: '', entrega: null };
}

function profiles(now: number): Doc[] {
  const people = new Map<string, UserProfile>();
  for (const [role, u] of Object.entries(DEMO_USERS)) {
    people.set(u.uid, {
      uid: u.uid, email: `${role}@kodialabs.example`, name: u.name, superadmin: role === 'superadmin', demo: true,
      tenants: {}, tenantNames: {}, createdAt: now,
    });
  }
  for (const b of BUSINESSES) {
    for (const p of b.people) {
      const profile = people.get(p.id);
      if (!profile) continue;
      profile.tenants[b.id] = p.role;
      profile.tenantNames[b.id] = b.name;
    }
  }
  return [...people.values()].map((data) => ({ path: `users/${data.uid}`, data }));
}

export function buildDemo(now = Date.now()): Doc[] {
  return [
    ...DEFAULT_PLANS.map((p) => ({ path: `plans/${p.id}`, data: p })),
    ...BUSINESSES.flatMap((b) => build(b, now)),
    ...profiles(now),
  ];
}

// ───────────────────────── Carga

/** Colecciones con hijos: al borrar un documento, Firestore conserva lo que cuelga de él. */
const CHILDREN: Record<string, string[]> = {
  leads: ['timeline'],
  conversations: ['messages', 'assignments', 'presence'],
  campaigns: ['recipients'],
  media: ['chunks'],
};

async function inLanes<T>(items: readonly T[], lanes: number, work: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(lanes, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }),
  );
}

async function commit<T>(items: readonly T[], add: (batch: WriteBatch, item: T) => void) {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += 200) groups.push(items.slice(i, i + 200));
  await inLanes(groups, 6, async (group) => {
    const batch = db().batch();
    for (const item of group) add(batch, item);
    await batch.commit();
  });
}

async function childrenOf(parents: DocumentReference[], names: string[]): Promise<DocumentReference[]> {
  const found: DocumentReference[] = [];
  const collections = parents.flatMap((p) => names.map((n) => p.collection(n)));
  await inLanes(collections, 40, async (c) => {
    found.push(...(await c.listDocuments()));
  });
  return found;
}

async function everythingIn(root: DocumentReference): Promise<DocumentReference[]> {
  const found: DocumentReference[] = [];
  await inLanes(await root.listCollections(), 8, async (c) => {
    const parents = await c.listDocuments();
    found.push(...parents, ...(await childrenOf(parents, CHILDREN[c.id] ?? [])));
  });
  return found;
}

/** Primero escribe y después borra lo que sobra: quien esté mirando nunca ve la bandeja vacía. */
async function replace(docs: Doc[], existing: DocumentReference[]): Promise<void> {
  const keep = new Set(docs.map((d) => d.path));
  await commit(docs, (batch, d) => batch.set(db().doc(d.path), d.data));
  await commit(
    existing.filter((ref) => !keep.has(ref.path)),
    (batch, ref) => batch.delete(ref),
  );
}

async function assertDemoOnly(): Promise<void> {
  for (const b of BUSINESSES) {
    const current = await tenantRefs(b.id).root.get();
    if (current.exists && current.data()?.demo !== true) throw new Error(`${b.id} no es de demostración`);
  }
}

/** Borra los negocios de demostración con todo lo suyo, salvo los indicados. */
async function removeTenants(keep: string[]): Promise<void> {
  const demos = await db().collection('tenants').where('demo', '==', true).get();
  for (const tenant of demos.docs) {
    if (keep.includes(tenant.id)) continue;
    const index = await db().collection('channelIndex').where('tenantId', '==', tenant.id).get();
    const all = [...(await everythingIn(tenant.ref)), ...index.docs.map((d) => d.ref), tenant.ref];
    await commit(all, (batch, ref) => batch.delete(ref));
    forget(tenant.id);
  }
}

/** Al pasar a producción: negocios, perfiles y cuentas de la demo, y nada más. */
export async function removeDemo(): Promise<void> {
  await removeTenants([]);
  const people = await db().collection('users').where('demo', '==', true).get();
  await commit(people.docs, (batch, d) => batch.delete(d.ref));
  await auth().deleteUsers(Object.values(DEMO_USERS).map((u) => u.uid));
  await db().doc(STATE).delete();
}

/** Vuelve a crear los negocios de demostración, y solo esos. */
export async function seedDemo(): Promise<{ documents: number }> {
  await assertDemoOnly();
  const store = db();
  // Los planes pudieron ajustarse a mano: no se pisan.
  const plans = new Set((await store.collection('plans').get()).docs.map((d) => d.ref.path));
  const docs = buildDemo().filter((d) => !plans.has(d.path));
  const existing = await Promise.all(BUSINESSES.map((b) => everythingIn(tenantRefs(b.id).root)));
  await replace(docs, existing.flat());
  // También los que alguien creó al probar la consola de Kodialabs.
  await removeTenants(BUSINESSES.map((b) => b.id));
  for (const b of BUSINESSES) forget(b.id);
  const now = Date.now();
  await store.doc(STATE).set({ seededAt: now, liveAt: now, until: 0 } satisfies DemoState);
  return { documents: docs.length };
}

/** Rehace solo los chats abiertos con la hora actual. Son unos 350 documentos. */
async function refreshOpenChats(): Promise<void> {
  await assertDemoOnly();
  const live = new Map(BUSINESSES.map((b) => [b.id, openPlanOf(b).length]));
  const docs = buildDemo().filter(({ path }) => {
    const m = /^tenants\/([\w-]+)\/(?:conversations\/chat|leads\/lead)-(\d+)(?:\/|$)/.exec(path);
    return m !== null && Number(m[2]) < (live.get(m[1]!) ?? 0);
  });
  const chats = docs.filter((d) => /\/conversations\/[^/]+$/.test(d.path)).map((d) => db().doc(d.path));
  await replace(docs, await childrenOf(chats, CHILDREN.conversations!));
  for (const b of BUSINESSES) {
    forget(b.id);
    await recountOpenChats(b.id);
  }
  await db().doc(STATE).set({ liveAt: Date.now(), until: 0 }, { merge: true });
}

const STATE = 'locks/demo';
/** Cada día se renueva entera, para que los reportes lleguen hasta hoy. */
const FRESH_MS = 20 * HOUR;
/** Cada pocas horas, los chats abiertos: si no, se verían todos vencidos. */
const LIVE_MS = 3 * HOUR;

interface DemoState {
  seededAt: number;
  liveAt: number;
  until: number;
}

/** Prepara la demo si falta o quedó vieja. Un candado evita cargarla dos veces. */
export async function ensureDemo(force = false): Promise<void> {
  if (!env.demo) return;
  const ref = db().doc(STATE);
  const snap = await ref.get();
  const state = snap.data() as DemoState | undefined;
  const now = Date.now();
  let busy = (state?.until ?? 0) > now;
  if (!busy) {
    const all = force || !state || now - state.seededAt >= FRESH_MS;
    if (!all && now - (state.liveAt ?? 0) < LIVE_MS) return;
    const mine = { seededAt: state?.seededAt ?? 0, liveAt: state?.liveAt ?? 0, until: now + 120_000 };
    try {
      if (snap.exists) await ref.update(mine, { lastUpdateTime: snap.updateTime! });
      else await ref.create(mine);
    } catch (error) {
      if (!lostRace(error)) throw error;
      busy = true;
    }
    if (!busy) {
      try {
        await (all ? seedDemo() : refreshOpenChats());
      } catch (error) {
        await ref.set({ seededAt: 0, liveAt: 0, until: 0 } satisfies DemoState);
        throw error;
      }
      return;
    }
  }
  // Otra persona la está cargando: se espera a que termine.
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const current = (await ref.get()).data() as DemoState | undefined;
    if ((current?.until ?? 0) <= Date.now()) break;
  }
}
