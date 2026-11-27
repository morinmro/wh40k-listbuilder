/**
 * Plain-text export in the official app's format (taken from a real 11th edition export):
 *
 *   <list name>
 *   <faction>
 *   <Detachment A and Detachment B> (<n> Detachment Points)
 *   <disposition>
 *   Strike Force (2,000 Points)
 *   ATTACHED UNITS
 *   Attached unit 1
 *   <Leader><SEP><pts> Points
 *   • Attached as: Leader (Character)
 *   • 1x <wargear>                       (single-model units: wargear at unit level)
 *   <Bodyguard><SEP><pts> Points
 *   • Attached as: Bodyguard (Battleline)
 *   • 9x <model>                         (multi-model units: one line per model type)
 *   ◦ 9x <wargear>
 *   CHARACTERS / BATTLELINE / DEDICATED TRANSPORTS / OTHER DATASHEETS
 *   ...
 *   • Warlord                             (before wargear)
 *   • Enhancements: <name>               (after wargear)
 *   Exported with ...
 *
 * Wargear is each datasheet's default loadout until wargear choices exist.
 */
import type { Datasheet } from '../shared/types.ts';
import type { ArmyList, ListUnit } from '../model/list.ts';
import { battleSize } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { unitPoints } from '../model/points.ts';
import { attachedLeaders, dpTotal, selectedDetachments } from '../model/rules.ts';
import { SECTIONS, sectionOf, type Section } from '../model/sections.ts';
import { listGrants, unitKeywords } from '../model/keywords.ts';
import { unitLoadout, type Gear } from '../model/wargear.ts';

/** Between a unit's name and its points ("Fuegan 130 Points"). */
export const NAME_POINTS_SEPARATOR = ' ';

export { loadoutItems, singular } from '../model/wargear.ts';

const tallyLines = (g: Gear, bullet: string) =>
  [...g.values()].filter((x) => x.n > 0).sort((a, b) => a.name.localeCompare(b.name)).map((x) => `${bullet} ${x.n}x ${x.name}`);

/** Wargear lines for a unit, as the app lays them out. */
export function wargearLines(ds: Datasheet, unit: ListUnit): string[] {
  const lo = unitLoadout(ds, unit);
  const totalModels = lo.parts.reduce((s, p) => s + p.count, 0);
  if (totalModels <= 1) {
    const all: Gear = new Map();
    for (const g of [lo.unitGear, ...lo.parts.map((p) => p.gear)])
      for (const [k, v] of g) all.set(k, { name: all.get(k)?.name ?? v.name, n: (all.get(k)?.n ?? 0) + v.n });
    return tallyLines(all, '•');
  }
  return [
    ...tallyLines(lo.unitGear, '•'),
    ...lo.parts.filter((p) => p.count > 0).flatMap((p) => [`• ${p.count}x ${p.name}`, ...tallyLines(p.gear, '◦')]),
  ];
}

function joinAnd(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const SECTION_SINGULAR: Record<Section, string> = {
  Characters: 'Character',
  Battleline: 'Battleline',
  'Dedicated Transports': 'Dedicated Transport',
  'Other Datasheets': '',
};

export function exportListText(list: ArmyList, f: FactionIndex): string {
  const grants = listGrants(list, f);
  const size = battleSize(list.battleSize);
  const out: string[] = [list.name, f.data.name];
  if (list.chapter) out.push(list.chapter);
  const dets = selectedDetachments(list, f);
  if (dets.length) {
    const dp = dpTotal(list, f);
    out.push(`${joinAnd(dets.map((d) => d.name))} (${dp} Detachment Point${dp === 1 ? '' : 's'})`);
  }
  if (list.disposition) out.push(list.disposition);
  out.push(`${size.name} (${size.points.toLocaleString('en-US')} Points)`);

  const unitBlock = (u: ListUnit, attachedAs?: string) => {
    const ds = f.datasheets.get(u.datasheetId);
    if (!ds) return;
    out.push(`${ds.name}${NAME_POINTS_SEPARATOR}${unitPoints(list, u, f).total} Points`);
    if (attachedAs) out.push(`• Attached as: ${attachedAs}`);
    if (u.isWarlord) out.push('• Warlord');
    out.push(...wargearLines(ds, u));
    const e = u.enhancementId ? f.enhancements.get(u.enhancementId) : undefined;
    if (e) out.push(`• ${e.isUpgrade ? 'Upgrades' : 'Enhancements'}: ${e.name}`);
  };

  // Combined units, in the order their bodyguard appears in the list
  const inGroup = new Set<string>();
  const groups = list.units
    .filter((b) => !b.attachedToUid && attachedLeaders(list, b.uid).length > 0)
    .map((b) => {
      const leaders = attachedLeaders(list, b.uid);
      const support = leaders.filter((l) => f.datasheets.get(l.datasheetId)?.isSupport);
      const regular = leaders.filter((l) => !support.includes(l));
      for (const u of [b, ...leaders]) inGroup.add(u.uid);
      return { bodyguard: b, regular, support };
    });
  if (groups.length) {
    out.push('ATTACHED UNITS');
    groups.forEach((g, i) => {
      out.push(`Attached unit ${i + 1}`);
      const role = (u: ListUnit) => {
        const ds = f.datasheets.get(u.datasheetId);
        const s = ds ? SECTION_SINGULAR[sectionOf(ds, unitKeywords(grants, ds, u))] : '';
        return s ? ` (${s})` : '';
      };
      for (const l of g.regular) unitBlock(l, `Leader${role(l)}`);
      for (const l of g.support) unitBlock(l, 'Support');
      unitBlock(g.bodyguard, `Bodyguard${role(g.bodyguard)}`);
    });
  }

  for (const section of SECTIONS) {
    const units = list.units.filter((u) => {
      const ds = f.datasheets.get(u.datasheetId);
      return !inGroup.has(u.uid) && ds && sectionOf(ds, unitKeywords(grants, ds, u)) === section;
    });
    if (!units.length) continue;
    out.push(section.toUpperCase());
    for (const u of units) unitBlock(u);
  }
  out.push('Exported with 40k List Builder');
  return out.join('\n');
}

/** Save the export as a .txt file (Windows line endings, so it prints and opens cleanly). */
export function downloadText(filename: string, text: string): void {
  downloadFile(filename, text.replace(/\n/g, '\r\n'), 'text/plain;charset=utf-8');
}

/** Offer a file to save. */
export function downloadFile(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Copy text to the clipboard; true on success. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / blocked permission: fall back to a hidden textarea.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function safeFilename(name: string): string {
  return (name.trim() || 'army-list').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) + '.txt';
}
