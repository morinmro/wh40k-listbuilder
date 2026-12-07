/**
 * A unit's actual wargear: the datasheet's default loadout per model type, with the
 * unit's chosen wargear options applied. Shared by the editor, points, checks and export.
 */
import type { Datasheet, WargearItem, WargearOption } from '../shared/types.ts';
import type { ListUnit } from './list.ts';
import { modelCounts } from './composition.ts';

export function singular(name: string): string {
  return name.replace(/(\S+)$/, (w) => {
    if (/men$/i.test(w)) return w.replace(/men$/i, 'man');
    if (/ies$/i.test(w)) return w.replace(/ies$/i, 'y');
    // "Heroes" -> "Hero", "Salvoes" -> "Salvo" (not "Shoes" or "Throes").
    if (/oes$/i.test(w) && w.length >= 6 && !/^(?:shoes|throes)$/i.test(w)) return w.slice(0, -2);
    if (/(ss|us|is|ws)$/i.test(w)) return w;
    return w.replace(/s$/i, '');
  });
}

/**
 * Comparison key: lowercase, straight apostrophes, every word singular, then spaces
 * and hyphens dropped so "las pistol" / "laspistol" and "hot-shot" / "hot‑shot" match.
 */
export const itemKey = (s: string) =>
  singular(s.toLowerCase().replace(/[’‘]/g, "'").replace(/\*/g, '').replace(/\s+/g, ' ').trim())
    .replace(/[\s\-‐‑‒–]/g, '');

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function plain(html: string): string {
  return html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

/** "The Exarch is equipped with: a; b. Every Fire Dragon is equipped with: c." */
export function loadoutItems(loadoutHtml: string): { who: string; items: string[] }[] {
  // A line break before the next "X is equipped with:" ends the item list, so a line missing
  // its full stop ("...; dirk") doesn't run into the next. Other line breaks are spaces (a
  // list can carry on over one).
  const text = loadoutHtml
    .split(/<br\s*\/?>/i)
    .map(plain)
    .filter(Boolean)
    .reduce((acc, line) => (!acc ? line : `${acc}${/(?:is|are) equipped with/i.test(line) ? '\n' : ' '}${line}`), '');
  const out: { who: string; items: string[] }[] = [];
  for (const m of text.matchAll(/([^.:\n]*?)\s*(?:is|are) equipped with:\s*([^.\n]*)\.?/gi)) {
    const items = (m[2] ?? '').split(';').map((s) => s.trim()).filter(Boolean);
    if (items.length) out.push({ who: (m[1] ?? '').trim(), items });
  }
  return out;
}

/** "2 shuriken cannons" -> { n: 2, name: "Shuriken cannon" } */
export function parseLoadoutItem(item: string): WargearItem {
  const m = /^(\d+)\s+(.+)$/.exec(item.trim());
  const n = m ? Number(m[1]) : 1;
  // "Kannon - Shell" names a weapon profile; the item is the Kannon.
  const name = capitalise((m ? m[2]! : item).trim().split(/\s+[-–]\s+/)[0]!.trim());
  return { n, name: n > 1 ? singular(name) : name };
}

/**
 * Per-item wargear costs ("per Lascannon: +5") apply to every priced item the unit
 * carries, defaults included (a Ravager's 3 dark lances cost +15). Confirmed rule;
 * false would charge only items added through wargear options.
 */
export const CHARGE_DEFAULT_WARGEAR = true;

/** Item tally keyed by itemKey, keeping a display name. */
export type Gear = Map<string, { name: string; n: number }>;

/** "Plasma Pistol - Supercharge" -> "Plasma Pistol" */
const profileBase = (n: string) => n.split(/\s+[–-]\s+/)[0]!.trim();
/** Same weapon by key, as the calculators match them (exact, or one name ends the other). */
export const keysMatch = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.endsWith(b) || b.endsWith(a) || a.startsWith(b)));

/**
 * Whether a carried item (by key) is a weapon of this datasheet (by its profile's base-name
 * key). An item that names one of the datasheet's weapons exactly is that weapon alone:
 * "boltgun" isn't also a "condemnor boltgun". Loose matching is only for misspelt names.
 */
export function weaponItemMatcher(ds: Datasheet): (weaponKey: string, itemKey: string) => boolean {
  const exact = new Set(ds.weapons.map((w) => itemKey(profileBase(w.name))));
  return (wk, k) => wk === k || (!exact.has(k) && keysMatch(wk, k));
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** Loadout and option item names, split where two items are written as one ("Solitaire weapons, flip belt"). */
export function namedItems(ds: Datasheet): string[] {
  const names = loadoutItems(ds.loadoutHtml).flatMap((l) => l.items.map((i) => parseLoadoutItem(i).name));
  for (const o of ds.wargearOptions ?? []) if (o.kind === 'choice') names.push(...o.choices.flat().map((i) => i.name), ...o.replaces.map((i) => i.name));
  const byKey = new Map<string, string>();
  for (const n of names.flatMap((x) => x.split(/,\s*/))) if (n && !/^nothing$/i.test(n) && !byKey.has(itemKey(n))) byKey.set(itemKey(n), n);
  return [...byKey.values()];
}

export interface WeaponNameCheck {
  /** Item names matched to a weapon profile despite a misspelling: [as written, profile name]. */
  fixed: [string, string][];
  /**
   * Item names paired with a weapon profile no item names, where the pairing is the only one
   * left ("Servitor Combat Weapon" with "Close combat weapon"): [as written, profile name].
   */
  paired: [string, string][];
  /** Item names that match no weapon profile (wargear such as a banner, or a weapon named differently). */
  unmatched: string[];
  /** Weapon profiles (base names) no item names. */
  unused: string[];
}

const checks = new WeakMap<Datasheet, WeaponNameCheck>();

/** Words of a name for pairing: singular, lower case, without filler words. */
const pairWords = (s: string) =>
  new Set(
    s.toLowerCase().replace(/[’‘]/g, "'").split(/[\s\-‐‑‒–]+/).map((w) => singular(w)).filter((w) => w.length > 2 && !/^(?:and|the|with|of)$/.test(w)),
  );

/**
 * Pair items with profiles: first where they share words and neither has a better match
 * ("Force stave" / "Magus stave"), then the last item with the last profile if one of each is left.
 */
function pairLeftovers(items: string[], profiles: string[]): [string, string][] {
  const out: [string, string][] = [];
  const its = [...items];
  const prs = [...profiles];
  const shared = (a: string, b: string) => {
    const wb = pairWords(b);
    return [...pairWords(a)].filter((w) => wb.has(w)).length;
  };
  for (let found = true; found; ) {
    found = false;
    for (const it of its) {
      const scores = prs.map((p) => shared(it, p));
      const best = Math.max(0, ...scores);
      if (!best || scores.filter((x) => x === best).length !== 1) continue;
      const p = prs[scores.indexOf(best)]!;
      const back = its.map((x) => shared(x, p));
      if (back.filter((x) => x === best).length !== 1 || Math.max(...back) !== best) continue;
      out.push([it, p]);
      its.splice(its.indexOf(it), 1);
      prs.splice(prs.indexOf(p), 1);
      found = true;
      break;
    }
  }
  if (its.length === 1 && prs.length === 1) out.push([its[0]!, prs[0]!]);
  return out;
}

/**
 * How a datasheet's loadout and option item names line up with its weapon profiles. The
 * profiles are taken as the right names: an item that matches none but is one or two letters
 * from exactly one ("Artificier Crozius" for "Artificer crozius") is that weapon; items still
 * left (other than wargear with its own ability, such as a banner) are paired with profiles
 * no item names, where the pairing is unambiguous.
 */
export function weaponNameCheck(ds: Datasheet): WeaponNameCheck {
  const profiles = [...new Map(ds.weapons.filter((w) => profileBase(w.name)).map((w) => [itemKey(profileBase(w.name)), profileBase(w.name)])).entries()];
  const out: WeaponNameCheck = { fixed: [], paired: [], unmatched: [], unused: [] };
  const used = new Set<string>();
  for (const name of namedItems(ds)) {
    const k = itemKey(name);
    const hits = profiles.filter(([pk]) => keysMatch(pk, k));
    if (hits.length) {
      hits.forEach(([pk]) => used.add(pk));
      continue;
    }
    const close = k.length >= 8 ? profiles.map(([pk, p]) => ({ pk, p, d: editDistance(pk, k) })).filter((x) => x.d <= 2) : [];
    const best = close.length ? Math.min(...close.map((x) => x.d)) : 0;
    const only = close.filter((x) => x.d === best);
    if (only.length === 1) {
      out.fixed.push([name, only[0]!.p]);
      used.add(only[0]!.pk);
    } else out.unmatched.push(name);
  }
  out.unused = profiles.filter(([pk]) => !used.has(pk)).map(([, p]) => p);
  // Wargear with an ability of its own (a banner, a drone) isn't a misnamed weapon.
  const wargear = ds.abilities.filter((a) => /^wargear$/i.test(a.type) && a.name).map((a) => itemKey(a.name));
  const candidates = out.unmatched.filter((n) => !wargear.some((w) => keysMatch(w, itemKey(n))));
  out.paired = pairLeftovers(candidates, out.unused);
  const pairedItems = new Set(out.paired.map(([a]) => a));
  const pairedProfiles = new Set(out.paired.map(([, b]) => b));
  out.unmatched = out.unmatched.filter((n) => !pairedItems.has(n));
  out.unused = out.unused.filter((p) => !pairedProfiles.has(p));
  return out;
}

function cachedCheck(ds: Datasheet): WeaponNameCheck {
  let c = checks.get(ds);
  if (!c) checks.set(ds, (c = weaponNameCheck(ds)));
  return c;
}

/** The weapon profile name for an item written another way (see weaponNameCheck), else the name as written. */
function profileName(ds: Datasheet, name: string): string {
  const k = itemKey(name);
  const c = cachedCheck(ds);
  return [...c.fixed, ...c.paired].find(([from]) => itemKey(from) === k)?.[1] ?? name;
}

/** Per gear tally: the key an item was written as -> the key it was added under (its profile's). */
const aliases = new WeakMap<Gear, Map<string, string>>();

function add(g: Gear, name: string, n: number) {
  const k = itemKey(name);
  const cur = g.get(k);
  if (cur) cur.n += n;
  else g.set(k, { name: capitalise(name), n });
}

/** Add an item under its weapon profile's name, remembering how it was written for options that name it. */
function addItem(ds: Datasheet, g: Gear, written: string, n: number) {
  const name = profileName(ds, written);
  add(g, name, n);
  if (itemKey(written) !== itemKey(name)) {
    let a = aliases.get(g);
    if (!a) aliases.set(g, (a = new Map()));
    a.set(itemKey(written), itemKey(name));
  }
}

export interface PartLoadout {
  name: string;
  count: number;
  gear: Gear;
}

export interface Loadout {
  parts: PartLoadout[];
  /** Gear held by the unit as a whole (e.g. Aspect Shrine tokens). */
  unitGear: Gear;
  /** Points from per-item wargear costs on gear added by options. */
  wargearPoints: number;
  /** Rule problems with the chosen options. */
  problems: string[];
  /** Options shown as text only (not understood or informational). */
  textOnly: WargearOption[];
}

/** Model-name key: every word singular ("Sisters Novitiate" = "Sister Novitiate"), no spaces. */
const partKey = (s: string) =>
  s.toLowerCase().replace(/[’‘]/g, "'").replace(/\*/g, '').trim().split(/\s+/).map(singular).join('').replace(/[-‐‑‒–]/g, '');

export const partKeyMatches = (partName: string, who: string) => {
  const p = partKey(partName);
  const w = partKey(who);
  return p === w || p.endsWith(w) || w.endsWith(p);
};

/** The datasheet's default loadout for a unit of this size and composition. */
export function defaultLoadout(ds: Datasheet, compositionIndex: number, models: number): PartLoadout[] {
  const counts = modelCounts(ds, compositionIndex, models);
  const parts: PartLoadout[] = (counts.length ? counts : [{ name: ds.name, count: models }]).map((c) => ({
    name: singular(c.name),
    count: c.count,
    gear: new Map(),
  }));
  const allNames = ds.compositions.flat().map((c) => c.name);
  const cleanWho = (who: string) =>
    who.replace(/^(?:every|each|the|all|this|\d+|one|an?)\s+/i, '').replace(/^other\s+/i, '').replace(/\s+models?$/i, '');
  const findPart = (who: string) => {
    const w = cleanWho(who);
    return parts.find((p) => partKey(p.name) === partKey(w)) ?? parts.find((p) => partKeyMatches(p.name, w));
  };
  /** Parts a loadout line is about. [] when it names a model type this unit doesn't have (e.g. 0 Shade Runners). */
  const partsFor = (who: string): PartLoadout[] => {
    // "Every Corsair Voidscarred and Voidscarred Felarch": two model types, if each piece names one.
    const names = cleanWho(who).split(/\s+and\s+(?:the\s+|every\s+|each\s+)?/i);
    const isName = (n: string) => allNames.some((a) => partKeyMatches(a, n));
    if (names.length > 1 && names.every(isName)) {
      return [...new Set(names.map(findPart).filter((p): p is PartLoadout => !!p))];
    }
    // Otherwise the whole phrase is one name ("Veteran with Bolt Pistol and Knives and Fists").
    const whole = findPart(who);
    if (whole) return [whole];
    // A model type this unit doesn't currently have (e.g. 0 Shade Runners) gets nothing.
    return isName(cleanWho(who)) ? [] : parts.slice(0, 1);
  };
  // Models already given a specific loadout ("1 other Guardsman is equipped with ..."), per part.
  const assigned = new Map<PartLoadout, number>();
  const lines = loadoutItems(ds.loadoutHtml);
  for (const l of lines) {
    const fixed = /^(\d+|one)\b/i.exec(l.who);
    if (!fixed) continue;
    const p = findPart(l.who);
    if (p) assigned.set(p, (assigned.get(p) ?? 0) + (/^one$/i.test(fixed[1]!) ? 1 : Number(fixed[1])));
  }
  for (const l of lines) {
    const everyOther = /\b(?:every|each|all) other models?\b/i.test(l.who);
    const everyModel = everyOther || /\b(?:every|each|this) model\b|\ball models\b/i.test(l.who) || !l.who;
    const fixed = /^(\d+|one)\b/i.exec(l.who);
    const targets = everyModel ? parts : partsFor(l.who);
    for (const p of targets) {
      const mult = fixed
        ? /^one$/i.test(fixed[1]!) ? 1 : Number(fixed[1])
        : everyOther ? Math.max(0, p.count - (assigned.get(p) ?? 0)) : p.count;
      for (const item of l.items) {
        const it = parseLoadoutItem(item);
        addItem(ds, p.gear, it.name, it.n * mult);
      }
    }
  }
  return parts;
}

function targetParts(opt: WargearOption, parts: PartLoadout[]): PartLoadout[] {
  if (!opt.target) return parts;
  const hit = parts.filter((p) => partKeyMatches(p.name, opt.target!));
  return hit.length ? hit : parts;
}

/**
 * The gear key an option's item name refers to: exact, else a near-name where one
 * ends with the other ("Astartes Chainsword" in an option vs "Chainsword" in the loadout).
 */
function resolveKey(parts: PartLoadout[], name: string): string {
  const k = itemKey(name);
  if (parts.some((p) => (p.gear.get(k)?.n ?? 0) > 0)) return k;
  for (const p of parts)
    for (const [gk, v] of p.gear) if (v.n > 0 && gk.length >= 4 && (gk.endsWith(k) || k.endsWith(gk))) return gk;
  // Gear added under its weapon profile's name ("Artificier Crozius" -> "Artificer crozius").
  for (const p of parts) {
    const a = aliases.get(p.gear)?.get(k);
    if (a && (p.gear.get(a)?.n ?? 0) > 0) return a;
  }
  return k;
}

function stock(parts: PartLoadout[], name: string): number {
  const k = resolveKey(parts, name);
  return parts.reduce((s, p) => s + (p.gear.get(k)?.n ?? 0), 0);
}

/** How many of an item one model type still carries. */
function partStock(p: PartLoadout, name: string): number {
  return p.gear.get(resolveKey([p], name))?.n ?? 0;
}

/** Remove n of an item from one model type (caller checks it has enough). */
function takeFromPart(p: PartLoadout, name: string, n: number): void {
  const k = resolveKey([p], name);
  const cur = p.gear.get(k);
  if (!cur) return;
  cur.n -= n;
  if (cur.n <= 0) p.gear.delete(k);
}

/** Most times one choice of this option may be taken at this unit size (null = no limit). */
export function choiceLimit(opt: WargearOption, unitModels: number): number | null {
  if (opt.maxPerChoiceAt && unitModels >= opt.maxPerChoiceAt.minModels) return opt.maxPerChoiceAt.max;
  return opt.maxPerChoice ?? null;
}

/** Points for a set of items under this datasheet's per-item wargear costs. */
export function itemsCost(ds: Datasheet, items: WargearItem[]): number {
  if (!ds.wargearCosts.length) return 0;
  const costs = new Map(ds.wargearCosts.map((c) => [itemKey(c.name), c.cost]));
  return items.reduce((s, it) => s + (costs.get(itemKey(it.name)) ?? 0) * it.n, 0);
}

/** Most takers this option allows for a unit of this size (eachItem needs the current gear). */
export function optionMax(opt: WargearOption, parts: PartLoadout[], unitModels: number): number {
  const eligible = opt.unitLevel ? Infinity : targetParts(opt, parts).reduce((s, p) => s + p.count, 0);
  const picks = opt.picksPerModel;
  switch (opt.limit.kind) {
    case 'each':
    case 'all':
      return (opt.unitLevel ? 1 : eligible) * picks;
    case 'upTo':
      return Math.min(opt.limit.n, eligible) * picks;
    case 'perModels':
      return Math.min(Math.floor(unitModels / opt.limit.per) * opt.limit.n, eligible) * picks;
    case 'eachItem': {
      const first = opt.replaces[0];
      return first ? Math.floor(stock(targetParts(opt, parts), first.name) / first.n) : 0;
    }
  }
}

const describeItems = (items: WargearItem[]) => items.map((i) => `${i.n > 1 ? `${i.n} ` : ''}${i.name}`).join(' and ');

export interface SummaryLine {
  /** "9× Fire Dragon", "Unit", or '' for single-model units. */
  label: string;
  items: { text: string; changed: boolean }[];
}

/**
 * Compact loadout for list views. An item every model of its type carries is shown
 * bare ("Lasgun"); otherwise with a count ("2× Plasma gun"). `changed` marks gear
 * that differs from the default loadout.
 */
export function loadoutSummary(ds: Datasheet, unit: ListUnit): SummaryLine[] {
  const lo = unitLoadout(ds, unit);
  const defaults = defaultLoadout(ds, unit.compositionIndex, unit.models);
  const totalModels = lo.parts.reduce((s, p) => s + p.count, 0);
  const sorted = (g: Gear) => [...g.entries()].filter(([, v]) => v.n > 0).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const lines: SummaryLine[] = [];
  if (lo.unitGear.size) {
    lines.push({ label: 'Unit', items: sorted(lo.unitGear).map(([, v]) => ({ text: `${v.n}× ${v.name}`, changed: true })) });
  }
  for (const p of lo.parts) {
    if (p.count === 0) continue;
    const def = defaults.find((d) => d.name === p.name)?.gear;
    lines.push({
      label: totalModels <= 1 ? '' : `${p.count}× ${p.name}`,
      items: sorted(p.gear).map(([k, v]) => ({
        text: v.n === p.count ? v.name : `${v.n}× ${v.name}`,
        changed: (def?.get(k)?.n ?? 0) !== v.n,
      })),
    });
  }
  return lines;
}

/** Build the unit's loadout with its wargear choices applied. */
export function unitLoadout(ds: Datasheet, unit: ListUnit): Loadout {
  const parts = defaultLoadout(ds, unit.compositionIndex, unit.models);
  const unitGear: Gear = new Map();
  const problems: string[] = [];
  const textOnly: WargearOption[] = [];
  const costs = new Map(ds.wargearCosts.map((c) => [itemKey(c.name), c.cost]));
  let wargearPoints = 0;
  const choicesFor = unit.wargear ?? {};

  // Options for a named model ("The Watchmaster's autopistol...") go first, so options
  // open to "any number of models" can't use up that model's gear before its own swaps.
  const ordered = [...(ds.wargearOptions ?? [])].sort((a, b) => (a.target ? 0 : 1) - (b.target ? 0 : 1));
  for (const opt of ordered) {
    if (opt.kind !== 'choice') {
      textOnly.push(opt);
      continue;
    }
    const counts = (choicesFor[String(opt.line)] ?? []).map((n) => Math.max(0, Math.floor(n || 0)));
    const total = counts.reduce((s, n) => s + n, 0);
    if (total === 0) continue;

    const pool = targetParts(opt, parts);
    const max = optionMax(opt, parts, unit.models);
    const label = opt.choices.length === 1 ? describeItems(opt.choices[0]!) : 'this option';
    if (total > max) problems.push(`${label}: ${total} taken, at most ${max}.`);
    if (opt.limit.kind === 'all') {
      const eligible = pool.reduce((s, p) => s + p.count, 0) * opt.picksPerModel;
      if (total !== eligible) problems.push(`${label}: all ${eligible} models must take this, or none.`);
    }
    const perChoice = choiceLimit(opt, unit.models);
    if (perChoice !== null) {
      counts.forEach((n, i) => {
        if (n <= perChoice) return;
        const scale = opt.maxPerChoiceAt ? ` (${opt.maxPerChoiceAt.max} at ${opt.maxPerChoiceAt.minModels}+ models)` : '';
        problems.push(
          perChoice === 1 && !scale
            ? `${describeItems(opt.choices[i] ?? [])}: taken ${n} times; duplicates aren't allowed.`
            : `${describeItems(opt.choices[i] ?? [])}: taken ${n} times; at most ${perChoice} per unit${scale}.`,
        );
      });
    }
    if (opt.noDuplicates) {
      const eligible = pool.reduce((s, p) => s + p.count, 0);
      counts.forEach((n, i) => {
        if (n > eligible) problems.push(`${describeItems(opt.choices[i] ?? [])}: taken ${n} times by ${eligible} models (no duplicates).`);
      });
    }

    // Options open to "any model" take from the rank and file first (the largest group).
    const takers = [...pool].sort((a, b) => b.count - a.count);
    counts.forEach((n, i) => {
      const choice = opt.choices[i];
      if (!choice || n === 0) return;
      for (let t = 0; t < n; t++) {
        let dest: PartLoadout | null = takers[0] ?? null;
        if (opt.replaces.length) {
          if (opt.replacesMode === 'any') {
            // "power sword or shuriken rifle": the first model type that still has either.
            let from: PartLoadout | null = null;
            for (const p of takers) {
              const r = opt.replaces.find((x) => partStock(p, x.name) >= x.n);
              if (r) {
                takeFromPart(p, r.name, r.n);
                from = p;
                break;
              }
            }
            if (!from) {
              problems.push(`No ${opt.replaces.map((x) => x.name).join(' or ')} left to replace with ${describeItems(choice)}.`);
              return;
            }
            dest = from;
          } else {
            // "autopistol and trench club": every item must come from the same model type.
            const from = takers.find((p) => opt.replaces.every((r) => partStock(p, r.name) >= r.n));
            if (!from) {
              const short = opt.replaces.find((r) => stock(pool, r.name) < r.n) ?? opt.replaces[0]!;
              problems.push(`Not enough ${short.name} to replace with ${describeItems(choice)}.`);
              return;
            }
            for (const r of opt.replaces) takeFromPart(from, r.name, r.n);
            dest = from;
          }
        }
        for (const it of choice) {
          if (opt.unitLevel || !dest) addItem(ds, unitGear, it.name, it.n);
          else addItem(ds, dest.gear, it.name, it.n);
          if (!CHARGE_DEFAULT_WARGEAR) wargearPoints += (costs.get(itemKey(it.name)) ?? 0) * it.n;
        }
      }
    });
  }

  // Display names: prefer the datasheet's own weapon-profile and wargear-ability spelling.
  const canonical = new Map<string, string>();
  for (const w of ds.weapons) {
    const base = w.name.split(/\s+[–-]\s+/)[0]!.trim();
    if (base && !canonical.has(itemKey(base))) canonical.set(itemKey(base), base);
  }
  for (const g of [unitGear, ...parts.map((p) => p.gear)])
    for (const [k, v] of g) {
      const c = canonical.get(k);
      if (c) v.name = c;
    }
  // Unit-level tokens are named after their wargear ability ("Aspect Shrine Token").
  for (const a of ds.abilities) {
    const hit = a.type === 'Wargear' && a.name ? unitGear.get(itemKey(a.name)) : undefined;
    if (hit) hit.name = a.name;
  }

  if (CHARGE_DEFAULT_WARGEAR && costs.size) {
    for (const g of [unitGear, ...parts.map((p) => p.gear)])
      for (const [k, v] of g) wargearPoints += (costs.get(k) ?? 0) * v.n;
  }

  return { parts, unitGear, wargearPoints, problems: [...new Set(problems)], textOnly };
}
