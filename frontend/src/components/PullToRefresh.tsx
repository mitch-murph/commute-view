import { useEffect, useRef, useState } from 'react';

/** How far the spinner has to be dragged to refresh, and how far it can go. */
const TRIGGER = 60;
const LIMIT = 90;

/**
 * Put first inside a screen's scrolling list. Dragging down calls `onRefresh`, either from the top
 * of the list or from the bars above it, however far the list is scrolled.
 * The app turns off the browser's own version (and installed apps may not have one).
 */
export function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onRefresh);
  latest.current = onRefresh;
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const list = ref.current?.parentElement;
    const screen = list?.closest<HTMLElement>('.screen');
    if (!list || !screen) return;
    let from: { x: number; y: number } | null = null;
    let distance = 0;
    let refreshing = false;

    const set = (v: number) => { distance = v; setPull(v); };
    const cancel = () => { from = null; set(0); };
    // Whether a drag starting here may pull. The controls below the list never do.
    const pullable = (target: Element, y: number) => {
      if (list.contains(target)) return list.scrollTop <= 0;
      // An open notices panel scrolls by itself.
      return y < list.getBoundingClientRect().top && (target.closest('.panel')?.scrollTop ?? 0) <= 0;
    };
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      const ok = !refreshing && e.touches.length === 1 && pullable(e.target as Element, t.clientY);
      from = ok ? { x: t.clientX, y: t.clientY } : null;
      set(0);
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      // Anything but a downward drag is left alone.
      if (!distance && (dy <= 0 || Math.abs(dx) > dy)) { from = null; return; }
      if (e.cancelable) e.preventDefault();
      set(Math.max(0, Math.min(LIMIT, dy / 2)));
    };
    const end = () => {
      const go = from !== null && distance >= TRIGGER;
      cancel();
      if (!go) return;
      refreshing = true;
      setBusy(true);
      // Spin long enough to be seen, even when the answer is instant.
      Promise.all([latest.current(), new Promise(done => setTimeout(done, 500))])
        .finally(() => { refreshing = false; setBusy(false); });
    };

    screen.addEventListener('touchstart', start, { passive: true });
    screen.addEventListener('touchmove', move, { passive: false });
    screen.addEventListener('touchend', end);
    screen.addEventListener('touchcancel', cancel);
    return () => {
      screen.removeEventListener('touchstart', start);
      screen.removeEventListener('touchmove', move);
      screen.removeEventListener('touchend', end);
      screen.removeEventListener('touchcancel', cancel);
    };
  }, []);

  const y = busy ? TRIGGER : pull;
  return (
    <div className="ptr" ref={ref} role="status">
      {y > 0 && (
        <span
          className={`ptr-spin${busy ? ' busy' : ''}${y >= TRIGGER ? ' ready' : ''}`}
          style={{ translate: `0 ${y - 40}px`, rotate: busy ? undefined : `${y * 4}deg` }}
          aria-label={busy ? 'Refreshing' : undefined}
        >↻</span>
      )}
    </div>
  );
}
