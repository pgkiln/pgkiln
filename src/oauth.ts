import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT } from 'jose';
import { apiRoleProblem, jwtSecret } from './api.ts';
import { owner } from './db.ts';
import { loginMaxFailuresPerIp, loginWindowMinutes } from './security.ts';
import { clientIp, logActivity } from './session.ts';

// OAuth 2.0 client credentials for the REST API (RFC 6749 section 4.4),
// like ORDS: POST /oauth/token with the client id and secret (HTTP Basic
// or form fields) and grant_type=client_credentials returns a short-lived
// JWT that PostgREST accepts. Clients are managed in the builder (REST API
// page) or with meta.oauth_create_client() and friends.
//
// (sprint 273) Native clients (migration 214): apps that sign their users in with the authorization code and PKCE
// (RFC 7636, RFC 8252). /a/<alias>/oauth/authorize (src/runtime/oauth-authorize.ts) gives a one-time code after the
// user signed in and allowed the app; grant_type=authorization_code exchanges it with the PKCE verifier for an access
// token (claims app, app_user, roles, grant, azp) and a refresh token; grant_type=refresh_token replaces both. REST
// modules check the grant at every request (caller() in src/runtime/rest.ts).

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const same = (a: string | null, b: string) => !!a && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class OAuthError extends Error {
  constructor(readonly code: 'invalid_request' | 'invalid_client' | 'invalid_grant' | 'unsupported_grant_type' | 'invalid_scope', message: string, readonly status = 400) {
    super(message);
  }
}

/** Check a client's id and secret and issue an access token. */
export async function clientToken(clientId: string, clientSecret: string) {
  const c = await owner.one(
    `select c.id, c.name, c.secret_hash, c.previous_secret_hash, c.previous_valid_until > now() as previous_valid,
            c.token_minutes, c.active, c.module_limit, a.alias, a.api_role
       from meta.api_client c join meta.app a on a.id = c.app_id
      where c.client_id = $1`,
    [clientId],
  );
  const hash = sha256(clientSecret);
  const valid = !!c && c.active && (same(c.secret_hash, hash) || (c.previous_valid && same(c.previous_secret_hash, hash)));
  if (!valid) throw new OAuthError('invalid_client', 'Unknown client, wrong secret, or the client was revoked.', 401);
  // without an API role the token is for pgkiln's own REST modules only. (sprint 184) A client limited to REST
  // modules gets the role too: meta.api_check() then refuses it on the data API (403) while it is limited, and the
  // same token works there once the limit is cleared. Only it can do without a usable role (it needs none while limited).
  const problem = c.api_role ? await apiRoleProblem(c.api_role) : null;
  if (problem && !c.module_limit) throw new OAuthError('invalid_client', problem, 401);
  const apiRole = problem ? null : c.api_role;
  await owner.query('update meta.api_client set last_used_at = now() where id = $1', [c.id]);
  const token = await new SignJWT({ ...(apiRole ? { role: apiRole } : {}), app: c.alias, app_user: `client:${c.name}`, client_id: clientId })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(`${c.token_minutes}m`)
    .sign(jwtSecret());
  return { access_token: token, token_type: 'bearer', expires_in: c.token_minutes * 60, app: c.alias as string };
}

// ---------------------------------------------------------------- native clients (authorization code + PKCE)

const b64url = (b: Buffer) => b.toString('base64url');
export const newOpaque = () => b64url(randomBytes(32));
/** The S256 code challenge of a PKCE verifier (RFC 7636 4.2). */
export const pkceChallenge = (verifier: string) => b64url(createHash('sha256').update(verifier).digest());
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

/** A redirect URI matches a registered one exactly; on a loopback address any port (RFC 8252 7.3). */
export function redirectMatches(registered: string[], uri: string) {
  if (registered.includes(uri)) return true;
  const loop = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?(\/.*)?$/i;
  const m = loop.exec(uri);
  return !!m && registered.some((r) => {
    const n = loop.exec(r);
    return !!n && n[1].toLowerCase() === m[1].toLowerCase() && (n[3] ?? '') === (m[3] ?? '');
  });
}

interface GrantRow { id: string; username: string; roles: string[]; token_minutes: number; client_id: string; alias: string }

/** New tokens for a grant. `oldHash`: the refresh token being replaced, swapped only if it is still current. */
async function grantTokens(g: GrantRow, oldHash: string | null) {
  const refresh = newOpaque();
  const swapped = await owner.query(
    `update meta.oauth_grant set previous_refresh_hash = refresh_hash, refresh_hash = $2, refreshed_at = now()
      where id = $1 and revoked_at is null and refresh_hash is not distinct from $3`,
    [g.id, sha256(refresh), oldHash],
  );
  if (!swapped.rowCount) throw new OAuthError('invalid_grant', 'The refresh token was already used; sign in again.');
  // no `role` claim: a native client's tokens are for the application's REST modules, not PostgREST's data API
  const access = await new SignJWT({ app: g.alias, app_user: g.username, ...(g.roles.length ? { roles: g.roles } : {}), grant: g.id, azp: g.client_id })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(`${g.token_minutes}m`)
    .sign(jwtSecret());
  return { access_token: access, token_type: 'bearer', expires_in: g.token_minutes * 60, refresh_token: refresh, app: g.alias };
}

const nativeClient = async (clientId: string) => {
  const c = await owner.one(
    `select c.id, c.client_id, c.name, c.redirect_uris, c.token_minutes, c.refresh_days, c.active, a.alias
       from meta.oauth_native_client c join meta.app a on a.id = c.app_id where c.client_id = $1`,
    [clientId],
  );
  if (!c?.active) throw new OAuthError('invalid_client', 'Unknown client, or the client was revoked.', 401);
  return c;
};

/** grant_type=authorization_code: the one-time code, the same redirect URI and the PKCE verifier. */
export async function exchangeCode(clientId: string, code: string, verifier: string, redirectUri: string) {
  const c = await nativeClient(clientId);
  if (!VERIFIER.test(verifier)) throw new OAuthError('invalid_request', 'code_verifier must be 43 to 128 characters (RFC 7636).');
  // one use: `used_at is null` is checked again after the row lock, so of two concurrent exchanges only one gets the row
  const r = await owner.one(
    `update meta.oauth_code set used_at = now() where code_hash = $1 and client_id = $2 and used_at is null
     returning expires_at > now() as fresh, username, roles, redirect_uri, challenge`,
    [sha256(code), c.id],
  );
  if (!r) {
    const used = await owner.one<{ grant_id: string | null }>('select grant_id from meta.oauth_code where code_hash = $1 and client_id = $2', [sha256(code), c.id]);
    // RFC 6749 4.1.2: a code used twice revokes what it gave
    if (used?.grant_id) await owner.query(`update meta.oauth_grant set revoked_at = now(), revoked_why = 'code reused', refresh_hash = null where id = $1 and revoked_at is null`, [used.grant_id]);
    throw new OAuthError('invalid_grant', used ? 'The code was already used.' : 'The code is not valid for this client.');
  }
  if (!r.fresh) throw new OAuthError('invalid_grant', 'The code has expired.');
  if (r.redirect_uri !== redirectUri) throw new OAuthError('invalid_grant', 'redirect_uri differs from the one of the authorization request.');
  if (!same(r.challenge, pkceChallenge(verifier))) throw new OAuthError('invalid_grant', 'The code_verifier does not match the code_challenge.');
  const g = await owner.one<{ id: string }>(
    `insert into meta.oauth_grant (client_id, username, roles, expires_at) values ($1, $2, $3, now() + make_interval(days => $4)) returning id`,
    [c.id, r.username, r.roles, c.refresh_days],
  );
  await owner.query('update meta.oauth_code set grant_id = $2 where code_hash = $1', [sha256(code), g!.id]);
  await owner.query('update meta.oauth_native_client set last_used_at = now() where id = $1', [c.id]);
  return { ...(await grantTokens({ id: g!.id, username: r.username, roles: r.roles, token_minutes: c.token_minutes, client_id: c.client_id, alias: c.alias }, null)), username: r.username as string };
}

/** grant_type=refresh_token: a new access token and a new refresh token; the old refresh token used again revokes the grant. */
export async function refreshGrant(clientId: string, refreshToken: string) {
  const c = await nativeClient(clientId);
  const h = sha256(refreshToken);
  const g = await owner.one(
    `select id, username, roles, refresh_hash = $1 as current, revoked_at is null and expires_at > now() as live
       from meta.oauth_grant where client_id = $2 and (refresh_hash = $1 or previous_refresh_hash = $1)`,
    [h, c.id],
  );
  if (!g) throw new OAuthError('invalid_grant', 'The refresh token is not valid for this client.');
  if (!g.current) {
    // RFC 9700 4.14.2: a replaced refresh token used again (stolen, or a copy) ends the sign-in
    await owner.query(`update meta.oauth_grant set revoked_at = now(), revoked_why = 'refresh token reused', refresh_hash = null where id = $1 and revoked_at is null`, [g.id]);
    throw new OAuthError('invalid_grant', 'The refresh token was already used; sign in again.');
  }
  if (!g.live) throw new OAuthError('invalid_grant', 'The sign-in has ended or was revoked; sign in again.');
  await owner.query('update meta.oauth_native_client set last_used_at = now() where id = $1', [c.id]);
  return { ...(await grantTokens({ id: g.id, username: g.username, roles: g.roles, token_minutes: c.token_minutes, client_id: c.client_id, alias: c.alias }, h)), username: g.username as string };
}

/** RFC 7009: the app signs out. Unknown tokens are not an error (the answer is the same). */
async function revokeToken(clientId: string, token: string) {
  const c = await nativeClient(clientId);
  const h = sha256(token);
  await owner.query(
    `update meta.oauth_grant set revoked_at = now(), revoked_why = 'signed out', refresh_hash = null
      where client_id = $1 and (refresh_hash = $2 or previous_refresh_hash = $2) and revoked_at is null`,
    [c.id, h],
  );
}

/** Client credentials from HTTP Basic (client_secret_basic) or the body (client_secret_post). */
function credentials(req: FastifyRequest) {
  const body = (req.body ?? {}) as Record<string, string | undefined>;
  const auth = String(req.headers.authorization ?? '');
  if (/^basic /i.test(auth)) {
    const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
    const i = decoded.indexOf(':');
    if (i < 0) throw new OAuthError('invalid_client', 'Malformed Basic authorization.', 401);
    // RFC 6749 2.3.1: id and secret are form-urlencoded before Basic encoding
    const dec = (s: string) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, ' '));
      } catch {
        return s;
      }
    };
    return { id: dec(decoded.slice(0, i)), secret: dec(decoded.slice(i + 1)) };
  }
  return { id: body.client_id ?? '', secret: body.client_secret ?? '' };
}

async function throttled(ip: string) {
  const r = await owner.one<{ n: number }>(
    `select count(*)::int as n from meta.activity_log where event = 'oauth_failed' and ip = $1 and at > now() - make_interval(mins => $2)`,
    [ip, loginWindowMinutes()],
  );
  return (r?.n ?? 0) >= loginMaxFailuresPerIp();
}

const fail = (reply: FastifyReply, e: OAuthError) => {
  if (e.status === 401) reply.header('www-authenticate', 'Basic realm="pgkiln"');
  return reply.code(e.status).header('cache-control', 'no-store').send({ error: e.code, error_description: e.message });
};

export async function oauthRoutes(app: FastifyInstance) {
  app.post('/oauth/token', async (req, reply) => {
    const ip = clientIp(req);
    if (await throttled(ip)) return reply.code(429).header('cache-control', 'no-store').send({ error: 'invalid_client', error_description: 'Too many failed attempts; try again later.' });
    const body = (req.body ?? {}) as Record<string, string | undefined>;
    let id = '';
    const ok = (t: Record<string, unknown>) => reply.header('cache-control', 'no-store').header('pragma', 'no-cache').send(t);
    try {
      if (body.grant_type === 'authorization_code' || body.grant_type === 'refresh_token') {
        // (sprint 273) a native client: public, identified by client_id only (RFC 6749 2.3, 3.2.1)
        id = String(body.client_id ?? '');
        if (!id) throw new OAuthError('invalid_client', 'client_id is required.', 401);
        const t = body.grant_type === 'authorization_code'
          ? await exchangeCode(id, String(body.code ?? ''), String(body.code_verifier ?? ''), String(body.redirect_uri ?? ''))
          : await refreshGrant(id, String(body.refresh_token ?? ''));
        logActivity({ event: 'oauth_token', ip, username: t.username, detail: `${t.app}: ${body.grant_type}, client ${id.slice(0, 60)}` });
        return ok({ access_token: t.access_token, token_type: t.token_type, expires_in: t.expires_in, refresh_token: t.refresh_token });
      }
      if (body.grant_type !== 'client_credentials') throw new OAuthError('unsupported_grant_type', 'Supported: grant_type=client_credentials, authorization_code and refresh_token.');
      const cred = credentials(req);
      id = cred.id;
      if (!cred.id || !cred.secret) throw new OAuthError('invalid_client', 'Client authentication is required.', 401);
      const t = await clientToken(cred.id, cred.secret);
      logActivity({ event: 'oauth_token', ip, username: `client:${cred.id}`, detail: t.app });
      return ok({ access_token: t.access_token, token_type: t.token_type, expires_in: t.expires_in });
    } catch (e) {
      if (!(e instanceof OAuthError)) throw e;
      if (e.code === 'invalid_client' || e.code === 'invalid_grant') await logActivity({ event: 'oauth_failed', ip, username: `client:${id.slice(0, 60)}`, detail: e.message });
      return fail(reply, e);
    }
  });

  // (sprint 273) RFC 7009 token revocation for native clients: always 200, unless the client is unknown
  app.post('/oauth/revoke', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, string | undefined>;
    try {
      await revokeToken(String(body.client_id ?? ''), String(body.token ?? ''));
      return reply.header('cache-control', 'no-store').send({});
    } catch (e) {
      if (!(e instanceof OAuthError)) throw e;
      return fail(reply, e);
    }
  });
}
