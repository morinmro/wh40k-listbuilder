import { useState } from 'react';
import type { FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { copyText, downloadFile, downloadText, exportListText, safeFilename } from '../export/text.ts';
import { backupFilename, backupText } from '../export/backup.ts';
import { usePopover } from './usePopover.ts';

/** Header "Export ▾" menu: text file, clipboard, printable roster, and a .json backup. */
export function ExportMenu({ list, f, onPrint }: { list: ArmyList; f: FactionIndex; onPrint: () => void }) {
  const { open, setOpen, ref } = usePopover<HTMLDivElement>();
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);

  const run = (fn: () => void) => () => {
    fn();
    setOpen(false);
  };

  return (
    <div className="export-menu" ref={ref}>
      <button className="primary" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
        {copied === 'ok' ? 'Copied ✓' : copied === 'fail' ? 'Copy failed' : 'Export'} <span className="caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="export-pop" role="menu">
          <button role="menuitem" onClick={run(() => downloadText(safeFilename(list.name), exportListText(list, f)))}>
            <b>Download .txt</b>
            <span className="muted small">Official app format</span>
          </button>
          <button
            role="menuitem"
            onClick={run(() => {
              void copyText(exportListText(list, f)).then((ok) => {
                setCopied(ok ? 'ok' : 'fail');
                setTimeout(() => setCopied(null), 2000);
              });
            })}
          >
            <b>Copy text</b>
            <span className="muted small">For Discord or a tournament site</span>
          </button>
          <button role="menuitem" onClick={run(onPrint)}>
            <b>Print / PDF…</b>
            <span className="muted small">Roster with unit cards</span>
          </button>
          <button role="menuitem" onClick={run(() => downloadFile(backupFilename([list]), backupText([list]), 'application/json'))}>
            <b>Save backup (.json)</b>
            <span className="muted small">Re-import it on any computer</span>
          </button>
        </div>
      )}
    </div>
  );
}
