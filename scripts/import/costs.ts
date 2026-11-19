import type { PointsContext, PointsTier, WargearCost } from '../../src/shared/types.ts';
import { toPlainText } from './html.ts';

export interface CostRow {
  line: number;
  description: string;
  cost: string;
}

export interface ParsedCosts {
  points: PointsContext[];
  wargearCosts: WargearCost[];
  unparsed: string[];
}

const ORDINAL = '(\\d+)(?:st|nd|rd|th)';
const TIER_ALL = /^your unit costs?$/i;
const TIER_RANGE = new RegExp(`^your ${ORDINAL} to ${ORDINAL} units? costs?$`, 'i');
const TIER_FROM = new RegExp(`^your ${ORDINAL}\\+ units? costs?$`, 'i');
const TIER_ONLY = new RegExp(`^your ${ORDINAL} units? costs?$`, 'i');
const SIZE = /^(\d+)(?:\s*[-–]\s*(\d+))? models?$/i;
const WARGEAR_HEADER = /^wargear options$/i;
const PER_ITEM = /^per (.+)$/i;

/**
 * Turn Datasheets_models_cost rows into pricing tables.
 *
 * Rows are a flat sequence of headers and prices, e.g.
 *   YOUR 1ST TO 3RD UNITS COST · 10 models 85 · 20 models 170 · YOUR 4TH+ UNIT COSTS · 10 models 95 ...
 * A context header (an HTML div such as "Assigned Agent") starts a new table.
 * The export repeats some tables verbatim, so identical tiers and sizes are merged.
 */
export function parseCosts(rows: CostRow[]): ParsedCosts {
  const contexts: PointsContext[] = [];
  const wargearCosts: WargearCost[] = [];
  const unparsed: string[] = [];

  let ctx: PointsContext | null = null;
  let tier: PointsTier | null = null;
  let inWargear = false;

  const ensureContext = (label: string | null): PointsContext => {
    let c = contexts.find((x) => x.label === label);
    if (!c) {
      c = { label, tiers: [] };
      contexts.push(c);
    }
    return c;
  };
  const startTier = (fromCopy: number, toCopy: number | null) => {
    ctx ??= ensureContext(null);
    tier = ctx.tiers.find((t) => t.fromCopy === fromCopy && t.toCopy === toCopy) ?? null;
    if (!tier) {
      tier = { fromCopy, toCopy, sizes: [] };
      ctx.tiers.push(tier);
    }
    inWargear = false;
  };

  for (const row of [...rows].sort((a, b) => a.line - b.line)) {
    // dsHeaderAoI divs ("Assigned Agent") start a new pricing context.
    // dsHeaderComp divs only describe the composition of the next size row.
    if (/dsHeaderComp/i.test(row.description)) continue;
    const isContextHeader = /<div/i.test(row.description);
    const desc = toPlainText(row.description);
    const cost = row.cost.trim();
    let m: RegExpExecArray | null;

    if (isContextHeader) {
      ctx = ensureContext(desc);
      tier = null;
      inWargear = false;
    } else if (TIER_ALL.test(desc)) {
      startTier(1, null);
    } else if ((m = TIER_RANGE.exec(desc))) {
      startTier(Number(m[1]), Number(m[2]));
    } else if ((m = TIER_FROM.exec(desc))) {
      startTier(Number(m[1]), null);
    } else if ((m = TIER_ONLY.exec(desc))) {
      startTier(Number(m[1]), Number(m[1]));
    } else if (WARGEAR_HEADER.test(desc)) {
      inWargear = true;
    } else if (inWargear && (m = PER_ITEM.exec(desc)) && /^\d+$/.test(cost)) {
      const name = m[1]!.trim();
      if (!wargearCosts.some((w) => w.name.toLowerCase() === name.toLowerCase())) {
        wargearCosts.push({ name, cost: Number(cost) });
      }
    } else if ((m = SIZE.exec(desc)) && /^\d+$/.test(cost)) {
      if (!tier) startTier(1, null);
      const models = Number(m[1]);
      const maxModels = m[2] ? Number(m[2]) : models;
      const sizes = (tier as PointsTier | null)!.sizes;
      if (!sizes.some((s) => s.models === models)) sizes.push({ models, maxModels, cost: Number(cost) });
    } else {
      unparsed.push(`${row.description} | ${row.cost}`);
    }
  }

  for (const c of contexts) {
    c.tiers = c.tiers.filter((t) => t.sizes.length > 0);
    c.tiers.sort((a, b) => a.fromCopy - b.fromCopy);
    for (const t of c.tiers) t.sizes.sort((a, b) => a.models - b.models);
  }
  return { points: contexts.filter((c) => c.tiers.length > 0), wargearCosts, unparsed };
}
