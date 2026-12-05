/*
 * Serves the read-only Claude Design export (`design/project`) for side-by-side visual checks.
 *   node tools/design-preview/server.mjs [port]      → http://localhost:5180/Main.dc.html
 * `support.js` is answered with the local stand-in runtime; nothing in `design/` is modified.
 * The licensed Yekan Bakh file is not in the export (`/_blob/…` → 404), so the boards fall back
 * to the same font stack as the apps (OPEN_QUESTIONS P0-4).
 */
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../design/project');
const runtime = join(here, 'runtime.js');
const port = Number(process.argv[2] ?? process.env.PORT ?? 5180);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

function send(res, file) {
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  if (path === '/support.js') return send(res, runtime);
  if (path === '/') {
    res.writeHead(302, { Location: '/Main.dc.html' });
    return res.end();
  }
  const file = normalize(join(root, path));
  if (!file.startsWith(root + sep)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    if (statSync(file).isFile()) return send(res, file);
  } catch {
    // fall through to 404
  }
  res.writeHead(404);
  res.end();
}).listen(port, '127.0.0.1', () => {
  console.log(`design preview on http://localhost:${port}/Main.dc.html`);
});
