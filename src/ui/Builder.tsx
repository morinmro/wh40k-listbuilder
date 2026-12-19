import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { loadPref, savePref } from '../data/storage.ts';
import { Resizer } from './Resizer.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { Motto } from './Motto.tsx';
import type { DataIndex } from '../shared/types.ts';
import { loadFactionIndex } from '../data/load.ts';
import { FactionIndex } from '../model/faction.ts';
import { battleSize, newId, type ArmyList } from '../model/list.ts';
import { listPoints } from '../model/points.ts';
import { dpTotal } from '../model/rules.ts';
import { validateList } from '../model/validate.ts';
import { collectionIssues, tracksFaction, type Collection } from '../model/collection.ts';
import { addUnit, duplicateUnit, removeUnit, updateUnit } from '../model/edit.ts';
import { ExportMenu } from './ExportMenu.tsx';
import { PrintView } from './PrintView.tsx';
import { CombatView } from './CombatView.tsx';
import { MatchupView } from './MatchupView.tsx';
import { ArmySetup } from './ArmySetup.tsx';
import { Roster } from './Roster.tsx';
import { UnitBrowser, allyPointsLabel } from './UnitBrowser.tsx';
import { UnitEditor } from './UnitEditor.tsx';
import { RulesPanel } from './RulesPanel.tsx';
import { IssuesButton } from './IssuesPanel.tsx';

interface Props {
  list: ArmyList;
  /** Every saved list (opponents for List vs List). */
  lists: ArmyList[];
  /** The models owned: units the collection can't cover are noted. */
  collection: Collection;
  index: DataIndex;
  onChange: (fn: (l: ArmyList) => ArmyList) => void;
  onClose: () => void;
  /** Where the back button goes (default "Lists"). */
  backLabel?: string;
  /** Opens another list from List vs List; back from it returns to List vs List. */
  onOpenList: (id: string) => void;
}

const DEFAULT_WIDTHS = { left: 400, right: 440 };
const COLUMN_LIMITS = { left: { min: 260, max: 720 }, right: { min: 300, max: 760 } };

type FactionState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; f: FactionIndex };

export function Builder({ list, lists, collection, index, onChange, onClose, backLabel = 'Lists', onOpenList }: Props) {
  const [fs, setFs] = useState<FactionState>({ status: 'loading' });
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  /** false: builder; true: Combat page; a uid: Combat page with that unit attacking. */
  const [combat, setCombat] = useState<boolean | string>(false);
  const [matchup, setMatchup] = useState(false);
  // The right-hand column starts at the top whenever a different unit is selected.
  const sideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    sideRef.current?.scrollTo({ top: 0 });
  }, [selectedUid]);
  const [widths, setWidths] = useState(() => {
    const saved = loadPref<{ left?: unknown; right?: unknown }>('columnWidths', {});
    const pick = (v: unknown, d: number, lim: { min: number; max: number }) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(lim.max, Math.max(lim.min, v)) : d;
    return {
      left: pick(saved.left, DEFAULT_WIDTHS.left, COLUMN_LIMITS.left),
      right: pick(saved.right, DEFAULT_WIDTHS.right, COLUMN_LIMITS.right),
    };
  });

  useEffect(() => {
    let live = true;
    setFs({ status: 'loading' });
    loadFactionIndex(list.factionId)
      .then((f) => live && setFs({ status: 'ok', f }))
      .catch((e: unknown) => live && setFs({ status: 'error', message: String(e) }));
    return () => {
      live = false;
    };
  }, [list.factionId]);

  const f = fs.status === 'ok' ? fs.f : null;
  const issues = useMemo(
    () => (f ? [...validateList(list, f), ...collectionIssues(collection, list, (id) => f.datasheets.get(id)?.name)] : []),
    [list, f, collection],
  );
  const factionName = index.factions.find((x) => x.id === list.factionId)?.name ?? list.factionId;

  if (!f) {
    return (
      <main className="page">
        <button className="ghost" onClick={onClose}>← {backLabel}</button>
        <p className={fs.status === 'error' ? 'warn' : 'muted'}>
          {fs.status === 'error' ? `Couldn't load ${factionName}: ${fs.message}` : `Loading ${factionName}…`}
        </p>
      </main>
    );
  }

  if (printing) return <PrintView list={list} f={f} onClose={() => setPrinting(false)} />;
  if (combat)
    return (
      <CombatView
        lists={lists}
        listId={list.id}
        index={index}
        attackerUid={typeof combat === 'string' ? combat : undefined}
        backLabel={list.name}
        onClose={() => setCombat(false)}
      />
    );
  if (matchup) return <MatchupView lists={lists} index={index} attackerId={list.id} backLabel={list.name} onClose={() => setMatchup(false)}
        onOpenList={(id) => (id === list.id ? setMatchup(false) : onOpenList(id))} />;

  const size = battleSize(list.battleSize);
  const points = listPoints(list, f);
  const dp = dpTotal(list, f);
  const selected = list.units.find((u) => u.uid === selectedUid) ?? null;

  return (
    <div className="builder-page">
      <header className="builder-head">
        <button className="ghost" onClick={onClose} title={backLabel === 'Lists' ? 'Back to your lists' : `Back to ${backLabel}`}>← {backLabel}</button>
        <input
          className="list-name"
          // Grows to fit the name, up to 320px; never shrinks below a short name (see .list-name).
          style={{
            maxWidth: `min(calc(${Math.max(list.name.length, 8) + 2}ch + 16px), 320px, 60vw)`,
            minWidth: `min(calc(${Math.max(list.name.length, 8) + 2}ch + 16px), 11em, 60vw)`,
          }}
          value={list.name}
          onChange={(e) => onChange((l) => ({ ...l, name: e.target.value }))}
          aria-label="List name"
        />
        <span className="muted">{factionName}</span>
        <span className="spacer head-motto"><Motto seed={list.id} /></span>
        <span className={`stat ${points > size.points ? 'bad' : ''}`}><b>{points}</b> / {size.points} pts</span>
        <span className="stat"><b>{dp}</b> DP</span>
        <IssuesButton issues={issues} onSelect={setSelectedUid} />
        {tracksFaction(collection, list.factionId) && (
          <label className="toggle small" title="Note units in this list your model collection can't cover">
            <input
              type="checkbox"
              checked={list.checkCollection !== false}
              onChange={(e) => onChange((l) => {
                const { checkCollection: _, ...rest } = l;
                return e.target.checked ? rest : { ...rest, checkCollection: false };
              })}
            />
            Check collection
          </label>
        )}
        <button className="ghost" onClick={() => setCombat(true)} title="Simulate attacks by a unit in this list">Combat</button>
        <button className="ghost" onClick={() => setMatchup(true)} title="Simulate every unit in this list attacking every unit of another list">List vs List</button>
        <ThemeSwitcher />
        <ExportMenu list={list} f={f} onPrint={() => setPrinting(true)} />
      </header>

      <div className="builder" style={{ '--left-w': `${widths.left}px`, '--right-w': `${widths.right}px` } as CSSProperties}>
        <aside className="col left">
          <UnitBrowser
            list={list}
            f={f}
            collection={collection}
            onAdd={(ds) => {
              const uid = newId();
              const ally = !!f.allyRuleOf(ds);
              onChange((l) => {
                const added = addUnit(l, ds, uid).list;
                // Allies use their ally price (e.g. "Assigned Agent") and are never auto-made Warlord.
                return ally ? updateUnit(added, uid, { pointsLabel: allyPointsLabel(ds, true), isWarlord: false }) : added;
              });
              setSelectedUid(uid);
            }}
          />
        </aside>
        <Resizer
          side="left" label="Resize left column" width={widths.left} defaultWidth={DEFAULT_WIDTHS.left} {...COLUMN_LIMITS.left}
          onResize={(w) => setWidths((s) => ({ ...s, left: w }))}
          onCommit={(w) => savePref('columnWidths', { ...widths, left: w })}
        />

        <section className="col mid">
          <Roster
            list={list}
            f={f}
            issues={issues}
            selectedUid={selectedUid}
            onSelect={setSelectedUid}
            onDuplicate={(uid) => {
              const copy = newId();
              onChange((l) => duplicateUnit(l, uid, copy).list);
              setSelectedUid(copy);
            }}
            onRemove={(uid) => {
              onChange((l) => removeUnit(l, uid));
              if (selectedUid === uid) setSelectedUid(null);
            }}
            onCombat={(uid) => setCombat(uid)}
          />
        </section>

        <Resizer
          side="right" label="Resize right column" width={widths.right} defaultWidth={DEFAULT_WIDTHS.right} {...COLUMN_LIMITS.right}
          onResize={(w) => setWidths((s) => ({ ...s, right: w }))}
          onCommit={(w) => savePref('columnWidths', { ...widths, right: w })}
        />
        <aside className="col side" ref={sideRef}>
          <ArmySetup list={list} f={f} onChange={onChange} />
          {selected ? (
            <UnitEditor
              key={selected.uid}
              list={list}
              f={f}
              unit={selected}
              issues={issues.filter((i) => i.unitUid === selected.uid)}
              onChange={onChange}
              onSelect={setSelectedUid}
            />
          ) : (
            <>
              <p className="muted small side-hint">Select a unit in your list to edit its wargear, enhancement and leader.</p>
              <h2 className="side-title">Army rules</h2>
              <RulesPanel list={list} f={f} />
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
