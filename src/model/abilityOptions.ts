/**
 * Ability sections: a datasheet can have a section of abilities that the model doesn't simply
 * have. Another of its abilities refers to the section and says how many are active at a time:
 *
 *   "At the start of your Command phase, select one of the abilities in the Canticles of the
 *    Omnissiah section. Until the start of your next Command phase, this model has that ability."
 *
 * The data marks a section's abilities with the type "Primarch" (each datasheet has at most one
 * such section) but doesn't name the section; the referring ability does. Some sections are all
 * active ("This model has the psychic abilities listed in the Psychic Abilities section"), and
 * some have no referring ability at all; those count as ordinary abilities.
 */
import type { Datasheet, DatasheetAbility } from '../shared/types.ts';

export const SECTION_TYPE = 'Primarch';

export interface AbilityOptions {
  /** The section's name ("Canticles of the Omnissiah"); null when no ability names it. */
  section: string | null;
  /** The ability that refers to the section, if any. */
  ref: DatasheetAbility | null;
  /** How many can be active at once; null = all of them. */
  pick: number | null;
  /** "up to one": the model can also have none. */
  upTo: boolean;
  options: DatasheetAbility[];
}

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3 };
const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

/** The datasheet's ability section, or null when it has none. */
export function abilityOptions(ds: Datasheet): AbilityOptions | null {
  const options = ds.abilities.filter((a) => a.type === SECTION_TYPE);
  if (!options.length) return null;
  for (const a of ds.abilities) {
    if (a.type === SECTION_TYPE) continue;
    const t = plain(a.descriptionHtml);
    // "you can select one" and "select up to one" both allow none.
    const some = /\b(can )?select (up to )?(one|two|three) of the (?:psychic )?abilities in the (.+?) section\b/i.exec(t);
    if (some) return { section: some[4]!, ref: a, pick: NUMBERS[some[3]!.toLowerCase()]!, upTo: !!(some[1] || some[2]), options };
    const all = /\bhas the (?:psychic )?abilities listed in the (.+?) section\b/i.exec(t);
    if (all) return { section: all[1]!, ref: a, pick: null, upTo: false, options };
  }
  return { section: null, ref: null, pick: null, upTo: false, options };
}

/** Is only a selection of the section active at a time? */
export const isChoice = (o: AbilityOptions | null): o is AbilityOptions & { section: string; pick: number } => !!o && o.pick != null && !!o.section;

/** "select one", "select up to two" */
export const pickText = (o: AbilityOptions) =>
  o.pick == null ? 'all active' : `select ${o.upTo ? 'up to ' : ''}${Object.keys(NUMBERS)[o.pick - 1] ?? o.pick}`;

/** If the ability is a choice from its datasheet's section, the section; otherwise null. */
export function choiceSection(ds: Datasheet, a: DatasheetAbility): string | null {
  if (a.type !== SECTION_TYPE) return null;
  const o = abilityOptions(ds);
  return isChoice(o) ? o.section : null;
}

export type AbilityItem = { a: DatasheetAbility; section?: undefined } | { a?: undefined; section: AbilityOptions & { section: string } };

/**
 * Abilities in display order, with a named section's abilities gathered into one item placed
 * just after the ability that refers to it.
 */
export function groupAbilities(ds: Datasheet, abilities: DatasheetAbility[]): AbilityItem[] {
  const o = abilityOptions(ds);
  if (!o?.section) return abilities.map((a) => ({ a }));
  const named = o as AbilityOptions & { section: string };
  const out: AbilityItem[] = [];
  let placed = false;
  for (const a of abilities) {
    if (a.type === SECTION_TYPE) continue;
    out.push({ a });
    if (a === o.ref) (out.push({ section: named }), (placed = true));
  }
  if (!placed) out.push({ section: named });
  return out;
}
