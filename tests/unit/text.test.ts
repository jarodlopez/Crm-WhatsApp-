import { describe, expect, it } from 'vitest';
import { formatPhone, normalizePhone } from '@/shared/phone';
import { containsWord, isKeywordMessage, matchRule } from '@/shared/routing';
import {
  fillIndexes,
  fillVariables,
  firstName,
  initials,
  matchesWords,
  parseQuery,
  searchTokens,
  templateIndexes,
  truncate,
} from '@/shared/text';
import type { AdInfo, RoutingRule } from '@/shared/types';

describe('teléfonos', () => {
  it.each([
    ['8888 0001', 'NI', '50588880001'],
    ['+505 8888-0001', 'NI', '50588880001'],
    ['00505 88880001', 'NI', '50588880001'],
    ['505 8888 0001', 'NI', '50588880001'],
    ['55 1234 5678', 'MX', '525512345678'],
    ['+52 1 55 1234 5678', 'MX', '525512345678'],
    ['11 2345 6789', 'AR', '5491123456789'],
    ['+54 9 11 2345 6789', 'AR', '5491123456789'],
    ['+1 (305) 555-0100', 'NI', '13055550100'],
  ])('%s en %s → %s', (raw, country, expected) => {
    expect(normalizePhone(raw, country)).toBe(expected);
  });

  it.each(['', 'abc', '123', '+0123456789', '12345678901234567'])('rechaza "%s"', (raw) => {
    expect(normalizePhone(raw, 'NI')).toBeNull();
  });

  it('da formato legible', () => {
    expect(formatPhone('50588880001')).toBe('+505 8888 0001');
    expect(formatPhone('525512345678')).toBe('+52 551 234 5678');
    expect(formatPhone(null)).toBe('');
  });
});

describe('búsqueda', () => {
  const tokens = searchTokens({ name: 'Ana Lucía Núñez', phone: '50588880001', email: 'Ana@Correo.com' });

  it('encuentra por nombre sin acentos, teléfono y correo', () => {
    for (const q of ['ana', 'lucia', 'NÚÑEZ', 'nun', '0001', '8888 0001', '+505 8888 0001', 'ana@correo.com']) {
      const { token } = parseQuery(q);
      expect(tokens, q).toContain(token);
    }
  });

  it('usa la palabra más larga y filtra con el resto', () => {
    const { token, words } = parseQuery('ana nunez');
    expect(token).toBe('nunez');
    expect(matchesWords('Ana Lucía Núñez', words)).toBe(true);
    expect(matchesWords('Berta Núñez', words)).toBe(false);
  });

  it('no consulta con textos demasiado cortos', () => {
    expect(parseQuery('a').token).toBeNull();
    expect(parseQuery('   ').token).toBeNull();
  });
});

describe('textos', () => {
  it('iniciales, primer nombre y recorte', () => {
    expect(initials('ana lucía núñez')).toBe('AN');
    expect(initials('')).toBe('?');
    expect(firstName(' Ana Lucía ')).toBe('Ana');
    expect(truncate('hola   mundo cruel', 10)).toBe('hola mund…');
  });

  it('llena variables y deja visibles las que faltan', () => {
    const ctx = { nombre: 'Ana Pérez', primer_nombre: 'Ana', asesor: 'Luis', negocio: 'Clínica', ciudad: '', interes: '' };
    expect(fillVariables('Hola, {{ primer_nombre }}. Soy {{asesor}}', ctx)).toBe('Hola, Ana. Soy Luis');
    expect(fillVariables('Vivís en {{ciudad}} y {{otra}}', ctx)).toBe('Vivís en {{ciudad}} y {{otra}}');
  });

  it('variables numeradas de plantillas', () => {
    expect(templateIndexes('{{2}} y {{1}} y {{1}}')).toEqual([1, 2]);
    expect(fillIndexes('Hola {{1}}, {{2}}', ['Ana'])).toBe('Hola Ana, {{2}}');
  });
});

describe('enrutamiento', () => {
  const ad: AdInfo = {
    id: '120',
    title: 'Brackets desde US$45',
    body: '',
    url: '',
    campaign: 'Ortodoncia Enero',
    clickId: 'x',
    image: '',
  };
  const rule = (when: Partial<RoutingRule['when']>, active = true): RoutingRule => ({
    id: 'r',
    name: 'r',
    active,
    when: { channelIds: [], adIds: [], campaignContains: [], keywords: [], ...when },
    then: { teamId: 't', skill: null, memberIds: [], tagIds: [] },
  });
  const ctx = { channelId: 'c1', text: 'Quiero una cita', ad, campaignName: '' };

  it('coincide por canal, anuncio, campaña o palabra', () => {
    expect(matchRule([rule({ channelIds: ['c1'] })], ctx)).not.toBeNull();
    expect(matchRule([rule({ adIds: ['120'] })], ctx)).not.toBeNull();
    expect(matchRule([rule({ campaignContains: ['ORTODONCIA'] })], ctx)).not.toBeNull();
    expect(matchRule([rule({ keywords: ['cita'] })], ctx)).not.toBeNull();
  });

  it('exige todas las condiciones con valor', () => {
    expect(matchRule([rule({ keywords: ['cita'], channelIds: ['otro'] })], ctx)).toBeNull();
    expect(matchRule([rule({ adIds: ['120'] })], { ...ctx, ad: null })).toBeNull();
  });

  it('ignora reglas apagadas o vacías y respeta el orden', () => {
    expect(matchRule([rule({ keywords: ['cita'] }, false), rule({})], ctx)).toBeNull();
    const second = { ...rule({ keywords: ['cita'] }), id: 'segunda' };
    expect(matchRule([rule({ keywords: ['otra'] }), second], ctx)?.id).toBe('segunda');
  });

  it('busca palabras completas', () => {
    expect(containsWord('quiero solicitar algo', 'cita')).toBe(false);
    expect(containsWord('¿Tienen cita?', 'CITA')).toBe(true);
    expect(containsWord('precio de los brackets', 'los brackets')).toBe(true);
  });

  it('una baja debe ser el mensaje completo', () => {
    const words = ['BAJA', 'STOP', 'no molestar'];
    expect(isKeywordMessage('baja', words)).toBe(true);
    expect(isKeywordMessage(' Baja, por favor. ', words)).toBe(true);
    expect(isKeywordMessage('No molestar!', words)).toBe(true);
    expect(isKeywordMessage('¿La cuota es más baja?', words)).toBe(false);
    expect(isKeywordMessage('', words)).toBe(false);
  });
});
