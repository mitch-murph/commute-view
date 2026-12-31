import { apiKey } from './config';

/** Overridable so the same code runs under Node for smoke tests. */
export const apiBase = { value: (import.meta.env?.VITE_API_BASE || '/api').replace(/\/+$/, '') };

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Transport NSW turns away bursts (429), so requests start at least this far apart. */
const GAP_MS = 250;
let nextStart = 0;
const turn = () => {
  const wait = Math.max(0, nextStart - Date.now());
  nextStart = Date.now() + wait + GAP_MS;
  return sleep(wait);
};

export async function api<T = any>(endpoint: string, params: Record<string, string>, retries = 1): Promise<T> {
  const query = new URLSearchParams({ outputFormat: 'rapidJSON', coordOutputFormat: 'EPSG:4326', ...params });
  let status = 0;
  try {
    await turn();
    const res = await fetch(`${apiBase.value}/${endpoint}?${query}`, {
      // Deployed builds have no key: the proxy adds it.
      headers: apiKey ? { Authorization: `apikey ${apiKey}` } : {},
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    });
    status = res.status;
    if (!res.ok) throw new Error(`Transport NSW request failed (${res.status})`);
    return (await res.json()) as T;
  } catch (e) {
    if (retries > 0) {
      if (status === 429) await sleep(1000);
      return api<T>(endpoint, params, retries - 1);
    }
    throw e;
  }
}
