import { createServer as http } from 'node:http';
import { createServer as https } from 'node:https';
import { createReadStream, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { attachMultiplayer } from './multiplayer.js';

const publicDir = resolve(fileURLToPath(new URL('../public/', import.meta.url)));
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.wasm':'application/wasm', '.task':'application/octet-stream',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'
};

function staticHandler(backendUrl = '') {
  return async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    if (!['GET', 'HEAD'].includes(req.method)) {
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    }
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (path === '/config.json') {
        return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ backendUrl }));
      }
      const file = resolve(publicDir, path === '/' ? 'index.html' : '.' + path);
      if (!file.startsWith(publicDir + sep) || path.split('/').some(p => p.startsWith('.'))) {
        return res.writeHead(404).end();
      }
      const info = await stat(file);
      if (!info.isFile()) return res.writeHead(404).end();
      const ext = extname(file);
      const etag = `W/"${info.size}-${info.mtimeMs}"`;
      const cache = {
        ETag: etag,
        Vary: 'Accept-Encoding',
        'Cache-Control': 'no-cache',
        'Last-Modified': info.mtime.toUTCString()
      };
      if (req.headers['if-none-match'] === etag) return res.writeHead(304, cache).end();
      const encodings = (req.headers['accept-encoding'] || '').split(',').map(s => s.trim());
      const gzip = info.size >= 4096 && encodings.includes('gzip') &&
        ['.js', '.mjs', '.css', '.svg', '.html'].includes(ext);
      const encoding = gzip ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': info.size };
      res.writeHead(200, { ...cache, ...encoding, 'Content-Type': mime[ext] || 'application/octet-stream' });
      if (req.method === 'HEAD') return res.end();
      const streams = [createReadStream(file)];
      if (gzip) streams.push(createGzip({ level: 3 }));
      pipeline(...streams, res, () => {}); // pipeline closes all streams if the client navigates away.
    } catch {
      res.writeHead(404).end();
    }
  };
}

export function createGameServer({ env = process.env, now } = {}) {
  const { TLS_CERT_FILE: cert, TLS_KEY_FILE: key } = env;
  if (!!cert !== !!key) throw new Error('Set both TLS_CERT_FILE and TLS_KEY_FILE to enable HTTPS.');
  const handler = staticHandler(env.BACKEND_URL);
  const server = cert
    ? https({ cert: readFileSync(cert), key: readFileSync(key) }, handler)
    : http(handler);
  const origins = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
  attachMultiplayer(server, { secret: env.AUTH_SECRET, origins, now });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const server = createGameServer();
  server.listen(port, host, () => {
    const protocol = process.env.TLS_CERT_FILE ? 'https' : 'http';
    const displayHost = host === '0.0.0.0' ? 'localhost' : host;
    console.log(`DUEL POV running at ${protocol}://${displayHost}:${server.address().port}`);
  });
}
