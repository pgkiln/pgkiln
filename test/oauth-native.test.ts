// (sprint 273) Native clients: OAuth 2.1 authorization code with PKCE (migration 214, src/oauth.ts,
// src/runtime/oauth-authorize.ts). Sign-in through the application, the consent form, the code exchange, the REST
// module with the access token, refresh token rotation and reuse detection, and revocation.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { decodeJwt } from 'jose';
import '../src/env.ts';
import { buildApp } from '../src/app.ts';
import { closePools, owner } from '../src/db.ts';
import { pkceChallenge, redirectMatches } from '../src/oauth.ts';
import { Browser } from './helpers.ts';

let app: FastifyInstance;
let clientId: string;
const NAME = `test-native-${Date.now()}`;
const REDIRECT = 'com.example.fieldapp:/callback';

before(async () => {
  app = await buildApp({ logger: false });
  await owner.query(`update meta.rest_module set enabled = true where app_id = (select id from meta.app where alias = 'hr') and name = 'v1'`);
  clientId = (await owner.one(`select meta.oauth_create_native_client('hr', $1, $2) as id`, [NAME, [REDIRECT, 'http://127.0.0.1/cb']])).id;
});

after(async () => {
  await owner.query(`delete from meta.oauth_native_client where name like 'test-native-%'`);
  await owner.query(`delete from meta.activity_log where event like 'oauth%' and (detail like '%test-native-%' or username like 'client:%')`);
  await app.close();
  await closePools();
});

const verifier = () => randomBytes(32).toString('base64url');
const authorizeUrl = (q: Record<string, string>) => `/a/hr/oauth/authorize?${new URLSearchParams(q)}`;
const params = (v: string, extra: Record<string, string> = {}) => ({
  response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: pkceChallenge(v), code_challenge_method: 'S256', state: 'xyz', ...extra,
});
/** The URL a "go to the redirect URI" page moves on to. */
const target = (body: string) => new URL((/content="0;url=([^"]+)"/.exec(body)?.[1] ?? '').replace(/&amp;/g, '&'));
const token = (form: Record<string, string>) =>
  app.inject({ method: 'POST', url: '/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(form).toString() });

/** Sign in as allen and allow the app: the code from the redirect. */
async function codeFor(v: string, b = new Browser(app)) {
  await b.login('allen');
  const page = await b.get(authorizeUrl(params(v)));
  assert.equal(page.statusCode, 200);
  const res = await b.submit('/a/hr/oauth/authorize', { ...params(v), decision: 'allow' });
  const to = target(res.body);
  assert.equal(`${to.protocol}${to.pathname}`, REDIRECT);
  assert.equal(to.searchParams.get('state'), 'xyz');
  return to.searchParams.get('code')!;
}

describe('native clients: authorization code with PKCE', () => {
  test('redirect URIs: https, loopback (any port) and app schemes; never javascript: or a fragment', async () => {
    const ok = async (u: string) => (await owner.one('select meta.oauth_redirect_ok($1) as ok', [u])).ok;
    for (const u of ['https://app.example.com/cb', 'http://127.0.0.1:8123/cb', 'com.example.app:/callback', 'exp://192.168.1.5:8081']) assert.equal(await ok(u), true, u);
    for (const u of ['javascript:alert(1)', 'http://example.com/cb', 'https://app.example.com/cb#x', 'data:text/html,x', 'file:///etc/passwd']) assert.equal(await ok(u), false, u);
    assert.ok(redirectMatches(['http://127.0.0.1/cb'], 'http://127.0.0.1:51234/cb'));
    assert.ok(!redirectMatches(['http://127.0.0.1/cb'], 'http://127.0.0.1:51234/other'));
    assert.ok(!redirectMatches([REDIRECT], `${REDIRECT}x`));
  });

  test('signed out: the application\'s sign-in first, then back to the authorization', async () => {
    const b = new Browser(app);
    const res = await b.get(authorizeUrl(params(verifier())));
    assert.equal(res.statusCode, 302);
    assert.match(String(res.headers.location), /^\/a\/hr\/login\?next=%2Fa%2Fhr%2Foauth%2Fauthorize/);
  });

  test('an unknown client or redirect URI is answered on the page, never sent to the redirect URI', async () => {
    const b = new Browser(app);
    await b.login('allen');
    for (const q of [params(verifier(), { client_id: 'nope' }), params(verifier(), { redirect_uri: 'com.evil.app:/cb' })]) {
      const res = await b.get(authorizeUrl(q));
      assert.equal(res.statusCode, 400);
      assert.doesNotMatch(res.body, /http-equiv="refresh"/);
    }
  });

  test('PKCE is required: without S256 the error goes to the redirect URI', async () => {
    const b = new Browser(app);
    await b.login('allen');
    const res = await b.get(authorizeUrl(params(verifier(), { code_challenge_method: 'plain' })));
    assert.equal(target(res.body).searchParams.get('error'), 'invalid_request');
  });

  test('the consent needs the session\'s CSRF token; Cancel answers access_denied', async () => {
    const b = new Browser(app);
    await b.login('allen');
    const v = verifier();
    await b.get(authorizeUrl(params(v)));
    assert.equal((await b.post('/a/hr/oauth/authorize', { ...params(v), decision: 'allow' })).statusCode, 403);
    const res = await b.submit('/a/hr/oauth/authorize', { ...params(v), decision: 'deny' });
    assert.equal(target(res.body).searchParams.get('error'), 'access_denied');
  });

  test('code + verifier: an access token for the REST module and a refresh token; the code works once', async () => {
    const v = verifier();
    const code = await codeFor(v);
    assert.equal((await token({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier(), redirect_uri: REDIRECT })).json().error, 'invalid_grant', 'another verifier');
    // the failed attempt above used the code: a new one
    const v2 = verifier();
    const code2 = await codeFor(v2);
    const res = await token({ grant_type: 'authorization_code', client_id: clientId, code: code2, code_verifier: v2, redirect_uri: REDIRECT });
    assert.equal(res.statusCode, 200);
    const t = res.json();
    assert.equal(t.token_type, 'bearer');
    assert.ok(t.refresh_token.length >= 43);
    const claims = decodeJwt(t.access_token);
    assert.equal(claims.app_user, 'allen');
    assert.equal(claims.app, 'hr');
    assert.equal(claims.role, undefined, 'no data API role');
    assert.equal(claims.client_id, undefined, 'not a client credentials token');
    const leave = await app.inject({ url: '/a/hr/rest/v1/my/leave', headers: { authorization: `Bearer ${t.access_token}` } });
    assert.equal(leave.statusCode, 200);
    // the same code again: refused, and the sign-in it gave ends
    const again = await token({ grant_type: 'authorization_code', client_id: clientId, code: code2, code_verifier: v2, redirect_uri: REDIRECT });
    assert.equal(again.json().error, 'invalid_grant');
    assert.equal((await app.inject({ url: '/a/hr/rest/v1/my/leave', headers: { authorization: `Bearer ${t.access_token}` } })).statusCode, 401);
  });

  test('refresh tokens rotate; a replaced one used again ends the sign-in', async () => {
    const v = verifier();
    const t1 = (await token({ grant_type: 'authorization_code', client_id: clientId, code: await codeFor(v), code_verifier: v, redirect_uri: REDIRECT })).json();
    const t2 = (await token({ grant_type: 'refresh_token', client_id: clientId, refresh_token: t1.refresh_token })).json();
    assert.ok(t2.access_token && t2.refresh_token !== t1.refresh_token);
    assert.equal((await app.inject({ url: '/a/hr/rest/v1/my/leave', headers: { authorization: `Bearer ${t2.access_token}` } })).statusCode, 200);
    assert.equal((await token({ grant_type: 'refresh_token', client_id: clientId, refresh_token: t1.refresh_token })).json().error, 'invalid_grant');
    assert.equal((await token({ grant_type: 'refresh_token', client_id: clientId, refresh_token: t2.refresh_token })).json().error, 'invalid_grant', 'revoked');
    assert.equal((await app.inject({ url: '/a/hr/rest/v1/my/leave', headers: { authorization: `Bearer ${t2.access_token}` } })).statusCode, 401);
  });

  test('signing out: /oauth/revoke, meta.oauth_revoke_grants and revoking the client stop tokens already issued', async () => {
    const issue = async () => {
      const v = verifier();
      return (await token({ grant_type: 'authorization_code', client_id: clientId, code: await codeFor(v), code_verifier: v, redirect_uri: REDIRECT })).json();
    };
    const rest = (t: { access_token: string }) => app.inject({ url: '/a/hr/rest/v1/my/leave', headers: { authorization: `Bearer ${t.access_token}` } });
    const a = await issue();
    const out = await app.inject({ method: 'POST', url: '/oauth/revoke', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ client_id: clientId, token: a.refresh_token }).toString() });
    assert.equal(out.statusCode, 200);
    assert.equal((await rest(a)).statusCode, 401);
    const b = await issue();
    assert.equal((await owner.one(`select meta.oauth_revoke_grants($1, 'ALLEN') as n`, [clientId])).n, 1);
    assert.equal((await rest(b)).statusCode, 401);
    const c = await issue();
    await owner.query('update meta.oauth_native_client set active = false where client_id = $1', [clientId]);
    try {
      assert.equal((await rest(c)).statusCode, 401);
      assert.equal((await token({ grant_type: 'refresh_token', client_id: clientId, refresh_token: c.refresh_token })).statusCode, 401);
    } finally {
      await owner.query('update meta.oauth_native_client set active = true where client_id = $1', [clientId]);
    }
  });

  test('a deactivated account loses its tokens at once (user directory)', async () => {
    const v = verifier();
    const t = (await token({ grant_type: 'authorization_code', client_id: clientId, code: await codeFor(v), code_verifier: v, redirect_uri: REDIRECT })).json();
    await owner.query(`update meta.account set active = false where username = 'allen'`);
    try {
      assert.equal((await app.inject({ url: '/a/hr/rest/v1/my/leave', headers: { authorization: `Bearer ${t.access_token}` } })).statusCode, 403);
    } finally {
      await owner.query(`update meta.account set active = true where username = 'allen'`);
    }
  });

  test('the builder lists the client and signs its devices out', async () => {
    const dev = new Browser(app);
    await dev.get('/builder/login');
    await dev.submit('/builder/login', { username: 'admin', password: 'admin' });
    const appId = (await owner.one(`select id from meta.app where alias = 'hr'`)).id;
    const page = await dev.get(`/builder/apps/${appId}/api`);
    assert.equal(page.statusCode, 200);
    assert.ok(page.body.includes(NAME) && page.body.includes(clientId));
    const cid = (await owner.one('select id from meta.oauth_native_client where client_id = $1', [clientId])).id;
    const bad = await dev.submit(`/builder/apps/${appId}/api/native/${cid}/redirects`, { redirect_uris: 'javascript:alert(1)' });
    assert.equal(bad.statusCode, 303);
    assert.deepEqual((await owner.one('select redirect_uris from meta.oauth_native_client where id = $1', [cid])).redirect_uris, [REDIRECT, 'http://127.0.0.1/cb']);
  });
});
