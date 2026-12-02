import { useState } from 'react';
import type { ModelProfile, WeaponProfile } from '../shared/types.ts';
import type { FactionIndex } from '../model/faction.ts';
import { battleSize, type ArmyList } from '../model/list.ts';
import { listPoints } from '../model/points.ts';
import { dpTotal, selectedDetachments } from '../model/rules.ts';
import { buildCards, summaryRows, type UnitCard } from '../export/cards.ts';
import { loadPref, savePref } from '../data/storage.ts';
import { Html } from './Html.tsx';
import { groupAbilities, pickText } from '../model/abilityOptions.ts';
import { modelCounts } from '../model/composition.ts';
import { partKeyMatches } from '../model/wargear.ts';

/**
 * Printable roster: a list summary, then one card per unit showing only what that
 * unit fields. Uses the browser's print dialog ("Save as PDF" gives a file).
 */
export function PrintView({ list, f, onClose }: { list: ArmyList; f: FactionIndex; onClose: () => void }) {
  const [combine, setCombine] = useState(() => loadPref('printCombine', true));
  const [withCards, setWithCards] = useState(() => loadPref('printCards', true));
  const cards = buildCards(list, f, { combineIdentical: combine });
  const size = battleSize(list.battleSize);
  const total = listPoints(list, f);
  const dets = selectedDetachments(list, f);
  const nameOf = (uid: string | null) => {
    const u = uid ? list.units.find((x) => x.uid === uid) : undefined;
    return (u && f.datasheets.get(u.datasheetId)?.name) ?? '';
  };
  const warlord = list.units.find((u) => u.isWarlord);
  const duplicates = cards.filter((c) => c.units.length > 1).length;

  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <button className="ghost" onClick={onClose}>← Back to list</button>
        <label className="toggle">
          <input type="checkbox" checked={withCards} onChange={(e) => { setWithCards(e.target.checked); savePref('printCards', e.target.checked); }} />
          Unit cards
        </label>
        <label className="toggle" title="Units with the same size, wargear and enhancement share one card and one summary row">
          <input type="checkbox" checked={combine} onChange={(e) => { setCombine(e.target.checked); savePref('printCombine', e.target.checked); }} />
          Combine identical units{combine && duplicates ? ` (${duplicates} combined)` : ''}
        </label>
        <span className="spacer" />
        <span className="muted small">Choose “Save as PDF” in the print dialog to get a file.</span>
        <button className="primary" onClick={() => window.print()}>Print / Save as PDF</button>
      </div>

      <article className="print-sheet">
        <header className="ps-head">
          <h1>{list.name}</h1>
          {(list.author || list.event) && (
            <p>
              {list.author && <>By <b>{list.author}</b></>}
              {list.author && list.event && ' · '}
              {list.event && <>Event: <b>{list.event}</b></>}
            </p>
          )}
          <p>
            <b>{f.data.name}</b>
            {list.chapter && <> · {list.chapter}</>}
            {dets.length > 0 && <> · {dets.map((d) => d.name).join(' + ')} ({dpTotal(list, f)} DP)</>}
            {list.disposition && <> · {list.disposition}</>}
          </p>
          <p>
            {size.name} · <b>{total}</b> / {size.points} pts · {list.units.length} unit{list.units.length === 1 ? '' : 's'}
            {warlord && <> · Warlord: <b>{nameOf(warlord.uid)}</b></>}
          </p>
        </header>

        <table className="ps-summary">
          <thead>
            <tr>
              <th>Unit</th>
              <th className="stat models">Models</th>
              {STAT_COLUMNS.map(([label]) => <th key={label} className="stat">{label}</th>)}
              <th>Enhancement</th><th>Attached</th><th className="num">Pts</th>
            </tr>
          </thead>
          <tbody>
            {summaryRows(list, f, { combineIdentical: combine }).map((row) => {
              const { ds, units } = row;
              const first = units[0]!;
              const sum = row.points.reduce((s, p) => s + p, 0);
              const mixedPoints = row.points.some((p) => p !== row.points[0]);
              // One stat row per distinct profile (a Commander and his Veterans may differ).
              const profiles = distinctProfiles(ds?.models ?? []);
              const span = Math.max(1, profiles.length);
              // Per-profile model counts when each profile matches a composition entry; else the unit total once.
              const parts = ds ? modelCounts(ds, first.compositionIndex, first.models) : [];
              const perProfile = profiles.length > 1 ? profiles.map((m) => parts.find((p) => partKeyMatches(p.name, m.name))?.count) : [];
              const countEach = perProfile.length > 0 && perProfile.every((c) => c !== undefined);
              return (profiles.length ? profiles : [null]).map((m, i) => (
                <tr key={`${first.uid}-${i}`} className={i < span - 1 ? 'ps-sub' : ''}>
                  <td>
                    {i === 0 && (
                      <>
                        {ds?.name ?? 'Unknown unit'}
                        {units.length > 1 && <span className="ps-count">×{units.length}</span>}
                        {units.some((x) => x.isWarlord) && <span className="ps-tag">Warlord</span>}
                      </>
                    )}
                    {profiles.length > 1 && m && <div className="ps-profile">{m.name}</div>}
                  </td>
                  {countEach ? (
                    <td className="stat models">{perProfile[i]}</td>
                  ) : (
                    i === 0 && <td className="stat models" rowSpan={span}>{first.models}</td>
                  )}
                  {STAT_COLUMNS.map(([label, get]) => <td key={label} className="stat">{m ? get(m) : ''}</td>)}
                  {i === 0 && (
                    <>
                      <td rowSpan={span}>{row.enhancement?.name ?? ''}</td>
                      <td rowSpan={span}>{row.attached}</td>
                      <td rowSpan={span} className="num">
                        {sum}
                        {mixedPoints && <div className="ps-profile">{row.points.join(' + ')}</div>}
                      </td>
                    </>
                  )}
                </tr>
              ));
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={STAT_COLUMNS.length + 4}>Total</td><td className="num">{total}</td></tr>
          </tfoot>
        </table>

        {withCards && cards.map((c) => <Card key={c.key} card={c} />)}
      </article>
    </div>
  );
}

const invSv = (m: ModelProfile) => (/^\d+$/.test(m.invSv) ? `${m.invSv}+` : m.invSv && m.invSv !== '-' ? m.invSv : '–');

/** The stat line shown for each unit on the summary page. */
const STAT_COLUMNS: [string, (m: ModelProfile) => string][] = [
  ['M', (m) => m.M], ['T', (m) => m.T], ['Sv', (m) => m.Sv], ['W', (m) => m.W],
  ['Ld', (m) => m.Ld], ['OC', (m) => m.OC], ['InSv', invSv],
];

/** Profiles with different stats; identical profiles (same numbers, different names) collapse to one. */
function distinctProfiles(models: ModelProfile[]): ModelProfile[] {
  const seen = new Set<string>();
  return models.filter((m) => {
    const key = STAT_COLUMNS.map(([, get]) => get(m)).join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function Card({ card }: { card: UnitCard }) {
  const { ds, units } = card;
  const n = units.length;
  const samePoints = card.points.every((p) => p === card.points[0]);
  const pointsText = n === 1 ? `${card.points[0]} pts` : samePoints ? `${card.points[0]} pts each` : `${card.points.join(' / ')} pts`;
  const models = units[0]!.models;

  return (
    <section className="ps-card">
      <header className="ps-card-head">
        <h2>
          {ds.name}
          {n > 1 && <span className="ps-count">×{n}</span>}
        </h2>
        <span className="ps-meta">
          {models > 1 && `${models} models · `}{pointsText}
          {card.isWarlord && <span className="ps-tag">Warlord</span>}
        </span>
      </header>

      <table className="ps-stats">
        <thead><tr><th></th><th>M</th><th>T</th><th>Sv</th><th>W</th><th>Ld</th><th>OC</th><th>InSv</th></tr></thead>
        <tbody>
          {ds.models.map((m) => (
            <tr key={m.line}>
              <td>{m.name}</td><td>{m.M}</td><td>{m.T}</td><td>{m.Sv}</td><td>{m.W}</td><td>{m.Ld}</td><td>{m.OC}</td>
              <td>{/^\d+$/.test(m.invSv) ? `${m.invSv}+` : m.invSv && m.invSv !== '-' ? m.invSv : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <WeaponTable title="Ranged weapons" weapons={card.weapons.ranged} melee={false} />
      <WeaponTable title="Melee weapons" weapons={card.weapons.melee} melee />

      <div className="ps-section">
        <div className="ps-label">Loadout</div>
        {card.loadout.map((l, i) => (
          <div key={i}>{l.label && <b>{l.label}: </b>}{l.items.map((it) => it.text).join(', ')}</div>
        ))}
        {card.otherWargear.length > 0 && <div><b>Other wargear:</b> {card.otherWargear.join(', ')}</div>}
      </div>

      <div className="ps-section">
        <div className="ps-label">Abilities</div>
        {(card.core.length > 0 || card.faction.length > 0) && (
          <div>
            {card.core.length > 0 && <><b>Core:</b> {card.core.join(', ')}. </>}
            {card.faction.length > 0 && <><b>Faction:</b> {card.faction.join(', ')}.</>}
          </div>
        )}
        {groupAbilities(card.ds, card.rules).map((it) =>
          it.a ? (
            <div key={`${it.a.type}-${it.a.line}`} className="ps-rule">
              <b>{[it.a.name, it.a.parameter].filter(Boolean).join(' ')}:</b> <Html html={it.a.descriptionHtml} className="ps-inline" />
            </div>
          ) : (
            <div key="section" className="ps-ability-section">
              <div className="ps-rule"><b>{it.section.section}</b> ({pickText(it.section)}):</div>
              {it.section.options.map((r) => (
                <div key={`${r.type}-${r.line}`} className="ps-rule">
                  <b>{[r.name, r.parameter].filter(Boolean).join(' ')}:</b> <Html html={r.descriptionHtml} className="ps-inline" />
                </div>
              ))}
            </div>
          ),
        )}
      </div>

      <CardKeywordsSection k={card.keywords} />

      {card.enhancement && (
        <div className="ps-section">
          <div className="ps-label">{card.enhancement.isUpgrade ? 'Upgrade' : 'Enhancement'} · {card.enhancement.cost} pts</div>
          <div className="ps-rule"><b>{card.enhancement.name}:</b> <Html html={card.enhancement.descriptionHtml} className="ps-inline" /></div>
        </div>
      )}
    </section>
  );
}

function CardKeywordsSection({ k }: { k: UnitCard['keywords'] }) {
  if (!k.unit.length && !k.byModel.length && !k.faction.length && !k.granted.length) return null;
  return (
    <div className="ps-section ps-keywords">
      <div className="ps-label">Keywords</div>
      {(k.unit.length > 0 || k.granted.length > 0) && (
        <div>
          {[...k.unit, ...k.granted.map((g) => `${g.keyword} (${g.source})`)].join(', ')}
        </div>
      )}
      {k.byModel.map(([model, ks]) => (
        <div key={model}><b>{model}:</b> {ks.join(', ')}</div>
      ))}
      {k.faction.length > 0 && <div><b>Faction:</b> {k.faction.join(', ')}</div>}
    </div>
  );
}

function WeaponTable({ title, weapons, melee }: { title: string; weapons: WeaponProfile[]; melee: boolean }) {
  if (!weapons.length) return null;
  return (
    <table className="ps-weapons">
      <thead>
        <tr><th>{title}</th><th>Range</th><th>A</th><th>{melee ? 'WS' : 'BS'}</th><th>S</th><th>AP</th><th>D</th></tr>
      </thead>
      <tbody>
        {weapons.map((w) => (
          <tr key={`${w.line}-${w.lineInWargear}`}>
            <td>
              {w.name}
              {w.abilitiesHtml && <Html html={w.abilitiesHtml} className="ps-wab" />}
            </td>
            <td>{melee ? 'Melee' : `${w.range}"`}</td>
            <td>{w.A}</td>
            <td>{w.BS_WS}{/^\d+$/.test(w.BS_WS) ? '+' : ''}</td>
            <td>{w.S}</td>
            <td>{w.AP}</td>
            <td>{w.D}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
