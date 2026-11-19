import { useMemo, useState } from 'react';
import type { Datasheet } from '../shared/types.ts';
import { datasheetChapter, type FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { copyLimit } from '../model/rules.ts';
import { BROWSER_GROUPS, browserGroupOf } from '../model/sections.ts';
import { loadPref, savePref } from '../data/storage.ts';
import { DatasheetView } from './DatasheetView.tsx';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  onAdd: (ds: Datasheet) => void;
}

function fromPoints(ds: Datasheet): number | null {
  const sizes = ds.points[0]?.tiers[0]?.sizes ?? [];
  return sizes.length ? Math.min(...sizes.map((s) => s.cost)) : null;
}

export function UnitBrowser({ list, f, onAdd }: Props) {
  const [query, setQuery] = useState('');
  const [showLegends, setShowLegends] = useState(() => loadPref('showLegends', false));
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

  const q = query.trim().toLowerCase();
  const visible = f.data.datasheets
    .filter((d) => showLegends || !d.isLegends)
    .filter((d) => {
      if (!list.chapter) return true;
      const c = datasheetChapter(d, f.chapters);
      return !c || c === list.chapter;
    })
    .filter((d) => !q || d.name.toLowerCase().includes(q) || d.keywords.some((k) => k.keyword.toLowerCase() === q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const hiddenLegends = showLegends ? 0 : f.data.datasheets.filter((d) => d.isLegends).length;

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
      </div>

      {visible.length === 0 && <p className="muted">No units match.</p>}
      {visible.length > 0 && (
        <div className="browser-expand small">
          <button className="link" onClick={() => setCollapsedGroups([])}>Expand all</button>
          {' · '}
          <button className="link" onClick={() => setCollapsedGroups([...BROWSER_GROUPS])}>Collapse all</button>
        </div>
      )}
      {BROWSER_GROUPS.map((group) => {
        const rows = visible.filter((d) => browserGroupOf(d) === group);
        if (!rows.length) return null;
        // While searching, every group with matches stays open so results are visible.
        const open = !!q || !collapsedGroups.includes(group);
        return (
          <div key={group} className="browser-section">
            <button
              className="group-head"
              aria-expanded={open}
              onClick={() => setCollapsedGroups(open ? [...collapsedGroups, group] : collapsedGroups.filter((g) => g !== group))}
            >
              <span className="caret">{open ? '▾' : '▸'}</span>
              <h3>{group}</h3>
              <span className="muted small">{rows.length}</span>
            </button>
            {open && <ul className="browser-list">
              {rows.map((d) => {
                const n = counts.get(d.id) ?? 0;
                const limit = copyLimit(d);
                const pts = fromPoints(d);
                return (
                  <li key={d.id}>
                    <div className="browser-row">
                      <button className="link browser-name" onClick={() => setPreviewId(previewId === d.id ? null : d.id)} aria-expanded={previewId === d.id}>
                        {d.name}
                        {d.isLegends && <span className="tag legends">Legends</span>}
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
