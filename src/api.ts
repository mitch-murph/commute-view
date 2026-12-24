import { apiKey } from './config';

/** Overridable so the same code runs under Node for smoke tests. */
export const apiBase = { value: '/api' };

export async function api<T = any>(endpoint: string, params: Record<string, string>, retries = 1): Promise<T> {
  const query = new URLSearchParams({ outputFormat: 'rapidJSON', coordOutputFormat: 'EPSG:4326', ...params });
  try {
    const res = await fetch(`${apiBase.value}/${endpoint}?${query}`, {
      headers: { Authorization: `apikey ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Transport NSW request failed (${res.status})`);
    return (await res.json()) as T;
  } catch (e) {
    if (retries > 0) return api<T>(endpoint, params, retries - 1);
    throw e;
  }
}
