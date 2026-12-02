import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

const DAY = 86_400_000;
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export function openAuthStore(filename, secret, now = Date.now) {
  if (typeof secret !== 'string' || secret.length < 32) throw Error('SESSION_SECRET must contain at least 32 characters');
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);`);
  const digest = (kind, value) => crypto.createHmac('sha256', secret).update(kind+'\0'+value).digest('hex');
  const valid = (value, n) => typeof value === 'string' && value.length === n && /^[A-Za-z0-9_-]+$/.test(value);
  const addInvite = db.prepare('INSERT INTO invites(hash,expires) VALUES(?,?)');
  const takeInvite = db.prepare('DELETE FROM invites WHERE hash=? AND expires>? RETURNING hash');
  const addSession = db.prepare('INSERT INTO sessions(hash,id,expires) VALUES(?,?,?)');
  const getSession = db.prepare('SELECT id,expires FROM sessions WHERE hash=? AND expires>?');
  const delSession = db.prepare('DELETE FROM sessions WHERE hash=?');
  const revokeSession = db.prepare('DELETE FROM sessions WHERE id=?');
  const pruneInvites = db.prepare('DELETE FROM invites WHERE expires<=?');
  const pruneSessions = db.prepare('DELETE FROM sessions WHERE expires<=?');
  return {
    issueInvite() {
      const invite=token(24), t=now(), expires=t+7*DAY;
      pruneInvites.run(t);pruneSessions.run(t);addInvite.run(digest('invite',invite),expires);
      return {invite, expires};
    },
    exchange(invite) {
      if (!valid(invite,32)) return null;
      const t=now();db.exec('BEGIN IMMEDIATE');
      try {
        if (!takeInvite.get(digest('invite',invite),t)) {db.exec('COMMIT');return null;}
        const session=token(), id=token(16), expires=t+30*DAY;
        addSession.run(digest('session',session),id,expires);db.exec('COMMIT');
        return {session,id,expires};
      } catch (e) {db.exec('ROLLBACK');throw e;}
    },
    auth(session) {
      if (!valid(session,43)) return null;
      const row=getSession.get(digest('session',session),now());
      return row ? {...row,role:'editor'} : null;
    },
    logout(session) {if (valid(session,43)) delSession.run(digest('session',session));},
    revoke(id) {return Number(revokeSession.run(id).changes)>0;},
    close() {db.close();}
  };
}
