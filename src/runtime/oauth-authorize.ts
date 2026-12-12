import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { owner } from '../db.ts';
import { html } from '../html.ts';
import { documentShell } from '../layout.ts';
import { loadApp, type App } from '../metadata.ts';
import { newOpaque, redirectMatches } from '../oauth.ts';
import { clientIp, getSession, logActivity, saveState, type Session } from '../session.ts';
import { availabilityRefusal } from './availability.ts';
import { appMark, signInStyle } from './passkey-signin.ts';
import { appWithLocale, rootAttrs, simplePage } from './routes.ts';
import type { Locale } from './locale.ts';

// (sprint 273) The authorization endpoint of native clients (migration 214, src/oauth.ts): OAuth 2.1 authorization
// code with PKCE (RFC 6749 4.1, RFC 7636, RFC 8252). An app opens
//   /a/<alias>/oauth/authorize?response_type=code&client_id=…&redirect_uri=…&code_challenge=…&code_challenge_method=S256&state=…
// in the system browser. Signed out, the user signs in first (the application's sign-in page, ?next= back here), so
// every sign-in method and the second step apply. Signed in, the user allows the app on a page of pgkiln's own (a
// form with the session's CSRF token: a page of another site can't get a code by opening this URL in a frame or a
// tab). Then the browser goes to the redirect URI with a one-time code (2 minutes) bound to the client, the redirect
// URI, the code challenge, the user and the session's roles.
//
// An unknown client or a redirect URI that isn't registered is answered here, never at the redirect URI (RFC 6749
// 4.1.2.1); every other error goes to the redirect URI as ?error=…&state=….

const CODE_MINUTES = 2;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const PARAMS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope'] as const;
type Params = Partial<Record<(typeof PARAMS)[number], string>>;

/** Go to the redirect URI. Not a 303: the CSP's form-action 'self' also covers a form's redirects (oauth-consent.ts). */
function goTo(reply: FastifyReply, url: string) {
  return reply
    .header('cache-control', 'no-store')
    .header('referrer-policy', 'no-referrer')
    .type('text/html; charset=utf-8')
    .send(String(html`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${url}"><title>…</title></head><body><p><a href="${url}">${url.split('?')[0]}</a></p></body></html>`));
}

const withQuery = (uri: string, q: Record<string, string | undefined>) => {
  const qs = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => e[1] !== undefined)).toString();
  return `${uri}${uri.includes('?') ? '&' : '?'}${qs}`;
};

interface Checked { client: { id: number; client_id: string; name: string; description: string | null }; redirect: string }

/** Client and redirect URI first (answered here), then the rest (answered at the redirect URI). */
async function check(reply: FastifyReply, a: App, locale: Locale, p: Params): Promise<Checked | null> {
  const t = locale.t;
  const bad = (reason: string) => (simplePage(reply, 400, t('oauth.bad_request_title'), t('oauth.bad_request', { reason }), undefined, locale), null);
  if (a.authentication === 'none') return bad('the application has no sign-in');
  const c = p.client_id
    ? await owner.one('select id, client_id, name, description, redirect_uris from meta.oauth_native_client where client_id = $1 and app_id = $2 and active', [p.client_id.slice(0, 100), a.id])
    : null;
  if (!c) return bad('unknown client_id');
  if (!p.redirect_uri || !redirectMatches(c.redirect_uris, p.redirect_uri)) return bad('redirect_uri is not registered for this client');
  const back = (error: string, description: string) => (goTo(reply, withQuery(p.redirect_uri!, { error, error_description: description, state: p.state })), null);
  if (p.response_type !== 'code') return back('unsupported_response_type', 'Only response_type=code is supported.');
  if (p.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge ?? '')) return back('invalid_request', 'PKCE is required: code_challenge (S256, 43 characters) and code_challenge_method=S256.');
  if ((p.state ?? '').length > 500) return back('invalid_request', 'state is longer than 500 characters.');
  return { client: c, redirect: p.redirect_uri };
}

const pick = (src: Record<string, unknown> | undefined): Params =>
  Object.fromEntries(PARAMS.map((k) => [k, typeof src?.[k] === 'string' ? (src[k] as string) : undefined]));

function consentPage(req: FastifyRequest, a: App, locale: Locale, s: Session, c: Checked['client'], p: Params) {
  const t = locale.t;
  return documentShell(
    `${t('oauth.title', { client: c.name })} · ${a.name}`,
    html`<main class="login">
      <div class="card login-card">
        <div class="login-brand">${appMark(a)}<h1>${t('oauth.title', { client: c.name })}</h1></div>
        <p>${t('oauth.text', { client: c.name, app: a.name, user: s.username ?? '' })}</p>
        ${c.description ? html`<p class="muted">${c.description}</p>` : ''}
        <form method="post" action="/a/${a.alias}/oauth/authorize" class="login-form">
          <input type="hidden" name="__csrf" value="${s.csrf_token}">
          ${PARAMS.map((k) => (p[k] === undefined ? '' : html`<input type="hidden" name="${k}" value="${p[k]}">`))}
          <div class="buttons"><button class="btn btn-hot" name="decision" value="allow" autofocus>${t('oauth.allow')}</button>
          <button class="btn" name="decision" value="deny">${t('oauth.deny')}</button></div>
        </form>
      </div>
    </main>`,
    'login-body',
    {},
    signInStyle(a, s, req.cspNonce),
    rootAttrs(locale),
  );
}

type Req = FastifyRequest<{ Params: { alias: string }; Querystring: Record<string, string>; Body: Record<string, string> }>;

export async function oauthAuthorizeRoutes(app: FastifyInstance) {
  app.get('/a/:alias/oauth/authorize', async (req: Req, reply) => {
    const a0 = await loadApp(req.params.alias);
    if (!a0) return simplePage(reply, 404, 'Not found', `There is no application "${req.params.alias}".`);
    const s = await getSession(req, reply, a0.id, `/a/${a0.alias}`);
    const { app: a, locale } = (await appWithLocale(req, req.params.alias, s))!;
    const p = pick(req.query);
    const ok = await check(reply, a, locale, p);
    if (!ok) return;
    // signed out (or a second step still to do): the application's sign-in, then back here
    if (!s.username) return reply.redirect(`/a/${a.alias}/login?next=${encodeURIComponent(req.url)}`);
    const closed = availabilityRefusal(a, { username: s.username, developer: false });
    if (closed) return simplePage(reply, closed.status, a.name, closed.message ?? locale.t(closed.key), undefined, locale);
    await saveState(s);
    return reply.type('text/html').send(consentPage(req, a, locale, s, ok.client, p));
  });

  app.post('/a/:alias/oauth/authorize', async (req: Req, reply) => {
    const loaded = await appWithLocale(req, req.params.alias);
    if (!loaded) return simplePage(reply, 404, 'Not found', `There is no application "${req.params.alias}".`);
    const { app: a, locale } = loaded;
    const s = await getSession(req, reply, a.id, `/a/${a.alias}`);
    const p = pick(req.body);
    const ok = await check(reply, a, locale, p);
    if (!ok) return;
    if (!s.username || req.body?.__csrf !== s.csrf_token) return simplePage(reply, 403, locale.t('oauth.bad_request_title'), locale.t('login.expired_session'), undefined, locale);
    const closed = availabilityRefusal(a, { username: s.username, developer: false });
    if (closed) return simplePage(reply, closed.status, a.name, closed.message ?? locale.t(closed.key), undefined, locale);
    if (req.body?.decision !== 'allow') {
      await logActivity({ appId: a.id, username: s.username, event: 'oauth_denied', ip: clientIp(req), detail: `native client ${ok.client.name}` });
      return goTo(reply, withQuery(ok.redirect, { error: 'access_denied', error_description: 'The user did not allow the app.', state: p.state }));
    }
    const code = newOpaque();
    await owner.query(
      `insert into meta.oauth_code (code_hash, client_id, username, roles, redirect_uri, challenge, expires_at)
       values ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7))`,
      [sha256(code), ok.client.id, s.username, s.roles, ok.redirect, p.code_challenge, CODE_MINUTES],
    );
    // expired codes and ended sign-ins go now and then (like sessions)
    if (Math.random() < 0.05)
      owner
        .query(`with c as (delete from meta.oauth_code where expires_at < now() - interval '1 day')
                delete from meta.oauth_grant where coalesce(revoked_at, expires_at) < now() - interval '30 days'`)
        .catch(() => {});
    await logActivity({ appId: a.id, username: s.username, event: 'oauth_authorized', ip: clientIp(req), detail: `native client ${ok.client.name}` });
    return goTo(reply, withQuery(ok.redirect, { code, state: p.state }));
  });
}
