import { createServer } from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, sep, extname } from 'node:path';
import { attachRooms } from './rooms.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const html = readFileSync(resolve(root, 'index.html'), 'utf8')
  .replace('<head>', '<head><meta name="duel-server" content="/duel">');
const mime = { '.js':'text/javascript', '.html':'text/html', '.css':'text/css', '.json':'application/json',
  '.jpg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.svg':'image/svg+xml',
  '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.wav':'audio/wav', '.glb':'model/gltf-binary' };
const server = createServer((req, res) => {
  if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end();
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path === '/health') return res.writeHead(200, {'Content-Type':'text/plain'}).end('OK');
    if (path === '/' || path === '/index.html') {
      res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-cache' });
      return res.end(html);
    }
    const file = resolve(root, '.' + path);
    if (!file.startsWith(resolve(root) + sep)) return res.writeHead(404).end();
    const stat = statSync(file);
    if (!stat.isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type':mime[extname(file)] || 'application/octet-stream',
      'Content-Length':stat.size, 'X-Content-Type-Options':'nosniff' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch { res.writeHead(404).end(); }
});
attachRooms(server);
const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log(`Cronic and private rooms on port ${port}`));
