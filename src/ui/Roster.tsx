import { useEffect, useState } from 'react';
import type { FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { unitPoints } from '../model/points.ts';
import { BROWSER_GROUPS, browserGroupOf } from '../model/sections.ts';
import { listGrants, unitKeywords } from '../model/keywords.ts';
import type { Issue } from '../model/validate.ts';
import { loadoutSummary } from '../model/wargear.ts';
import { useThemeSettings } from '../theme.ts';
import { framed, voiceFor } from '../mottos.ts';

function EmptyMotto() {
  const { resolved, mottos } = useThemeSettings();
  return mottos ? <p className="motto empty-motto">{framed(voiceFor(resolved).empty)}</p> : null;
}

interface Props {
  list: ArmyList;
  f: FactionIndex;
  issues: Issue[];
  selectedUid: string | null;
  onSelect: (uid: string | null) => void;
  onDuplicate: (uid: string) => void;
  onRemove: (uid: string) => void;
  /** Open the Combat page with this unit attacking. */
  onCombat?: (uid: string) => void;
}

/** How long the Remove button stays armed after the first click. */
const ARM_MS = 3000;

export function Roster({ list, f, issues, selectedUid, onSelect, onDuplicate, onRemove, onCombat }: Props) {
  // Removing takes two clicks: the first arms the button, the second removes.
  const [armedUid, setArmedUid] = useState<string | null>(null);
  useEffect(() => {
    if (!armedUid) return;
    const t = setTimeout(() => setArmedUid(null), ARM_MS);
    return () => clearTimeout(t);
  }, [armedUid]);

  const nameOf = (uid: string) => {
    const u = list.units.find((x) => x.uid === uid);
    return (u && f.datasheets.get(u.datasheetId)?.name) ?? '?';
  };
  // Keywords the detachments give units (Battleline, Character) move them between categories.
  const grants = listGrants(list, f);

  if (list.units.length === 0) {
    return (
      <section className="card">
        <h2>Units</h2>
        <p className="muted">No units yet. Add some from the Add units panel on the left.</p>
        <EmptyMotto />
      </section>
    );
  }

  return (
    <section className="card">
      <h2>Units <span className="muted small">{list.units.length}</span></h2>
      {[...BROWSER_GROUPS, 'Allies'].map((section) => {
        const units = list.units.filter((u) => {
          const ds = f.datasheets.get(u.datasheetId);
          return ds ? (f.allyRuleOf(ds) ? 'Allies' : browserGroupOf(ds, unitKeywords(grants, ds, u))) === section : section === 'Other';
        });
        if (!units.length) return null;
        return (
          <div key={section} className="roster-section">
            <div className="roster-section-head">
              <h3>{section}</h3>
              <span className="muted small">
                {units.length} unit{units.length === 1 ? '' : 's'} · {units.reduce((s, u) => s + unitPoints(list, u, f).total, 0)} pts
              </span>
            </div>
            <ul className="roster">
              {units.map((u) => {
                const ds = f.datasheets.get(u.datasheetId);
                const pts = unitPoints(list, u, f);
                const enh = u.enhancementId ? f.enhancements.get(u.enhancementId) : undefined;
                const granted = ds ? unitKeywords(grants, ds, u).granted : [];
                const leaders = list.units.filter((x) => x.attachedToUid === u.uid);
                const unitIssues = issues.filter((i) => i.unitUid === u.uid);
                const hasError = unitIssues.some((i) => i.severity === 'error');
                return (
                  <li key={u.uid} className={`${selectedUid === u.uid ? 'selected' : ''} ${hasError ? 'has-error' : ''}`}>
                    <span className="roster-actions">
                      {onCombat && (
                        <button
                          className="roster-act"
                          title="Simulate this unit's attacks (with its Leaders, if attached)"
                          aria-label={`Simulate attacks by ${ds?.name ?? 'unit'}`}
                          onClick={() => onCombat(u.uid)}
                        >
                          ⚔
                        </button>
                      )}
                      <button
                        className="roster-act"
                        title="Duplicate this unit (size and wargear; not enhancement, Warlord or attachment)"
                        aria-label={`Duplicate ${ds?.name ?? 'unit'}`}
                        onClick={() => onDuplicate(u.uid)}
                      >
                        ⧉
                      </button>
                      <button
                        className={`roster-act remove ${armedUid === u.uid ? 'armed' : ''}`}
                        title={armedUid === u.uid ? 'Click again to remove' : 'Remove this unit'}
                        aria-label={armedUid === u.uid ? `Confirm removing ${ds?.name ?? 'unit'}` : `Remove ${ds?.name ?? 'unit'}`}
                        onClick={() => {
                          if (armedUid === u.uid) {
                            setArmedUid(null);
                            onRemove(u.uid);
                          } else {
                            setArmedUid(u.uid);
                          }
                        }}
                        onBlur={() => armedUid === u.uid && setArmedUid(null)}
                      >
                        {armedUid === u.uid ? 'Remove?' : '✕'}
                      </button>
                    </span>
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
                        {granted.map((g) => (
                          <span key={g.keyword} className="tag granted" title={`From ${g.source}: ${g.grant.rule}`}>{g.keyword} · {g.source}</span>
                        ))}
                        {ds?.isEpicHero && <span className="tag">Epic Hero</span>}
                        {ds?.isLegends && <span className="tag legends">Legends</span>}
                        {ds && f.allyRuleOf(ds) && <span className="tag ally">Ally · {f.allyRuleOf(ds)!.name}</span>}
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
