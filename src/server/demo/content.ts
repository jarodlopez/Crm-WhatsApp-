import type { AdInfo, Industry } from '@/shared/types';

/** Textos de la demo. Personas, teléfonos y precios son ficticios. */

export type Line = [who: 'c' | 'a', text: string];

export interface Script {
  interest: string;
  /** Producto del catálogo: define el valor del lead */
  item: string;
  tag?: string;
  lines: Line[];
}

export const SCRIPTS: Record<Exclude<Industry, 'otro'>, Script[]> = {
  clinica: [
    {
      interest: 'Limpieza dental',
      item: 'limpieza',
      lines: [
        ['c', 'Hola, buenas. Vi que tienen limpieza dental a US$35'],
        ['a', '¡Hola! Sí, incluye revisión general y dura unos 40 minutos. ¿Te gustaría agendar?'],
        ['c', 'Sí, ¿tienen espacio esta semana por la tarde?'],
        ['a', 'Tengo jueves a las 3:00 p. m. o viernes a las 4:30 p. m.'],
        ['c', 'El jueves me queda perfecto'],
        ['a', 'Listo, te aparté el jueves a las 3:00 p. m. Te mando un recordatorio un día antes.'],
        ['c', 'Muchas gracias 🙌'],
      ],
    },
    {
      interest: 'Ortodoncia',
      item: 'ortodoncia',
      tag: 'estetica',
      lines: [
        ['c', 'Buenas, quiero información sobre brackets para mi hija de 14 años'],
        ['a', 'Con gusto. Primero hacemos una valoración con radiografía para armar el plan. No tiene costo.'],
        ['c', '¿Y más o menos cuánto cuesta el tratamiento completo?'],
        ['a', 'El plan con brackets metálicos ronda los US$900 y se puede pagar en cuotas mensuales.'],
        ['c', '¿De cuánto serían las cuotas?'],
        ['a', 'Con US$150 de inicio quedan 18 cuotas de US$42. ¿Agendamos la valoración?'],
        ['c', 'Déjeme hablarlo con mi esposo y le confirmo'],
      ],
    },
    {
      interest: 'Atención por dolor',
      item: 'limpieza',
      tag: 'urgente',
      lines: [
        ['c', 'Hola, tengo un dolor muy fuerte en una muela, ¿me pueden atender hoy?'],
        ['a', 'Lamento la molestia. Sí, te podemos recibir hoy a las 5:00 p. m. ¿Podés venir?'],
        ['c', 'Sí, ahí estaré. ¿Dónde están ubicados?'],
        ['a', 'Plaza Las Colinas, módulo 12. Hay parqueo. Traé tu cédula, por favor.'],
        ['c', 'Ok, gracias'],
      ],
    },
    {
      interest: 'Blanqueamiento',
      item: 'blanqueamiento',
      tag: 'estetica',
      lines: [
        ['c', '¿Cuánto cuesta el blanqueamiento? Me caso en un mes 😅'],
        ['a', '¡Felicidades! Cuesta US$150, en una sola sesión. Te recomiendo hacerlo dos semanas antes.'],
        ['c', '¿Duele? He escuchado que deja sensibilidad'],
        ['a', 'Puede haber algo de sensibilidad un par de días. Usamos un gel que la reduce bastante.'],
        ['c', 'Me interesa. ¿Aceptan tarjeta?'],
        ['a', 'Sí, todas. ¿Te aparto el sábado 10:00 a. m.?'],
        ['c', 'Sí, por favor'],
      ],
    },
    {
      interest: 'Implante dental',
      item: 'implante',
      tag: 'seguimiento',
      lines: [
        ['c', 'Buenos días, perdí una pieza hace un año y quiero un implante'],
        ['a', 'Buenos días. Necesitamos una tomografía para ver el hueso. ¿Tenés alguna reciente?'],
        ['c', 'No, ¿ustedes la hacen?'],
        ['a', 'Sí, cuesta US$60 y se descuenta del tratamiento. El implante con corona cuesta US$750.'],
        ['c', '¿Cuánto tiempo toma todo el proceso?'],
        ['a', 'Entre tres y cuatro meses, según cicatrice. ¿Querés que agendemos la tomografía?'],
        ['c', 'Sí, para la próxima semana si se puede'],
      ],
    },
    {
      interest: 'Control de rutina',
      item: 'limpieza',
      tag: 'vip',
      lines: [
        ['c', 'Hola, necesito cambiar mi cita del miércoles'],
        ['a', 'Claro, ¿para qué día te gustaría pasarla?'],
        ['c', 'El viernes en la mañana'],
        ['a', 'Quedó para el viernes a las 9:00 a. m. ¡Te esperamos!'],
        ['c', 'Perfecto, gracias'],
      ],
    },
  ],
  dealer: [
    {
      interest: 'Pick-up doble cabina',
      item: 'hilux',
      tag: 'caliente',
      lines: [
        ['c', 'Hola, vi el anuncio de la pick-up 2026. ¿La tienen en existencia?'],
        ['a', '¡Hola! Sí, tenemos dos, en blanco y en gris. ¿La buscás para trabajo o uso familiar?'],
        ['c', 'Para trabajo, pero que sea cómoda'],
        ['a', 'La automática 4x4 te va a gustar. ¿Podés venir a manejarla el sábado?'],
        ['c', 'Sí, ¿a qué hora abren?'],
        ['a', 'Desde las 8:00 a. m. Te agendo a las 9:00.'],
        ['c', 'Listo, ahí nos vemos'],
      ],
    },
    {
      interest: 'SUV mediana',
      item: 'suv',
      tag: 'credito',
      lines: [
        ['c', 'Buenas, ¿qué requisitos piden para el crédito de la SUV?'],
        ['a', 'Cédula, tres colillas de pago y una factura de servicios. Respondemos en 24 horas hábiles.'],
        ['c', '¿Y la prima mínima?'],
        ['a', '20 %, unos US$5,580. El plazo llega a 72 meses.'],
        ['c', 'Voy a reunir los papeles y le escribo'],
      ],
    },
    {
      interest: 'Sedán compacto',
      item: 'sedan',
      tag: 'usado',
      lines: [
        ['c', '¿Reciben mi carro usado como parte de pago?'],
        ['a', 'Sí. Hacemos el avalúo en 15 minutos, sin compromiso. ¿Qué modelo es?'],
        ['c', 'Un hatchback 2016, 80 mil km'],
        ['a', 'Traelo cuando puedas y te damos el valor en el momento.'],
        ['c', 'Paso mañana por la tarde'],
      ],
    },
  ],
  tienda: [
    {
      interest: 'Camisa de lino',
      item: 'camisa',
      tag: 'delivery',
      lines: [
        ['c', 'Hola, ¿tienen la camisa de lino en talla M?'],
        ['a', '¡Hola! Sí, en blanco, celeste y arena. Cuesta US$28.'],
        ['c', 'Quiero la celeste. ¿Hacen envíos?'],
        ['a', 'Sí, en la ciudad cuesta US$3 y llega hoy mismo. ¿Me compartís la dirección?'],
        ['c', 'Residencial Las Brisas, casa 24'],
        ['a', 'Perfecto. Total US$31. Podés pagar contra entrega.'],
        ['c', 'Genial, gracias'],
      ],
    },
    {
      interest: 'Vestido midi',
      item: 'vestido',
      lines: [
        ['c', '¿Sigue el 2x1 en vestidos?'],
        ['a', 'Sí, hasta el domingo. ¿Qué talla usás?'],
        ['c', 'S. ¿Me puede mandar fotos de los colores?'],
        ['a', 'Claro, tenemos negro, verde olivo y terracota.'],
        ['c', 'Me gustan el negro y el terracota'],
      ],
    },
    {
      interest: 'Bolso de cuero',
      item: 'bolso',
      tag: 'mayorista',
      lines: [
        ['c', 'Buenas, tengo una tienda en León y me interesa comprar bolsos al por mayor'],
        ['a', '¡Qué bien! Desde 6 unidades damos 25 % de descuento. ¿Cuántos necesitás?'],
        ['c', 'Unos 12 para empezar'],
        ['a', 'Con 12 quedan en US$48.75 cada uno. ¿Te mando el catálogo?'],
        ['c', 'Sí, por favor'],
      ],
    },
  ],
};

export const FIRST_NAMES = [
  'Karla', 'Luis', 'Andrea', 'Mario', 'Sofía', 'Jorge', 'Paola', 'Erick', 'Daniela', 'Óscar',
  'Gabriela', 'Néstor', 'Valeria', 'Ramón', 'Ximena', 'Félix', 'Patricia', 'Harold', 'Nidia', 'Álvaro',
];

export const LAST_NAMES = [
  'Rivas', 'Gutiérrez', 'Mendoza', 'Zelaya', 'Obando', 'Urbina', 'Pérez', 'Chávez', 'Bonilla',
  'Téllez', 'Sequeira', 'Montenegro', 'Arauz', 'Blandón', 'Cuadra', 'Espinoza', 'Lanzas',
];

export const CITIES = ['Managua', 'Managua', 'Managua', 'Masaya', 'León', 'Granada', 'Tipitapa', 'Estelí', 'Ciudad Sandino'];

export function adOf(ad: { source_id: string; headline: string; body: string; ref: string }): AdInfo {
  return {
    id: ad.source_id,
    title: ad.headline,
    body: ad.body,
    url: 'https://fb.me/anuncio-demo',
    campaign: ad.ref,
    clickId: '',
    image: '',
  };
}
