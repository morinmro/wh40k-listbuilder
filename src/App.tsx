import { useCallback, useEffect, useState } from 'react';
import { DATA_FORMAT_VERSION, type DataIndex } from './shared/types.ts';
import { loadIndex } from './data/load.ts';
import { loadLists, saveLists } from './data/storage.ts';
import type { ArmyList } from './model/list.ts';
import { Home } from './ui/Home.tsx';
import { Builder } from './ui/Builder.tsx';
import { MatchupView } from './ui/MatchupView.tsx';
import { CombatView } from './ui/CombatView.tsx';

type IndexState = { status: 'loading' } | { status: 'missing' } | { status: 'ok'; index: DataIndex };

export function App() {
  const [indexState, setIndexState] = useState<IndexState>({ status: 'loading' });
  const [lists, setLists] = useState<ArmyList[]>(() => loadLists());
  const [activeId, setActiveId] = useState<string | null>(null);
  /** List vs List or Combat opened from the home page. */
  const [tool, setTool] = useState<'matchup' | 'combat' | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    loadIndex()
      .then((index) => setIndexState({ status: 'ok', index }))
      .catch(() => setIndexState({ status: 'missing' }));
  }, []);

  useEffect(() => {
    setSaveFailed(!saveLists(lists));
  }, [lists]);

  const updateActive = useCallback(
    (fn: (l: ArmyList) => ArmyList) =>
      setLists((ls) => ls.map((l) => (l.id === activeId ? { ...fn(l), updatedAt: new Date().toISOString() } : l))),
    [activeId],
  );

  if (indexState.status === 'loading') return <main className="page"><p className="muted">Loading data…</p></main>;
  if (indexState.status === 'missing')
    return (
      <main className="page">
        <h1>40k List Builder</h1>
        <p className="warn">
          No data found. Put the data extracts in <code>source-data/</code> and run <code>npm run import-data</code>.
        </p>
      </main>
    );

  const { index } = indexState;
  const active = lists.find((l) => l.id === activeId);

  return (
    <>
      {index.formatVersion !== DATA_FORMAT_VERSION && (
        <div className="banner warn">The imported data is from an older importer. Run <code>npm run import-data</code> again.</div>
      )}
      {saveFailed && <div className="banner warn">Couldn't save lists in this browser's storage. Export your list to keep it.</div>}
      {tool === 'matchup' && !active ? (
        <MatchupView lists={lists} index={index} backLabel="Lists" onClose={() => setTool(null)} onOpenList={setActiveId} />
      ) : tool === 'combat' && !active ? (
        <CombatView lists={lists} index={index} backLabel="Lists" onClose={() => setTool(null)} />
      ) : active ? (
        <Builder
          // A new list starts fresh (not inside the previous list's List vs List).
          key={active.id}
          list={active}
          lists={lists}
          index={index}
          onChange={updateActive}
          onClose={() => setActiveId(null)}
          // Opened from List vs List: back returns there.
          backLabel={tool === 'matchup' ? 'List vs List' : tool === 'combat' ? 'Combat' : 'Lists'}
          onOpenList={(id) => {
            setTool('matchup');
            setActiveId(id);
          }}
        />
      ) : (
        <Home
          index={index}
          lists={lists}
          onOpen={setActiveId}
          onCreate={(l) => {
            setLists((ls) => [l, ...ls]);
            setActiveId(l.id);
          }}
          onDelete={(id) => setLists((ls) => ls.filter((l) => l.id !== id))}
          onDuplicate={(l) => setLists((ls) => [l, ...ls])}
          onImport={(imported) => setLists((ls) => [...imported, ...ls])}
          onMatchup={() => setTool('matchup')}
          onCombat={() => setTool('combat')}
        />
      )}
    </>
  );
}
