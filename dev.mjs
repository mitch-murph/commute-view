// Local preview only: serves public/ and mimics the forwarding rule in public/_redirects.
// Not deployed. Run with: node dev.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const root = path.join(import.meta.dirname, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const port = process.env.PORT || 8080;

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') return res.writeHead(405).end();

    if (url.pathname.startsWith('/api/')) {
      const upstream = await fetch('https://api.transport.nsw.gov.au/v1/tp/' + url.pathname.slice(5) + url.search, {
        headers: { Authorization: req.headers.authorization ?? '' },
      });
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'text/plain' });
      return res.end(Buffer.from(await upstream.arrayBuffer()));
    }

    const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(root + path.sep)) return res.writeHead(404).end();
    const body = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'text/plain' });
    res.end(body);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 502).end();
  }
}).listen(port, () => {
  console.log(`This computer:  http://localhost:${port}`);
  for (const i of Object.values(os.networkInterfaces()).flat()) {
    if (i.family === 'IPv4' && !i.internal) console.log(`Phone (same Wi-Fi):  http://${i.address}:${port}`);
  }
});
