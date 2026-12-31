import { useCallback, useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from 'react';

/** Re-renders every `ms` so countdowns stay fresh. */
export function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    const wake = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', wake); };
  }, [ms]);
  return now;
}

/** Whether a CSS media query currently matches. */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

/** useState that survives reloads. Storage failures (private mode, quota) are ignored. */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`cv:${key}`);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch { return initial; }
  });
  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue(prev => {
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      try { localStorage.setItem(`cv:${key}`, JSON.stringify(v)); } catch { /* ignore */ }
      return v;
    });
  }, [key]);
  return [value, set] as const;
}

/** Tiny hash router: "#/train/<id>" -> { name: 'train', id }. */
export function useRoute() {
  const read = () => {
    const [, name = '', id = ''] = location.hash.replace(/^#/, '').split('/');
    return { name, id: decodeURIComponent(id) };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

/**
 * Opens a train list with the `target` train at the top, or `above` rows down from it.
 * It keeps up as the target changes, until you scroll or tap the list yourself; after that,
 * rows added above leave what you're looking at where it is. Reopening the app or loading a new
 * list starts over. Spread the result onto the scrolling element, and give each row a `data-id`.
 */
export function useListScroll(trips: { id: string }[], target: string | undefined, above: number) {
  const ref = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const tops = useRef(new Map<string, number>()); // where each row was at the last render
  const [wakes, setWakes] = useState(0);
  const first = trips[0]?.id;

  useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      touched.current = false;
      setWakes(n => n + 1);
    };
    document.addEventListener('visibilitychange', wake);
    return () => document.removeEventListener('visibilitychange', wake);
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rows = [...el.querySelectorAll<HTMLElement>('[data-id]')];
    if (touched.current) {
      const seen = rows.find(r => {
        const top = tops.current.get(r.dataset.id!);
        return top !== undefined && top + r.offsetHeight > el.scrollTop;
      });
      const moved = seen ? seen.offsetTop - tops.current.get(seen.dataset.id!)! : 0;
      if (moved) el.scrollTop += moved;
    }
    tops.current = new Map(rows.map(r => [r.dataset.id!, r.offsetTop]));
  });

  useLayoutEffect(() => {
    if (!first) touched.current = false;
    const el = ref.current;
    if (!el || touched.current) return;
    const row = [...el.querySelectorAll<HTMLElement>('[data-id]')].find(r => r.dataset.id === target);
    if (row) el.scrollTop = row.offsetTop - above * row.offsetHeight;
  }, [first, target, above, trips.length, wakes]);

  const touch = () => { touched.current = true; };
  return { ref, onPointerDown: touch, onWheel: touch };
}

/** Calls `onNear` when the element given the returned ref is close to being scrolled into view. */
export function useNearView(onNear: () => void, busy: boolean, margin = 400) {
  const [el, ref] = useState<HTMLElement | null>(null);
  const latest = useRef(onNear);
  latest.current = onNear;
  // Watching afresh after each load reports again if the element is still in view.
  useEffect(() => {
    if (!el || busy) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && latest.current(), { root: el.parentElement, rootMargin: `${margin}px` });
    io.observe(el);
    return () => io.disconnect();
  }, [el, busy, margin]);
  return ref;
}

/**
 * Drags the element given `track` sideways with the finger. Letting go past halfway, or with a
 * flick, carries on and calls `onLeft` or `onRight`; otherwise it springs back. Vertical
 * scrolling is left alone. `page` identifies what is showing, so the track recentres when it changes.
 */
export function useSwipePager(page: string, onLeft?: () => void, onRight?: () => void) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; at: number; dx: number; sideways?: boolean } | null>(null);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);

  const move = (x: string, animate: boolean) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${SETTLE_MS}ms ease-out` : 'none';
    el.style.transform = x && `translateX(${x})`;
  };

  useLayoutEffect(() => {
    clearTimeout(settling.current);
    settling.current = undefined;
    move('', false);
  }, [page]);
  useEffect(() => () => clearTimeout(settling.current), []);

  const release = (cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.sideways) return;
    const go = d.dx < 0 ? onLeft : onRight;
    const flick = Math.abs(d.dx) > 30 && Math.abs(d.dx) / (Date.now() - d.at) > 0.5;
    if (cancelled || !go || !(flick || Math.abs(d.dx) > track.current!.clientWidth / 2)) return move('', true);
    move(d.dx < 0 ? '-100%' : '100%', true);
    settling.current = setTimeout(() => { settling.current = undefined; go(); }, SETTLE_MS);
  };

  const handlers = {
    onTouchStart: (e: TouchEvent) => {
      const { clientX: x, clientY: y } = e.touches[0];
      // The screen edges belong to the phone's own back gesture, and two fingers to zoom.
      const ok = !settling.current && e.touches.length === 1 && x > 24 && x < innerWidth - 24;
      if (!ok) release(true);
      drag.current = ok ? { x, y, at: Date.now(), dx: 0 } : null;
    },
    onTouchMove: (e: TouchEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.touches[0].clientX - d.x;
      const dy = e.touches[0].clientY - d.y;
      // The first few pixels decide whether this is a swipe or a scroll.
      if (d.sideways === undefined && Math.hypot(dx, dy) > 10) d.sideways = Math.abs(dx) > Math.abs(dy);
      if (!d.sideways) return;
      d.dx = dx;
      // Heavy resistance where there is no further train.
      move(`${(dx < 0 ? onLeft : onRight) ? dx : dx / 4}px`, false);
    },
    onTouchEnd: () => release(false),
    onTouchCancel: () => release(true),
  };

  return { track, handlers };
}

const SETTLE_MS = 200;
