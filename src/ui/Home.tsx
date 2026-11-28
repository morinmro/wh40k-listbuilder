import { useEffect, useMemo, useRef, useState } from 'react';
import { backupFilename, backupText, dedupeNames, parseBackup } from '../export/backup.ts';
import { downloadFile } from '../export/text.ts';
import { buildImportedList, findFaction, parseListText } from '../export/importText.ts';
import { LIST_PAGE_ROUTE, listPageUrl, parseListPage } from '../export/importLink.ts';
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
  const [textOpen, setTextOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [textResult, setTextResult] = useState<{ ok: boolean; text: string; notes: string[]; listId?: string } | null>(null);
  /** Import list text; true when a list was added. */
  const importText = async (text: string, extra: { author?: string | null; event?: string | null } = {}) => {
    const parsed = parseListText(text);
    const factionId = findFaction(parsed, index);
    if (!factionId) {
      setTextResult({ ok: false, text: 'No faction found: one of the lines after the list name should name a faction in your data.', notes: [] });
      return false;
    }
    try {
      const f = await loadFactionIndex(factionId);
      const { list, notes } = buildImportedList(parsed, f);
      const [named] = dedupeNames([{ ...list, author: extra.author ?? null, event: extra.event ?? null }], lists);
      onImport([named!]);
      const by = [extra.author && `by ${extra.author}`, extra.event].filter(Boolean).join(', ');
      setTextResult({
        ok: true,
        text: `Imported "${named!.name}"${by ? ` (${by})` : ''} with ${list.units.length} unit${list.units.length === 1 ? '' : 's'}.`,
        notes,
        listId: named!.id,
      });
      return true;
    } catch (e) {
      setTextResult({ ok: false, text: `Couldn't load the faction's data: ${(e as Error).message}`, notes: [] });
      return false;
    }
  };
  const [link, setLink] = useState('');
  const [fetching, setFetching] = useState(false);
  const importLink = async () => {
    const url = listPageUrl(link);
    if (!url) {
      setTextResult({ ok: false, text: 'That isn’t a listhammer.info list link (https://listhammer.info/list/…).', notes: [] });
      return;
    }
    setFetching(true);
    setTextResult(null);
    try {
      const r = await fetch(`${LIST_PAGE_ROUTE}?url=${encodeURIComponent(url)}`);
      const body = await r.text();
      if (!r.ok) {
        setTextResult({
          ok: false,
          text: r.status === 404 ? 'Link import needs the app running with npm run dev.' : `Couldn't fetch the list: ${body}`,
          notes: [],
        });
        return;
      }
      const page = parseListPage(body);
      if (!page) {
        setTextResult({ ok: false, text: 'No list found on that page. Use its Copy list button and paste the text below instead.', notes: [] });
        return;
      }
      if (await importText(page.text, page)) setLink('');
    } catch (e) {
      setTextResult({ ok: false, text: `Couldn't fetch the list: ${(e as Error).message}`, notes: [] });
    } finally {
      setFetching(false);
    }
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
            <button className="ghost" aria-expanded={textOpen} onClick={() => setTextOpen((o) => !o)}>Import text or link</button>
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
        {textOpen && (
          <div className="import-text">
            <form
              className="import-link"
              onSubmit={(e) => {
                e.preventDefault();
                void importLink();
              }}
            >
              <label className="field">
                Link to a list on listhammer.info
                <input type="url" value={link} placeholder="https://listhammer.info/list/…" onChange={(e) => setLink(e.target.value)} />
              </label>
              <button type="submit" className="primary" disabled={!link.trim() || fetching}>{fetching ? 'Fetching…' : 'Import link'}</button>
            </form>
            <p className="muted small">The app fetches just that page, when you click. Author and Event are filled in from it.</p>
            <label className="field">
              Or paste a list in the official app's text format
              <textarea
                value={pasted}
                rows={10}
                spellCheck={false}
                placeholder={'My list (2,000 Points)\nFaction\nDetachment (1 Detachment Point)\n...'}
                onChange={(e) => setPasted(e.target.value)}
              />
            </label>
            <span className="row-actions">
              <button className="primary" disabled={!pasted.trim()} onClick={() => void importText(pasted).then((ok) => ok && setPasted(''))}>Import</button>
              <button className="ghost" onClick={() => { setTextOpen(false); setTextResult(null); }}>Close</button>
            </span>
          </div>
        )}
        {textResult && (
          <div className="import-result small">
            <p className={textResult.ok ? 'good' : 'bad'}>
              {textResult.text}{' '}
              {textResult.listId && <button className="link" onClick={() => onOpen(textResult.listId!)}>Open it</button>}
            </p>
            {textResult.ok && (textResult.notes.length ? (
              <>
                <p className="muted">Check these:</p>
                <ul>{textResult.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </>
            ) : <p className="muted">Everything matched the text, including points.</p>)}
          </div>
        )}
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
                  {factionName(l.factionId)} · {battleSize(l.battleSize).name} · {l.units.length} units
                  {l.author && <> · by {l.author}</>}
                  {l.event && <> · {l.event}</>} · edited {new Date(l.updatedAt).toLocaleString()}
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
