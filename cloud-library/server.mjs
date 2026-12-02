import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { openAuthStore } from './auth-store.mjs';

const port = Number(process.env.PORT || 8787);
const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.LIBRARY_DATA || './demo-data');
const sessionSecret = process.env.SESSION_SECRET;
const adminToken = process.env.ADMIN_TOKEN;
const allowedOrigin = process.env.ALLOWED_ORIGIN || 'http://localhost:'+port;
const publicDemo = process.env.DEMO_MODE === '1';
const secure = process.env.COOKIE_SECURE !== '0';
const originURL = new URL(allowedOrigin);
const loopback = ['localhost','127.0.0.1','[::1]'].includes(originURL.hostname);
if (!publicDemo && (!sessionSecret || sessionSecret.length < 32 || !adminToken || adminToken.length < 32 || sessionSecret===adminToken || !process.env.LIBRARY_DATA || dataDir===siteRoot || dataDir.startsWith(siteRoot+path.sep))) throw Error('Protected mode requires separate LIBRARY_DATA outside source tree and distinct SESSION_SECRET/ADMIN_TOKEN (32+ chars).');
if (originURL.origin!==allowedOrigin || (!secure && !loopback) || (secure && !loopback && originURL.protocol!=='https:') || (publicDemo && !loopback)) throw Error('Invalid origin or insecure cookie configuration.');
await fs.mkdir(dataDir,{recursive:true});
const realData = await fs.realpath(dataDir), realSite = await fs.realpath(siteRoot);
if (!publicDemo && (realData===realSite || realData.startsWith(realSite+path.sep))) throw Error('LIBRARY_DATA must not resolve into the web source tree.');
const authStore = publicDemo ? null : openAuthStore(path.join(realData,'auth.sqlite'),sessionSecret);
const sessionCookie = req => req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('absearch_session='))?.slice(17);
const rate = new Map();
function allowRate(key,limit){const now=Date.now();let row=rate.get(key);if(!row||row.until<=now){row={until:now+60000,count:0};rate.set(key,row)}return ++row.count<=limit;}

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
async function catalog() {
  try { return JSON.parse(await fs.readFile(path.join(dataDir, 'catalog.json'), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { version: 1, items: [] }; throw e; }
}
function auth(req) {
  if (publicDemo) return { id: 'demo', role: 'editor' };
  return authStore.auth(sessionCookie(req));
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
    if (req.method==='GET' && ['/', '/index.html', '/cloud-library/index.html'].includes(url.pathname)) {
      const page=url.pathname==='/cloud-library/index.html'?'cloud-library/index.html':'index.html';
      const bytes=await fs.readFile(path.join(siteRoot,page));res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-length':bytes.length,'cache-control':'no-store','x-frame-options':'SAMEORIGIN'});return res.end(bytes);
    }
    if(req.method!=='GET' && req.method!=='OPTIONS' && url.pathname.startsWith('/api/session/') && origin!==allowedOrigin) return send(res,403,{error:'origin_required'});
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, mode: publicDemo ? 'demo' : 'protected' });
    if (req.method === 'POST' && url.pathname === '/api/session/exchange') {
      if(!authStore || !allowRate('exchange',60)) return send(res,429,{error:'rate_limited'});
      const body = await readBody(req), row=authStore.exchange(body?.invite);
      if(!row)return send(res,401,{error:'invite_invalid'});
      return send(res,200,{ok:true,session_id:row.id},{'set-cookie':cookie(row.session,30*86400)});
    }
    if (req.method === 'POST' && url.pathname === '/api/session/logout') {authStore?.logout(sessionCookie(req));return send(res,200,{ok:true},{'set-cookie':cookie('',0)});}
    if (req.method === 'POST' && url.pathname === '/api/admin/invites') {
      if (!authStore || !safeEqual(req.headers.authorization, 'Bearer '+adminToken)) return send(res,401,{error:'admin_denied'});
      if(!allowRate('admin-invites',60))return send(res,429,{error:'rate_limited'});
      const {invite,expires}=authStore.issueInvite();return send(res,201,{invite,expires_at:new Date(expires).toISOString()});
    }
    const revokeMatch=url.pathname.match(/^\/api\/admin\/sessions\/([A-Za-z0-9_-]+)$/);
    if(req.method==='DELETE' && revokeMatch) {
      if(!authStore || !safeEqual(req.headers.authorization,'Bearer '+adminToken))return send(res,401,{error:'admin_denied'});
      const id=revokeMatch[1];authStore.revoke(id);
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
      if(typeof variant.object!=='string'||!Number.isSafeInteger(variant.size)||variant.size<=0||variant.size>2_000_000_000||!/^[a-f0-9]{64}$/.test(variant.sha256))return send(res,503,{error:'integrity_failure'});
      const objectsRoot=path.join(realData,'objects'),diskPath=path.resolve(realData,variant.object);
      if(!diskPath.startsWith(objectsRoot+path.sep))return send(res,400,{error:'bad_path'});
      let realPath;try{realPath=await fs.realpath(diskPath)}catch{return send(res,503,{error:'integrity_failure'});}
      if(!realPath.startsWith(objectsRoot+path.sep))return send(res,400,{error:'bad_path'});
      const handle=await fs.open(realPath,'r');
      try{const before=await handle.stat();if(!before.isFile()||before.size!==variant.size)return send(res,503,{error:'integrity_failure'});
        const hash=crypto.createHash('sha256');for await(const chunk of handle.createReadStream({start:0,autoClose:false}))hash.update(chunk);const digest=hash.digest('hex');const after=await handle.stat();
        if(digest!==variant.sha256||after.size!==before.size||after.mtimeMs!==before.mtimeMs)return send(res,503,{error:'integrity_failure'});
        res.writeHead(200,{'content-type':'application/vnd.absearch.labpack','content-length':before.size,'content-disposition':`attachment; filename="${item.id}_${file[2]}.labpack"`,'cache-control':'private, no-store',etag:`"sha256-${digest}"`});
        await pipeline(handle.createReadStream({start:0,autoClose:false}),res);return;
      }finally{await handle.close();}
    }
    return send(res, 404, { error: 'not_found' });
  } catch (e) { if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'internal_error' }); }
});

api.listen(port,'127.0.0.1',()=>console.log(`ABSEARCH library listening on 127.0.0.1:${port}`));
