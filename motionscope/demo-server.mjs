import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, 'extension');
const REAL_EXT_DIR = fs.realpathSync(EXT_DIR);
const PORT = Number(process.env.PORT ?? 8080);

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; object-src 'none'; connect-src 'none'";

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': CSP
};

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...BASE_HEADERS, 'Allow': 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const urlPath = (req.url || '/').split('?')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    res.writeHead(400, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  if (decoded.includes('\0')) {
    res.writeHead(400, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const rel = decoded === '/' ? 'report.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(REAL_EXT_DIR, rel);
  if (resolved === REAL_EXT_DIR || !resolved.startsWith(REAL_EXT_DIR + path.sep)) {
    res.writeHead(403, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.realpath(resolved, (rpErr, realPath) => {
    if (rpErr) {
      res.writeHead(rpErr.code === 'ENOENT' ? 404 : 403, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(rpErr.code === 'ENOENT' ? 'Not Found' : 'Forbidden');
      return;
    }
    if (realPath === REAL_EXT_DIR || !realPath.startsWith(REAL_EXT_DIR + path.sep)) {
      res.writeHead(403, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    fs.stat(realPath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.writeHead(statErr?.code === 'ENOENT' ? 404 : 403, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(statErr?.code === 'ENOENT' ? 'Not Found' : 'Forbidden');
        return;
      }
      fs.readFile(realPath, (err, data) => {
        if (err) {
          res.writeHead(err.code === 'ENOENT' ? 404 : 500, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(err.code === 'ENOENT' ? 'Not Found' : 'Server Error');
          return;
        }
        const ext = path.extname(realPath).toLowerCase();
        res.writeHead(200, {
          ...BASE_HEADERS,
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': data.length
        });
        if (req.method === 'HEAD') res.end();
        else res.end(data);
      });
    });
  });
});

server.listen(Number.isFinite(PORT) && PORT >= 0 ? PORT : 8080, '127.0.0.1', () => {
  const addr = server.address();
  console.log(`MotionScope demo server listening at http://127.0.0.1:${addr.port}/report.html`);
});
