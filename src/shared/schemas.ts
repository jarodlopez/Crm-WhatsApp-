import { z } from 'zod';
import { COLORS } from './colors';
import { isDateKey, isValidTimezone } from './time';
import {
  AVAILABILITY,
  FIELD_TYPES,
  INDUSTRIES,
  LEAD_SOURCES,
  PRIORITIES,
  ROLES,
  STRATEGIES,
} from './types';

/** Validación de todo lo que entra por la API. Los mensajes los ve la persona. */

export const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,80}$/, 'Identificador no válido');

/** Texto recortado con tope */
const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`);
const required = (max: number, label: string) => text(max).min(1, `Falta ${label}`);
const ids = (max: number) => z.array(id).max(max);
const color = z.enum(COLORS);
const money = z.number().min(0, 'No puede ser negativo').max(1_000_000_000).nullable();
const timestamp = z.number().int().min(0).max(8_640_000_000_000);
const email = z.union([z.literal(''), z.email('Correo no válido').max(160)]);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora no válida');

function uniqueBy<T>(items: T[], key: (item: T) => string): boolean {
  return new Set(items.map(key)).size === items.length;
}

// ───────────────────────── Horarios

const interval = z
  .object({ start: hhmm, end: z.union([hhmm, z.literal('24:00')]) })
  .refine((i) => i.start !== i.end, 'La hora de cierre debe ser distinta a la de apertura');

export const weekSchedule = z.record(
  z.enum(['0', '1', '2', '3', '4', '5', '6']),
  z.array(interval).max(4),
);

const holiday = z.object({
  date: z.string().refine(isDateKey, 'Fecha no válida'),
  name: required(60, 'el nombre del feriado'),
  yearly: z.boolean(),
});

// ───────────────────────── Conversaciones

export const sendMessage = z
  .object({
    /** Lo genera el navegador: repetir el envío con el mismo ID no duplica */
    id,
    text: text(4096).default(''),
    mediaId: id.nullable().default(null),
    replyTo: id.nullable().default(null),
    quickReplyId: id.nullable().default(null),
  })
  .refine((m) => m.text.length > 0 || m.mediaId !== null, 'Escribí un mensaje o adjuntá un archivo');

export const sendTemplate = z.object({
  id,
  templateId: id,
  variables: z.array(text(500)).max(10).default([]),
});

export const startConversation = z.object({
  leadId: id,
  channelId: id,
  messageId: id,
  templateId: id,
  variables: z.array(text(500)).max(10).default([]),
});

export const addNote = z.object({ id, text: required(2000, 'el texto de la nota') });

export const assign = z
  .object({
    memberId: id.nullable().default(null),
    teamId: id.nullable().default(null),
    note: text(500).default(''),
  })
  .refine((a) => a.memberId !== null || a.teamId !== null, 'Elegí una persona o un equipo');

export const closeConversation = z.object({ reason: text(200).default('') });

export const updateConversation = z.object({
  tagIds: ids(20).optional(),
  priority: z.enum(PRIORITIES).optional(),
});

// ───────────────────────── Leads

const customValue = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);

const leadFields = {
  name: required(120, 'el nombre'),
  phone: text(30),
  email,
  city: text(80),
  source: z.enum(LEAD_SOURCES),
  interest: text(200),
  budget: money,
  value: money,
  tagIds: ids(20),
  custom: z.record(id, customValue),
};

export const createLead = z.object({
  ...leadFields,
  phone: leadFields.phone.default(''),
  email: leadFields.email.default(''),
  city: leadFields.city.default(''),
  source: leadFields.source.default('manual'),
  interest: leadFields.interest.default(''),
  budget: leadFields.budget.default(null),
  value: leadFields.value.default(null),
  tagIds: leadFields.tagIds.default([]),
  custom: leadFields.custom.default({}),
  consent: z.boolean().default(false),
  /** Crear aunque exista alguien con el mismo teléfono o correo */
  force: z.boolean().default(false),
});

export const updateLead = z.object(leadFields).partial();

export const moveLead = z.object({
  stageId: id,
  lostReason: text(120).default(''),
  value: money.optional(),
});

export const setConsent = z.object({
  granted: z.boolean(),
  source: required(120, 'cómo se obtuvo el consentimiento'),
});

export const setNextAction = z.object({
  text: text(160),
  at: timestamp.nullable(),
});

export const leadNote = z.object({ text: required(2000, 'el texto de la nota') });

export const assignLead = z.object({ memberId: id.nullable(), teamId: id.nullable().default(null) });

export const mergeLeads = z.object({ keepId: id, mergeId: id });

export const importLeads = z.object({
  rows: z
    .array(
      z.object({
        name: text(120).default(''),
        phone: text(30).default(''),
        email: text(160).default(''),
        city: text(80).default(''),
        interest: text(200).default(''),
        budget: text(30).default(''),
        value: text(30).default(''),
        tags: text(200).default(''),
        consent: text(20).default(''),
      }),
    )
    .min(1, 'El archivo no tiene filas')
    .max(200),
  onDuplicate: z.enum(['omitir', 'actualizar']),
  consentConfirmed: z.boolean().default(false),
});

export const searchParams = z.object({ q: text(80) });

// ───────────────────────── Tareas y respuestas rápidas

export const createTask = z.object({
  title: required(160, 'el título'),
  notes: text(1000).default(''),
  dueAt: timestamp,
  remindBeforeMin: z.number().int().min(0).max(20_160).nullable().default(15),
  priority: z.enum(PRIORITIES).default('normal'),
  assigneeId: id.nullable().default(null),
  leadId: id.nullable().default(null),
});

export const updateTask = z.object({
  title: required(160, 'el título').optional(),
  notes: text(1000).optional(),
  dueAt: timestamp.optional(),
  remindBeforeMin: z.number().int().min(0).max(20_160).nullable().optional(),
  priority: z.enum(PRIORITIES).optional(),
  assigneeId: id.optional(),
  done: z.boolean().optional(),
});

export const saveQuickReply = z.object({
  shortcut: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9ñ_-]{1,24}$/, 'El atajo usa letras, números y guiones, sin espacios'),
  title: required(80, 'el título'),
  body: text(4096),
  category: text(40).default(''),
  scope: z.enum(['negocio', 'equipo', 'personal']),
  teamId: id.nullable().default(null),
  mediaId: id.nullable().default(null),
  /** Conserva el adjunto actual al editar */
  keepMedia: z.boolean().default(false),
});

// ───────────────────────── Campañas

const variable = z.object({
  source: z.enum(['nombre', 'primer_nombre', 'ciudad', 'interes', 'asesor', 'negocio', 'fijo']),
  value: text(200),
});

export const segmentFilters = z.object({
  stageIds: ids(30),
  tagIds: ids(30),
  sources: z.array(z.enum(LEAD_SOURCES)).max(LEAD_SOURCES.length),
  teamIds: ids(30),
  ownerIds: ids(50),
  cities: z.array(text(80)).max(30),
  interestContains: text(100),
  createdFrom: timestamp.nullable(),
  createdTo: timestamp.nullable(),
  inactiveDays: z.number().int().min(1).max(3650).nullable(),
  valueMin: money,
  valueMax: money,
});

export const saveSegment = z.object({
  name: required(80, 'el nombre del segmento'),
  filters: segmentFilters,
});

export const previewSegment = z.object({ filters: segmentFilters });

export const saveTemplate = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,60}$/, 'El nombre usa minúsculas, números y guion bajo'),
  language: z.string().regex(/^[a-z]{2}(_[A-Z]{2})?$/, 'Idioma no válido'),
  category: z.enum(['marketing', 'utilidad', 'autenticacion']),
  header: text(60).default(''),
  body: required(1024, 'el texto de la plantilla'),
  footer: text(60).default(''),
  buttons: z.array(required(25, 'el texto del botón')).max(3).default([]),
  variables: z.array(variable).max(10).default([]),
  channelId: id,
});

export const saveCampaign = z.object({
  name: required(80, 'el nombre de la campaña'),
  channelId: id,
  templateId: id,
  segmentId: id.nullable().default(null),
  filters: segmentFilters,
  variables: z.array(variable).max(10),
  scheduledAt: timestamp.nullable().default(null),
  teamId: id,
});

export const campaignAction = z.object({
  action: z.enum(['lanzar', 'pausar', 'reanudar', 'cancelar']),
});

// ───────────────────────── Equipo y ajustes

export const setAvailability = z.object({ availability: z.enum(AVAILABILITY) });

const memberFields = {
  name: required(80, 'el nombre'),
  role: z.enum(ROLES),
  teamIds: ids(20),
  skills: z.array(text(40)).max(20),
  schedule: weekSchedule.nullable(),
  maxOpen: z.number().int().min(0).max(500).nullable(),
};

export const createMember = z.object({
  ...memberFields,
  email: z.email('Correo no válido').max(160).toLowerCase(),
  skills: memberFields.skills.default([]),
  schedule: memberFields.schedule.default(null),
  maxOpen: memberFields.maxOpen.default(null),
});

export const updateMember = z.object({ ...memberFields, active: z.boolean() }).partial();

const minutes = z.number().int().min(0).max(43_200);

export const saveTeam = z.object({
  name: required(60, 'el nombre del equipo'),
  color,
  assignment: z.object({
    strategy: z.enum(STRATEGIES),
    maxOpen: z.number().int().min(0).max(500),
    sticky: z.boolean(),
    respectSchedule: z.boolean(),
    requireOnline: z.boolean(),
    reassignOnBreach: z.boolean(),
    maxReassignments: z.number().int().min(0).max(20),
  }),
  sla: z.object({
    firstResponseMin: minutes,
    nextResponseMin: minutes,
    resolutionMin: minutes,
    warnPct: z.number().int().min(10).max(95),
    businessHoursOnly: z.boolean(),
    targetPct: z.number().int().min(1).max(100),
  }),
});

export const updateSettings = z
  .object({
    name: required(80, 'el nombre del negocio'),
    legalName: text(120),
    industry: z.enum(INDUSTRIES),
    country: z.string().regex(/^[A-Z]{2}$/, 'País no válido'),
    timezone: z.string().max(60).refine(isValidTimezone, 'Zona horaria no válida'),
    currency: z.string().regex(/^[A-Z]{3}$/, 'Moneda no válida'),
    contact: z.object({
      person: text(80),
      email,
      phone: text(30),
      website: text(160),
      address: text(200),
    }),
    branches: z
      .array(
        z.object({
          id,
          name: required(80, 'el nombre de la sucursal'),
          address: text(200),
          phone: text(30),
        }),
      )
      .max(50),
    schedule: weekSchedule,
    holidays: z.array(holiday).max(100),
    catalog: z
      .array(
        z.object({
          id,
          name: required(120, 'el nombre del producto'),
          kind: z.enum(['producto', 'servicio']),
          price: money,
          description: text(300),
          active: z.boolean(),
        }),
      )
      .max(300),
    stages: z
      .array(
        z.object({
          id,
          name: required(40, 'el nombre de la etapa'),
          color,
          kind: z.enum(['abierta', 'ganada', 'perdida']),
        }),
      )
      .min(3)
      .max(20)
      .refine((s) => uniqueBy(s, (x) => x.id), 'Hay etapas repetidas')
      .refine((s) => s[0]?.kind === 'abierta', 'La primera etapa debe ser abierta')
      .refine((s) => s.some((x) => x.kind === 'ganada'), 'Falta una etapa de venta ganada')
      .refine((s) => s.some((x) => x.kind === 'perdida'), 'Falta una etapa de venta perdida'),
    lostReasons: z.array(required(60, 'el motivo')).max(30),
    customFields: z
      .array(
        z.object({
          id,
          label: required(60, 'el nombre del campo'),
          type: z.enum(FIELD_TYPES),
          options: z.array(required(60, 'la opción')).max(50),
        }),
      )
      .max(40)
      .refine((f) => uniqueBy(f, (x) => x.id), 'Hay campos repetidos'),
    tags: z
      .array(z.object({ id, name: required(40, 'el nombre de la etiqueta'), color }))
      .max(100)
      .refine((t) => uniqueBy(t, (x) => x.id), 'Hay etiquetas repetidas'),
    skills: z.array(required(40, 'la habilidad')).max(50),
    replyCategories: z.array(required(40, 'la categoría')).max(30),
    routingRules: z
      .array(
        z.object({
          id,
          name: required(60, 'el nombre de la regla'),
          active: z.boolean(),
          when: z.object({
            channelIds: ids(20),
            adIds: z.array(text(60)).max(50),
            campaignContains: z.array(text(80)).max(20),
            keywords: z.array(text(60)).max(50),
          }),
          then: z.object({
            teamId: id,
            skill: text(40).nullable(),
            memberIds: ids(50),
            tagIds: ids(20),
          }),
        }),
      )
      .max(50),
    defaultTeamId: id,
    optOut: z.object({ keywords: z.array(required(40, 'la palabra')).min(1).max(20), reply: text(500) }),
    optIn: z.object({ keywords: z.array(required(40, 'la palabra')).max(20), reply: text(500) }),
    rates: z.object({
      marketing: z.number().min(0).max(5),
      utilidad: z.number().min(0).max(5),
      autenticacion: z.number().min(0).max(5),
      servicio: z.number().min(0).max(5),
    }),
    attributionDays: z.number().int().min(1).max(60),
  })
  .partial();

export const applyIndustry = z.object({ industry: z.enum(INDUSTRIES) });

export const saveChannel = z.object({
  kind: z.enum(['simulador', 'whatsapp']),
  name: required(60, 'el nombre del canal'),
  phone: text(30).default(''),
  teamId: id,
  active: z.boolean().default(true),
  dailyLimit: z.number().int().min(1).max(1_000_000).default(250),
  ratePerMinute: z.number().int().min(1).max(4800).default(60),
  phoneNumberId: z.string().trim().regex(/^\d{0,30}$/, 'Solo números').default(''),
  wabaId: z.string().trim().regex(/^\d{0,30}$/, 'Solo números').default(''),
  /** Solo de ida: nunca vuelve al navegador */
  token: z.string().trim().max(1000).default(''),
});

export const embeddedSignup = z.object({
  code: z.string().min(10).max(2000),
  phoneNumberId: z.string().regex(/^\d{5,30}$/, 'Número no válido'),
  wabaId: z.string().regex(/^\d{5,30}$/, 'Cuenta no válida'),
  teamId: id,
  name: text(60).default(''),
});

export const registerPhone = z.object({
  pin: z.string().regex(/^\d{6}$/, 'El PIN tiene 6 dígitos'),
});

// ───────────────────────── Archivos, simulador y reportes

export const createMedia = z.object({
  name: required(160, 'el nombre del archivo'),
  mime: z.string().regex(/^[a-z]+\/[a-zA-Z0-9.+-]+$/, 'Tipo de archivo no válido'),
  size: z.number().int().min(1, 'El archivo está vacío'),
});

export const simulateInbound = z.object({
  channelId: id,
  name: required(80, 'el nombre del cliente'),
  phone: required(30, 'el teléfono'),
  kind: z.enum(['texto', 'imagen', 'audio', 'documento', 'ubicacion']).default('texto'),
  text: text(2000).default(''),
  ad: z.enum(['', 'a', 'b', 'c']).default(''),
  /** Simula a quien oculta su teléfono con nombre de usuario */
  hidePhone: z.boolean().default(false),
});

export const simulateBurst = z.object({
  channelId: id,
  count: z.number().int().min(1).max(15),
});

export const simulateMetaError = z.object({
  code: z.union([z.literal(131026), z.literal(131047), z.literal(130429), z.null()]),
});

export const reportQuery = z
  .object({
    from: z.string().refine(isDateKey, 'Fecha no válida'),
    to: z.string().refine(isDateKey, 'Fecha no válida'),
    teamId: z.union([z.literal(''), id]).default(''),
  })
  .refine((r) => r.from <= r.to, 'La fecha inicial va antes que la final');

export const markNotifications = z.object({ ids: ids(100).default([]), all: z.boolean().default(false) });

// ───────────────────────── Plataforma

const planLimits = z.object({
  members: z.number().int().min(1).max(10_000),
  channels: z.number().int().min(1).max(1000),
  leads: z.number().int().min(1).max(10_000_000),
  campaignMessagesPerMonth: z.number().int().min(0).max(100_000_000),
});

export const savePlan = z.object({
  id,
  name: required(40, 'el nombre del plan'),
  price: z.number().min(0).max(100_000),
  limits: planLimits,
  active: z.boolean(),
  order: z.number().int().min(0).max(100),
});

export const createTenant = z.object({
  name: required(80, 'el nombre del negocio'),
  industry: z.enum(INDUSTRIES),
  planId: id,
  country: z.string().regex(/^[A-Z]{2}$/, 'País no válido'),
  timezone: z.string().max(60).refine(isValidTimezone, 'Zona horaria no válida'),
  currency: z.string().regex(/^[A-Z]{3}$/, 'Moneda no válida'),
  adminName: required(80, 'el nombre del administrador'),
  adminEmail: z.email('Correo no válido').max(160).toLowerCase(),
});

export const updateTenant = z
  .object({
    planId: id,
    limits: planLimits,
    status: z.enum(['activo', 'suspendido']),
  })
  .partial();
