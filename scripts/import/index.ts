/**
 * Import the CSV data extracts into the app's data format.
 *
 *   npm run import-data [-- --in <dir>] [--out <dir>]
 *
 * Reads   source-data/*.csv         (never committed; supply your own)
 * Writes  public/data/index.json, core.json, factions/<id>.json
 *         reports/data-report.md   (data-quality findings)
 */
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readSourceCsv, removeLinkMarkers, type ParsedTable, type Row } from './csv.ts';
import { sanitizeHtml, toPlainText, extractDatasheetSlugs } from './html.ts';
import { parseCosts } from './costs.ts';
import { classifyOption } from './options.ts';
import { parseComposition } from './composition.ts';
import { parseExtraLeaders, parseJoinsAlongside } from './leaders.ts';
import { applyDuplicateFootnotes, parseWargearOption } from './wargear.ts';
import { defaultLoadout, itemKey, weaponNameCheck } from '../../src/model/wargear.ts';
import { Report } from './report.ts';
import {
  DATA_FORMAT_VERSION,
  type AbilityDef, type CoreData, type DataIndex, type Datasheet,
  type DatasheetAbility, type Detachment, type Enhancement, type FactionData, type SourceInfo,
  type KeywordGrant, type Stratagem, type UnitRequirement, type WeaponProfile,
} from '../../src/shared/types.ts';
import { makeResolver, parseKeywordRules, type UnitRef } from './keywords.ts';

const root = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const argValue = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const inDir = resolve(root, argValue('--in') ?? 'source-data');
const outDir = resolve(root, argValue('--out') ?? 'public/data');
const reportPath = resolve(root, 'reports/data-report.md');

if (!existsSync(join(inDir, 'Datasheets.csv'))) {
  console.error(`No data extracts found in ${inDir}. See README for how to supply them.`);
  process.exit(1);
}

const report = new Report();
const tables = new Map<string, ParsedTable>();
const load = (name: string): Row[] => {
  const t = readSourceCsv(join(inDir, `${name}.csv`));
  tables.set(name, t);
  report.table(name, t);
  for (const row of t.rows)
    for (const [k, v] of Object.entries(row)) {
      const { text, removed } = removeLinkMarkers(v);
      if (!removed.length) continue;
      row[k] = text;
      report.note('Leftover link markers removed from rules text', `${name}.${k}: ${removed.join(', ')}`);
    }
  return t.rows;
};

// ---------- Load ----------
const factionsCsv = load('Factions');
const sourcesCsv = load('Source');
const lastUpdate = load('Last_update')[0]?.['last_update'] ?? '';
const datasheetsCsv = load('Datasheets');
const abilitiesCsv = load('Abilities');
const dsAbilities = load('Datasheets_abilities');
const dsDetAbilities = load('Datasheets_detachment_abilities');
const dsEnhancements = load('Datasheets_enhancements');
const dsKeywords = load('Datasheets_keywords');
const dsLeader = load('Datasheets_leader');
const dsModels = load('Datasheets_models');
const dsCosts = load('Datasheets_models_cost');
const dsOptions = load('Datasheets_options');
const dsStratagems = load('Datasheets_stratagems');
const dsComposition = load('Datasheets_unit_composition');
const dsWargear = load('Datasheets_wargear');
const detAbilitiesCsv = load('Detachment_abilities');
const detachmentsCsv = load('Detachments');
const chapterDp = load('Detachments_chapter_dp');
const enhancementsCsv = load('Enhancements');
const enhWargear = load('Enhancements_wargear');
const stratagemsCsv = load('Stratagems');

// ---------- Helpers ----------
const groupBy = (rows: Row[], key: string) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = r[key] ?? '';
    let list = m.get(k);
    if (!list) m.set(k, (list = []));
    list.push(r);
  }
  return m;
};
const num = (s: string | undefined) => Number.parseInt(s ?? '', 10) || 0;
const bool = (s: string | undefined) => (s ?? '').trim().toLowerCase() === 'true';
const str = (s: string | undefined) => (s ?? '').trim();
/** Strip Russian-language layout notes, e.g. "Special (правая колонка)". */
const cleanType = (s: string | undefined) => str(s).replace(/\s*\([^)]*[Ѐ-ӿ][^)]*\)/g, '').trim();
const normName = (s: string) => toPlainText(s).toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

const weapon = (r: Row): WeaponProfile => ({
  line: num(r['line']),
  lineInWargear: num(r['line_in_wargear']),
  name: toPlainText(r['name'] ?? ''),
  abilitiesHtml: sanitizeHtml(r['description'] ?? ''),
  range: str(r['range']),
  type: str(r['type']),
  A: str(r['A']),
  BS_WS: str(r['BS_WS']),
  S: str(r['S']),
  AP: str(r['AP']),
  D: str(r['D']),
  dice: str(r['dice']),
});

// ---------- Sources ----------
const sources: Record<string, SourceInfo> = {};
for (const r of sourcesCsv) {
  const name = toPlainText(r['name'] ?? '');
  sources[str(r['id'])] = {
    id: str(r['id']),
    name,
    type: str(r['type']),
    edition: str(r['edition']),
    version: str(r['version']),
    errataDate: str(r['errata_date']),
    isLegends: /warhammer legends/i.test(name),
  };
}

// ---------- Shared abilities ----------
const abilityDefs = new Map<string, AbilityDef>();
for (const r of abilitiesCsv) {
  const id = str(r['id']);
  if (!id) continue;
  abilityDefs.set(id, {
    id,
    name: toPlainText(r['name'] ?? ''),
    factionId: str(r['faction_id']),
    descriptionHtml: sanitizeHtml(r['description'] ?? ''),
  });
}

// ---------- Datasheets ----------
const isLegends = (r: Row) => sources[str(r['source_id'])]?.isLegends ?? false;
const abilitiesBy = groupBy(dsAbilities, 'datasheet_id');
const keywordsBy = groupBy(dsKeywords, 'datasheet_id');
const modelsBy = groupBy(dsModels, 'datasheet_id');
const costsBy = groupBy(dsCosts, 'datasheet_id');
const optionsBy = groupBy(dsOptions, 'datasheet_id');
const compBy = groupBy(dsComposition, 'datasheet_id');
const wargearBy = groupBy(dsWargear, 'datasheet_id');
const stratBy = groupBy(dsStratagems, 'datasheet_id');
const detAbBy = groupBy(dsDetAbilities, 'datasheet_id');
const enhBy = groupBy(dsEnhancements, 'datasheet_id');
const leadsBy = groupBy(dsLeader, 'leader_id');

const MUST_BE_WARLORD = /must (?:be|select this model as) your warlord/i;
/** "This model cannot be given Enhancements", "This unit cannot be given an enhancement, unless otherwise stated". */
const NO_ENHANCEMENTS = /\bthis (?:model|unit)\b[^.]*\bcannot be given (?:an? )?enhancements?\b/i;
const ATTACHED_UNIT = /can be attached to (?:an? |the )?(.+?)(?: units?)?, it can be attached to this unit instead/i;

const datasheets: Datasheet[] = [];
const datasheetsById = new Map<string, Datasheet>();
const datasheetsBySlug = new Map<string, Datasheet[]>();
const pendingAttached: { ds: Datasheet; targetName: string; text: string }[] = [];

for (const r of datasheetsCsv) {
  const id = str(r['id']);
  if (bool(r['virtual'])) {
    report.note('Skipped virtual datasheets', toPlainText(r['name'] ?? ''));
    continue;
  }
  const name = toPlainText(r['name'] ?? '');
  const factionId = str(r['faction_id']);
  const source = sources[str(r['source_id'])];
  if (!source) report.issue('Datasheets with unknown source_id', `${name} (${factionId}) source ${r['source_id']}`);
  const link = str(r['link']);
  const slug = link.split('/').filter(Boolean).pop() ?? '';

  const keywords = (keywordsBy.get(id) ?? []).map((k) => ({
    keyword: toPlainText(k['keyword'] ?? ''),
    model: toPlainText(k['model'] ?? ''),
    isFaction: bool(k['is_faction_keyword']),
  }));
  const hasKw = (kw: string) => keywords.some((k) => !k.isFaction && k.keyword.toLowerCase() === kw.toLowerCase());

  const abilities: DatasheetAbility[] = (abilitiesBy.get(id) ?? [])
    .map((a) => {
      const abilityId = str(a['ability_id']);
      const def = abilityId ? abilityDefs.get(abilityId) : undefined;
      if (abilityId && !def) report.issue('Datasheet abilities referencing unknown ability ids', `${name}: ${abilityId}`);
      return {
        line: num(a['line']),
        abilityId,
        name: toPlainText(a['name'] ?? '') || def?.name || '',
        descriptionHtml: sanitizeHtml(a['description'] ?? ''),
        type: cleanType(a['type']),
        parameter: toPlainText(a['parameter'] ?? ''),
        model: toPlainText(a['model'] ?? ''),
      };
    })
    .sort((a, b) => a.line - b.line);

  const { compositions, maxModels, notes: compositionNotes } = parseComposition(
    (compBy.get(id) ?? []).sort((a, b) => num(a['line']) - num(b['line'])).map((c) => ({
      line: num(c['line']),
      text: toPlainText(c['description'] ?? ''),
    })),
  );
  for (const n of compositionNotes) report.issue('Unparsed unit composition lines', `${name}: ${n}`);
  if (compositions.length > 1) report.note('Units with alternative compositions', `${name} (${factionId}): ${compositions.length} options`);

  const costs = parseCosts(
    (costsBy.get(id) ?? []).map((c) => ({ line: num(c['line']), description: c['description'] ?? '', cost: c['cost'] ?? '' })),
  );
  for (const u of costs.unparsed) report.issue('Unparsed points rows', `${name}: ${u}`);

  const options = (optionsBy.get(id) ?? [])
    .map((o) => ({ line: num(o['line']), html: sanitizeHtml(o['description'] ?? '') }))
    .sort((a, b) => a.line - b.line);
  for (const o of options) report.option(classifyOption(toPlainText(o.html)), `${name}: ${toPlainText(o.html)}`);
  const partNames = [...new Set(compositions.flat().map((c) => c.name))];
  const wargearOptions = options.map((o) => parseWargearOption(o.line, o.html, partNames));
  if (applyDuplicateFootnotes(wargearOptions) && !isLegends(r)) report.note('Duplicate-weapon footnotes applied to options', name);
  for (const w of wargearOptions) {
    report.wargear(w.kind, isLegends(r) ? 'legends' : 'current');
    if (w.kind === 'unparsed' && !isLegends(r)) report.issue('Wargear options not understood (shown as text only)', `${name}: ${toPlainText(w.html)}`);
  }

  const ds: Datasheet = {
    id,
    name,
    factionId,
    sourceId: str(r['source_id']),
    isLegends: source?.isLegends ?? false,
    role: toPlainText(r['role'] ?? ''),
    slug,
    isCharacter: hasKw('Character'),
    isEpicHero: hasKw('Epic Hero'),
    isBattleline: hasKw('Battleline'),
    isSupport: bool(r['is_support']),
    mustBeWarlord: abilities.some((a) => MUST_BE_WARLORD.test(toPlainText(a.descriptionHtml))),
    noEnhancementsRule: abilities.find((a) => NO_ENHANCEMENTS.test(toPlainText(a.descriptionHtml)))?.name || null,
    loadoutHtml: sanitizeHtml(r['loadout'] ?? ''),
    transportHtml: sanitizeHtml(r['transport'] ?? ''),
    leaderHeadHtml: sanitizeHtml(r['leader_head'] ?? ''),
    leaderFooterHtml: sanitizeHtml(r['leader_footer'] ?? ''),
    damaged: str(r['damaged_w'])
      ? { wounds: str(r['damaged_w']), descriptionHtml: sanitizeHtml(r['damaged_description'] ?? '') }
      : null,
    models: (modelsBy.get(id) ?? [])
      .map((m) => ({
        line: num(m['line']),
        name: toPlainText(m['name'] ?? ''),
        M: str(m['M']), T: str(m['T']), Sv: str(m['Sv']),
        invSv: str(m['inv_sv']), invSvDescription: toPlainText(m['inv_sv_descr'] ?? ''),
        W: str(m['W']), Ld: str(m['Ld']), OC: str(m['OC']),
        baseSize: str(m['base_size']), baseSizeDescription: toPlainText(m['base_size_descr'] ?? ''),
      }))
      .sort((a, b) => a.line - b.line),
    compositions,
    maxModels,
    compositionNotes,
    points: costs.points,
    wargearCosts: costs.wargearCosts,
    options,
    wargearOptions,
    weapons: (wargearBy.get(id) ?? []).map(weapon).sort((a, b) => a.line - b.line || a.lineInWargear - b.lineInWargear),
    abilities,
    keywords,
    leads: [...new Set((leadsBy.get(id) ?? []).map((l) => str(l['attached_id'])))],
    acceptsLeadersOf: [],
    joinsAlongside: parseJoinsAlongside(toPlainText(`${r['leader_head'] ?? ''} ${r['leader_footer'] ?? ''}`)),
    extraLeaders:
      parseExtraLeaders(toPlainText(r['loadout'] ?? '')) ??
      abilities.map((a) => parseExtraLeaders(toPlainText(a.descriptionHtml))).find((x) => x) ??
      null,
    enhancementIds: [...new Set((enhBy.get(id) ?? []).map((e) => str(e['enhancement_id'])))],
    detachmentAbilityIds: [...new Set((detAbBy.get(id) ?? []).map((e) => str(e['detachment_ability_id'])))],
    stratagemIds: [...new Set((stratBy.get(id) ?? []).map((e) => str(e['stratagem_id'])))],
  };

  for (const a of abilities) {
    if (a.name.toUpperCase() !== 'ATTACHED UNIT') continue;
    const text = toPlainText(a.descriptionHtml);
    const m = ATTACHED_UNIT.exec(text);
    if (m) pendingAttached.push({ ds, targetName: m[1]!, text });
    else report.issue('Unparsed ATTACHED UNIT rules', `${name}: ${text}`);
  }

  // Cross-checks against the source's role column
  const roleSaysEpic = /epic hero/i.test(ds.role);
  if (roleSaysEpic !== ds.isEpicHero) report.issue('Epic Hero keyword vs role mismatch', `${name} (${factionId}) role "${ds.role}"`);
  if (ds.points.length === 0) report.note(ds.isLegends ? 'Legends datasheets with no points' : 'Datasheets with no points', `${name} (${factionId})`);
  if (ds.isSupport && !ds.isCharacter) report.note('Support units without the Character keyword', `${name} (${factionId})`);
  if (ds.mustBeWarlord) report.note('Units that must be the Warlord', `${name} (${factionId})`);
  if (ds.joinsAlongside) report.note('Leaders that can join alongside another Leader', `${name} (${factionId}): ${ds.joinsAlongside.join(' / ')}`);
  if (ds.extraLeaders) report.note('Bodyguards that take extra Leaders', `${name} (${factionId}): ${JSON.stringify(ds.extraLeaders)}`);
  const leaderText = toPlainText(`${r['leader_head'] ?? ''} ${r['leader_footer'] ?? ''} ${r['loadout'] ?? ''}`);
  if (/even if [^.]*attached|Leader units attached/i.test(leaderText) && !ds.joinsAlongside && !ds.extraLeaders) {
    report.issue('Unparsed multi-Leader rules', `${name} (${factionId}): ${leaderText.slice(0, 200)}`);
  }

  // Accuracy check: what an option replaces should exist in the default loadout
  // (or be gained from another option, e.g. a weapon swapped in earlier).
  if (!ds.isLegends && ds.wargearOptions.length) {
    const maxSize = Math.max(1, ...ds.points.flatMap((p) => p.tiers.flatMap((t) => t.sizes.map((s) => s.maxModels))));
    const comps = ds.compositions.length ? ds.compositions.map((_, i) => i) : [0];
    const known = new Set<string>();
    for (const ci of comps) for (const p of defaultLoadout(ds, ci, maxSize)) for (const k of p.gear.keys()) known.add(k);
    for (const o of ds.wargearOptions) for (const c of o.choices) for (const it of c) known.add(itemKey(it.name));
    // Misspelt or misnamed items are given their weapon profile's name in the loadout; options may use either.
    for (const [from] of [...weaponNameCheck(ds).fixed, ...weaponNameCheck(ds).paired]) known.add(itemKey(from));
    for (const o of ds.wargearOptions) {
      if (o.kind !== 'choice') continue;
      // "Knives and Fists" is one item: re-join neighbours split on "and" when the joined name is known.
      for (let i = 0; i < o.replaces.length - 1; i++) {
        const a = o.replaces[i]!;
        const b = o.replaces[i + 1]!;
        const joined = `${a.name} and ${b.name}`;
        if (!known.has(itemKey(a.name)) || !known.has(itemKey(b.name))) {
          if (known.has(itemKey(joined))) {
            o.replaces.splice(i, 2, { n: a.n, name: joined });
            i--;
          }
        }
      }
      const missing = o.replaces.filter((r) => !known.has(itemKey(r.name)));
      if (missing.length && (o.replacesMode === 'all' || missing.length === o.replaces.length)) {
        report.issue(
          'Wargear options replacing items not in the loadout (applied as added gear)',
          `${name}: "${missing.map((r) => r.name).join(', ')}" — ${toPlainText(o.html).slice(0, 140)}`,
        );
        // Never let a data typo cause a false "not enough X" error: drop what we can't find.
        o.replaces = o.replaces.filter((r) => known.has(itemKey(r.name)));
      }
      if (o.target === null && !o.unitLevel && ds.compositions.flat().length > 1 && /^(the|1|one|up to)/i.test(toPlainText(o.html)) && !/model/i.test(toPlainText(o.html).split(/ can |'s /)[0] ?? '')) {
        report.issue('Wargear options whose model type was not matched', `${name}: ${toPlainText(o.html).slice(0, 140)}`);
      }
    }
  }

  // Loadout and option item names against the weapon profiles, which give the right spelling.
  const names = weaponNameCheck(ds);
  const tag = `${name} (${factionId}${ds.isLegends ? ', Legends' : ''})`;
  for (const [from, to] of names.fixed) report.note('Loadout names matched to a weapon profile despite their spelling', `${tag}: "${from}" → "${to}"`);
  for (const [from, to] of names.paired) report.note('Loadout names paired with the only weapon profile left (check these)', `${tag}: "${from}" → "${to}"`);
  if (names.unmatched.length && names.unused.length)
    report.issue(
      'Loadout items matching no weapon profile (a weapon named differently is left out of the calculators)',
      `${tag}: items ${names.unmatched.map((n) => `"${n}"`).join(', ')}; profiles no item names: ${names.unused.map((n) => `"${n}"`).join(', ')}`,
    );

  datasheets.push(ds);
  datasheetsById.set(id, ds);
  let bySlug = datasheetsBySlug.get(slug.toLowerCase());
  if (!bySlug) datasheetsBySlug.set(slug.toLowerCase(), (bySlug = []));
  bySlug.push(ds);
}

// Leader links must point at real datasheets
for (const ds of datasheets) {
  for (const target of ds.leads) {
    if (!datasheetsById.has(target)) report.issue('Leader links to unknown datasheets', `${ds.name} -> ${target}`);
  }
}

// "ATTACHED UNIT": this unit accepts any Leader that could join the named unit
for (const { ds, targetName, text } of pendingAttached) {
  const want = normName(targetName);
  const candidates = datasheets.filter((d) => d.id !== ds.id && normName(d.name) === want);
  const sameFaction = candidates.filter((d) => d.factionId === ds.factionId);
  const target = (sameFaction.length ? sameFaction : candidates)[0];
  if (!target) {
    report.issue('ATTACHED UNIT rules naming unknown units', `${ds.name} (${ds.factionId}): "${targetName}"`);
    continue;
  }
  ds.acceptsLeadersOf.push(target.id);
  if (/excluding|only|cannot/i.test(text.split(', it can be attached')[0] ?? '')) {
    report.note('ATTACHED UNIT rules with extra conditions (not yet enforced)', `${ds.name}: ${text}`);
  }
}

// ---------- Detachments ----------
const detRulesBy = groupBy(detAbilitiesCsv, 'detachment_id');
const dpBy = groupBy(chapterDp, 'detachment_id');
const detachmentsByFaction = new Map<string, Detachment[]>();
for (const r of detachmentsCsv) {
  const id = str(r['id']);
  const type = str(r['type']);
  const det: Detachment = {
    id,
    name: toPlainText(r['name'] ?? ''),
    legendHtml: sanitizeHtml(r['legend'] ?? ''),
    type,
    isBoardingActions: /boarding actions/i.test(type),
    dp: num(r['dp']),
    dpOverrides: (dpBy.get(id) ?? []).map((o) => ({ keyword: toPlainText(o['keyword'] ?? ''), dp: num(o['dp']) })),
    dispositions: str(r['force_disposition']).split(',').map((s) => s.trim()).filter(Boolean),
    rules: (detRulesBy.get(id) ?? []).map((a) => ({
      id: str(a['id']),
      name: toPlainText(a['name'] ?? ''),
      legendHtml: sanitizeHtml(a['legend'] ?? ''),
      descriptionHtml: sanitizeHtml(a['description'] ?? ''),
    })),
  };
  if (!det.isBoardingActions) {
    if (det.dp < 1 || det.dp > 3) report.issue('Detachments with unexpected DP', `${det.name} (${r['faction_id']}): ${r['dp']}`);
    if (det.dispositions.length === 0) report.issue('Detachments with no force disposition', `${det.name} (${r['faction_id']})`);
    if (det.dp === 3 && det.dispositions.length !== 2) report.note('3-DP detachments without exactly two dispositions', `${det.name}: ${det.dispositions.join(', ')}`);
  }
  const f = str(r['faction_id']);
  let list = detachmentsByFaction.get(f);
  if (!list) detachmentsByFaction.set(f, (list = []));
  list.push(det);
}
const allDispositions = new Map<string, number>();
for (const list of detachmentsByFaction.values())
  for (const d of list) for (const disp of d.dispositions) allDispositions.set(disp, (allDispositions.get(disp) ?? 0) + 1);

// Keyword grants in detachment rules.
const unitRef = (d: (typeof datasheets)[number]): UnitRef => ({
  id: d.id,
  name: d.name,
  keywords: d.keywords.map((k) => k.keyword),
  isEpicHero: d.isEpicHero,
  maxWounds: Math.max(0, ...d.models.map((m) => Number(m.W) || 0)),
});
const allUnits = datasheets.filter((d) => !d.isLegends).map(unitRef);
// Another faction's units, for rules that name them ("Heretic Astartes units ...").
const resolveAnyUnits = makeResolver(allUnits);
for (const [fid, dets] of detachmentsByFaction) {
  const units: UnitRef[] = datasheets.filter((d) => d.factionId === fid).map(unitRef);
  const resolveUnits = makeResolver(units);
  const nameOf = (id: string) => allUnits.find((u) => u.id === id)?.name ?? units.find((u) => u.id === id)?.name ?? id;
  for (const d of dets) {
    if (d.isBoardingActions) continue;
    const grants: KeywordGrant[] = [];
    const requirements: UnitRequirement[] = [];
    for (const rule of d.rules) {
      const parsed = parseKeywordRules(toPlainText(rule.descriptionHtml), resolveUnits, [...units, ...allUnits], resolveAnyUnits);
      for (const g of parsed.grants) grants.push({ ...g, id: `${d.id}:${grants.length}`, rule: rule.name });
      for (const r of parsed.requirements) requirements.push({ ...r, rule: rule.name });
      for (const u of parsed.unresolved) report.issue('Keyword grants naming units not found', `${d.name} (${fid}): ${u}`);
    }
    if (grants.length) d.keywordGrants = grants;
    if (requirements.length) d.unitRequirements = requirements;
    for (const g of grants) {
      const pick = g.choose ? (g.choose.max == null ? 'any number' : g.choose.min === g.choose.max ? `exactly ${g.choose.max}` : `up to ${g.choose.max}`) : '';
      const when = g.warlord ? ` if the Warlord is ${g.warlord.text}` : g.choose ? ` (player picks ${pick})` : '';
      report.note('Keyword grants (from detachment rules)', `${d.name} (${fid}): ${g.keyword} for ${g.targets}${when} → ${g.datasheetIds.map(nameOf).join(', ')}`);
    }
    for (const r of requirements) report.note('Unit requirements (from detachment rules)', `${d.name} (${fid}): ${r.text}`);
  }
}

// ---------- Enhancements ----------
const enhDatasheets = groupBy(dsEnhancements, 'enhancement_id');
const enhWeapons = groupBy(enhWargear, 'enhancement_id');
const enhancementsByFaction = new Map<string, Enhancement[]>();
for (const r of enhancementsCsv) {
  const id = str(r['id']);
  if (!id) continue;
  const supportLeader = r['support_leader'] ?? '';
  const grantsLeaderOf: string[] = [];
  for (const slug of extractDatasheetSlugs(supportLeader)) {
    const hits = datasheetsBySlug.get(slug.toLowerCase());
    if (hits?.length) grantsLeaderOf.push(...hits.map((h) => h.id));
    else report.issue('Enhancement leader grants naming unknown units', `${toPlainText(r['name'] ?? '')}: ${slug}`);
  }
  const name = toPlainText(r['name'] ?? '');
  const isUpgrade = bool(r['upgrade']);
  const descriptionHtml = sanitizeHtml(r['description'] ?? '');
  const eligibleDatasheetIds = [...new Set((enhDatasheets.get(id) ?? []).map((e) => str(e['datasheet_id'])))];

  // "<Unit name> unit only" / "<Unit name> models only" names an Epic Hero outright.
  const restriction = normName(/^(.+?)\s+(?:units?|models?)\s+only\b/i.exec(toPlainText(descriptionHtml))?.[1] ?? '');
  const epicHeroes = eligibleDatasheetIds.map((d) => datasheetsById.get(d)).filter((d) => d?.isEpicHero) as Datasheet[];
  const epicHeroExceptionIds = epicHeroes.filter((d) => restriction === normName(d.name)).map((d) => d.id);
  const namedDatasheetIds = restriction ? eligibleDatasheetIds.filter((d) => normName(datasheetsById.get(d)?.name ?? '') === restriction) : [];

  const enh: Enhancement = {
    id,
    name,
    cost: num(r['cost']),
    detachmentId: str(r['detachment_id']),
    detachmentName: toPlainText(r['detachment'] ?? ''),
    isUpgrade,
    maxPerArmy: isUpgrade && !/one per army/i.test(name) ? 3 : 1,
    legendHtml: sanitizeHtml(r['legend'] ?? ''),
    descriptionHtml,
    eligibleDatasheetIds,
    epicHeroExceptionIds,
    namedDatasheetIds,
    grantsLeaderOf: [...new Set(grantsLeaderOf)],
    weapons: (enhWeapons.get(id) ?? []).map(weapon),
  };
  if (!enh.detachmentId) report.issue('Enhancements with no detachment', `${enh.name} (${r['faction_id']})`);
  if (enh.eligibleDatasheetIds.length === 0) report.issue('Enhancements no datasheet can take', `${enh.name} (${r['faction_id']}, ${enh.detachmentName})`);
  for (const d of epicHeroes) {
    const allowed = epicHeroExceptionIds.includes(d.id);
    report.note(
      allowed ? 'Epic Hero enhancement exceptions (named in the text, allowed)' : 'Epic Heroes listed as eligible by keyword only (blocked)',
      `${enh.name} [${enh.detachmentName}] -> ${d.name}`,
    );
  }
  for (const d of eligibleDatasheetIds.map((x) => datasheetsById.get(x)).filter((x) => x?.noEnhancementsRule) as Datasheet[]) {
    report.note(
      namedDatasheetIds.includes(d.id) ? 'No-enhancement units named in the text (allowed)' : 'No-enhancement units listed as eligible (blocked)',
      `${enh.name} [${enh.detachmentName}] -> ${d.name} (${d.noEnhancementsRule})`,
    );
  }
  if (isUpgrade && enh.eligibleDatasheetIds.some((d) => datasheetsById.get(d)?.isCharacter)) {
    report.note('Upgrades that Characters can take', `${enh.name} (${r['faction_id']})`);
  }
  const f = str(r['faction_id']);
  let list = enhancementsByFaction.get(f);
  if (!list) enhancementsByFaction.set(f, (list = []));
  list.push(enh);
}

// ---------- Stratagems ----------
const stratagemsByFaction = new Map<string, Stratagem[]>();
for (const r of stratagemsCsv) {
  const id = str(r['id']);
  if (!id) continue;
  const s: Stratagem = {
    id,
    name: toPlainText(r['name'] ?? ''),
    factionId: str(r['faction_id']),
    type: toPlainText(r['type'] ?? ''),
    cpCost: str(r['cp_cost']),
    legendHtml: sanitizeHtml(r['legend'] ?? ''),
    turn: toPlainText(r['turn'] ?? ''),
    phase: toPlainText(r['phase'] ?? ''),
    detachmentId: str(r['detachment_id']),
    detachmentName: toPlainText(r['detachment'] ?? ''),
    descriptionHtml: sanitizeHtml(r['description'] ?? ''),
  };
  let list = stratagemsByFaction.get(s.factionId);
  if (!list) stratagemsByFaction.set(s.factionId, (list = []));
  list.push(s);
}

// ---------- Chapter detachments (Space Marines) ----------
// No chapter field in the data: a detachment belongs to a chapter when its rules,
// stratagems and enhancements mention exactly one chapter keyword.
{
  const fid = 'SM';
  const base = new Set(['adeptus astartes', 'agents of the imperium']);
  const chapterNames = [
    ...new Set(
      datasheets
        .filter((d) => d.factionId === fid)
        .flatMap((d) => d.keywords.filter((k) => k.isFaction && k.keyword && !base.has(k.keyword.toLowerCase())).map((k) => k.keyword)),
    ),
  ];
  const strats = stratagemsByFaction.get(fid) ?? [];
  const enh = enhancementsByFaction.get(fid) ?? [];
  for (const d of detachmentsByFaction.get(fid) ?? []) {
    if (d.isBoardingActions) continue;
    const text = toPlainText(
      [
        d.legendHtml,
        ...d.rules.map((r) => r.descriptionHtml),
        ...strats.filter((s) => s.detachmentId === d.id).map((s) => s.descriptionHtml),
        ...enh.filter((e) => e.detachmentId === d.id).map((e) => e.descriptionHtml),
      ].join(' '),
    ).toLowerCase();
    const mentioned = chapterNames.filter((c) => text.includes(c.toLowerCase()));
    d.chapter = mentioned.length === 1 ? mentioned[0]! : null;
    if (d.chapter) report.note('Chapter detachments (from rules text)', `${d.name}: ${d.chapter}`);
  }
}

// ---------- Write ----------
rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, 'factions'), { recursive: true });
const write = (file: string, data: unknown) => writeFileSync(join(outDir, file), JSON.stringify(data));

const index: DataIndex = {
  formatVersion: DATA_FORMAT_VERSION,
  generatedAt: new Date().toISOString(),
  sourceUpdated: lastUpdate,
  factions: [],
};

const knownFactions = new Set(factionsCsv.map((f) => str(f['id'])));
for (const f of new Set(datasheets.map((d) => d.factionId))) {
  if (!knownFactions.has(f)) report.issue('Datasheets with factions missing from Factions.csv', f);
}

for (const fr of factionsCsv) {
  const fid = str(fr['id']);
  const fDatasheets = datasheets.filter((d) => d.factionId === fid);
  const abilities: Record<string, AbilityDef> = {};
  for (const d of fDatasheets)
    for (const a of d.abilities) {
      const def = a.abilityId ? abilityDefs.get(a.abilityId) : undefined;
      if (def) abilities[def.id] = def;
    }
  const usedSources: Record<string, SourceInfo> = {};
  for (const d of fDatasheets) {
    const s = sources[d.sourceId];
    if (s) usedSources[s.id] = s;
  }
  const faction: FactionData = {
    formatVersion: DATA_FORMAT_VERSION,
    id: fid,
    name: toPlainText(fr['name'] ?? ''),
    sources: usedSources,
    datasheets: fDatasheets,
    detachments: detachmentsByFaction.get(fid) ?? [],
    enhancements: enhancementsByFaction.get(fid) ?? [],
    stratagems: stratagemsByFaction.get(fid) ?? [],
    abilities,
  };
  write(`factions/${fid}.json`, faction);
  index.factions.push({
    id: fid,
    name: faction.name,
    datasheetCount: fDatasheets.length,
    legendsDatasheetCount: fDatasheets.filter((d) => d.isLegends).length,
    detachmentCount: faction.detachments.filter((d) => !d.isBoardingActions).length,
  });
}
index.factions.sort((a, b) => a.name.localeCompare(b.name));

const core: CoreData = {
  formatVersion: DATA_FORMAT_VERSION,
  abilities: Object.fromEntries([...abilityDefs].filter(([, a]) => !a.factionId)),
  stratagems: stratagemsByFaction.get('') ?? [],
};
write('core.json', core);
write('index.json', index);

// ---------- Report ----------
report.summary({
  'Source export date': lastUpdate,
  Factions: String(index.factions.length),
  Datasheets: `${datasheets.length} (${datasheets.filter((d) => d.isLegends).length} Legends)`,
  'Detachments (matched play)': String([...detachmentsByFaction.values()].flat().filter((d) => !d.isBoardingActions).length),
  'Detachments (Boarding Actions, hidden)': String([...detachmentsByFaction.values()].flat().filter((d) => d.isBoardingActions).length),
  Enhancements: String([...enhancementsByFaction.values()].flat().length),
  Stratagems: String(stratagemsCsv.length),
  'Force dispositions': [...allDispositions].map(([k, v]) => `${k} (${v})`).join(', '),
  'Support units': String(datasheets.filter((d) => d.isSupport).length),
  'Units with tiered (repeat-copy) pricing': String(datasheets.filter((d) => d.points.some((p) => p.tiers.length > 1)).length),
  'Units with per-item wargear costs': String(datasheets.filter((d) => d.wargearCosts.length > 0).length),
  'Wargear options': report.wargearSummary(),
  'Units with multiple pricing contexts': String(datasheets.filter((d) => d.points.length > 1).length),
});
mkdirSync(resolve(root, 'reports'), { recursive: true });
writeFileSync(reportPath, report.render());

console.log(`Imported ${datasheets.length} datasheets across ${index.factions.length} factions -> ${outDir}`);
console.log(`Data report: ${reportPath}`);
console.log(report.consoleSummary());
