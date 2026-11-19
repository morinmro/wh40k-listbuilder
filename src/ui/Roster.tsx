import type { FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { unitPoints } from '../model/points.ts';
import { SECTIONS, sectionOf } from '../model/sections.ts';
import type { Issue } from '../model/validate.ts';
import { loadoutSummary } from '../model/wargear.ts';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  issues: Issue[];
  selectedUid: string | null;
  onSelect: (uid: string | null) => void;
}

export function Roster({ list, f, issues, selectedUid, onSelect }: Props) {
  const nameOf = (uid: string) => {
    const u = list.units.find((x) => x.uid === uid);
    return (u && f.datasheets.get(u.datasheetId)?.name) ?? '?';
  };

  if (list.units.length === 0) {
    return (
      <section className="card">
        <h2>Units</h2>
        <p className="muted">No units yet. Add some from the panel on the right.</p>
      </section>
    );
  }

  return (
    <section className="card">
      <h2>Units <span className="muted small">{list.units.length}</span></h2>
      {SECTIONS.map((section) => {
        const units = list.units.filter((u) => {
          const ds = f.datasheets.get(u.datasheetId);
          return ds ? sectionOf(ds) === section : section === 'Other Datasheets';
        });
        if (!units.length) return null;
        return (
          <div key={section} className="roster-section">
            <h3>{section}</h3>
            <ul className="roster">
              {units.map((u) => {
                const ds = f.datasheets.get(u.datasheetId);
                const pts = unitPoints(list, u, f);
                const enh = u.enhancementId ? f.enhancements.get(u.enhancementId) : undefined;
                const leaders = list.units.filter((x) => x.attachedToUid === u.uid);
                const unitIssues = issues.filter((i) => i.unitUid === u.uid);
                const hasError = unitIssues.some((i) => i.severity === 'error');
                return (
                  <li key={u.uid} className={`${selectedUid === u.uid ? 'selected' : ''} ${hasError ? 'has-error' : ''}`}>
                    <button className="roster-item" onClick={() => onSelect(selectedUid === u.uid ? null : u.uid)}>
                      <span className="roster-main">
                        <span className="roster-name">
                          {ds?.name ?? 'Unknown unit'}
                          {u.models > 1 && <span className="muted"> ×{u.models}</span>}
                        </span>
                        <span className="roster-pts">{pts.total}</span>
                      </span>
                      <span className="roster-tags">
                        {u.isWarlord && <span className="tag warlord">Warlord</span>}
                        {ds?.isEpicHero && <span className="tag">Epic Hero</span>}
                        {ds?.isLegends && <span className="tag legends">Legends</span>}
                        {enh && <span className="tag enh">{enh.name}</span>}
                        {u.attachedToUid && <span className="tag">→ {nameOf(u.attachedToUid)}</span>}
                        {leaders.length > 0 && <span className="tag">Led by {leaders.map((l) => nameOf(l.uid)).join(' + ')}</span>}
                        {hasError && <span className="tag bad">{unitIssues.length} problem{unitIssues.length === 1 ? '' : 's'}</span>}
                      </span>
                      {ds && (
                        <span className="roster-gear">
                          {loadoutSummary(ds, u).map((line, i) => (
                            <span key={i} className="gear-line">
                              {line.label && <span className="gear-label">{line.label}: </span>}
                              {line.items.map((it, j) => (
                                <span key={j} className={it.changed ? 'gear-changed' : ''}>
                                  {it.text}{j < line.items.length - 1 ? ', ' : ''}
                                </span>
                              ))}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
