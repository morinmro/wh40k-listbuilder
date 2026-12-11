import type { ArmyList, ListUnit } from './list.ts';
import type { Datasheet } from '../shared/types.ts';
import {
  AGENT_LIMITS, PACT_GODS, PACT_POINTS, agentCategory, datasheetHasKeyword, isArmiger, isTitanic, isWarDog,
  type AllyRule, type AllyRuleId,
} from './allies.ts';
import { battleSize, DP_HARD_CAP } from './list.ts';
import { datasheetChapter, type FactionIndex } from './faction.ts';
import { detachmentChapter, listChapterAllies } from './chapters.ts';
import { copyLimit, detachmentRuleProblems } from './detachmentRules.ts';
import { listPoints, unitPoints, sizeChoices } from './points.ts';
import { unitLoadout } from './wargear.ts';
import { inactiveBattleline, listGrants, titleCase, unitKeywords } from './keywords.ts';
import { unitKeywordChoice } from './extraKeywords.ts';
import {
  attachedLeaders, availableDispositions, canLead, combinedUnit, dpTotal, enhancementCopies,
  enhancementFits, leaderSetProblem, selectedDetachments,
} from './rules.ts';

export type Severity = 'error' | 'warning';

export interface Issue {
  severity: Severity;
  code: string;
  message: string;
  /** The unit the issue is about, if any. */
  unitUid?: string;
}

/** Check a list against the matched-play rules. Problems are reported, never fixed. */
export function validateList(list: ArmyList, f: FactionIndex): Issue[] {
  const issues: Issue[] = [];
  const add = (severity: Severity, code: string, message: string, unitUid?: string) =>
    issues.push({ severity, code, message, ...(unitUid ? { unitUid } : {}) });
  const size = battleSize(list.battleSize);
  const nameOf = (uid: string) => {
    const u = list.units.find((x) => x.uid === uid);
    return (u && f.datasheets.get(u.datasheetId)?.name) ?? 'Unknown unit';
  };

  // ----- Points -----
  const points = listPoints(list, f);
  if (points > size.points) add('error', 'points-over', `List is ${points} pts, over the ${size.points} pt limit by ${points - size.points}.`);

  // ----- Detachments -----
  const dets = selectedDetachments(list, f);
  const dp = dpTotal(list, f);
  if (dets.length === 0) add('error', 'no-detachment', 'Choose at least one detachment.');
  for (const d of dets) if (d.isBoardingActions) add('error', 'boarding-actions', `${d.name} is a Boarding Actions detachment, not matched play.`);
  for (const d of dets) {
    const dc = detachmentChapter(d, f.chapters);
    if (!dc || dc === list.chapter) continue;
    add(
      'error',
      'chapter-detachment',
      list.chapter
        ? `${d.name} is a ${dc} detachment, but this army is ${list.chapter}.`
        : `${d.name} is a ${dc} detachment: choose ${dc} as your chapter.`,
    );
  }
  if (dp > DP_HARD_CAP) {
    add('error', 'dp-over', `Detachments cost ${dp} DP; no army can exceed ${DP_HARD_CAP} DP.`);
  } else if (dp > size.maxDp && !(size.singleDetachmentMayExceed && dets.length === 1)) {
    add('error', 'dp-over', `Detachments cost ${dp} DP; ${size.name} allows ${size.maxDp} DP${size.singleDetachmentMayExceed ? ' (unless you take a single detachment)' : ''}.`);
  }

  // ----- Disposition -----
  const dispositions = availableDispositions(list, f);
  if (!list.disposition) {
    if (dets.length) add('error', 'no-disposition', 'Choose a force disposition.');
  } else if (!dispositions.includes(list.disposition)) {
    add('error', 'bad-disposition', `None of your detachments allow the ${list.disposition} disposition.`);
  }

  const grants = listGrants(list, f);
  const kwOf = (u: ListUnit) => {
    const ds = f.datasheets.get(u.datasheetId);
    return ds ? unitKeywords(grants, ds, u) : null;
  };

  // ----- Units: datasheet copies -----
  const byDatasheet = new Map<string, number>();
  for (const u of list.units) byDatasheet.set(u.datasheetId, (byDatasheet.get(u.datasheetId) ?? 0) + 1);
  for (const [id, n] of byDatasheet) {
    const ds = f.datasheets.get(id);
    if (!ds) continue;
    const { limit, extra, cap } = copyLimit(list, f, grants, ds);
    if (n > limit) {
      const inactive = inactiveBattleline(grants, ds);
      const why = ds.isEpicHero
        ? 'Epic Heroes are unique'
        : extra != null && limit === extra
          ? `limit is ${extra} with your detachment`
          : cap != null && limit === cap
            ? `its datasheet allows ${cap}`
          : limit === 6
          ? 'Battleline limit is 6'
          : inactive && n <= 6
            ? `limit is 3 (Battleline from ${inactive.detachment.name} ${inactive.reason})`
            : 'limit is 3';
      add('error', 'too-many-copies', `${n} × ${ds.name}: ${why}.`);
    }
  }

  // ----- Per unit -----
  const chapterOf = (dsId: string) => {
    const ds = f.datasheets.get(dsId);
    return ds ? datasheetChapter(ds, f.chapters) : null;
  };
  // Other chapters a detachment lets the army include (e.g. Deathwatch units in any chapter's army).
  const chapterAllies = listChapterAllies(list, f);
  const allyChapter = (c: string | null) => !!c && chapterAllies.some((a) => a.chapter === c);
  for (const u of list.units) {
    const ds = f.datasheets.get(u.datasheetId);
    if (!ds) {
      add('error', 'unknown-datasheet', 'A unit in this list no longer exists in the data.', u.uid);
      continue;
    }
    const pts = unitPoints(list, u, f);
    if (ds.points.length === 0) add('warning', 'no-points', `${ds.name} has no points value in the data.`, u.uid);
    else if (pts.base === null) add('error', 'bad-size', `${ds.name}: ${u.models} models isn't a legal size (${sizeChoices(ds, u.pointsLabel).join(', ')}).`, u.uid);

    for (const p of unitLoadout(ds, u).problems) add('error', 'wargear', `${ds.name}: ${p}`, u.uid);

    if (f.chapters.length) {
      const c = chapterOf(u.datasheetId);
      if (c && list.chapter && c !== list.chapter && !allyChapter(c)) add('error', 'wrong-chapter', `${ds.name} is ${c}, but this army is ${list.chapter}.`, u.uid);
    }

    // Enhancements
    if (u.enhancementId) {
      const e = f.enhancements.get(u.enhancementId);
      if (!e) add('error', 'unknown-enhancement', `${ds.name}'s enhancement no longer exists in the data.`, u.uid);
      else {
        const label = e.isUpgrade ? 'upgrade' : 'enhancement';
        if (!list.detachmentIds.includes(e.detachmentId)) add('error', 'enhancement-detachment', `${e.name} needs the ${e.detachmentName} detachment.`, u.uid);
        if (ds.isEpicHero && !e.epicHeroExceptionIds.includes(ds.id)) add('error', 'enhancement-epic-hero', `${ds.name} is an Epic Hero and can't take ${e.name}.`, u.uid);
        else if (ds.noEnhancementsRule && !(e.namedDatasheetIds ?? []).includes(ds.id))
          add('error', 'enhancement-banned', `${ds.name} can't be given ${label}s (${ds.noEnhancementsRule}).`, u.uid);
        else if (!enhancementFits(ds, e)) add('error', 'enhancement-ineligible', `${ds.name} can't take the ${label} ${e.name}.`, u.uid);
      }
    }

    // Leaders
    if (u.attachedToUid) {
      const b = list.units.find((x) => x.uid === u.attachedToUid);
      const bds = b && f.datasheets.get(b.datasheetId);
      if (!b || !bds) add('error', 'leader-missing-bodyguard', `${ds.name} is attached to a unit that's no longer in the list.`, u.uid);
      else {
        if (!canLead(u, bds, f)) add('error', 'leader-ineligible', `${ds.name} can't lead ${bds.name}.`, u.uid);
        if (b.attachedToUid) add('error', 'leader-chain', `${ds.name} is attached to ${bds.name}, which is itself attached to another unit.`, u.uid);
        if (attachedLeaders(list, u.uid).length) add('error', 'leader-is-bodyguard', `${ds.name} has leaders attached but is also attached to ${bds.name}.`, u.uid);
      }
    }
  }

  // Bodyguard slots: one Leader and one Support Leader, plus datasheet exceptions
  for (const b of list.units) {
    const leaders = attachedLeaders(list, b.uid);
    if (leaders.length === 0) continue;
    const slotProblem = leaderSetProblem(f, b, leaders);
    if (slotProblem) add('error', 'leader-slots', `${nameOf(b.uid)}: ${slotProblem}`, b.uid);

    const withEnh = combinedUnit(list, b).filter((u) => u.enhancementId);
    if (withEnh.length > 1)
      add('error', 'combined-enhancements', `${nameOf(b.uid)} and its leaders have ${withEnh.length} enhancements/upgrades; a combined unit can have only 1.`, b.uid);
  }

  // Enhancement copies across the army
  const enhIds = new Set(list.units.map((u) => u.enhancementId).filter((x): x is string => !!x));
  for (const id of enhIds) {
    const e = f.enhancements.get(id);
    const n = enhancementCopies(list, id);
    if (e && n > e.maxPerArmy) add('error', 'enhancement-copies', `${e.name} is taken ${n} times (max ${e.maxPerArmy}).`);
  }

  // Chapter mixing when no chapter is chosen
  if (f.chapters.length && !list.chapter) {
    const used = new Set(list.units.map((u) => chapterOf(u.datasheetId)).filter((c): c is string => !!c && !allyChapter(c)));
    if (used.size > 1) add('error', 'mixed-chapters', `Units from several chapters (${[...used].join(', ')}). Choose one chapter.`);
  }

  for (const a of chapterAllies) {
    const units = list.units.filter((u) => chapterOf(u.datasheetId) === a.chapter);
    const total = units.reduce((s, u) => s + unitPoints(list, u, f).total, 0);
    if (a.maxPoints != null && total > a.maxPoints)
      add('error', 'chapter-allies-points', `${a.detachment}: ${a.chapter} units cost ${total} pts together; at most ${a.maxPoints}.`);
    if (a.noWarlord)
      for (const u of units)
        if (u.isWarlord) add('error', 'chapter-allies-warlord', `${a.detachment}: a ${a.chapter} model can't be your Warlord.`, u.uid);
  }

  // ----- Allies -----
  validateAllies(list, f, add);
  // Detachment list-building rules (allies they bring, copy limits, enhancement limits) and the Warlord rule.
  for (const p of detachmentRuleProblems(list, f, (uid) => {
    const u = list.units.find((x) => x.uid === uid);
    return u ? unitPoints(list, u, f).total : 0;
  }))
    add(p.severity, p.code, p.message, p.unitUid);

  // ----- Keyword grants the player picks units for, and unit requirements -----
  for (const s of grants) {
    const c = s.grant.choose;
    if (!c) continue;
    const picked = list.units.filter((u) => u.keywordPicks?.includes(s.grant.id) && s.grant.datasheetIds.includes(u.datasheetId));
    const what = `${s.detachment.name}: ${titleCase(s.grant.targets)} units chosen to gain ${s.grant.keyword}`;
    if (c.max != null && c.min === c.max && picked.length !== c.max) add('error', 'keyword-picks', `${what}: choose exactly ${c.max} (${picked.length} chosen).`);
    else if (c.max != null && picked.length > c.max) add('error', 'keyword-picks', `${what}: at most ${c.max} (${picked.length} chosen).`);
    else if (picked.length < c.min) add('error', 'keyword-picks', `${what}: at least ${c.min} (${picked.length} chosen).`);
  }
  for (const d of dets)
    for (const r of d.unitRequirements ?? []) {
      const n = list.units.filter((u) => r.datasheetIds.includes(u.datasheetId)).length;
      if (n < r.min) add('error', 'unit-requirement', `${d.name}: ${r.text.replace(/.$/, '')} (you have ${n}).`);
    }
  // Enhancements from a detachment that makes chosen units Characters need a chosen unit.
  for (const u of list.units) {
    const e = u.enhancementId ? f.enhancements.get(u.enhancementId) : undefined;
    const ds = f.datasheets.get(u.datasheetId);
    if (!e || !ds || e.isUpgrade || kwOf(u)?.isCharacter) continue;
    const pick = grants.find((s) => s.detachment.id === e.detachmentId && s.grant.choose && s.grant.keyword === 'Character' && s.grant.datasheetIds.includes(ds.id));
    if (pick) add('error', 'enhancement-needs-character', `${ds.name} must be chosen to gain Character (${pick.detachment.name}) to take ${e.name}.`, u.uid);
  }

  // A keyword that must be picked when the unit is added: by its datasheet (a Daemonic Allegiance)
  // or by a detachment rule (Marks of Chaos).
  for (const u of list.units) {
    const ds = f.datasheets.get(u.datasheetId);
    const choice = ds && unitKeywordChoice(list, f, u);
    if (choice && !(u.keywordChoice && choice.options.includes(u.keywordChoice)))
      add('error', 'keyword-choice', `${ds.name}: choose its ${choice.label} keyword (${choice.options.join(', ')}).`, u.uid);
  }

  // ----- Warlord -----
  const warlords = list.units.filter((u) => u.isWarlord);
  const forced = list.units.filter((u) => f.datasheets.get(u.datasheetId)?.mustBeWarlord);
  if (list.units.length === 0) {
    add('error', 'no-units', 'Add units to your army.');
    add('error', 'no-warlord', 'Your army needs a Warlord: add a Character and mark it as Warlord.');
  } else if (warlords.length === 0) {
    const hasCharacter = list.units.some((u) => kwOf(u)?.isCharacter);
    add('error', 'no-warlord', hasCharacter ? 'Choose a Warlord.' : 'Your army needs a Warlord: add a Character and mark it as Warlord.');
  }
  if (warlords.length > 1) add('error', 'many-warlords', `${warlords.length} units are marked Warlord; choose one.`);
  for (const w of warlords) {
    const ds = f.datasheets.get(w.datasheetId);
    if (ds && !kwOf(w)?.isCharacter) add('error', 'warlord-not-character', `${ds.name} isn't a Character, so it can't be your Warlord.`, w.uid);
  }
  // Units that "must be your Warlord": several may be taken, but one of them must be the Warlord.
  if (forced.length && !forced.some((u) => u.isWarlord)) {
    const names = [...new Set(forced.map((u) => nameOf(u.uid)))];
    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
    add('error', 'forced-warlord', `${who} must be your Warlord.`, forced.length === 1 ? forced[0]!.uid : undefined);
  }

  return issues;
}

type AddIssue = (severity: Severity, code: string, message: string, unitUid?: string) => void;

/** Checks for units included through an ally rule (see model/allies.ts). */
function validateAllies(list: ArmyList, f: FactionIndex, add: AddIssue): void {
  const byRule = new Map<AllyRuleId, { rule: AllyRule; units: { u: ListUnit; ds: Datasheet }[] }>();
  for (const u of list.units) {
    const ds = f.datasheets.get(u.datasheetId);
    const rule = ds ? f.allyRuleOf(ds) : null;
    if (!ds || !rule) continue;
    let entry = byRule.get(rule.id);
    if (!entry) byRule.set(rule.id, (entry = { rule, units: [] }));
    entry.units.push({ u, ds });
  }
  if (!byRule.size) return;
  const allUnits = list.units.map((u) => f.datasheets.get(u.datasheetId)).filter((d): d is Datasheet => !!d);

  for (const { rule, units } of byRule.values()) {
    // Every other model in the army needs the rule's keyword (the allies it brings in
    // don't: daemons included through the Pact aren't Heretic Astartes themselves).
    const brought = new Set(units.map(({ ds }) => ds.id));
    const lacking = [...new Set(allUnits.filter((d) => !brought.has(d.id) && !rule.requires.some((kw) => datasheetHasKeyword(d, kw))).map((d) => d.name))];
    if (lacking.length) {
      const kws = rule.requires.map((k) => k.toUpperCase()).join(' or ');
      add('error', 'ally-keyword', `${rule.name} need every model in your army to have the ${kws} keyword; ${lacking.slice(0, 3).join(', ')}${lacking.length > 3 ? '…' : ''} ${lacking.length === 1 ? "doesn't" : "don't"}.`);
    }

    if (rule.noWarlordOrEnhancements) {
      for (const { u, ds } of units) {
        if (u.isWarlord) add('error', 'ally-warlord', `${ds.name} is included through ${rule.name}, so it can't be your Warlord.`, u.uid);
        if (u.enhancementId) add('error', 'ally-enhancement', `${ds.name} is included through ${rule.name}, so it can't take an enhancement.`, u.uid);
      }
    }

    switch (rule.id) {
      case 'agents': {
        const limits = AGENT_LIMITS[list.battleSize] ?? AGENT_LIMITS[2000]!;
        for (const cat of ['Retinue', 'Character', 'Requisitioned'] as const) {
          const n = units.filter(({ ds }) => agentCategory(ds) === cat).length;
          if (n > limits[cat]) add('error', 'ally-agents', `Assigned Agents: ${n} ${cat} units; ${battleSize(list.battleSize).name} allows ${limits[cat]}.`);
        }
        for (const { u, ds } of units) {
          if (agentCategory(ds) === 'Dedicated Transport') {
            add('warning', 'ally-agent-transport', `${ds.name} (Assigned Agent) must start the battle with a unit embarked, or it counts as destroyed.`, u.uid);
          }
        }
        break;
      }
      case 'freeblades':
      case 'dreadblades': {
        const small = rule.id === 'freeblades' ? isArmiger : isWarDog;
        const smallName = rule.id === 'freeblades' ? 'Armigers' : 'War Dogs';
        const titanic = units.filter(({ ds }) => isTitanic(ds)).length;
        const smalls = units.filter(({ ds }) => small(ds)).length;
        if (titanic > 1) add('error', 'ally-knights', `${rule.name}: ${titanic} Titanic models; only 1 is allowed.`);
        if (smalls > 3) add('error', 'ally-knights', `${rule.name}: ${smalls} ${smallName}; up to 3 are allowed.`);
        if (titanic && smalls) add('error', 'ally-knights', `${rule.name}: take either 1 Titanic model or up to 3 ${smallName}, not both.`);
        break;
      }
      case 'pact': {
        const cap = PACT_POINTS[list.battleSize] ?? 500;
        const pts = units.reduce((s, { u }) => s + unitPoints(list, u, f).total, 0);
        if (pts > cap) add('error', 'ally-pact-points', `Daemonic Pact: ${pts} pts of daemons; ${battleSize(list.battleSize).name} allows up to ${cap}.`);
        for (const god of PACT_GODS) {
          const withGod = units.filter(({ ds }) => datasheetHasKeyword(ds, god));
          const battleline = withGod.filter(({ ds }) => ds.isBattleline).length;
          const others = withGod.length - battleline;
          if (others > battleline) add('error', 'ally-pact-ratio', `Daemonic Pact: ${others} non-Battleline ${god} units but only ${battleline} Battleline ${god} unit${battleline === 1 ? '' : 's'}.`);
        }
        break;
      }
    }
  }
}
