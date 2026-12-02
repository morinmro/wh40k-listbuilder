import type { FactionIndex } from '../model/faction.ts';
import { newId, type ArmyList, type ListUnit } from '../model/list.ts';
import { sizeChoices, unitPoints } from '../model/points.ts';
import { compositionChoices, describeComposition } from '../model/composition.ts';
import {
  attachedLeaders, enhancementBlocker, enhancementChoices, isLeader, leaderTargets,
} from '../model/rules.ts';
import { duplicateUnit, removeUnit, updateUnit } from '../model/edit.ts';
import { inactiveBattleline, listGrants, pickableGrants, titleCase, unitKeywords } from '../model/keywords.ts';
import { extraKeywords, unitKeywordChoice } from '../model/extraKeywords.ts';
import type { Issue } from '../model/validate.ts';
import { DatasheetView } from './DatasheetView.tsx';
import { Html } from './Html.tsx';
import { WargearEditor } from './WargearEditor.tsx';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  unit: ListUnit;
  issues: Issue[];
  onChange: (fn: (l: ArmyList) => ArmyList) => void;
  onSelect: (uid: string | null) => void;
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

export function UnitEditor({ list, f, unit, issues, onChange, onSelect }: Props) {
  const ds = f.datasheets.get(unit.datasheetId);
  const patch = (p: Partial<ListUnit>) => onChange((l) => updateUnit(l, unit.uid, p));
  const nameOf = (uid: string) => {
    const u = list.units.find((x) => x.uid === uid);
    return (u && f.datasheets.get(u.datasheetId)?.name) ?? '?';
  };

  if (!ds) {
    return (
      <section className="card">
        <p className="warn">This unit no longer exists in the data.</p>
        <button className="danger" onClick={() => { onChange((l) => removeUnit(l, unit.uid)); onSelect(null); }}>Remove</button>
      </section>
    );
  }

  const pts = unitPoints(list, unit, f);
  const sizes = sizeChoices(ds, unit.pointsLabel);
  const comps = compositionChoices(ds, unit.models);
  const tiered = (ds.points.find((p) => p.label === unit.pointsLabel) ?? ds.points[0])?.tiers.length ?? 0;

  const enhancements = enhancementChoices(list, f, ds);
  const current = unit.enhancementId ? f.enhancements.get(unit.enhancementId) : undefined;
  const offered = current && !enhancements.includes(current) ? [current, ...enhancements] : enhancements;

  const canLeadNow = isLeader(unit, f);
  const targets = leaderTargets(list, f, unit);
  const attached = unit.attachedToUid ? list.units.find((u) => u.uid === unit.attachedToUid) : undefined;
  const leaders = attachedLeaders(list, unit.uid);

  // Keywords from detachment rules
  const grants = listGrants(list, f);
  const kw = unitKeywords(grants, ds, unit);
  const pickable = pickableGrants(grants, ds);
  const inactive = inactiveBattleline(grants, ds);
  // Every keyword the unit has beyond its datasheet's; picked detachment grants show as their checkboxes.
  const extras = extraKeywords(list, f, unit, grants).filter((x) => !pickable.some((s) => s.grant.keyword === x.keyword && s.detachment.name === x.source));
  const choice = unitKeywordChoice(list, f, unit);
  const togglePick = (id: string, on: boolean) => {
    const picks = new Set(unit.keywordPicks ?? []);
    if (on) picks.add(id);
    else picks.delete(id);
    patch({ keywordPicks: [...picks] });
  };

  return (
    <section className="card editor">
      <header className="editor-head">
        <div>
          <h2>{ds.name}</h2>
          <p className="muted small">
            {pts.base === null ? 'No price for this size' : `${pts.base} pts`}
            {pts.wargear ? ` + ${pts.wargear} wargear` : ''}
            {pts.enhancement ? ` + ${pts.enhancement} enhancement` : ''}
            {tiered > 1 ? ` · ${ordinal(pts.copy)} copy` : ''}
          </p>
        </div>
        <button className="ghost" onClick={() => onSelect(null)} aria-label="Close">✕</button>
      </header>

      {issues.length > 0 && (
        <ul className="issues">
          {issues.map((i, n) => <li key={n} className={i.severity}>{i.message}</li>)}
        </ul>
      )}

      <div className="editor-fields">
        {ds.points.length > 1 && (
          <label className="field">
            Pricing
            <select value={unit.pointsLabel ?? ''} onChange={(e) => patch({ pointsLabel: e.target.value || null })}>
              {ds.points.map((p) => <option key={p.label ?? ''} value={p.label ?? ''}>{p.label ?? 'Standard'}</option>)}
            </select>
          </label>
        )}

        <label className="field">
          Unit size
          {sizes.length > 1 ? (
            <select value={unit.models} onChange={(e) => patch({ models: Number(e.target.value), compositionIndex: 0 })}>
              {!sizes.includes(unit.models) && <option value={unit.models}>{unit.models} models (not legal)</option>}
              {sizes.map((s) => <option key={s} value={s}>{s} model{s === 1 ? '' : 's'}</option>)}
            </select>
          ) : (
            <span className="value">{unit.models} model{unit.models === 1 ? '' : 's'}</span>
          )}
        </label>

        {comps.length > 1 && (
          <label className="field">
            Composition
            <select value={comps.includes(unit.compositionIndex) ? unit.compositionIndex : comps[0]} onChange={(e) => patch({ compositionIndex: Number(e.target.value) })}>
              {comps.map((i) => <option key={i} value={i}>{describeComposition(ds.compositions[i]!)}</option>)}
            </select>
          </label>
        )}

        <WargearEditor ds={ds} unit={unit} onChange={(wargear) => patch({ wargear })} />

        {choice && (
          <label className="field">
            {choice.label}
            <select value={unit.keywordChoice ?? ''} onChange={(e) => patch({ keywordChoice: e.target.value || undefined })}>
              <option value="">Choose a keyword…</option>
              {choice.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        )}

        {(extras.length > 0 || pickable.length > 0 || inactive) && (
          <div className="field granted-keywords">
            Extra keywords
            {extras.map((x) => {
              const g = kw.granted.find((k) => k.keyword === x.keyword && k.source === x.source);
              return (
                <span key={`${x.keyword}|${x.source}`} className="value small">
                  <span className="tag granted">{x.keyword}</span> {x.source}{g ? `: ${g.grant.rule}` : ''}
                  {x.isFaction && <span className="muted"> (Faction keyword{x.replaces ? `, instead of ${x.replaces}` : ''})</span>}
                </span>
              );
            })}
            {inactive && (
              <span className="value small muted">
                Not Battleline yet: {inactive.detachment.name} {inactive.reason}.
              </span>
            )}
            {pickable.map((s) => {
              const c = s.grant.choose!;
              const chosen = list.units.filter((u) => u.keywordPicks?.includes(s.grant.id)).length;
              const rule = c.max == null ? 'choose any number' : c.min === c.max ? `choose exactly ${c.max}` : `choose up to ${c.max}`;
              return (
                <label key={s.grant.id} className="toggle value">
                  <input type="checkbox" checked={!!unit.keywordPicks?.includes(s.grant.id)} onChange={(e) => togglePick(s.grant.id, e.target.checked)} />
                  Gains {s.grant.keyword}
                  <span className="muted small">
                    ({s.detachment.name}: {titleCase(s.grant.targets)} units, {rule}; {chosen} chosen)
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {(offered.length > 0 || kw.isCharacter) && (
          <label className="field">
            Enhancement / upgrade
            <select value={unit.enhancementId ?? ''} onChange={(e) => patch({ enhancementId: e.target.value || null })}>
              <option value="">None</option>
              {offered.map((e) => {
                const blocker = e.id === unit.enhancementId ? null : enhancementBlocker(list, unit, e);
                return (
                  <option key={e.id} value={e.id} disabled={!!blocker}>
                    {e.name} ({e.cost} pts{e.isUpgrade ? ', upgrade' : ''}) — {e.detachmentName}{blocker ? ` · ${blocker}` : ''}
                  </option>
                );
              })}
            </select>
            {offered.length === 0 && <span className="muted small">None available from your detachments.</span>}
          </label>
        )}
        {current && (
          <div className="rule small">
            <b>{current.name}</b>
            <Html html={current.descriptionHtml} />
          </div>
        )}

        {canLeadNow && (
          <label className="field">
            Attached to
            <select value={unit.attachedToUid ?? ''} onChange={(e) => patch({ attachedToUid: e.target.value || null })}>
              <option value="">Not attached</option>
              {attached && !targets.includes(attached) && <option value={attached.uid}>{nameOf(attached.uid)}</option>}
              {targets.map((t) => <option key={t.uid} value={t.uid}>{nameOf(t.uid)}{t.models > 1 ? ` (${t.models})` : ''}</option>)}
            </select>
            {targets.length === 0 && !attached && <span className="muted small">No unit in your list can take this {ds.isSupport ? 'Support Leader' : 'Leader'} right now.</span>}
          </label>
        )}

        {leaders.length > 0 && (
          <div className="field">
            Led by
            <ul className="plain">
              {leaders.map((l) => (
                <li key={l.uid}>
                  <button className="link" onClick={() => onSelect(l.uid)}>{nameOf(l.uid)}</button>{' '}
                  <button className="ghost small" onClick={() => onChange((li) => updateUnit(li, l.uid, { attachedToUid: null }))}>Detach</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(kw.isCharacter || unit.isWarlord) && (
          <label className="toggle">
            <input type="checkbox" checked={unit.isWarlord} onChange={(e) => patch({ isWarlord: e.target.checked })} />
            Warlord
          </label>
        )}
      </div>

      <div className="editor-actions">
        <button onClick={() => { const uid = newId(); onChange((l) => duplicateUnit(l, unit.uid, uid).list); onSelect(uid); }}>Duplicate</button>
        <button className="danger" onClick={() => { onChange((l) => removeUnit(l, unit.uid)); onSelect(null); }}>Remove</button>
      </div>

      <DatasheetView ds={ds} f={f} />
    </section>
  );
}
