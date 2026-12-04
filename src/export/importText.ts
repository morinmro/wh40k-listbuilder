/**
 * Import a list from the official app's text format (the same layout `text.ts` writes):
 *
 *   <list name> (1,995 Points)
 *   <faction>
 *   <chapter>
 *   <Detachment A, B and C> (3 Detachment Points)
 *   <disposition>
 *   Strike Force (2,000 Points)
 *   ATTACHED UNITS
 *   Attached unit 1
 *   <unit> (180 Points)            or "<unit> 180 Points"
 *   • Attached as: Leader (Character)
 *   • Warlord
 *   • Enhancements: <name> (Upgrade)
 *   • 1x <wargear>                  single-model units
 *   • 5x <model>                    multi-model units, followed by
 *   ◦ 5x <wargear>
 *   CHARACTERS / BATTLELINE / ... / ALLIED UNITS
 *
 * Parsing is text only; matching against the data (units, wargear choices, enhancements)
 * happens in `buildImportedList`, which reports anything it couldn't match.
 */
import type { DataIndex, Datasheet, WargearOption } from '../shared/types.ts';
import { BATTLE_SIZES, newId, newList, type ArmyList, type ListUnit } from '../model/list.ts';
import { datasheetChapter, type FactionIndex } from '../model/faction.ts';
import { compositionChoices, modelCounts } from '../model/composition.ts';
import { defaultSize, sizeChoices, unitPoints } from '../model/points.ts';
import { itemKey, namedItems, optionMax, partKeyMatches, unitLoadout, type Gear } from '../model/wargear.ts';

export interface ParsedItem {
  n: number;
  name: string;
  /** A bulleted line followed straight away by another: in newer exports, a model line. */
  lead?: boolean;
}

export interface ParsedModel extends ParsedItem {
  gear: ParsedItem[];
}

export interface ParsedUnit {
  name: string;
  points: number | null;
  /** "Leader", "Support", "Bodyguard" (from "Attached as:"). */
  role: string | null;
  /** Attached-unit group number, if in the ATTACHED UNITS block. */
  group: number | null;
  warlord: boolean;
  enhancement: string | null;
  /** Gear listed at unit level (all gear of a single-model unit). */
  gear: ParsedItem[];
  models: ParsedModel[];
}

export interface ParsedList {
  name: string;
  /** Header lines between the name and the first unit (faction, chapter, detachments...). */
  header: string[];
  units: ParsedUnit[];
}

const clean = (s: string) => s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
/** Comparison key for names: lower case, no punctuation or spaces. */
export const nameKey = (s: string) => clean(s).toLowerCase().replace(/[^a-z0-9]/g, '');

const UNIT_LINE = /^(.+?)\s*(?:\(\s*([\d,]+)\s*(?:Points?|pts)\s*\)|([\d,]+)\s*(?:Points?|pts))$/i;
const BULLET = /^[•·*-]\s*/;
const SUB_BULLET = /^[◦○∘]\s*/;
const COUNT = /^(\d+)\s*[x×]\s*(.+)$/i;
const isSectionHeader = (s: string) => (/^[A-Z][A-Z &'-]+$/.test(s) && s.length > 3) || /^Attached Units$/i.test(s);
/**
 * "Nullstone Field Generator (Aura)" -> "Nullstone Field Generator": one-word tags only, as
 * some model names end in brackets ("Kill Team Terminator (Garran Branatar)").
 */
const itemName = (s: string) => clean(s).replace(/\s*\([A-Za-z]+\)$/, '');
const num = (s: string | undefined) => (s ? Number(s.replace(/,/g, '')) : null);

export function parseListText(text: string): ParsedList {
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean);
  const out: ParsedList = { name: '', header: [], units: [] };
  let group: number | null = null;
  let unit: ParsedUnit | null = null;
  /** The last "• Nx ..." entry: a model if "◦" lines follow, otherwise unit gear. */
  let pending: ParsedModel | null = null;
  let started = false;

  const flush = () => {
    if (unit && pending) {
      if (pending.gear.length) unit.models.push(pending);
      else unit.gear.push({ n: pending.n, name: pending.name, ...(pending.lead ? { lead: true } : {}) });
    }
    pending = null;
  };

  lines.forEach((line, i) => {
    if (i === 0) {
      const m = /^(.*?)\s*\(\s*[\d,]+\s*Points?\s*\)$/i.exec(line);
      out.name = m ? m[1]! : line;
      return;
    }
    if (/^Exported (with|from)\b/i.test(line)) {
      flush();
      unit = null;
      return;
    }
    if (SUB_BULLET.test(line)) {
      const m = COUNT.exec(line.replace(SUB_BULLET, ''));
      if (pending) pending.gear.push(m ? { n: Number(m[1]), name: itemName(m[2]!) } : { n: 1, name: itemName(line.replace(SUB_BULLET, '')) });
      return;
    }
    if (BULLET.test(line) && unit) {
      const body = line.replace(BULLET, '');
      let m: RegExpExecArray | null;
      if ((m = /^Attached as:\s*(\w+)/i.exec(body))) unit.role = m[1]!;
      else if (/^Warlord$/i.test(body)) unit.warlord = true;
      else if ((m = /^(?:Enhancements?|Upgrades?):\s*(.+?)(?:\s*\((?:Upgrade|Enhancement)\))?$/i.exec(body))) unit.enhancement = m[1]!;
      else if ((m = COUNT.exec(body))) {
        flush();
        pending = { n: Number(m[1]), name: itemName(m[2]!), gear: [] };
        if (BULLET.test(lines[i + 1] ?? '') && COUNT.test(lines[i + 1]!.replace(BULLET, ''))) pending.lead = true;
      } else {
        flush();
        unit.gear.push({ n: 1, name: body });
      }
      return;
    }
    let m: RegExpExecArray | null;
    // Newer exports put only a group's first item after a bullet; the rest follow on lines
    // of their own ("• 1x Close combat weapon" / "1x Relic gauss blaster").
    if (unit && (m = COUNT.exec(line))) {
      flush();
      unit.gear.push({ n: Number(m[1]), name: itemName(m[2]!) });
      return;
    }
    if ((m = /^Attached unit\s+(\d+)$/i.exec(line))) {
      flush();
      started = true;
      group = Number(m[1]);
      unit = null;
      return;
    }
    if (isSectionHeader(line)) {
      flush();
      started = true;
      if (!/^ATTACHED UNITS$/i.test(line)) group = null;
      unit = null;
      return;
    }
    m = UNIT_LINE.exec(line);
    const isSize = m && BATTLE_SIZES.some((b) => nameKey(b.name) === nameKey(m![1]!));
    if (m && !isSize && (started || i + 1 < lines.length && BULLET.test(lines[i + 1]!))) {
      flush();
      started = true;
      unit = { name: clean(m[1]!), points: num(m[2] ?? m[3]), role: null, group, warlord: false, enhancement: null, gear: [], models: [] };
      out.units.push(unit);
      return;
    }
    if (!started) out.header.push(line);
  });
  flush();
  return out;
}

// ------------------------------------------------------------------ matching against data

/** The faction a parsed list belongs to: the first header line naming a faction. */
export function findFaction(parsed: ParsedList, index: DataIndex): string | null {
  for (const h of parsed.header) {
    const f = index.factions.find((x) => x.datasheetCount > 0 && nameKey(x.name) === nameKey(h));
    if (f) return f.id;
  }
  return null;
}

export interface ImportResult {
  list: ArmyList;
  /** Things that didn't match or differ from the text. */
  notes: string[];
}

/**
 * Datasheets a unit name may mean, best first: the army's own, not Legends, and of the
 * list's chapter (or of no chapter when the list has none).
 */
function findDatasheets(f: FactionIndex, name: string, chapter: string | null): Datasheet[] {
  const key = nameKey(name);
  const all = [...f.datasheets.values()];
  let hits = all.filter((d) => nameKey(d.name) === key);
  if (!hits.length) hits = all.filter((d) => key.startsWith(nameKey(d.name)) || nameKey(d.name).startsWith(key));
  const rank = (d: Datasheet) => {
    const c = datasheetChapter(d, f.chapters);
    return (d.isLegends ? 4 : 0) + (d.factionId === f.data.id ? 0 : 2) + (c && c !== chapter ? 1 : 0);
  };
  return [...hits].sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length);
}

/** The model type a text name means: exact first ("Seeker" isn't "Heartseeker"), then a near name. */
function matchPart<T>(items: T[], nameOf: (t: T) => string, name: string): T | undefined {
  return items.find((t) => itemKey(nameOf(t)) === itemKey(name)) ?? items.find((t) => partKeyMatches(nameOf(t), name));
}

/** Item tallies from the text, by item key. */
type Tally = Map<string, number>;

function tally(items: ParsedItem[]): Tally {
  const t: Tally = new Map();
  for (const it of items) t.set(itemKey(it.name), (t.get(itemKey(it.name)) ?? 0) + it.n);
  return t;
}

function gearTally(...gs: Gear[]): Tally {
  const t: Tally = new Map();
  for (const g of gs) for (const [k, v] of g) if (v.n > 0) t.set(k, (t.get(k) ?? 0) + v.n);
  return t;
}

/** Too small to add up to a real difference (distances under 1 count as a match). */
const NEAR_COST = 0.001;
const near = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.endsWith(b) || b.endsWith(a)));

/** Sum of differences between two tallies; a text name matches a near data name. */
function tallyDiff(want: Tally, have: Tally): number {
  const left = new Map(have);
  const unmatched: [string, number][] = [];
  let d = 0;
  // Exact names first, so "Pistol" isn't taken as "Plasma pistol"; then near names.
  for (const [k, n] of want) {
    if (!left.has(k)) {
      unmatched.push([k, n]);
      continue;
    }
    d += Math.abs(n - left.get(k)!);
    left.delete(k);
  }
  for (const [k, n] of unmatched) {
    const key = [...left.keys()].find((x) => near(x, k));
    const got = key ? left.get(key)! : 0;
    if (key) left.delete(key);
    // A near name costs a little, so a loadout with the exact item wins.
    d += Math.abs(n - got) + (key ? NEAR_COST : 0);
  }
  for (const n of left.values()) d += n;
  return d;
}

/** How far a unit's loadout is from the text: whole-unit totals, then per model type. */
function loadoutDistance(ds: Datasheet, unit: ListUnit, p: ParsedUnit): number {
  const lo = unitLoadout(ds, unit);
  const allText = tally([...p.gear, ...p.models.flatMap((m) => m.gear)]);
  let d = tallyDiff(allText, gearTally(lo.unitGear, ...lo.parts.map((x) => x.gear))) * 4;
  // Per model type only where the text lists that model's own gear (newer exports list it
  // after the model, not under it).
  for (const m of p.models.filter((x) => x.gear.length)) {
    const part = matchPart(lo.parts, (x) => x.name, m.name);
    if (part) d += tallyDiff(tally(m.gear), gearTally(part.gear));
  }
  return d + lo.problems.length * 100;
}

/**
 * Every wargear state one change away: one more or fewer of a choice, one taker moved to
 * another choice of the same option, or all eligible models taking a choice.
 */
function singleMoves(ds: Datasheet, unit: ListUnit, opts: WargearOption[]): Record<string, number[]>[] {
  const out: Record<string, number[]>[] = [];
  for (const o of opts) {
    const key = String(o.line);
    const cur = unit.wargear[key] ?? o.choices.map(() => 0);
    const max = optionMax(o, unitLoadout(ds, { ...unit, wargear: { ...unit.wargear, [key]: o.choices.map(() => 0) } }).parts, unit.models);
    const tries: number[][] = [];
    o.choices.forEach((_, i) => {
      const up = [...cur];
      up[i] = (up[i] ?? 0) + 1;
      tries.push(up);
      if ((cur[i] ?? 0) > 0) {
        const down = [...cur];
        down[i] = cur[i]! - 1;
        tries.push(down);
        o.choices.forEach((__, j) => {
          if (j === i) return;
          const mv = [...cur];
          mv[i] = cur[i]! - 1;
          mv[j] = (mv[j] ?? 0) + 1;
          tries.push(mv);
        });
      }
      if (Number.isFinite(max) && max > 0) tries.push(o.choices.map((__, j) => (j === i ? max : 0)));
    });
    for (const t of tries) {
      const wargear = { ...unit.wargear, [key]: t };
      if (t.every((n) => n === 0)) delete wargear[key];
      out.push(wargear);
    }
  }
  return out;
}

/**
 * Wargear choices that reproduce the text's loadout: start from the default and keep
 * the single change that brings the loadout closest, until none helps. When none does,
 * try moving one taker between options, then two changes together (e.g. a medic's choice
 * switched to one keeping the lasgun, so another model can take a plasma gun).
 */
function fitWargear(ds: Datasheet, unit: ListUnit, p: ParsedUnit): number {
  const opts = (ds.wargearOptions ?? []).filter((o): o is WargearOption => o.kind === 'choice');
  let best = loadoutDistance(ds, unit, p);
  for (let round = 0; round < 60 && best > 0; round++) {
    let bestMove: Record<string, number[]> | null = null;
    const consider = (wargear: Record<string, number[]>) => {
      const d = loadoutDistance(ds, { ...unit, wargear }, p);
      if (d < best) {
        best = d;
        bestMove = wargear;
      }
    };
    const firstMoves = singleMoves(ds, unit, opts);
    firstMoves.forEach(consider);
    // No single change helps: try moving one taker from one option to another (e.g. a
    // Scout from "shotgun" to "missile launcher", which are separate options).
    if (!bestMove) {
      for (const a of opts) {
        const ka = String(a.line);
        const ca = unit.wargear[ka];
        if (!ca) continue;
        ca.forEach((n, i) => {
          if (!n) return;
          for (const b of opts) {
            if (b === a) continue;
            const kb = String(b.line);
            const cb = unit.wargear[kb] ?? b.choices.map(() => 0);
            b.choices.forEach((_, j) => {
              const na = [...ca];
              na[i] = n - 1;
              const nb = [...cb];
              nb[j] = (nb[j] ?? 0) + 1;
              const wargear = { ...unit.wargear, [ka]: na, [kb]: nb };
              if (na.every((x) => x === 0)) delete wargear[ka];
              consider(wargear);
            });
          }
        });
      }
    }
    // Still nothing: two changes together, neither of which helps alone.
    if (!bestMove) for (const first of firstMoves) singleMoves(ds, { ...unit, wargear: first }, opts).forEach(consider);
    if (!bestMove) break;
    unit.wargear = bestMove;
  }
  return best;
}

/** Composition alternative whose model types best match the text's. */
function fitComposition(ds: Datasheet, models: number, p: ParsedUnit): number {
  const choices = compositionChoices(ds, models);
  if (choices.length <= 1 || !p.models.length) return choices[0] ?? 0;
  const score = (i: number) =>
    modelCounts(ds, i, models).reduce((s, c) => {
      const m = matchPart(p.models, (x) => x.name, c.name);
      return s + (m ? Math.abs(m.n - c.count) : c.count);
    }, 0);
  return [...choices].sort((a, b) => score(a) - score(b))[0]!;
}

/**
 * Names in "A, B, and C": known names are matched longest first, since some contain
 * "and" themselves; anything left over is split on commas and "and".
 */
export function splitNames(line: string, known: string[]): string[] {
  const out: string[] = [];
  let rest = clean(line);
  const sorted = known.map(clean).sort((a, b) => b.length - a.length);
  while (rest) {
    rest = rest.trim().replace(/^(?:,\s*)?(?:and\s+)?/i, '').trim();
    if (!rest) break;
    const hit = sorted.find((k) => rest.toLowerCase().startsWith(k.toLowerCase()) && /^(?:$|,|\s+and\b)/i.test(rest.slice(k.length)));
    if (hit) {
      out.push(hit);
      rest = rest.slice(hit.length);
      continue;
    }
    const m = /^(.+?)(?=,|\s+and\s+|$)/i.exec(rest)!;
    out.push(m[1]!.trim());
    rest = rest.slice(m[0].length);
  }
  return out;
}

interface BuiltUnit {
  unit: ListUnit;
  ds: Datasheet;
  sizeNote: string | null;
  /** Wargear distance left after fitting (0 = exact). */
  left: number;
  ours: number;
  /** 0 when wargear and points both match the text. */
  score: number;
  /** Other sizes with the same number of models, to try when this one doesn't match. */
  otherSizes: number[];
  /** Model lines in the text naming no model of this datasheet. */
  unknownModels: ParsedModel[];
}

/** A list unit for one datasheet from the text (not yet added to the list). */
function buildUnit(list: ArmyList, f: FactionIndex, ds: Datasheet, parsed: ParsedUnit, size?: number): BuiltUnit {
  // "• 4x Hastarii Fusilier" with no gear under it is a model of this datasheet, not gear.
  const names = ds.compositions.flat().map((c) => c.name);
  const isModel = (it: ParsedItem) => names.some((n) => itemKey(n) === itemKey(it.name)) && !ds.weapons.some((w) => itemKey(w.name) === itemKey(it.name));
  // Newer exports list a model's gear after it rather than under it: gear that follows a
  // model line belongs to that model; gear before any model line is the unit's.
  // In that layout a model line is followed straight away by its first item, so such a
  // line naming no weapon or wargear of the datasheet is a model under a name it lacks.
  const gearKeys = [...ds.weapons.map((w) => w.name.split(' - ')[0]!), ...namedItems(ds)].map(itemKey);
  const isGear = (it: ParsedItem) => gearKeys.some((k) => near(k, itemKey(it.name)));
  const newLayout = parsed.gear.some(isModel);
  const unitGear: ParsedItem[] = [];
  const extraModels: ParsedModel[] = [];
  for (const g of parsed.gear) {
    if (isModel(g) || (newLayout && g.lead && !isGear(g))) extraModels.push({ n: g.n, name: g.name, gear: [] });
    else (extraModels.at(-1)?.gear ?? unitGear).push(g);
  }
  const known = [ds.name, ...names, ...ds.models.map((m) => m.name)];
  const unknownModels = [...parsed.models, ...extraModels].filter((m) => !matchPart(known, (x) => x, m.name));
  // A model the datasheet doesn't have: its gear can't be checked per model type, so every
  // model's gear counts toward the whole unit only.
  const p: ParsedUnit = unknownModels.length
    ? {
        ...parsed,
        gear: [...unitGear, ...parsed.models.flatMap((m) => m.gear), ...extraModels.flatMap((m) => m.gear)],
        models: [...parsed.models, ...extraModels].map((m) => ({ ...m, gear: [] })),
      }
    : { ...parsed, gear: unitGear, models: [...parsed.models, ...extraModels] };

  const counted = p.models.reduce((s, m) => s + m.n, 0);
  const sizes = sizeChoices(ds, null);
  let models = counted || (sizes.includes(1) ? 1 : defaultSize(ds));
  let sizeNote: string | null = null;
  // Some sizes count only part of the unit (e.g. 3 Headtakers come with 3 wolves): take
  // the size whose models add up to the text's.
  const total = (s: number) =>
    (compositionChoices(ds, s).length ? compositionChoices(ds, s) : [0]).some((ci) => modelCounts(ds, ci, s).reduce((a, c) => a + c.count, 0) === counted);
  const fits = counted ? sizes.filter(total) : [];
  if (size != null) models = size;
  else if (fits.length) models = fits.includes(counted) ? counted : fits[0]!;
  else if (sizes.length && !sizes.includes(models)) {
    sizeNote = `${ds.name}: ${models} models isn't a size the data allows; using ${sizes[0]}.`;
    models = sizes[0]!;
  }
  const unit: ListUnit = {
    uid: newId(),
    datasheetId: ds.id,
    pointsLabel: null,
    models,
    compositionIndex: fitComposition(ds, models, p),
    enhancementId: null,
    attachedToUid: null,
    isWarlord: p.warlord,
    wargear: {},
  };
  if (p.enhancement) {
    const all = [...f.enhancements.values()].filter((e) => nameKey(e.name) === nameKey(p.enhancement!));
    const e = all.find((x) => list.detachmentIds.includes(x.detachmentId)) ?? all[0];
    if (e) unit.enhancementId = e.id;
  }
  const left = fitWargear(ds, unit, p);
  // Points count this copy, so price it as the next unit of the list.
  const withUnit = { ...list, units: [...list.units, unit] };
  // A pricing context (e.g. a different cost when led) whose cost matches the text.
  if (ds.points.length > 1 && parsed.points != null) {
    const ctx = ds.points.find((c) => unitPoints(withUnit, { ...unit, pointsLabel: c.label }, f).total === parsed.points);
    if (ctx) unit.pointsLabel = ctx.label;
  }
  const ours = unitPoints(withUnit, unit, f).total;
  const score = (left >= 1 ? 1 : 0) + (parsed.points != null && ours !== parsed.points ? 1 : 0) + (sizeNote ? 1 : 0);
  return { unit, ds, sizeNote, left, ours, score, otherSizes: size == null ? fits.filter((s) => s !== models) : [], unknownModels };
}

/** Turn a parsed list into an army list for this faction, noting anything that didn't match. */
export function buildImportedList(parsed: ParsedList, f: FactionIndex): ImportResult {
  const notes: string[] = [];
  const list = newList(f.data.id, parsed.name || f.data.name);
  const used = new Set<string>();

  // ---- header
  let detLine: string | null = null;
  for (const h of parsed.header) {
    const size = /^(.+?)\s*\(\s*([\d,]+)\s*Points?\s*\)$/i.exec(h);
    const bs = size && BATTLE_SIZES.find((b) => nameKey(b.name) === nameKey(size[1]!) || b.points === num(size[2]));
    if (bs) {
      list.battleSize = bs.points;
      used.add(h);
    } else if (/Detachment Points?\)?$/i.test(h)) {
      detLine = h;
      used.add(h);
    } else if (nameKey(h) === nameKey(f.data.name)) used.add(h);
    else {
      const ch = f.chapters.find((c) => nameKey(c) === nameKey(h));
      if (ch) {
        list.chapter = ch;
        used.add(h);
      }
    }
  }
  if (detLine) {
    const names = splitNames(
      detLine.replace(/\s*\(\s*\d+\s*Detachment Points?\s*\)\s*$/i, ''),
      f.matchedPlayDetachments.map((d) => d.name),
    );
    for (const n of names) {
      const d = f.matchedPlayDetachments.find((x) => nameKey(x.name) === nameKey(n));
      if (d) list.detachmentIds.push(d.id);
      else notes.push(`Detachment not found: ${n}.`);
    }
  }
  const dispositions = new Set(list.detachmentIds.flatMap((id) => f.detachments.get(id)?.dispositions ?? []));
  for (const h of parsed.header) {
    if (used.has(h)) continue;
    const d = [...dispositions].find((x) => nameKey(x) === nameKey(h));
    if (d && !list.disposition) list.disposition = d;
    else if ([...f.detachments.values()].some((x) => x.dispositions.some((y) => nameKey(y) === nameKey(h))))
      notes.push(`Force disposition ${h} isn't one the chosen detachments allow, so none is set.`);
    else notes.push(`Header line not recognised: ${h}.`);
  }

  // ---- units
  const groupBodyguard = new Map<number, ListUnit>();
  const groupLeaders = new Map<number, { unit: ListUnit; ds: Datasheet; role: string | null }[]>();
  for (const p of parsed.units) {
    const candidates = findDatasheets(f, p.name, list.chapter).slice(0, 4);
    if (!candidates.length) {
      notes.push(`Unit not found: ${p.name}.`);
      continue;
    }
    // Same-named datasheets: take the first whose wargear and points both match the text.
    let pick: BuiltUnit | null = null;
    tries: for (const ds of candidates) {
      const first = buildUnit(list, f, ds, p);
      for (const b of [first, ...first.otherSizes.map((s) => buildUnit(list, f, ds, p, s))]) {
        if (!pick || b.score < pick.score) pick = b;
        if (b.score === 0) break tries;
      }
    }
    const { unit, ds, sizeNote, left, ours, unknownModels } = pick!;
    list.units.push(unit);
    for (const m of unknownModels)
      notes.push(`${ds.name}: the datasheet has no model called "${m.name}" (${m.n}x in the text); its gear was matched against the whole unit.`);
    if (sizeNote) notes.push(sizeNote);
    if (p.enhancement && !unit.enhancementId) notes.push(`${ds.name}: enhancement not found: ${p.enhancement}.`);
    if (left >= 1) notes.push(`${ds.name}: wargear doesn't fully match the text; check it in the unit editor.`);
    if (p.points != null && ours !== p.points) notes.push(`${ds.name}: ${p.points} pts in the text, ${ours} pts here.`);

    if (p.group != null) {
      const role = p.role?.toLowerCase() ?? null;
      const isBodyguard = role === 'bodyguard' || (!role && !ds.isCharacter);
      if (isBodyguard) groupBodyguard.set(p.group, unit);
      else groupLeaders.set(p.group, [...(groupLeaders.get(p.group) ?? []), { unit, ds, role }]);
    }
  }
  for (const [g, leaders] of groupLeaders) {
    const b = groupBodyguard.get(g);
    if (!b) {
      notes.push(`Attached unit ${g}: no bodyguard unit found, so its Leaders aren't attached.`);
      continue;
    }
    for (const l of leaders) l.unit.attachedToUid = b.uid;
  }
  if (!list.units.length) notes.push('No units were recognised.');
  return { list, notes };
}
