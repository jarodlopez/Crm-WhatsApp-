/**
 * Modelo de dominio. Lo comparten servidor, interfaz, datos demo y pruebas.
 * Fechas: milisegundos UTC. Los valores visibles en la base van en español.
 */

// ───────────────────────── Personas y roles

export const ROLES = ['admin', 'supervisor', 'asesor', 'lectura'] as const;
export type Role = (typeof ROLES)[number];

export const AVAILABILITY = ['disponible', 'ocupado', 'ausente'] as const;
export type Availability = (typeof AVAILABILITY)[number];

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  superadmin: boolean;
  demo: boolean;
  /** negocio → rol */
  tenants: Record<string, Role>;
  /** negocio → nombre, para el menú de cambio */
  tenantNames: Record<string, string>;
  createdAt: number;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  teamIds: string[];
  skills: string[];
  active: boolean;
  /** Copia del estado del negocio: evita una lectura extra en cada regla. */
  tenantActive: boolean;
  availability: Availability;
  /** null = usa el horario del negocio */
  schedule: WeekSchedule | null;
  /** null = usa el máximo del equipo */
  maxOpen: number | null;
  openCount: number;
  lastAssignedAt: number | null;
  lastSeenAt: number | null;
  demo: boolean;
  createdAt: number;
}

// ───────────────────────── Horarios

export interface Interval {
  /** "HH:MM" */
  start: string;
  /** "HH:MM"; "24:00" es medianoche. Si es menor que start, cruza la medianoche. */
  end: string;
}

/** Llaves "0" (domingo) a "6" (sábado). Firestore no admite arreglos anidados. */
export type WeekSchedule = Record<string, Interval[]>;

export interface Holiday {
  /** "YYYY-MM-DD" */
  date: string;
  name: string;
  /** Se repite cada año */
  yearly: boolean;
}

// ───────────────────────── Negocio

export const INDUSTRIES = ['clinica', 'dealer', 'tienda', 'otro'] as const;
export type Industry = (typeof INDUSTRIES)[number];

export interface PlanLimits {
  members: number;
  channels: number;
  leads: number;
  campaignMessagesPerMonth: number;
}

export interface Plan {
  id: string;
  name: string;
  /** USD por mes */
  price: number;
  limits: PlanLimits;
  active: boolean;
  order: number;
}

export interface Branch {
  id: string;
  name: string;
  address: string;
  phone: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  kind: 'producto' | 'servicio';
  price: number | null;
  description: string;
  active: boolean;
}

export type StageKind = 'abierta' | 'ganada' | 'perdida';

export interface Stage {
  id: string;
  name: string;
  color: string;
  kind: StageKind;
}

export const FIELD_TYPES = ['texto', 'numero', 'fecha', 'lista', 'si_no'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface CustomField {
  id: string;
  label: string;
  type: FieldType;
  options: string[];
}

export interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface RoutingRule {
  id: string;
  name: string;
  active: boolean;
  /** Se cumplen todas las condiciones que tengan valor; dentro de cada una basta con una coincidencia. */
  when: {
    channelIds: string[];
    adIds: string[];
    campaignContains: string[];
    keywords: string[];
  };
  then: {
    teamId: string;
    skill: string | null;
    memberIds: string[];
    tagIds: string[];
  };
}

/** USD por mensaje. Editable: Meta actualiza sus tarifas hasta cada trimestre. */
export interface MessageRates {
  marketing: number;
  utilidad: number;
  autenticacion: number;
  servicio: number;
}

export interface Tenant {
  id: string;
  name: string;
  legalName: string;
  industry: Industry;
  status: 'activo' | 'suspendido';
  planId: string;
  planName: string;
  limits: PlanLimits;
  country: string;
  timezone: string;
  currency: string;
  contact: { person: string; email: string; phone: string; website: string; address: string };
  branches: Branch[];
  schedule: WeekSchedule;
  holidays: Holiday[];
  catalog: CatalogItem[];
  stages: Stage[];
  lostReasons: string[];
  customFields: CustomField[];
  tags: Tag[];
  skills: string[];
  replyCategories: string[];
  routingRules: RoutingRule[];
  defaultTeamId: string;
  optOut: { keywords: string[]; reply: string };
  optIn: { keywords: string[]; reply: string };
  rates: MessageRates;
  /** Días para atribuir respuesta o venta a una campaña */
  attributionDays: number;
  demo: boolean;
  createdAt: number;
  updatedAt: number;
}

// ───────────────────────── Equipos, SLA y asignación

export const STRATEGIES = ['manual', 'turno', 'carga', 'habilidad'] as const;
export type Strategy = (typeof STRATEGIES)[number];

export interface AssignmentPolicy {
  strategy: Strategy;
  /** Chats abiertos por asesor; 0 = sin tope */
  maxOpen: number;
  /** Si el cliente vuelve, intenta con quien lo atendió antes */
  sticky: boolean;
  /** Respeta el horario de cada asesor */
  respectSchedule: boolean;
  /** Exige actividad reciente en la aplicación */
  requireOnline: boolean;
  /** Pasa el chat a otra persona si vence el SLA */
  reassignOnBreach: boolean;
  maxReassignments: number;
}

export interface SlaPolicy {
  /** Minutos; 0 = sin meta */
  firstResponseMin: number;
  nextResponseMin: number;
  resolutionMin: number;
  /** Porcentaje del tiempo en que el semáforo pasa a amarillo */
  warnPct: number;
  businessHoursOnly: boolean;
  /** Meta de cumplimiento, en porcentaje */
  targetPct: number;
}

export interface Team {
  id: string;
  name: string;
  color: string;
  assignment: AssignmentPolicy;
  sla: SlaPolicy;
  /** Último asesor que recibió un chat por turno */
  cursor: string | null;
  createdAt: number;
}

export type SlaKind = 'primera' | 'siguiente';
export type SlaAlert = 'ninguna' | 'pendiente' | 'aviso' | 'vencida';

export interface SlaState {
  startedAt: number;
  waitingSince: number | null;
  kind: SlaKind | null;
  dueAt: number | null;
  warnAt: number | null;
  alert: SlaAlert;
  firstMs: number | null;
  firstMet: boolean | null;
  replies: number;
  repliesMs: number;
  repliesMet: number;
  resolutionDueAt: number | null;
  resolutionMs: number | null;
  resolutionMet: boolean | null;
  breaches: number;
}

export interface SlaMetric {
  kind: 'primera' | 'siguiente' | 'resolucion';
  ms: number;
  /** null = el equipo no tiene meta para esta métrica */
  met: boolean | null;
}

// ───────────────────────── Canales

export const CHANNEL_KINDS = ['simulador', 'whatsapp', 'instagram', 'messenger'] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export interface Channel {
  id: string;
  kind: ChannelKind;
  name: string;
  phone: string;
  phoneNumberId: string;
  wabaId: string;
  verifiedName: string;
  status: 'conectado' | 'pendiente' | 'error' | 'desconectado';
  active: boolean;
  teamId: string;
  hasToken: boolean;
  /** Destinatarios distintos por día en mensajes iniciados por el negocio */
  dailyLimit: number;
  ratePerMinute: number;
  quality: string;
  lastInboundAt: number | null;
  lastError: string | null;
  /** Solo simulador: código de error de Meta que devolverá al enviar */
  simError: number | null;
  createdAt: number;
}

export interface ChannelUsage {
  id: string;
  channelId: string;
  /** "YYYY-MM" */
  month: string;
  servicio: number;
  utilidad: number;
  marketing: number;
  autenticacion: number;
  /** Sin costo por la ventana de 72 h de anuncios */
  gratis: number;
}

// ───────────────────────── Leads

export const LEAD_SOURCES = [
  'whatsapp',
  'anuncio',
  'campana',
  'referido',
  'web',
  'redes',
  'importado',
  'manual',
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export interface AdInfo {
  id: string;
  title: string;
  body: string;
  url: string;
  campaign: string;
  /** ctwa_clid: identificador del clic para la API de conversiones */
  clickId: string;
  image: string;
}

export type ConsentStatus = 'otorgado' | 'pendiente' | 'revocado';

export interface Consent {
  status: ConsentStatus;
  at: number | null;
  source: string;
}

export type CustomValue = string | number | boolean | null;

export interface Lead {
  id: string;
  name: string;
  /** Solo dígitos, con código de país. null si WhatsApp no lo comparte. */
  phone: string | null;
  /** Identificador de WhatsApp propio del negocio (BSUID) */
  userId: string | null;
  username: string | null;
  email: string;
  city: string;
  source: LeadSource;
  ad: AdInfo | null;
  interest: string;
  budget: number | null;
  value: number | null;
  stageId: string;
  stageKind: StageKind;
  stageChangedAt: number;
  /** etapa → primera vez que llegó */
  reached: Record<string, number>;
  ownerId: string | null;
  ownerName: string | null;
  teamId: string;
  nextAction: { text: string; at: number; taskId: string } | null;
  consent: Consent;
  lostReason: string | null;
  custom: Record<string, CustomValue>;
  tagIds: string[];
  /** Prefijos normalizados para buscar */
  search: string[];
  /** Llaves para detectar duplicados */
  dupKeys: string[];
  /** Otra ficha comparte teléfono o correo */
  duplicated: boolean;
  lastCampaign: { id: string; at: number; replied: boolean; converted: boolean } | null;
  archived: boolean;
  demo: boolean;
  createdAt: number;
  updatedAt: number;
  lastActivityAt: number;
}

export interface TimelineEvent {
  id: string;
  type:
    | 'creado'
    | 'etapa'
    | 'asignacion'
    | 'nota'
    | 'tarea'
    | 'anuncio'
    | 'campana'
    | 'consentimiento'
    | 'edicion'
    | 'fusion'
    | 'conversacion';
  text: string;
  actorId: string | null;
  actorName: string;
  at: number;
}

// ───────────────────────── Conversaciones

/** latente: solo tiene mensajes de campaña y el cliente todavía no responde */
export type ConversationStatus = 'abierta' | 'cerrada' | 'latente';
export const PRIORITIES = ['normal', 'alta', 'urgente'] as const;
export type Priority = (typeof PRIORITIES)[number];

export type Direction = 'entrante' | 'saliente' | 'nota' | 'evento';
export const MESSAGE_TYPES = [
  'texto',
  'imagen',
  'audio',
  'video',
  'documento',
  'sticker',
  'ubicacion',
  'contacto',
  'plantilla',
  'interactivo',
  'no_soportado',
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];
export type DeliveryStatus = 'en_cola' | 'enviado' | 'entregado' | 'leido' | 'fallido';

export interface MediaRef {
  /** Documento en media/{id}; null si es un archivo público de la demo */
  id: string | null;
  url: string | null;
  mime: string;
  name: string;
  size: number;
  state: 'lista' | 'descargando' | 'error';
}

export interface SendError {
  code: number | null;
  message: string;
  retryable: boolean;
}

export interface Message {
  id: string;
  direction: Direction;
  type: MessageType;
  text: string;
  media: MediaRef | null;
  location: { lat: number; lng: number; name: string; address: string } | null;
  template: { id: string; name: string; values: string[]; buttons: string[] } | null;
  replyTo: { id: string; text: string } | null;
  ad: AdInfo | null;
  authorId: string | null;
  authorName: string | null;
  /** Enviado por el sistema (bajas, campañas): no cuenta como atención */
  auto: boolean;
  status: DeliveryStatus | null;
  statusAt: Partial<Record<DeliveryStatus, number>>;
  error: SendError | null;
  externalId: string | null;
  campaignId: string | null;
  reaction: string | null;
  /** Ya se sumó al consumo del mes */
  billed?: boolean;
  at: number;
}

export interface Conversation {
  id: string;
  channelId: string;
  channelKind: ChannelKind;
  leadId: string;
  contact: { name: string; phone: string | null; userId: string | null; username: string | null };
  status: ConversationStatus;
  teamId: string;
  assigneeId: string | null;
  assigneeName: string | null;
  assignedAt: number | null;
  tagIds: string[];
  priority: Priority;
  unread: number;
  last: {
    text: string;
    direction: Direction;
    type: MessageType;
    status: DeliveryStatus | null;
    messageId: string;
  };
  lastMessageAt: number;
  lastInboundAt: number | null;
  windowExpiresAt: number | null;
  /** Ventana gratuita de 72 h al llegar desde un anuncio */
  freeEntryUntil: number | null;
  ad: AdInfo | null;
  skill: string | null;
  /** Asesores fijados por una regla de enrutamiento */
  memberIds: string[];
  sla: SlaState;
  cycle: number;
  reassignments: number;
  /** Quién lo atendió antes: "volver con la misma persona" */
  lastAssigneeId: string | null;
  /** Quienes lo devolvieron a la cola en este ciclo: el reparto no se los regresa */
  releasedBy: string[];
  openedAt: number;
  closedAt: number | null;
  closedBy: string | null;
  closeReason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Presence {
  uid: string;
  name: string;
  state: 'viendo' | 'escribiendo';
  at: number;
}

export interface AssignmentRecord {
  id: string;
  conversationId: string;
  leadId: string;
  fromId: string | null;
  fromName: string | null;
  toId: string | null;
  toName: string | null;
  teamId: string;
  reason: string;
  note: string;
  actorId: string | null;
  actorName: string;
  at: number;
}

// ───────────────────────── Tareas, respuestas y avisos

export interface Task {
  id: string;
  title: string;
  notes: string;
  dueAt: number;
  remindAt: number | null;
  reminded: boolean;
  done: boolean;
  doneAt: number | null;
  priority: Priority;
  assigneeId: string;
  assigneeName: string;
  teamId: string;
  leadId: string | null;
  leadName: string | null;
  createdBy: string;
  createdAt: number;
}

export type ReplyScope = 'negocio' | 'equipo' | 'personal';

export interface QuickReply {
  id: string;
  shortcut: string;
  title: string;
  body: string;
  category: string;
  scope: ReplyScope;
  teamId: string | null;
  ownerId: string;
  media: MediaRef | null;
  uses: number;
  createdAt: number;
  updatedAt: number;
}

export interface AppNotification {
  id: string;
  uid: string;
  type: 'asignacion' | 'mensaje' | 'sla_aviso' | 'sla_vencido' | 'tarea' | 'campana' | 'sistema';
  title: string;
  body: string;
  link: string;
  read: boolean;
  at: number;
}

export interface AuditEntry {
  id: string;
  at: number;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
}

// ───────────────────────── Campañas

export type TemplateCategory = 'marketing' | 'utilidad' | 'autenticacion';
export type TemplateStatus = 'borrador' | 'pendiente' | 'aprobada' | 'rechazada' | 'pausada';

export interface MessageTemplate {
  id: string;
  /** minúsculas, números y guion bajo */
  name: string;
  language: string;
  category: TemplateCategory;
  status: TemplateStatus;
  header: string;
  body: string;
  footer: string;
  buttons: string[];
  /** Dato que llena cada {{n}} del cuerpo, en orden */
  variables: TemplateVariable[];
  channelId: string;
  externalId: string;
  rejectedReason: string;
  createdAt: number;
  updatedAt: number;
}

export interface TemplateVariable {
  source: 'nombre' | 'primer_nombre' | 'ciudad' | 'interes' | 'asesor' | 'negocio' | 'fijo';
  /** Texto si source = fijo, y respaldo si el lead no tiene el dato */
  value: string;
}

export interface SegmentFilters {
  stageIds: string[];
  tagIds: string[];
  sources: LeadSource[];
  teamIds: string[];
  ownerIds: string[];
  cities: string[];
  interestContains: string;
  createdFrom: number | null;
  createdTo: number | null;
  /** Sin actividad desde hace al menos N días */
  inactiveDays: number | null;
  valueMin: number | null;
  valueMax: number | null;
}

export interface Segment {
  id: string;
  name: string;
  filters: SegmentFilters;
  lastCount: number | null;
  createdAt: number;
  updatedAt: number;
}

export type CampaignStatus =
  | 'borrador'
  | 'programada'
  | 'enviando'
  | 'pausada'
  | 'terminada'
  | 'cancelada';

export interface CampaignStats {
  audiencia: number;
  sinConsentimiento: number;
  sinTelefono: number;
  enviados: number;
  entregados: number;
  leidos: number;
  respondidos: number;
  convertidos: number;
  fallidos: number;
  bajas: number;
  ingresos: number;
  costo: number;
}

export interface Campaign {
  id: string;
  name: string;
  channelId: string;
  templateId: string;
  templateName: string;
  category: TemplateCategory;
  segmentId: string | null;
  segmentName: string;
  filters: SegmentFilters;
  variables: TemplateVariable[];
  status: CampaignStatus;
  scheduledAt: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  /** Equipo que atiende las respuestas */
  teamId: string;
  stats: CampaignStats;
  unitCost: number;
  note: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedAt: number;
}

export type RecipientStatus =
  | 'pendiente'
  | 'enviando'
  | 'enviado'
  | 'entregado'
  | 'leido'
  | 'fallido'
  | 'omitido';

export interface CampaignRecipient {
  id: string;
  leadId: string;
  name: string;
  phone: string | null;
  userId: string | null;
  status: RecipientStatus;
  attempts: number;
  nextAttemptAt: number;
  claimedAt: number | null;
  conversationId: string | null;
  messageId: string | null;
  error: SendError | null;
  sentAt: number | null;
  deliveredAt: number | null;
  readAt: number | null;
  repliedAt: number | null;
  convertedAt: number | null;
  optedOut: boolean;
  cost: number;
  revenue: number;
}
