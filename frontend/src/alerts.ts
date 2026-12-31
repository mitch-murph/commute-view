import { api } from './api';
import { DAY, MIN, dayKey, shortDate, sydneyParams, clock } from './time';
import { lineCode } from './transit';

export interface Notice { text: string; url?: string; trackwork: boolean }
export interface LineAlerts { cancelled: Set<string>; late: Set<string>; notices: Map<string, Notice> }
export interface Works { from: number; to: number; lines: string[]; text: string; url?: string }
export interface Alerts { lines: Record<string, LineAlerts>; works: Works[] }

interface Info {
  id: string;
  type: string;
  subtitle?: string;
  priority?: string;
  url?: string;
  properties?: { announcementType?: string };
  affected?: { lines?: { number?: string; trips?: any[] }[] };
  timestamps?: { validity?: { from: string; to: string }[] };
}

/** The alert feed keeps old notices open forever, so check the actual trip and validity times. */
export function readAlerts(list: Info[], now = Date.now()): Record<string, LineAlerts> {
  const lines: Record<string, LineAlerts> = {};
  const line = (code: string) => (lines[code] ??= { cancelled: new Set(), late: new Set(), notices: new Map() });

  for (const info of list) {
    const affected = info.affected?.lines ?? [];
    if (info.type === 'tripMessage') {
      for (const l of affected) {
        const code = lineCode(l.number);
        if (!code) continue;
        for (const trip of l.trips ?? []) {
          const start = new Date(trip.departureTimePlannedJourneyOrigin).getTime();
          if (!(start > now - 90 * MIN && start < now + 120 * MIN)) continue;
          const id = trip.realtimeTripId ?? `${trip.tripCode}-${start}`;
          if (info.subtitle === 'Cancelled') line(code).cancelled.add(id);
          else if (info.subtitle === 'Running late') line(code).late.add(id);
        }
      }
    } else if (info.type === 'lineInfo' && info.priority !== 'veryLow') {
      const active = (info.timestamps?.validity ?? []).some(v => new Date(v.from).getTime() <= now && new Date(v.to).getTime() >= now);
      if (!active) continue;
      for (const l of affected) {
        const code = lineCode(l.number);
        if (code) line(code).notices.set(info.id, {
          text: info.subtitle ?? '', url: info.url, trackwork: info.properties?.announcementType === 'trackwork',
        });
      }
    }
  }
  return lines;
}

/** Bus replacements and closures in the next two weeks, soonest first. */
export function readWorks(list: Info[], now = Date.now()): Works[] {
  return list.flatMap(info => {
    if (info.type !== 'lineInfo' || !/bus(es)? replace|do not run/i.test(info.subtitle ?? '')) return [];
    const lines = [...new Set((info.affected?.lines ?? []).map(l => lineCode(l.number)).filter((c): c is string => Boolean(c)))];
    return (info.timestamps?.validity ?? [])
      .map(v => ({ from: Date.parse(v.from), to: Date.parse(v.to), lines, text: info.subtitle ?? '', url: info.url }))
      .filter(w => w.to >= now && w.from <= now + 14 * DAY);
  }).sort((a, b) => a.from - b.from);
}

export async function loadAlerts(): Promise<Alerts> {
  const data = await api<{ infos?: { current?: Info[] } }>('add_info', { filterPublicationStatus: 'current', filterMOTType: '1' });
  const list = data.infos?.current ?? [];
  return { lines: readAlerts(list), works: readWorks(list) };
}

export type Level = 'good' | 'warn' | 'bad';

/** One summary for the lines that matter right now. Thresholds are a judgement call. */
export function summarise(alerts: Alerts | null, mine: Set<string>) {
  if (!alerts) return { level: 'good' as Level, label: 'Network status unknown', counts: '' };
  const data = [...mine].map(c => alerts.lines[c]).filter(Boolean);
  const cancelled = new Set(data.flatMap(d => [...d.cancelled])).size;
  const late = new Set(data.flatMap(d => [...d.late])).size;
  const notices = data.some(d => d.notices.size > 0);
  const counts = [cancelled && `${cancelled} cancelled`, late && `${late} late`].filter(Boolean).join(' · ');
  if (cancelled >= 3 || late + cancelled >= 8) return { level: 'bad' as Level, label: 'Major disruption on your lines', counts };
  if (cancelled || late >= 3) return { level: 'warn' as Level, label: 'Minor delays on your lines', counts };
  if (notices) return { level: 'warn' as Level, label: 'Service notices on your lines', counts };
  return { level: 'good' as Level, label: 'Your lines are running normally', counts };
}

/** "Sat 19 – Sun 20 Dec". Night works finish in the early hours, which still counts as the day before. */
export function period(w: Works): string {
  const last = w.to - 3 * 60 * MIN;
  const startsLate = Number(sydneyParams(w.from).itdTime.slice(0, 2)) >= 4;
  const start = `${shortDate(w.from)}${startsLate ? ` from ${clock(w.from)}` : ''}`;
  return dayKey(last) > dayKey(w.from) ? `${start} – ${shortDate(last)}` : start;
}
