import { useRef } from 'react';

interface Props {
  /** Which column this handle resizes; dragging toward the middle column makes it wider. */
  side: 'left' | 'right';
  width: number;
  min: number;
  max: number;
  defaultWidth: number;
  label: string;
  onResize: (width: number) => void;
  /** Called once a drag or key press finishes, to persist the width. */
  onCommit: (width: number) => void;
}

const STEP = 16;

/** Vertical divider between grid columns: drag, arrow keys, double-click to reset. */
export function Resizer({ side, width, min, max, defaultWidth, label, onResize, onCommit }: Props) {
  const drag = useRef<{ x: number; w: number; last: number; max: number } | null>(null);
  const clamp = (w: number, hi = max) => Math.round(Math.min(hi, Math.max(min, w)));

  /**
   * The column's rendered width and how wide it can really get: it may only take
   * space the middle column can spare above its CSS minimum.
   */
  const measure = (handle: HTMLElement) => {
    const column = (side === 'left' ? handle.previousElementSibling : handle.nextElementSibling) as HTMLElement | null;
    const middle = (side === 'left' ? handle.nextElementSibling : handle.previousElementSibling) as HTMLElement | null;
    const current = column ? column.getBoundingClientRect().width : width;
    const middleMin = middle ? parseFloat(getComputedStyle(middle).minWidth) || 360 : 360;
    const spare = middle ? Math.max(0, middle.getBoundingClientRect().width - Math.max(middleMin, 360)) : Infinity;
    return { current: Math.round(current), max: Math.min(max, Math.round(current + spare)) };
  };

  return (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const m = measure(e.currentTarget);
        drag.current = { x: e.clientX, w: m.current, last: m.current, max: m.max };
        document.body.classList.add('resizing');
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        d.last = clamp(side === 'left' ? d.w + dx : d.w - dx, d.max);
        onResize(d.last);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        drag.current = null;
        document.body.classList.remove('resizing');
        onCommit(d.last);
      }}
      onDoubleClick={() => {
        onResize(defaultWidth);
        onCommit(defaultWidth);
      }}
      onKeyDown={(e) => {
        const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
        const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
        const m = measure(e.currentTarget);
        let next: number | null = null;
        if (e.key === grow) next = clamp(m.current + STEP, m.max);
        else if (e.key === shrink) next = clamp(m.current - STEP, m.max);
        else if (e.key === 'Home') next = min;
        else if (e.key === 'End') next = m.max;
        if (next === null) return;
        e.preventDefault();
        onResize(next);
        onCommit(next);
      }}
    />
  );
}
