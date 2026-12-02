import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAuthStore } from '../auth-store.mjs';
const secret='synthetic-test-secret-0123456789-abcdef';
const DAY=86400000;
function fixture(t) {const dir=mkdtempSync(join(tmpdir(),'absearch-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return join(dir,'auth.sqlite');}
test('one-use invite, persistence and revocation across restart',t=>{const file=fixture(t);let db=openAuthStore(file,secret);const {invite}=db.issueInvite();db.close();db=openAuthStore(file,secret);const session=db.exchange(invite);assert.ok(session);assert.equal(db.exchange(invite),null);db.close();db=openAuthStore(file,secret);assert.equal(db.auth(session.session).id,session.id);assert.equal(db.revoke(session.id),true);db.close();db=openAuthStore(file,secret);assert.equal(db.auth(session.session),null);db.close();});
test('expired invite, expired session, logout and malformed token',t=>{let now=100;const db=openAuthStore(fixture(t),secret,()=>now);const a=db.issueInvite();now+=7*DAY;assert.equal(db.exchange(a.invite),null);const b=db.exchange(db.issueInvite().invite);assert.ok(db.auth(b.session));now+=30*DAY;assert.equal(db.auth(b.session),null);const c=db.exchange(db.issueInvite().invite);db.logout(c.session);assert.equal(db.auth(c.session),null);assert.equal(db.auth('bad'),null);assert.equal(db.exchange({}),null);db.close();});
test('only HMACs stored, secret required',t=>{const file=fixture(t);assert.throws(()=>openAuthStore(file,'weak'));const db=openAuthStore(file,secret);const {invite}=db.issueInvite();const {session}=db.exchange(invite);db.close();const bytes=readFileSync(file);assert.equal(bytes.includes(invite),false);assert.equal(bytes.includes(session),false);});
test('two concurrent connections can consume an invite only once',t=>{const file=fixture(t);const a=openAuthStore(file,secret),b=openAuthStore(file,secret);const {invite}=a.issueInvite();assert.ok(a.exchange(invite));assert.equal(b.exchange(invite),null);a.close();b.close();});
