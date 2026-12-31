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
 * Opens a train list at the first one that hasn't left, with departed trains above it.
 * It keeps up as trains leave, until you scroll or tap the list yourself. Reopening the app
 * or loading a new list starts over. Spread the result onto the scrolling element.
 */
export function useStartAtNext(trips: { id: string; depart: number }[], now: number) {
  const ref = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const [wakes, setWakes] = useState(0);
  const first = trips[0]?.id;
  const next = trips.find(t => t.depart >= now)?.id;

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
    if (!first) touched.current = false;
    const el = ref.current;
    if (!el || touched.current) return;
    const row = el.querySelector('.row:not(.departed)');
    if (row) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, [first, next, trips.length, wakes]);

  const touch = () => { touched.current = true; };
  return { ref, onPointerDown: touch, onWheel: touch };
}

/** Calls `onNear` when the element given the returned ref is close to being scrolled into view. */
export function useNearView(onNear: () => void, busy: boolean) {
  const [el, ref] = useState<HTMLElement | null>(null);
  const latest = useRef(onNear);
  latest.current = onNear;
  // Watching afresh after each load reports again if the element is still in view.
  useEffect(() => {
    if (!el || busy) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && latest.current(), { root: el.parentElement, rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [el, busy]);
  return ref;
}

/** Horizontal swipe handlers. Vertical scrolling is left alone. */
export function useSwipe(onLeft: () => void, onRight: () => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const { clientX: x, clientY: y } = e.touches[0];
      // The screen edges belong to the phone's own back gesture, and two fingers to zoom.
      from.current = e.touches.length === 1 && x > 24 && x < innerWidth - 24 ? { x, y } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      if (!from.current) return;
      const dx = e.changedTouches[0].clientX - from.current.x;
      const dy = e.changedTouches[0].clientY - from.current.y;
      from.current = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) (dx < 0 ? onLeft : onRight)();
    },
  };
}
