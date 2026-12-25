import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const FIRST = 60;
const STEP = 40;

export function nextLimit(limit: number, total: number): number {
  return Math.min(limit, Math.max(FIRST, total));
}

export function limitForScroll(limit: number, total: number, rowHeight: number, bottom: number): number {
  if (rowHeight <= 0) return limit;
  const needed = Math.ceil(bottom / rowHeight) + STEP;
  return needed > limit ? Math.min(needed, total) : limit;
}

function whenIdle(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn, { timeout: 500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 40);
  return () => window.clearTimeout(id);
}

export function useGradualList(total: number) {
  const box = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(FIRST);
  const [rowHeight, setRowHeight] = useState(0);
  const capped = nextLimit(limit, total);
  if (capped !== limit) setLimit(capped);
  const shown = Math.min(capped, total);
  const rest = total - shown;

  useLayoutEffect(() => {
    if (!rest || !box.current) return;
    const rows = box.current.querySelectorAll<HTMLElement>(':scope > .item');
    if (rows.length > 1) setRowHeight(rows[1]!.offsetTop - rows[0]!.offsetTop);
  }, [rest > 0]);

  useEffect(() => {
    if (!rest) return;
    return whenIdle(() => setLimit((l) => l + STEP));
  }, [rest]);

  const onScroll = useCallback(() => {
    const el = box.current;
    if (el && rest) setLimit((l) => limitForScroll(l, total, rowHeight, el.scrollTop + el.clientHeight));
  }, [rest, total, rowHeight]);

  return { box, shown, spacer: rest * rowHeight, onScroll };
}
