import { gzipSync } from 'node:zlib';

// Forwards the app's calls to Transport for NSW and adds the API key server-side.
const ALLOWED = new Set(['trip', 'add_info']); // the only endpoints the app calls

export const handler = async (event) => {
  const endpoint = event.rawPath.replace(/^\/+/, '');
  if (!ALLOWED.has(endpoint)) return { statusCode: 404 };

  // A fresh request on purpose: the API rejects anything carrying a browser Origin header.
  const res = await fetch(`https://api.transport.nsw.gov.au/v1/tp/${endpoint}?${event.rawQueryString}`, {
    headers: { Authorization: `apikey ${process.env.TFNSW_API_KEY}` },
    signal: AbortSignal.timeout(12_000),
  });
  return {
    statusCode: res.status,
    headers: {
      'content-type': res.headers.get('content-type') ?? 'application/json',
      'cache-control': 'no-store',
      'content-encoding': 'gzip',
    },
    // Function URLs don't compress, and these responses are large for mobile data.
    body: gzipSync(await res.text()).toString('base64'),
    isBase64Encoded: true,
  };
};
