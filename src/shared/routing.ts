import type { AdInfo, RoutingRule } from './types';
import { normalize } from './text';

/** Decide equipo, habilidad y etiquetas según canal, anuncio, campaña o palabras. */

export interface RoutingContext {
  channelId: string;
  text: string;
  ad: AdInfo | null;
  campaignName: string;
}

export function matchRule(rules: RoutingRule[], ctx: RoutingContext): RoutingRule | null {
  return rules.find((rule) => rule.active && ruleMatches(rule, ctx)) ?? null;
}

export function ruleMatches(rule: RoutingRule, ctx: RoutingContext): boolean {
  const { channelIds, adIds, campaignContains, keywords } = rule.when;
  const hasCondition =
    channelIds.length + adIds.length + campaignContains.length + keywords.length > 0;
  if (!hasCondition) return false;

  if (channelIds.length > 0 && !channelIds.includes(ctx.channelId)) return false;
  if (adIds.length > 0 && !(ctx.ad && adIds.includes(ctx.ad.id))) return false;
  if (campaignContains.length > 0) {
    const source = normalize(
      [ctx.ad?.campaign, ctx.ad?.title, ctx.ad?.body, ctx.campaignName].filter(Boolean).join(' '),
    );
    if (!campaignContains.some((c) => source.includes(normalize(c)))) return false;
  }
  if (keywords.length > 0 && !keywords.some((k) => containsWord(ctx.text, k))) return false;
  return true;
}

/** Busca la palabra o frase completa: "cita" no coincide con "solicitar". */
export function containsWord(text: string, phrase: string): boolean {
  const words = ` ${normalize(text).replace(/[^a-z0-9ñ]+/g, ' ')} `;
  const target = normalize(phrase).replace(/[^a-z0-9ñ]+/g, ' ').trim();
  return target.length > 0 && words.includes(` ${target} `);
}

/**
 * Bajas y altas de mensajes. Exige que el mensaje sea solo la palabra (con
 * signos o cortesía), para no dar de baja a quien escribe "quiero cancelar la cita".
 */
export function isKeywordMessage(text: string, keywords: string[]): boolean {
  const clean = normalize(text)
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .replace(/\b(por favor|porfa|gracias)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 0 && keywords.some((k) => normalize(k) === clean);
}
