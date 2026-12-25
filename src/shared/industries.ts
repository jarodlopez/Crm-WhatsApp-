import type {
  CatalogItem,
  CustomField,
  Industry,
  Stage,
  Tag,
  TemplateCategory,
  TemplateVariable,
} from './types';

/** Punto de partida por rubro. Se aplica al crear un negocio o desde Ajustes. */
export interface IndustryTemplate {
  id: Industry;
  label: string;
  description: string;
  stages: Stage[];
  customFields: CustomField[];
  tags: Tag[];
  skills: string[];
  lostReasons: string[];
  replyCategories: string[];
  catalog: Omit<CatalogItem, 'active'>[];
  quickReplies: { shortcut: string; title: string; body: string; category: string }[];
  templates: {
    name: string;
    category: TemplateCategory;
    header: string;
    body: string;
    footer: string;
    buttons: string[];
    variables: TemplateVariable[];
  }[];
}

const FIRST_NAME: TemplateVariable = { source: 'primer_nombre', value: 'hola' };
const BUSINESS: TemplateVariable = { source: 'negocio', value: '' };
const OPT_OUT_FOOTER = 'Respondé BAJA para no recibir más mensajes';

const clinica: IndustryTemplate = {
  id: 'clinica',
  label: 'Clínica o consultorio',
  description: 'Citas, tratamientos y seguimiento de pacientes',
  stages: [
    { id: 'nuevo', name: 'Nuevo', color: 'gris', kind: 'abierta' },
    { id: 'contactado', name: 'Contactado', color: 'azul', kind: 'abierta' },
    { id: 'cita', name: 'Cita agendada', color: 'violeta', kind: 'abierta' },
    { id: 'valoracion', name: 'En valoración', color: 'ambar', kind: 'abierta' },
    { id: 'tratamiento', name: 'Tratamiento aceptado', color: 'lima', kind: 'ganada' },
    { id: 'perdido', name: 'Perdido', color: 'rojo', kind: 'perdida' },
  ],
  customFields: [
    { id: 'motivo', label: 'Motivo de consulta', type: 'texto', options: [] },
    {
      id: 'seguro',
      label: 'Seguro médico',
      type: 'lista',
      options: ['Ninguno', 'INSS', 'Privado'],
    },
    { id: 'primera_vez', label: 'Primera visita', type: 'si_no', options: [] },
  ],
  tags: [
    { id: 'urgente', name: 'Dolor o urgencia', color: 'rojo' },
    { id: 'estetica', name: 'Estética', color: 'rosa' },
    { id: 'seguimiento', name: 'Seguimiento', color: 'cian' },
    { id: 'vip', name: 'Paciente frecuente', color: 'ambar' },
  ],
  skills: ['Ortodoncia', 'Implantes', 'Estética'],
  lostReasons: ['Precio', 'Eligió otra clínica', 'No respondió', 'Horario no le sirve', 'Solo consulta'],
  replyCategories: ['Saludo', 'Citas', 'Precios', 'Ubicación', 'Cierre'],
  catalog: [
    { id: 'limpieza', name: 'Limpieza dental', kind: 'servicio', price: 35, description: 'Profilaxis y revisión general' },
    { id: 'blanqueamiento', name: 'Blanqueamiento', kind: 'servicio', price: 150, description: 'Una sesión en clínica' },
    { id: 'ortodoncia', name: 'Ortodoncia', kind: 'servicio', price: 900, description: 'Brackets metálicos, plan completo' },
    { id: 'implante', name: 'Implante dental', kind: 'servicio', price: 750, description: 'Por pieza, incluye corona' },
  ],
  quickReplies: [
    { shortcut: 'hola', title: 'Saludo inicial', category: 'Saludo', body: '¡Hola, {{primer_nombre}}! Soy {{asesor}}, de {{negocio}}. ¿En qué te puedo ayudar?' },
    { shortcut: 'cita', title: 'Ofrecer horarios', category: 'Citas', body: 'Tengo espacio mañana a las 10:00 a. m. o a las 3:00 p. m. ¿Cuál te queda mejor?' },
    { shortcut: 'datos', title: 'Pedir datos para la cita', category: 'Citas', body: 'Para apartar tu cita necesito tu nombre completo y un correo. ¿Me los compartís?' },
    { shortcut: 'limpieza', title: 'Precio de limpieza', category: 'Precios', body: 'La limpieza dental cuesta US$35 e incluye revisión general. Dura unos 40 minutos.' },
    { shortcut: 'ubicacion', title: 'Cómo llegar', category: 'Ubicación', body: 'Estamos en Plaza Las Colinas, módulo 12. Hay parqueo para pacientes.' },
    { shortcut: 'gracias', title: 'Despedida', category: 'Cierre', body: 'Gracias por escribirnos, {{primer_nombre}}. Cualquier duda, aquí estamos.' },
  ],
  templates: [
    {
      name: 'recordatorio_cita',
      category: 'utilidad',
      header: 'Recordatorio de cita',
      body: 'Hola, {{1}}. Te recordamos tu cita en {{2}}. ¿Confirmás tu asistencia?',
      footer: '',
      buttons: ['Confirmo', 'Necesito cambiarla'],
      variables: [FIRST_NAME, BUSINESS],
    },
    {
      name: 'promo_limpieza',
      category: 'marketing',
      header: 'Tu limpieza con 20 % menos',
      body: 'Hola, {{1}}. Este mes la limpieza dental en {{2}} tiene 20 % de descuento. ¿Te aparto un espacio?',
      footer: OPT_OUT_FOOTER,
      buttons: ['Quiero mi cita', 'Más información'],
      variables: [FIRST_NAME, BUSINESS],
    },
    {
      name: 'retomar_conversacion',
      category: 'marketing',
      header: '',
      body: 'Hola, {{1}}. Te escribimos de {{2}} para saber si todavía te interesa agendar tu valoración.',
      footer: OPT_OUT_FOOTER,
      buttons: ['Sí, me interesa'],
      variables: [FIRST_NAME, BUSINESS],
    },
  ],
};

const dealer: IndustryTemplate = {
  id: 'dealer',
  label: 'Dealer de vehículos',
  description: 'Prospectos, pruebas de manejo y financiamiento',
  stages: [
    { id: 'nuevo', name: 'Nuevo', color: 'gris', kind: 'abierta' },
    { id: 'calificado', name: 'Calificado', color: 'azul', kind: 'abierta' },
    { id: 'prueba', name: 'Prueba de manejo', color: 'violeta', kind: 'abierta' },
    { id: 'financiamiento', name: 'Financiamiento', color: 'ambar', kind: 'abierta' },
    { id: 'vendido', name: 'Vendido', color: 'lima', kind: 'ganada' },
    { id: 'perdido', name: 'Perdido', color: 'rojo', kind: 'perdida' },
  ],
  customFields: [
    { id: 'modelo', label: 'Modelo de interés', type: 'texto', options: [] },
    { id: 'forma_pago', label: 'Forma de pago', type: 'lista', options: ['Contado', 'Crédito', 'Leasing'] },
    { id: 'prima', label: 'Prima disponible', type: 'numero', options: [] },
    { id: 'recibe_usado', label: 'Entrega vehículo usado', type: 'si_no', options: [] },
  ],
  tags: [
    { id: 'credito', name: 'Necesita crédito', color: 'azul' },
    { id: 'caliente', name: 'Listo para comprar', color: 'rojo' },
    { id: 'flota', name: 'Flota', color: 'violeta' },
    { id: 'usado', name: 'Entrega usado', color: 'ambar' },
  ],
  skills: ['Pick-ups', 'Financiamiento', 'Flotas'],
  lostReasons: ['No calificó al crédito', 'Precio', 'Compró en otro lugar', 'No respondió', 'Sin disponibilidad'],
  replyCategories: ['Saludo', 'Inventario', 'Financiamiento', 'Visita', 'Cierre'],
  catalog: [
    { id: 'hilux', name: 'Pick-up doble cabina 2026', kind: 'producto', price: 38900, description: 'Diésel, 4x4, automática' },
    { id: 'sedan', name: 'Sedán compacto 2026', kind: 'producto', price: 18500, description: 'Gasolina, automático' },
    { id: 'suv', name: 'SUV mediana 2025', kind: 'producto', price: 27900, description: 'Siete plazas' },
    { id: 'garantia', name: 'Garantía extendida', kind: 'servicio', price: 650, description: 'Dos años adicionales' },
  ],
  quickReplies: [
    { shortcut: 'hola', title: 'Saludo inicial', category: 'Saludo', body: '¡Hola, {{primer_nombre}}! Te atiende {{asesor}}, de {{negocio}}. ¿Qué vehículo estás buscando?' },
    { shortcut: 'credito', title: 'Requisitos de crédito', category: 'Financiamiento', body: 'Para precalificarte necesito tu cédula, tres colillas de pago y una factura de servicios. Respondemos en 24 horas hábiles.' },
    { shortcut: 'prueba', title: 'Agendar prueba de manejo', category: 'Visita', body: 'Podés manejarlo esta semana. ¿Te queda mejor entre semana o el sábado por la mañana?' },
    { shortcut: 'prima', title: 'Prima y cuotas', category: 'Financiamiento', body: 'La prima mínima es 20 % y el plazo llega a 72 meses. ¿Con cuánto de prima contás?' },
    { shortcut: 'ubicacion', title: 'Cómo llegar', category: 'Visita', body: 'Estamos en Carretera Norte, km 5. Abrimos de lunes a sábado.' },
  ],
  templates: [
    {
      name: 'seguimiento_cotizacion',
      category: 'utilidad',
      header: 'Tu cotización',
      body: 'Hola, {{1}}. Tu cotización en {{2}} sigue vigente esta semana. ¿Querés que avancemos con el crédito?',
      footer: '',
      buttons: ['Sí, avancemos', 'Tengo una duda'],
      variables: [FIRST_NAME, BUSINESS],
    },
    {
      name: 'evento_puertas_abiertas',
      category: 'marketing',
      header: 'Puertas abiertas este sábado',
      body: 'Hola, {{1}}. Este sábado en {{2}} hay pruebas de manejo y precalificación al instante. ¿Te apartamos un lugar?',
      footer: OPT_OUT_FOOTER,
      buttons: ['Aparten mi lugar'],
      variables: [FIRST_NAME, BUSINESS],
    },
  ],
};

const tienda: IndustryTemplate = {
  id: 'tienda',
  label: 'Tienda',
  description: 'Pedidos, pagos y entregas',
  stages: [
    { id: 'nuevo', name: 'Nuevo', color: 'gris', kind: 'abierta' },
    { id: 'interesado', name: 'Interesado', color: 'azul', kind: 'abierta' },
    { id: 'pedido', name: 'Pedido armado', color: 'violeta', kind: 'abierta' },
    { id: 'pago', name: 'Pago pendiente', color: 'ambar', kind: 'abierta' },
    { id: 'comprado', name: 'Comprado', color: 'lima', kind: 'ganada' },
    { id: 'perdido', name: 'Perdido', color: 'rojo', kind: 'perdida' },
  ],
  customFields: [
    { id: 'talla', label: 'Talla', type: 'lista', options: ['S', 'M', 'L', 'XL'] },
    { id: 'direccion', label: 'Dirección de entrega', type: 'texto', options: [] },
    { id: 'entrega', label: 'Fecha de entrega', type: 'fecha', options: [] },
  ],
  tags: [
    { id: 'mayorista', name: 'Mayorista', color: 'violeta' },
    { id: 'delivery', name: 'Con entrega', color: 'cian' },
    { id: 'frecuente', name: 'Cliente frecuente', color: 'ambar' },
  ],
  skills: ['Mayoreo', 'Reclamos'],
  lostReasons: ['Sin existencia', 'Precio', 'Costo de envío', 'No respondió', 'No pagó'],
  replyCategories: ['Saludo', 'Catálogo', 'Pagos', 'Entregas', 'Cierre'],
  catalog: [
    { id: 'camisa', name: 'Camisa de lino', kind: 'producto', price: 28, description: 'Tallas S a XL' },
    { id: 'vestido', name: 'Vestido midi', kind: 'producto', price: 42, description: 'Tres colores' },
    { id: 'bolso', name: 'Bolso de cuero', kind: 'producto', price: 65, description: 'Hecho a mano' },
    { id: 'envio', name: 'Entrega en la ciudad', kind: 'servicio', price: 3, description: 'El mismo día' },
  ],
  quickReplies: [
    { shortcut: 'hola', title: 'Saludo inicial', category: 'Saludo', body: '¡Hola, {{primer_nombre}}! Gracias por escribir a {{negocio}}. ¿Qué estás buscando hoy?' },
    { shortcut: 'pago', title: 'Formas de pago', category: 'Pagos', body: 'Podés pagar con transferencia, tarjeta o contra entrega. Cuando hagás la transferencia, mandame el comprobante por aquí.' },
    { shortcut: 'envio', title: 'Entregas', category: 'Entregas', body: 'La entrega en la ciudad cuesta US$3 y llega el mismo día si confirmás antes de las 2:00 p. m.' },
    { shortcut: 'tallas', title: 'Guía de tallas', category: 'Catálogo', body: '¿Qué talla usás normalmente? Si estás entre dos, te recomiendo la mayor.' },
  ],
  templates: [
    {
      name: 'pedido_en_camino',
      category: 'utilidad',
      header: 'Tu pedido va en camino',
      body: 'Hola, {{1}}. Tu pedido de {{2}} ya salió y llega hoy.',
      footer: '',
      buttons: [],
      variables: [FIRST_NAME, BUSINESS],
    },
    {
      name: 'nueva_coleccion',
      category: 'marketing',
      header: 'Llegó la nueva colección',
      body: 'Hola, {{1}}. Ya está la nueva colección en {{2}}. ¿Te mando el catálogo?',
      footer: OPT_OUT_FOOTER,
      buttons: ['Quiero verlo'],
      variables: [FIRST_NAME, BUSINESS],
    },
  ],
};

const otro: IndustryTemplate = {
  id: 'otro',
  label: 'Otro rubro',
  description: 'Configuración general para adaptar',
  stages: [
    { id: 'nuevo', name: 'Nuevo', color: 'gris', kind: 'abierta' },
    { id: 'contactado', name: 'Contactado', color: 'azul', kind: 'abierta' },
    { id: 'propuesta', name: 'Propuesta', color: 'violeta', kind: 'abierta' },
    { id: 'negociacion', name: 'Negociación', color: 'ambar', kind: 'abierta' },
    { id: 'ganado', name: 'Ganado', color: 'lima', kind: 'ganada' },
    { id: 'perdido', name: 'Perdido', color: 'rojo', kind: 'perdida' },
  ],
  customFields: [],
  tags: [{ id: 'prioritario', name: 'Prioritario', color: 'rojo' }],
  skills: [],
  lostReasons: ['Precio', 'Eligió a otro', 'No respondió'],
  replyCategories: ['Saludo', 'Información', 'Cierre'],
  catalog: [],
  quickReplies: [
    { shortcut: 'hola', title: 'Saludo inicial', category: 'Saludo', body: '¡Hola, {{primer_nombre}}! Soy {{asesor}}, de {{negocio}}. ¿En qué te puedo ayudar?' },
    { shortcut: 'gracias', title: 'Despedida', category: 'Cierre', body: 'Gracias por escribirnos, {{primer_nombre}}. Cualquier duda, aquí estamos.' },
  ],
  templates: [
    {
      name: 'retomar_conversacion',
      category: 'marketing',
      header: '',
      body: 'Hola, {{1}}. Te escribimos de {{2}} para retomar tu consulta. ¿Seguimos?',
      footer: OPT_OUT_FOOTER,
      buttons: ['Sí, sigamos'],
      variables: [FIRST_NAME, BUSINESS],
    },
  ],
};

export const INDUSTRY_TEMPLATES: Record<Industry, IndustryTemplate> = {
  clinica,
  dealer,
  tienda,
  otro,
};
