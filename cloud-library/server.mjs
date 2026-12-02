import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const port = Number(process.env.PORT || 8787);
const dataDir = path.resolve(process.env.LIBRARY_DATA || './data');
const sessionSecret = process.env.SESSION_SECRET;
const adminToken = process.env.ADMIN_TOKEN;
const allowedOrigin = process.env.ALLOWED_ORIGIN || 'http://localhost:5173';
const publicDemo = process.env.DEMO_MODE === '1';
const sessions = new Map();
const invites = new Map();
const revoked = new Set();

if (!publicDemo && (!sessionSecret || sessionSecret.length < 32 || !adminToken)) {
  console.error('SESSION_SECRET (32+ chars) and ADMIN_TOKEN are required outside DEMO_MODE.');
  process.exit(1);
}

const send = (res, status, value, headers = {}) => {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store', ...headers });
  res.end(body);
};
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const cookie = (v, maxAge) => `absearch_session=${v}; HttpOnly;${process.env.COOKIE_SECURE === '0' ? '' : ' Secure;'} SameSite=Strict; Path=/api; Max-Age=${maxAge}`;
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
async function catalog() {
  try { return JSON.parse(await fs.readFile(path.join(dataDir, 'catalog.json'), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { version: 1, items: [] }; throw e; }
}
function auth(req) {
  if (publicDemo) return { id: 'demo', role: 'editor' };
  const c = req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith('absearch_session='))?.slice(17);
  if (!c) return null;
  const row = sessions.get(c);
  if (!row || row.expires < Date.now() || revoked.has(row.id)) { sessions.delete(c); return null; }
  row.expires = Date.now() + 30 * 864e5;
  return row;
}
function readBody(req, cap = 4096) {
  return new Promise((resolve, reject) => {
    let b = Buffer.alloc(0);
    req.on('data', x => { b = Buffer.concat([b, x]); if (b.length > cap) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(b.toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); } });
    req.on('error', reject);
  });
}
const api = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && origin !== allowedOrigin) return send(res, 403, { error: 'origin_denied' });
  if (origin) { res.setHeader('access-control-allow-origin', origin); res.setHeader('access-control-allow-credentials', 'true'); res.setHeader('vary', 'Origin'); }
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type,authorization', 'access-control-max-age': '600' }); return res.end(); }
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, mode: publicDemo ? 'demo' : 'protected' });
    if (req.method === 'POST' && url.pathname === '/api/session/exchange') {
      const body = await readBody(req);
      const inv = invites.get(body.invite);
      if (!inv || inv.used || inv.expires < Date.now()) return send(res, 401, { error: 'invite_invalid' });
      inv.used = true;
      const id = token(16), session = token();
      sessions.set(session, { id, role: 'editor', expires: Date.now() + 30 * 864e5 });
      return send(res, 200, { ok: true, session_id: id }, { 'set-cookie': cookie(session, 30 * 86400) });
    }
    if (req.method === 'POST' && url.pathname === '/api/session/logout') { const c = req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('absearch_session='))?.slice(17); if (c) sessions.delete(c); return send(res, 200, { ok: true }, { 'set-cookie': cookie('', 0) }); }
    if (req.method === 'POST' && url.pathname === '/api/admin/invites') {
      if (!safeEqual(req.headers.authorization?.replace(/^Bearer /, ''), adminToken || '')) return send(res, 401, { error: 'admin_denied' });
      const id = token(24); invites.set(id, { used: false, expires: Date.now() + 7 * 864e5 });
      return send(res, 201, { invite: id, expires_at: new Date(Date.now() + 7 * 864e5).toISOString() });
    }
    const revokeMatch=url.pathname.match(/^\/api\/admin\/sessions\/([A-Za-z0-9_-]+)$/);
    if(req.method==='DELETE' && revokeMatch) {
      if(!safeEqual(req.headers.authorization?.replace(/^Bearer /,''),adminToken||'')) return send(res,401,{error:'admin_denied'});
      const id=revokeMatch[1]; revoked.add(id);
      for(const [key,value] of sessions) if(value.id===id) sessions.delete(key);
      return send(res,200,{revoked:true,id});
    }
    const user = auth(req);
    if (req.method === 'GET' && url.pathname === '/api/session') return user ? send(res, 200, { authenticated: true }) : send(res, 401, { authenticated: false });
    if (req.method === 'GET' && url.pathname === '/api/catalog') {
      if (!user) return send(res, 401, { error: 'auth_required' });
      const cat = await catalog();
      const q = (url.searchParams.get('q') || '').normalize('NFKC').toLocaleLowerCase('ru').slice(0, 120);
      return send(res, 200, { version: cat.version, items: cat.items.filter(x => !q || `${x.title} ${x.id} ${x.season || ''}`.toLocaleLowerCase('ru').includes(q)) });
    }
    const file = url.pathname.match(/^\/api\/packs\/([a-zA-Z0-9_-]+)\/(TEXT|AUDIO|FULL)$/);
    if (req.method === 'GET' && file) {
      if (!user) return send(res, 401, { error: 'auth_required' });
      const cat = await catalog(), item = cat.items.find(x => x.id === file[1]), variant = item?.variants?.[file[2]];
      if (!variant) return send(res, 404, { error: 'not_found' });
      const diskPath = path.resolve(dataDir, variant.object);
      if (!diskPath.startsWith(dataDir + path.sep)) return send(res, 400, { error: 'bad_path' });
      const bytes = await fs.readFile(diskPath);
      const digest = crypto.createHash('sha256').update(bytes).digest('hex');
      if (bytes.length !== variant.size || digest !== variant.sha256) return send(res, 503, { error: 'integrity_failure' });
      res.writeHead(200, { 'content-type': 'application/vnd.absearch.labpack', 'content-length': bytes.length, 'content-disposition': `attachment; filename="${item.id}_${file[2]}.labpack"`, 'cache-control': 'private, no-store', etag: `"sha256-${digest}"` });
      return res.end(bytes);
    }
    return send(res, 404, { error: 'not_found' });
  } catch (e) { if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'internal_error' }); }
});

await fs.mkdir(dataDir, { recursive: true });
api.listen(port, '127.0.0.1', () => console.log(`ABSEARCH library prototype listening on 127.0.0.1:${port}`));
