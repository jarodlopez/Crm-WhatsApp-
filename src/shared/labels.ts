import type {
  Availability,
  CampaignStatus,
  ChannelKind,
  ConsentStatus,
  DeliveryStatus,
  FieldType,
  LeadSource,
  MessageType,
  Priority,
  RecipientStatus,
  ReplyScope,
  Role,
  Strategy,
  TemplateCategory,
  TemplateStatus,
} from './types';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  asesor: 'Asesor',
  lectura: 'Solo lectura',
};

export const ROLE_HINT: Record<Role, string> = {
  admin: 'Gestiona usuarios, números, ajustes y campañas',
  supervisor: 'Ve a su equipo, reasigna y monitorea el SLA',
  asesor: 'Atiende sus chats y la cola de su equipo',
  lectura: 'Consulta reportes, sin acceso a chats',
};

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  disponible: 'Disponible',
  ocupado: 'Ocupado',
  ausente: 'Ausente',
};

export const SOURCE_LABEL: Record<LeadSource, string> = {
  whatsapp: 'WhatsApp directo',
  anuncio: 'Anuncio de Meta',
  campana: 'Campaña',
  referido: 'Referido',
  web: 'Sitio web',
  redes: 'Redes sociales',
  importado: 'Importado',
  manual: 'Creado a mano',
};

export const STRATEGY_LABEL: Record<Strategy, string> = {
  manual: 'Manual',
  turno: 'Por turno',
  carga: 'Por carga',
  habilidad: 'Por habilidad',
};

export const STRATEGY_HINT: Record<Strategy, string> = {
  manual: 'Los chats esperan en la cola hasta que alguien los tome',
  turno: 'Un chat a cada asesor, en orden (round robin)',
  carga: 'A quien tenga menos chats abiertos',
  habilidad: 'A quien tenga la habilidad que pide la regla; si no hay, por carga',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  normal: 'Normal',
  alta: 'Alta',
  urgente: 'Urgente',
};

export const CHANNEL_LABEL: Record<ChannelKind, string> = {
  simulador: 'Simulador',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  messenger: 'Messenger',
};

export const DELIVERY_LABEL: Record<DeliveryStatus, string> = {
  en_cola: 'Enviando',
  enviado: 'Enviado',
  entregado: 'Entregado',
  leido: 'Leído',
  fallido: 'No se envió',
};

export const CONSENT_LABEL: Record<ConsentStatus, string> = {
  otorgado: 'Aceptó recibir mensajes',
  pendiente: 'Sin confirmar',
  revocado: 'Pidió no recibir mensajes',
};

export const TEMPLATE_CATEGORY_LABEL: Record<TemplateCategory, string> = {
  marketing: 'Marketing',
  utilidad: 'Utilidad',
  autenticacion: 'Autenticación',
};

export const TEMPLATE_STATUS_LABEL: Record<TemplateStatus, string> = {
  borrador: 'Borrador',
  pendiente: 'En revisión',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
  pausada: 'Pausada',
};

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  borrador: 'Borrador',
  programada: 'Programada',
  enviando: 'Enviando',
  pausada: 'Pausada',
  terminada: 'Terminada',
  cancelada: 'Cancelada',
};

export const RECIPIENT_LABEL: Record<RecipientStatus, string> = {
  pendiente: 'En cola',
  enviando: 'Enviando',
  enviado: 'Enviado',
  entregado: 'Entregado',
  leido: 'Leído',
  fallido: 'Falló',
  omitido: 'Omitido',
};

export const SCOPE_LABEL: Record<ReplyScope, string> = {
  negocio: 'Todo el negocio',
  equipo: 'Un equipo',
  personal: 'Solo para mí',
};

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  texto: 'Texto',
  numero: 'Número',
  fecha: 'Fecha',
  lista: 'Lista de opciones',
  si_no: 'Sí o no',
};

/** Cómo se resume un mensaje sin texto en la lista de chats */
export const MESSAGE_TYPE_LABEL: Record<MessageType, string> = {
  texto: 'Mensaje',
  imagen: 'Foto',
  audio: 'Audio',
  video: 'Video',
  documento: 'Documento',
  sticker: 'Sticker',
  ubicacion: 'Ubicación',
  contacto: 'Contacto',
  plantilla: 'Plantilla',
  interactivo: 'Respuesta',
  no_soportado: 'Mensaje no compatible',
};
