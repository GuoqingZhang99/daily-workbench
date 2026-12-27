import { createServer } from 'node:http';
import { lstatSync, readFileSync } from 'node:fs';
import { assets } from './assets.mjs';

const host = '127.0.0.1';
const root = new URL('./public/', import.meta.url);
const allowed = new Set(assets);
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', txt: 'text/plain' };

export function serve(req, res) {
  const reply = (status, text = '') => {
    res.writeHead(status);
    res.end(req.method === 'HEAD' ? undefined : text);
  };
  if (req.headers.host !== host + ':' + req.socket.localPort) return reply(403);
  if (!['GET', 'HEAD'].includes(req.method)) return reply(405);
  const path = req.url.split('?')[0];
  if (path === '/favicon.ico') return reply(204);
  const key = path === '/' ? 'latest.html' : path.slice(1);
  if (path[0] !== '/' || !allowed.has(key)) return reply(404);
  const file = new URL(key, root);
  try {
    if (!lstatSync(root).isDirectory() || !lstatSync(file).isFile()) return reply(404);
    const body = readFileSync(file);
    const frames = key === 'latest.html'
      ? "frame-src 'self'; frame-ancestors 'none'"
      : "frame-src 'none'; frame-ancestors 'self'";
    res.setHeader('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
      "connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; " + frames);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', types[key.split('.').at(-1)] + '; charset=utf-8');
    res.setHeader('Content-Length', body.length);
    reply(200, body);
  } catch {
    reply(404);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const port = args.length ? Number(args[1]) : 43130;
  if (args.length && (args.length !== 2 || args[0] !== '--port' ||
      !/^\d+$/.test(args[1]) || port < 1 || port > 65535)) {
    console.error('Usage: node server.mjs [--port 1-65535]');
    process.exitCode = 1;
  } else {
    const server = createServer(serve);
    server.on('error', error => {
      console.error(error.code === 'EADDRINUSE'
        ? '端口 ' + port + ' 已占用。请用 node server.mjs --port ' + (port === 43131 ? 43132 : 43131) + ' 另选端口。'
        : 'Unable to start the local server (' + error.code + ').');
      process.exitCode = 1;
    });
    server.listen(port, host, () => console.log('Daily Workbench  http://' + host + ':' + port + '/'));
  }
}
