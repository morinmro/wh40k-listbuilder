import { listChapterAllies } from '../model/chapters.ts';
import { allyRulesFor, copyLimit } from '../model/detachmentRules.ts';
import { useMemo, useState } from 'react';
import type { Datasheet } from '../shared/types.ts';
import { datasheetChapter, type FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { grantedKeywords, listGrants, unitKeywords } from '../model/keywords.ts';
import { BROWSER_GROUPS, browserGroupOf } from '../model/sections.ts';
import { loadPref, savePref } from '../data/storage.ts';
import { DatasheetView } from './DatasheetView.tsx';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  onAdd: (ds: Datasheet) => void;
}

/** Cheapest price; allied Agents use their 'Assigned Agent' price when they have one. */
export function allyPointsLabel(ds: Datasheet, ally: boolean): string | null {
  return (ally && ds.points.find((p) => p.label && /assigned agent/i.test(p.label))?.label) || (ds.points[0]?.label ?? null);
}

function fromPoints(ds: Datasheet, ally = false): number | null {
  const label = allyPointsLabel(ds, ally);
  const sizes = (ds.points.find((p) => p.label === label) ?? ds.points[0])?.tiers[0]?.sizes ?? [];
  return sizes.length ? Math.min(...sizes.map((s) => s.cost)) : null;
}

export function UnitBrowser({ list, f, onAdd }: Props) {
  const [query, setQuery] = useState('');
  const [showLegends, setShowLegends] = useState(() => loadPref('showLegends', false));
  const [showAllies, setShowAllies] = useState(() => loadPref('showAllies', true));
  const [previewId, setPreviewId] = useState<string | null>(null);

  const [collapsedGroups, setCollapsedGroupsState] = useState<string[]>(() => loadPref<string[]>('collapsedGroups', []));
  const setCollapsedGroups = (groups: string[]) => {
    setCollapsedGroupsState(groups);
    savePref('collapsedGroups', groups);
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of list.units) m.set(u.datasheetId, (m.get(u.datasheetId) ?? 0) + 1);
    return m;
  }, [list.units]);

  // Detachment rules can make units Battleline (grants the player picks units for don't count here).
  const grants = useMemo(() => listGrants(list, f), [list, f]);

  const allyChapters = useMemo(() => listChapterAllies(list, f).map((a) => a.chapter), [list, f]);
  const q = query.trim().toLowerCase();
  const matches = (d: Datasheet) => (showLegends || !d.isLegends) && (!q || d.name.toLowerCase().includes(q) || d.keywords.some((k) => k.keyword.toLowerCase() === q));
  const visible = f.data.datasheets
    .filter((d) => showLegends || !d.isLegends)
    .filter((d) => {
      if (!list.chapter) return true;
      const c = datasheetChapter(d, f.chapters);
      return !c || c === list.chapter || allyChapters.includes(c);
    })
    // Units only a detachment brings in (e.g. Brood Brothers) show once that detachment is chosen.
    .filter((d) => {
      const needs = allyRulesFor(f, d);
      return !needs.length || needs.some((a) => list.detachmentIds.includes(a.detachment.id));
    })
    .filter((d) => !q || d.name.toLowerCase().includes(q) || d.keywords.some((k) => k.keyword.toLowerCase() === q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const hiddenLegends = showLegends ? 0 : f.data.datasheets.filter((d) => d.isLegends).length;

  // Native groups, then one group per ally rule.
  const groups: { key: string; title: string; hint?: string; ally: boolean; rows: Datasheet[] }[] = [
    ...BROWSER_GROUPS.map((g) => ({ key: g as string, title: g as string, ally: false, rows: visible.filter((d) => browserGroupOf(d, unitKeywords(grants, d)) === g) })),
    ...(showAllies
      ? f.allyGroups.map((ag) => ({
          key: `Allies: ${ag.rule.name}`,
          title: `Allies · ${ag.rule.name}`,
          hint: ag.rule.limits(list.battleSize),
          ally: true,
          rows: ag.datasheets.filter(matches).sort((a, b) => a.name.localeCompare(b.name)),
        }))
      : []),
  ].filter((g) => g.rows.length > 0);
  const allyCount = f.allyGroups.reduce((s, g) => s + g.datasheets.length, 0);

  return (
    <section className="card browser">
      <h2>Add units</h2>
      <div className="browser-controls">
        <input type="search" placeholder="Search units or keywords" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="toggle small">
          <input
            type="checkbox"
            checked={showLegends}
            onChange={(e) => {
              setShowLegends(e.target.checked);
              savePref('showLegends', e.target.checked);
            }}
          />
          Show Legends{hiddenLegends ? ` (${hiddenLegends} hidden)` : ''}
        </label>
        {f.allyGroups.length > 0 && (
          <label className="toggle small">
            <input
              type="checkbox"
              checked={showAllies}
              onChange={(e) => {
                setShowAllies(e.target.checked);
                savePref('showAllies', e.target.checked);
              }}
            />
            Show Allies{!showAllies && allyCount ? ` (${allyCount} hidden)` : ''}
          </label>
        )}
      </div>

      {groups.length === 0 && <p className="muted">No units match.</p>}
      {groups.length > 0 && (
        <div className="browser-expand small">
          <button className="link" onClick={() => setCollapsedGroups([])}>Expand all</button>
          {' · '}
          <button className="link" onClick={() => setCollapsedGroups(groups.map((g) => g.key))}>Collapse all</button>
        </div>
      )}
      {groups.map(({ key: group, title, hint, ally, rows }) => {
        // While searching, every group with matches stays open so results are visible.
        const open = !!q || !collapsedGroups.includes(group);
        return (
          <div key={group} className={`browser-section ${ally ? 'ally-group' : ''}`}>
            <button
              className="group-head"
              aria-expanded={open}
              onClick={() => setCollapsedGroups(open ? [...collapsedGroups, group] : collapsedGroups.filter((g) => g !== group))}
            >
              <span className="caret">{open ? '▾' : '▸'}</span>
              <h3>{title}</h3>
              <span className="muted small">{rows.length}</span>
            </button>
            {open && hint && <div className="muted small ally-hint">{hint}</div>}
            {open && <ul className="browser-list">
              {rows.map((d) => {
                const n = counts.get(d.id) ?? 0;
                const { limit } = copyLimit(list, f, grants, d);
                const granted = grantedKeywords(grants, d);
                const pts = fromPoints(d, ally);
                return (
                  <li key={d.id}>
                    <div className="browser-row">
                      <button className="link browser-name" onClick={() => setPreviewId(previewId === d.id ? null : d.id)} aria-expanded={previewId === d.id}>
                        {d.name}
                        {d.isLegends && <span className="tag legends">Legends</span>}
                        {granted.map((g) => (
                          <span key={g.keyword} className="tag granted" title={`From ${g.source}: ${g.grant.rule}`}>{g.keyword}</span>
                        ))}
                      </button>
                      <span className="muted small">{pts === null ? 'no pts' : `${pts}`}</span>
                      <span className={`small ${n > limit ? 'bad' : 'muted'}`}>{n}/{limit}</span>
                      <button className="add" onClick={() => onAdd(d)} aria-label={`Add ${d.name}`} title={n >= limit ? 'At the limit; adding will be flagged' : 'Add to list'}>+</button>
                    </div>
                    {previewId === d.id && <DatasheetView ds={d} f={f} compact />}
                  </li>
                );
              })}
            </ul>}
          </div>
        );
      })}
    </section>
  );
}
