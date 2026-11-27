import { useEffect, useMemo, useRef, useState } from 'react';
import { backupFilename, backupText, dedupeNames, parseBackup } from '../export/backup.ts';
import { downloadFile } from '../export/text.ts';
import type { DataIndex } from '../shared/types.ts';
import { BATTLE_SIZES, battleSize, newId, newList, type ArmyList, type BattleSizePoints } from '../model/list.ts';
import { FactionIndex } from '../model/faction.ts';
import { listPoints } from '../model/points.ts';
import { loadFactionIndex } from '../data/load.ts';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { Motto } from './Motto.tsx';

interface Props {
  index: DataIndex;
  lists: ArmyList[];
  onOpen: (id: string) => void;
  onCreate: (l: ArmyList) => void;
  onDelete: (id: string) => void;
  onDuplicate: (l: ArmyList) => void;
  onImport: (lists: ArmyList[]) => void;
}

/** Points totals per list. Loads only the factions the lists use (cached by loadFaction). */
function useListPoints(lists: ArmyList[]): Map<string, number | null> {
  const [byFaction, setByFaction] = useState<Map<string, FactionIndex | null>>(new Map());
  const factionIds = [...new Set(lists.map((l) => l.factionId))].sort().join(',');
  useEffect(() => {
    let live = true;
    const ids = factionIds ? factionIds.split(',') : [];
    Promise.all(ids.map((id) => loadFactionIndex(id).then((fi) => [id, fi] as const).catch(() => [id, null] as const)))
      .then((pairs) => live && setByFaction(new Map(pairs)));
    return () => {
      live = false;
    };
  }, [factionIds]);
  return useMemo(() => {
    const m = new Map<string, number | null>();
    for (const l of lists) {
      const f = byFaction.get(l.factionId);
      m.set(l.id, f ? listPoints(l, f) : null);
    }
    return m;
  }, [lists, byFaction]);
}

export function Home({ index, lists, onOpen, onCreate, onDelete, onDuplicate, onImport }: Props) {
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importFile = async (file: File) => {
    const result = parseBackup(await file.text());
    if ('error' in result) {
      setImportMsg({ ok: false, text: result.error });
      return;
    }
    const known = new Set(index.factions.map((x) => x.id));
    const usable = result.lists.filter((l) => known.has(l.factionId));
    const skipped = result.lists.length - usable.length;
    onImport(dedupeNames(usable, lists));
    setImportMsg({
      ok: usable.length > 0,
      text: `Imported ${usable.length} list${usable.length === 1 ? '' : 's'}` + (skipped ? `; skipped ${skipped} for factions not in your data` : '') + '.',
    });
  };
  const factions = index.factions.filter((f) => f.datasheetCount > 0);
  const totals = useListPoints(lists);
  const [name, setName] = useState('');
  const [factionId, setFactionId] = useState(factions[0]?.id ?? '');
  const [points, setPoints] = useState<BattleSizePoints>(2000);
  const factionName = (id: string) => index.factions.find((f) => f.id === id)?.name ?? id;

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>40k List Builder</h1>
          <p className="home-motto"><Motto /></p>
          <p className="muted small">Data exported {index.sourceUpdated} · imported {new Date(index.generatedAt).toLocaleDateString()}</p>
        </div>
        <ThemeSwitcher />
      </header>

      <section className="card">
        <h2>New list</h2>
        <form
          className="new-list"
          onSubmit={(e) => {
            e.preventDefault();
            if (!factionId) return;
            onCreate(newList(factionId, name.trim() || `${factionName(factionId)} ${points}`, points));
            setName('');
          }}
        >
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My army" />
          </label>
          <label>
            Faction
            <select value={factionId} onChange={(e) => setFactionId(e.target.value)}>
              {factions.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label>
            Battle size
            <select value={points} onChange={(e) => setPoints(Number(e.target.value) as BattleSizePoints)}>
              {BATTLE_SIZES.map((b) => <option key={b.points} value={b.points}>{b.name} ({b.points} pts)</option>)}
            </select>
          </label>
          <button type="submit" className="primary">Create</button>
        </form>
      </section>

      <section className="card">
        <div className="lists-head">
          <h2>Your lists</h2>
          <span className="row-actions">
            <button className="ghost" onClick={() => fileInput.current?.click()}>Import (.json)</button>
            <button className="ghost" disabled={!lists.length} onClick={() => downloadFile(backupFilename(lists), backupText(lists), 'application/json')}>Back up all</button>
          </span>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importFile(file);
              e.target.value = '';
            }}
          />
        </div>
        {importMsg && <p className={importMsg.ok ? 'good small' : 'bad small'}>{importMsg.text}</p>}
        {lists.length === 0 ? (
          <p className="muted">No lists yet. They're saved in this browser.</p>
        ) : (
          <ul className="list-index">
            {[...lists].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((l) => (
              <li key={l.id}>
                <button className="link" onClick={() => onOpen(l.id)}>{l.name}</button>
                {(() => {
                  const total = totals.get(l.id);
                  const over = total != null && total > l.battleSize;
                  return (
                    <span className={`list-points ${over ? 'bad' : ''}`} title={over ? `${total! - l.battleSize} pts over the limit` : undefined}>
                      <b>{total == null ? '…' : total}</b>/{l.battleSize}
                    </span>
                  );
                })()}
                <span className="muted small">
                  {factionName(l.factionId)} · {battleSize(l.battleSize).name} · {l.units.length} units · edited {new Date(l.updatedAt).toLocaleString()}
                </span>
                <span className="row-actions">
                  <button className="ghost" onClick={() => onDuplicate({ ...structuredClone(l), id: newId(), name: `${l.name} (copy)`, updatedAt: new Date().toISOString() })}>Duplicate</button>
                  <button className="ghost danger" onClick={() => { if (confirm(`Delete "${l.name}"? This can't be undone.`)) onDelete(l.id); }}>Delete</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="site-footer muted small">
        Unofficial fan project, not affiliated with or endorsed by Games Workshop. Warhammer 40,000 and
        related names are trademarks of Games Workshop Limited. Free software under the GNU GPL v3.
      </footer>
    </main>
  );
}
