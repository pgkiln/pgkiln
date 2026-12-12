import { PageCss } from '../css.ts';
import { forgetRemember, issueRemember, useRemember } from '../remember.ts';
import { rememberedUsername, rememberUsernameChoice } from '../remember-username.ts';
import { endShared, issueShared, sharingGroup, useShared } from '../sharedlogin.ts';
import { appDirectories, ldapAuthenticate, LdapError, resolveLdapAccount } from '../ldap.ts';
import { finishSamlSignIn, samlMetadata, startSamlSignIn } from '../saml.ts';
import { dbAuthenticate } from '../dbauth.ts';
import { customAuthenticate } from '../customauth.ts';
import { headerValue, HeaderAuthError, peerAddress, resolveHeaderAccount, trustedPeer } from '../headerauth.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { applyBinds } from '../binds.ts';
import { appTx, runtime, savepoint } from '../db.ts';
import { withAppDb } from '../workspace-db.ts';
import { html } from '../html.ts';
import { documentShell } from '../layout.ts';
import { pageOfSegment } from '../page-alias.ts';
import { accountRoles, loadApp, loadPage, type App, type Page, type Region } from '../metadata.ts';
import { passwordDaysLeft, passwordProblem } from '../accounts.ts';
import { english, type Translate } from '../i18n.ts';
import { checksumExpired, checksumValid, loginWindowMinutes, urlChecksum } from '../security.ts';
import { builderSsoFinish, enabledProviders, finishSignIn, loadProvider, ssoAccess, SsoError, startSignIn, type Provider, type SsoResult } from '../sso.ts';
import { sessionLimits, clientIp, createSession, destroySession, getSession, loginThrottled, logActivity, saveState, takeFlash, type Session } from '../session.ts';
import { checkPageAccess, dropGlobal, computeVisibility, Forbidden, isAuthorized, StepUp } from './authz.ts';
import { bindValues, dbg, publicError, stripSemicolon, timed, toState, writeOut, type PageContext } from './context.ts';
import { startDebug } from '../debug.ts';
import { applyJsonForms } from './json-form.ts';
import { assignable, clearPageItems, fetchForms, makeWebRequests, processConditionHolds, ProcessFailed, runAppProcesses, runProcesses, runSql, validate, ValidationFailed } from './engine.ts';
import { INTERACTIVE_BUDGET_MS } from '../webrequests.ts';
import { aiInputs, aiProcessOf, runAiProcess } from './ai.ts';
import { branchTaken, ComputationFailed, inDialog, inPageBelow, runComputations, staysInDialog } from './logic.ts';
import { notePageView } from './navigation.ts';
import { openAfterError, openByStaticId } from './open-region.ts';
import { comboMultiple, itemDateMask, itemMask, MULTI_VALUE, popupPageSize, renderItem, searchLov, splitDateTime, splitValues } from './items.ts';
import { parseNumber } from '../numformat.ts';
import { parseDateMask } from './format.ts';
import { cleanRichText } from '../richtext.ts';
import { applyUploads, fileRoutes, readMultipart, saveParentItemFiles, type Upload } from './files.ts';
import { renderRegion } from './regions.ts';
import { downloadHeaders, type Download } from './processes.ts';
import { moveGanttTask } from './gantt-move.ts';
import { moveCalendarEvent } from './calendar.ts';
import { columnValues, openDownload, reportParams, normaliseReportParams, selectionOf } from './report.ts';
import { invalidatePage, lazyOf } from './region-cache.ts';
import { applyRowSelection, mastersOf } from './master-detail.ts';
import { layerInArea, layerTile, parseTile, servedLayer } from './maps.ts';
import { parseArea } from './spatial.ts';
import { currentLayout, layoutJson, layoutParam, parseLayout, storeLayout } from './grid-layout.ts';
import { gridReturn, layoutFromForm, statePart } from './grid.ts';
import { PassThrough } from 'node:stream';
import { reportPdf } from './pdf.ts';
import { renderDocument } from './documents.ts';
import { renderPendingDocuments } from './document-pdf.ts';
import { pwaHead } from './pwa.ts';
import { resolveLocale, THEME_COOKIE, themeCookieOptions, translateApp, translatePage, validTimeZone, type Locale } from './locale.ts';
import { chrome, dialogClosePage, languagePicker, renderPage } from './render.ts';
import { LOGIN_ERROR, LOGIN_USER, safeNext, signInForm } from './signin.ts';
import { appMark, passkeyHost, passkeySigninRoutes, signInStyle, themeColorMeta } from './passkey-signin.ts';
import { passwordResetRoutes } from './password-reset.ts';
import { passwordSignIn, twoStepRoutes } from './two-step.ts';
import { oauthAuthorizeRoutes } from './oauth-authorize.ts';
import { carriesSecondStep, markSecondStep } from '../account-mfa.ts';
import { devbarOf, devbarRoutes, sessionDebugLevel } from './devbar.ts';
import { availabilityRefusal } from './availability.ts';
import { runRefusal } from '../app-role.ts';
import { feedbackRoutes } from './feedback.ts';
import { dataItemRoutes, loadPreferences, savePreferences } from './data-items.ts';
import { ajaxRoutes } from './ajax.ts';
import { customizeRoutes } from './region-props.ts';
import { traceApp } from '../telemetry/trace.ts';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Params = { alias: string; page?: string; id?: string; item?: string; sid?: string; n?: string; z?: string; x?: string; y?: string };
type Body = Record<string, string | undefined>;
export type Req = FastifyRequest<{ Params: Params; Body: Body }>;

const list = (s: string | null | undefined) => (s ?? '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);

export function simplePage(reply: FastifyReply, code: number, title: string, message: string, back?: string, locale?: Locale) {
  const t = locale?.t ?? english;
  return reply
    .code(code)
    .type('text/html')
    .send(
      documentShell(
        title,
        html`<main class="t-error"><div class="card"><h1>${title}</h1><p>${message}</p>${back ? html`<p><a class="btn" href="${back}">${t('common.back')}</a></p>` : ''}</div></main>`,
        'login-body',
        {},
        '',
        rootAttrs(locale),
      ),
    );
}

export const rootAttrs = (locale?: Locale) => (locale ? { lang: locale.lang, dir: locale.dir, theme: locale.theme, style: locale.style } : {});

/** Load an app with its texts in the request's language. */
export async function appWithLocale(req: FastifyRequest, alias: string, session?: Session) {
  const app = await loadApp(alias);
  if (!app) return undefined;
  const locale = await resolveLocale(req, app, session);
  if (locale.lang !== app.language) translateApp(app, locale.tr);
  return { app, locale };
}

export { safeNext };

/**
 * Finish a successful sign-in (password or SSO): replace the session (no
 * session fixation), resolve the user's roles for this app (plus roles from
 * identity-provider groups), log it and run the "after login" processes.
 */
interface SignInOptions {
  extraRoles?: string[];
  detail?: string;
  /** "Remember me" was checked (or the sign-in came from a remembered one) */
  remember?: boolean;
  /** identity-provider groups, kept with a remembered sign-in */
  groups?: string[];
  method?: string;
  /** a remembered sign-in keeps the expiry of the original one */
  rememberUntil?: Date;
  /** (067) the sign-in came from the group's shared sign-in (its token hash) */
  shared?: string;
}

/** Sign-in: replace the session with one for the user and run the after-login processes. */
export async function signIn(req: FastifyRequest, reply: FastifyReply, a: App, oldSession: Session, username: string, opts: SignInOptions = {}) {
  const { extraRoles = [], detail } = opts;
  const base = `/a/${a.alias}`;
  const roles = [...new Set([...(await accountRoles(a.id, username)), ...extraRoles.map((r) => r.toLowerCase())])].sort();
  await destroySession(reply, oldSession, base);
  const s = await createSession(reply, a.id, base, username, roles);
  logActivity({ appId: a.id, username, event: 'login', ip: clientIp(req), detail });
  // the browser's time zone (sent before signing in) stays with the new session
  if (typeof oldSession.state.__TZ === 'string') s.state.__TZ = oldSession.state.__TZ;
  // the account's preferences: light/dark, language and time zone
  const pref = await runtime.one<{ theme_pref: string | null; language: string | null; time_zone: string | null }>(
    'select theme_pref, language, time_zone from meta.account where lower(username) = lower($1)', [username]);
  if (pref) {
    // (sprint 79) no choice (null): the application's own mode
    if (pref.theme_pref) s.state.__THEME = pref.theme_pref;
    if (pref.language) s.state.__LANG = pref.language;
    if (pref.time_zone) s.state.__TZ_PREF = pref.time_zone;
    if (pref.theme_pref && a.theme?.user_choice !== false) reply.setCookie(THEME_COOKIE, pref.theme_pref, themeCookieOptions(base));
  }
  // the account's style variant for this app (honoured only while the app offers it: styles.ts)
  const style = await runtime.one<{ style: string }>(
    `select s.style from meta.account_style s join meta.account a on a.id = s.account_id
      where lower(a.username) = lower($1) and s.app_id = $2`, [username, a.id]);
  if (style) s.state.__STYLE = style.style;
  // (067) session sharing: the session belongs to the group's shared sign-in (a new one after a real sign-in)
  const shared = opts.shared ?? (await issueShared(req, reply, a, username, { groups: opts.groups, method: opts.method }));
  if (shared) s.state.__SHARED = shared;
  // (sprint 132) how the session signed in: a step-up after "sso:<provider>" goes back to that provider
  if (opts.method) s.state.__SIGNIN = opts.method;
  await saveState(s);

  // the application processes "after login", then (102) the application computations "after authentication"
  if (a.app_processes.some((p) => p.point === 'after_login') || (a.app_computations ?? []).some((c) => c.point === 'after_authentication')) {
    const home = (await loadPage(a.id, a.home_page)) ?? ({ page_no: a.home_page, items: [], regions: [], buttons: [], dynamic_actions: [], validations: [], processes: [], computations: [], branches: [] } as unknown as Page);
    const ctx: PageContext = {
      app: a, page: home, session: s, base, params: new URLSearchParams(), request: '', user: username,
      roles, ip: clientIp(req), errors: { page: [], items: {} }, messages: [],
      dialog: false, authzCache: new Map(), detached: [], css: new PageCss(), nonce: req.cspNonce, locale: await resolveLocale(req, a, s),
    };
    await appTx(txContext(ctx), async (c) => {
      ctx.client = c;
      await runAppProcesses(ctx, 'after_login');
      await runComputations(ctx, 'after_authentication');
    });
    await saveState(s);
  }
  if (opts.remember) await issueRemember(req, reply, a, username, { groups: opts.groups, method: opts.method, expiresAt: opts.rememberUntil });
  return s;
}

/** (sprint 132) Set by the runtime routes: a step-up through an identity provider (two-step.ts). */
export let ssoStepUp: (reply: FastifyReply, a: App, s: Session, p: Provider, next: string) => Promise<unknown>;

export async function completeLogin(req: FastifyRequest, reply: FastifyReply, a: App, oldSession: Session, username: string, opts: SignInOptions & { next?: string } = {}) {
  await signIn(req, reply, a, oldSession, username, opts);
  return reply.redirect(safeNext(a, opts.next), 303);
}

/**
 * HTTP-header authentication: the session for the user the trusted proxy names,
 * or null after sending an error page. The session is bound to the header value:
 * a missing or changed header ends it.
 */
async function headerSession(req: FastifyRequest, reply: FastifyReply, a: App, session: Session, locale: Locale, json: boolean): Promise<Session | null> {
  const ip = clientIp(req);
  const base = `/a/${a.alias}`;
  const t = locale.t;
  const refuse = async (code: number, title: string, message: string, detail: string, username?: string, endSession = true) => {
    if (endSession && session.username) {
      logActivity({ appId: a.id, username: session.username, event: 'logout', ip, detail: `header: ${detail}` });
      await destroySession(reply, session, base);
    }
    await logActivity({ appId: a.id, username: username ?? null, event: 'login_failed', ip, detail: `header: ${detail}` });
    if (json) reply.code(code).send({ error: message });
    else simplePage(reply, code, title, message, undefined, locale);
    return null;
  };
  const peer = peerAddress(req);
  if (!trustedPeer(peer)) return refuse(403, t('login.sso_failed'), t('login.header_untrusted'), `untrusted peer ${peer ?? '?'}`, undefined, false);
  const value = headerValue(req, a);
  if (value === undefined) return refuse(401, t('login.sso_failed'), t('login.header_missing'), 'no user header');
  if (value === null) return refuse(400, t('login.sso_failed'), t('login.header_invalid'), 'invalid user header');
  if (session.username && session.state.__HEADER_USER === value) return session;
  if (session.username) logActivity({ appId: a.id, username: session.username, event: 'logout', ip, detail: 'header: user header changed' });
  let account: string;
  try {
    account = await resolveHeaderAccount(a, value);
  } catch (e) {
    if (!(e instanceof HeaderAuthError)) throw e;
    return refuse(403, t('login.no_access_title'), t(e.key, { user: value }), e.key === 'login.no_account' ? 'no account' : 'account disabled', value);
  }
  const access = await ssoAccess(a.id, account, []);
  if (!access.allowed) return refuse(403, t('login.no_access_title'), t('login.no_access', { user: account, app: a.name }), 'no access', account);
  const s = await signIn(req, reply, a, session, account, { method: 'header', detail: 'header' });
  s.state.__HEADER_USER = value;
  await saveState(s);
  return s;
}

export const txContext = (ctx: PageContext) => ({
  appId: ctx.app.id,
  alias: ctx.app.alias,
  dbRole: ctx.app.db_role,
  developer: !!ctx.devbar,
  appUser: ctx.user,
  sessionId: ctx.session.id,
  lang: ctx.locale.lang,
  timeZone: ctx.locale.timeZone,
  debug: ctx.debug,
  // tasks for after this transaction (object storage: src/objectstore.ts)
  afterCommit: (ctx.afterCommit ??= []),
  afterRollback: (ctx.afterRollback ??= []),
});

/** Load app, page, session and user; handles 404 and the login redirect. */
export async function loadContext(
  req: Req,
  reply: FastifyReply,
  { json = false, pageNo: fixedPage, touch = true }: { json?: boolean; pageNo?: 'home'; touch?: boolean } = {},
): Promise<PageContext | null> {
  const app = await loadApp(req.params.alias);
  if (!app) return simplePage(reply, 404, english('error.not_found'), english('error.app_not_found', { app: req.params.alias })), null;
  const base = `/a/${app.alias}`;
  // (154) touch false: a request the page makes by itself (live badges) neither keeps an idle session
  // alive nor starts one (no sign-in from a remembered browser either)
  // (sprint 188) the service worker's background prefetch (X-Pgkiln-Prefetch, sprint 168) never starts a session either:
  // after a sign-out its request without a cookie made a new session whose cookie replaced the sign-in page's, so the
  // sign-in that followed was refused ("Your session expired")
  const prefetch = req.headers['x-pgkiln-prefetch'] === '1';
  if (prefetch) touch = false;
  const existing = touch ? await getSession(req, reply, app.id, base) : await getSession(req, reply, app.id, base, { touch: false });
  if (!existing) return reply.code(401).send({ error: english('error.session_ended') }), null;
  // (sprint 200) nor does it save the session's state: the feedback page, notifications, My account and the like
  // saved the state they read at the start, so a prefetch that overlapped a submit undid it (the items just saved)
  if (prefetch) existing.readOnly = true;
  let session = existing;
  // the session ended, but the browser was remembered: sign in again silently (a new token each time)
  if (touch && app.authentication === 'app_users' && !session.username) {
    const remembered = await useRemember(req, reply, app);
    // (sprint 130) one made before the application asked this user for a second step doesn't stand in for it
    if (remembered && (await carriesSecondStep(app, remembered.username, remembered.roles, remembered.method)))
      session = await signIn(req, reply, app, session, remembered.username, {
        extraRoles: remembered.roles, groups: remembered.groups, method: remembered.method,
        remember: true, rememberUntil: remembered.expiresAt, detail: 'remember me',
      });
  }
  // (067) another application of the session sharing group was signed in to: sign in here too
  if (touch && !session.username && sharingGroup(app)) {
    const shared = await useShared(req, reply, app);
    if (shared && (await carriesSecondStep(app, shared.username, shared.roles, shared.method)))
      session = await signIn(req, reply, app, session, shared.username, {
        extraRoles: shared.roles, groups: shared.groups, method: shared.method, shared: shared.hash, detail: 'shared sign-in',
      });
  }
  const langBefore = session.state.__LANG;
  let locale = await resolveLocale(req, app, session);
  if (session.state.__LANG !== langBefore) await saveState(session);
  if (app.authentication === 'header') {
    const s = await headerSession(req, reply, app, session, locale, json);
    if (!s) return null;
    if (s !== session) locale = await resolveLocale(req, app, s);
    session = s;
    if (prefetch) session.readOnly = true;
  }
  if (locale.lang !== app.language) translateApp(app, locale.tr);
  // (sprint 193) a page number, or the alias of one of this application's pages (src/page-alias.ts)
  const pageNo = fixedPage === 'home' ? app.home_page : pageOfSegment(String(req.params.page ?? ''), app.pages);
  const page = pageNo !== undefined && Number.isInteger(pageNo) && pageNo > 0 ? await loadPage(app.id, pageNo) : undefined;
  if (!page) return simplePage(reply, 404, locale.t('error.not_found'), locale.t('error.page_not_found', { page: req.params.page, app: app.name }), base, locale), null;
  if (locale.lang !== app.language) translatePage(page, locale.tr);
  const user = app.authentication === 'none' ? 'nobody' : (session.username ?? 'nobody');
  // (sprint 229, AX-8) a Global Page that requires sign-in adds nothing for a user who isn't signed in: taken out
  // here already, before the URL can set its items (its Authorization is checked with the page's, applyGlobalGate)
  if (page.global?.requires_auth && app.authentication !== 'none' && user === 'nobody') dropGlobal(page);
  // (sprint 139, AP-6) the request's trace: which application (its workspace decides where it goes), page and user
  await traceApp({ appId: app.id, alias: app.alias, page: page.page_no, user });

  // (sprint 189, NX-S5) a session that has ended (idle or too long) opens the application's timeout page, a page
  // without sign-in (APEX: Session Timeout URL); requests of the page's own scripts get the 401 below
  if (session.timedOut && !json && app.session_timeout_page && app.session_timeout_page !== page.page_no && app.authentication !== 'none'
      && app.pages.some((p) => p.page_no === app.session_timeout_page && !p.requires_auth)) {
    reply.redirect(`${base}/${app.session_timeout_page}`);
    return null;
  }
  if (app.authentication !== 'none' && (page.requires_auth || fixedPage) && !session.username) {
    if (json) reply.code(401).send({ error: locale.t('error.session_ended') });
    else reply.redirect(loginUrl(app, base, req.url));
    return null;
  }
  // debug messages (src/debug.ts): when the application's debug level is on, or (079) the developer
  // toolbar switched it on for this session
  const debug = startDebug(req, { id: app.id, debug_level: Math.max(Number(app.debug_level ?? 0), sessionDebugLevel(session)) });
  // (079) the developer toolbar: a builder session of a developer of this application in the same browser
  const devbar = await devbarOf(req, app.id);
  // (083) the application's availability: unavailable, developers only, or restricted to named users
  const refusal = availabilityRefusal(app, { username: session.username, developer: !!devbar });
  // (sprint 186, NX-S2) no database role of its own (or a powerful one): only its developers run it, from the builder
  const roleRefused = refusal ? null : await runRefusal(runtime, app.db_role, !!devbar);
  if (roleRefused) {
    dbg({ debug: debug ?? undefined }, 1, 'access', `refused: ${roleRefused === 'missing' ? 'no database role' : `the role ${app.db_role} is too powerful`}`);
    const text = locale.t('app.role_refused');
    if (json) reply.code(503).send({ error: text });
    else simplePage(reply, 503, locale.t('app.unavailable_title'), text, undefined, locale);
    return null;
  }
  if (refusal) {
    if (refusal.signIn) {
      if (json) reply.code(401).send({ error: locale.t('error.session_ended') });
      else reply.redirect(loginUrl(app, base, req.url));
      return null;
    }
    const text = refusal.message ?? locale.t(refusal.key);
    if (json) reply.code(refusal.status).send({ error: text });
    else simplePage(reply, refusal.status, locale.t('app.unavailable_title'), text, undefined, locale);
    return null;
  }
  if (debug) {
    debug.pageNo = page.page_no;
    debug.username = user;
    debug.sessionId = session.id;
    debug.add(6, 'session', `page ${page.page_no} "${page.name}", user ${user}, language ${locale.lang}${locale.timeZone ? `, time zone ${locale.timeZone}` : ''}`);
  }
  return {
    debug,
    devbar,
    app,
    page,
    session,
    base,
    params: new URLSearchParams(req.url.split('?')[1] ?? ''),
    request: '',
    user,
    roles: app.authentication === 'none' ? [] : (session.roles ?? []),
    ip: clientIp(req),
    errors: { page: [], items: {} },
    messages: [],
    dialog: false,
    authzCache: new Map(),
    detached: [],
    css: new PageCss(),
    nonce: req.cspNonce,
    passkeyHost: passkeyHost(req),
    rememberedUser: rememberedUsername(req, app),
    frameSrc: req.frameSrc,
    imgSrc: req.imgSrc,
    wasmEval: req.wasmEval,
    locale,
  };
}

/** (sprint 131) Step-up: the page's authorization needs a recent second step; ask for it, then come back. */
async function stepUp(ctx: PageContext, reply: FastifyReply, next: string) {
  dbg(ctx, 2, 'access', `step-up: a second step is needed for page ${ctx.page.page_no}`);
  await saveState(ctx.session);
  return reply.redirect(`${ctx.base}/login/2fa?next=${encodeURIComponent(next)}`, 303);
}

/** (sprint 189) The sign-in page, with the address asked for unless the application's deep linking is off. */
const loginUrl = (app: App, base: string, url: string) => (app.deep_linking === false ? `${base}/login` : `${base}/login?next=${encodeURIComponent(url)}`);

async function forbidden(ctx: PageContext, reply: FastifyReply, message: string, detail: string) {
  dbg(ctx, 2, 'access', `refused (403): ${detail}`);
  logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'forbidden', ip: ctx.ip, detail });
  const t = ctx.locale.t;
  const main = html`<div class="t-titlebar"><h1>${t('error.access_denied')}</h1></div>
    <div class="t-content"><div class="alert alert-error" role="alert">${message}</div>
    <p><a class="btn" href="${ctx.base}/${ctx.app.home_page}">${t('common.home')}</a></p></div>`;
  ctx.vis = { regions: new Set(), items: new Set(), editable: new Set(), buttons: new Map(), dynamicActions: new Set() };
  const body = await appTx(txContext(ctx), async (c) => {
    ctx.client = c;
    return chrome(ctx, main, t('error.access_denied'));
  });
  return reply.code(403).type('text/html').send(body);
}

/**
 * Items can be set through the URL (?P3_EMPNO=7839), which first clears all
 * items of the target page, as does ?clear=1. On pages with protection =
 * 'checksum' the values must carry the checksum the runtime generated.
 */
function applyUrlItems(ctx: PageContext): boolean | 'expired' {
  const names = new Set(ctx.page.items.map((i) => i.name));
  const provided = [...ctx.params.entries()].filter(([k]) => names.has(k.toUpperCase()));
  if (provided.length && ctx.page.protection === 'checksum') {
    const items = Object.fromEntries(provided.map(([k, v]) => [k.toUpperCase(), v]));
    const cs = ctx.params.get('cs') ?? undefined;
    if (!checksumValid(urlChecksum(ctx.app.id, ctx.page.page_no, ctx.user, items), cs))
      // (sprint 189) a link made before the application's latest Expire bookmarks says so
      return checksumExpired(ctx.app.id, ctx.page.page_no, ctx.user, items, cs) ? 'expired' : false;
  }
  if (!provided.length && !ctx.params.has('clear')) return true;
  clearPageItems(ctx);
  for (const [k, v] of provided) ctx.session.state[k.toUpperCase()] = v === '' ? null : v;
  return true;
}

/** Copy submitted values into session state, for editable items only. */
function applyPostedItems(ctx: PageContext, body: Body, only?: string[]) {
  const selectionItems = new Set(ctx.page.regions.flatMap((r) => selectionOf(ctx.page, r)?.item ?? []));
  for (const item of ctx.page.items) {
    if (!ctx.vis!.editable.has(item.name) || item.type === 'file') continue;
    if (only && !only.includes(item.name)) continue;
    const raw = body[item.name] as string | string[] | undefined;
    if (MULTI_VALUE.has(item.type) || selectionItems.has(item.name)) {
      const values = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((v) => v !== '');
      ctx.session.state[item.name] = values.length ? values.join(':') : null;
      continue;
    }
    if (item.type === 'daterange') {
      // two date inputs with the item's name (or "from:to" from a dynamic action); format checked in validate()
      // (sprint 84) each part typed in the date format (or YYYY-MM-DD) → YYYY-MM-DD; other text is kept, and validate() reports it
      const mask = itemDateMask(ctx, item)!;
      const parts = (Array.isArray(raw) ? raw : raw ? String(raw).split(':') : []).map((v) => String(v).trim()).map((v) => (v ? (parseDateMask(v, mask, ctx.locale.lang) ?? v) : v));
      ctx.session.state[item.name] = parts.some(Boolean) ? (parts.length === 1 ? `${parts[0]}:` : parts.join(':')) : null;
      continue;
    }
    if (item.type === 'datetime' && raw !== undefined) {
      // (sprint 261) the date (in the date format, or YYYY-MM-DD) and the time (H:MM, HH:MM, HHMM or HH.MM) → YYYY-MM-DDTHH:MI;
      // what can't be read is kept as typed, and the database reports it
      // two fields, or one value "date time" / "dateTtime" (a dynamic action, an Ajax call)
      // (sprint 262) one value: only the time at the end is split off (a date format may have a T or a space: DD-MON-YYYY)
      const [d = '', tm = ''] = (Array.isArray(raw) ? raw : splitDateTime(String(raw))).map((v) => String(v).trim());
      const iso = d ? parseDateMask(d, itemDateMask(ctx, item)!, ctx.locale.lang) : null;
      const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(tm);
      const time = m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
      ctx.session.state[item.name] = !d && !tm ? null : iso && (time || !tm) ? `${iso}T${time ?? '00:00'}` : [d, tm].filter(Boolean).join(' ');
      continue;
    }
    if (item.type === 'combobox' && comboMultiple(item)) {
      // tags: colon-separated, trimmed, each once
      const tags = [...new Set((Array.isArray(raw) ? raw : [raw ?? '']).flatMap((v) => String(v).split(':')).map((v) => v.trim()).filter(Boolean))];
      ctx.session.state[item.name] = tags.length ? tags.join(':') : null;
      continue;
    }
    const posted = Array.isArray(raw) ? raw[raw.length - 1] : raw;
    // level 9 only, and never the value of a password item
    dbg(ctx, 9, 'item', () => `${item.name} posted: ${item.type === 'password' ? '(password, not shown)' : posted === undefined ? '(not sent)' : JSON.stringify(String(posted).slice(0, 200))}`);
    if (item.type === 'richtext') ctx.session.state[item.name] = cleanRichText(posted) || null;
    else if (item.type === 'markdown') ctx.session.state[item.name] = posted ? String(posted).replace(/\r\n?/g, '\n') : null;
    else if (item.type === 'checkbox' || item.type === 'switch') ctx.session.state[item.name] = posted === 'true' ? 'true' : 'false';
    else if (item.type === 'password' && !posted) continue;
    else if (item.type === 'date' && itemDateMask(ctx, item) && posted !== undefined && posted !== '') {
      // (sprint 76) "23-05-1987" in the date format → "1987-05-23"; other text is kept as typed, and validate() reports it
      ctx.session.state[item.name] = parseDateMask(String(posted), itemDateMask(ctx, item)!, ctx.locale.lang) ?? String(posted);
    } else if (itemMask(item) && posted !== undefined && posted !== '') {
      // "1.234,50 €" → "1234.5"; text that isn't a number is kept as typed, and validate() reports it
      const parsed = parseNumber(String(posted), itemMask(item), ctx.locale.numbers);
      ctx.session.state[item.name] = parsed === null ? String(posted) : parsed || null;
    } else ctx.session.state[item.name] = posted === undefined || posted === '' ? null : String(posted);
  }
}

async function renderResponse(ctx: PageContext, reply: FastifyReply, code = 200) {
  const body = await appTx(txContext(ctx), async (c) => {
    ctx.client = c;
    ctx.authzCache.clear();
    await computeVisibility(ctx);
    return renderPage(ctx);
  });
  await saveState(ctx.session);
  return reply.code(code).type('text/html').send(body);
}

export async function runtimeRoutes(app: FastifyInstance) {
  app.get<{ Params: Params }>('/a/:alias', async (req, reply) => {
    const a = await loadApp(req.params.alias);
    if (!a) return simplePage(reply, 404, english('error.not_found'), english('error.app_not_found', { app: req.params.alias }));
    return reply.redirect(`/a/${a.alias}/${a.home_page}`);
  });

  // ---------------------------------------------------------------- show page
  app.get('/a/:alias/:page', async (req: Req, reply) => {
    const started = performance.now();
    const ctx = await loadContext(req, reply);
    if (!ctx) return;
    ctx.dialog = ctx.params.get('dialog') === '1';

    const normalised = normaliseReportParams(ctx.params);
    if (normalised !== null) return reply.redirect(`${ctx.base}/${ctx.page.page_no}${normalised ? `?${normalised}` : ''}`);

    // (168) the service worker fetching the page for offline use (pwa_prefetch_hours): the page runs read-only,
    // its session state isn't kept and nothing waiting for the next page (a message) is taken; a page that runs
    // processes when it opens is refused (kept only when the user opens it)
    const prefetch = req.headers['x-pgkiln-prefetch'] === '1';
    if (prefetch && (ctx.dialog || ctx.page.processes.some((p) => p.point === 'load')))
      return reply.code(409).header('cache-control', 'no-store').send('Not kept for offline use: this page runs processes when it opens.');

    const urlItems = applyUrlItems(ctx);
    if (urlItems === 'expired') return forbidden(ctx, reply, ctx.locale.t('error.link_expired'), `expired link (Expire bookmarks): ${req.url}`);
    if (!urlItems) return forbidden(ctx, reply, ctx.locale.t('error.checksum'), `checksum error: ${req.url}`);
    // a master grid's selected row (signed link) into its item
    applyRowSelection(ctx);
    if (!prefetch) {
      const flash = takeFlash(ctx.session);
      if (flash) ctx.messages.push(flash);
      const flashError = takeFlash(ctx.session, '__FLASH_ERROR');
      if (flashError) ctx.errors.page.push(flashError);
      const saved = takeFlash(ctx.session, '__GRID_SAVED');
      if (typeof saved === 'string') ctx.savedGrids = saved.split(',').map(Number).filter(Number.isInteger);
      // (sprint 238, MG-14) a process's or branch's open_region: this page opens that inline dialog
      openByStaticId(ctx, takeFlash(ctx.session, '__OPEN_REGION'));
    }
    // Actions → Download CSV / Excel / PDF: r<region id>_csv=1, _xlsx=1 or _pdf=1
    const downloadKey = [...ctx.params.keys()].find((k) => /^r\d+_(csv|xlsx|pdf)$/.test(k));
    // a document template: ?doc=NAME (see documents.ts)
    const docName = ctx.params.get('doc');

    if (prefetch && (docName || downloadKey)) return reply.code(409).header('cache-control', 'no-store').send('Not kept for offline use.');

    let result: { html?: string; below?: string; streamed?: boolean; file?: Buffer; type?: string; name?: string; redirect?: string; download?: Download };
    try {
      result = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        // (168) a prefetch writes nothing: an application process or region that tries fails
        if (prefetch) await c.query('set local transaction_read_only = on');
        await timed(ctx, 4, 'page', 'page authorization', () => checkPageAccess(ctx));
        await timed(ctx, 4, 'page', 'application processes (before page)', () => runAppProcesses(ctx, 'before_page'));
        // (086) items kept per user: their values from the user's preferences
        await loadPreferences(ctx);
        // before header (as in APEX): branches, then computations and processes
        if (!docName && !downloadKey) {
          const taken = await branchTaken(ctx, 'before_header');
          if (taken) {
            // (sprint 249, MG-23) a dialog page's branch "in the page below": the dialog closes, the page below goes there
            if (ctx.dialog && inPageBelow(taken.branch)) {
              dbg(ctx, 4, 'branch', `before header: the page below goes to ${taken.href.split('?')[0]}`);
              if (ctx.openRegion) ctx.session.state.__OPEN_REGION = ctx.openRegion;
              return { below: taken.href };
            }
            const to = ctx.dialog && staysInDialog(taken.branch) ? inDialog(taken.href) : taken.href;
            dbg(ctx, 4, 'branch', `before header: redirect to ${to.split('?')[0]}`);
            if (ctx.openRegion) ctx.session.state.__OPEN_REGION = ctx.openRegion;
            return { redirect: to };
          }
        }
        await timed(ctx, 4, 'page', 'fetch form rows', () => fetchForms(ctx));
        await timed(ctx, 4, 'page', 'computations (before header)', () => runComputations(ctx, 'before_header'));
        try {
          await timed(ctx, 4, 'page', 'processes (load)', () => runProcesses(ctx, 'load'));
        } catch (e) {
          ctx.errors.page.push((e as Error).message);
        }
        // a download process on load sends its file instead of the page
        if (ctx.download && !docName && !downloadKey) return { download: ctx.download };
        await timed(ctx, 4, 'page', 'visibility (authorization, conditions)', () => computeVisibility(ctx));
        if (docName) return renderDocument(ctx, docName);
        if (downloadKey) {
          const format = downloadKey.slice(downloadKey.indexOf('_') + 1);
          const region = ctx.page.regions.find((r) => `r${r.id}_${format}` === downloadKey && r.type === 'report' && ctx.vis!.regions.has(r.id));
          if (!region) throw new Forbidden(ctx.locale.t('error.report_unavailable'));
          const name = (region.title ?? 'report').replace(/[^\w-]+/g, '_');
          if (format === 'pdf') return { file: await reportPdf(ctx, region), type: 'application/pdf', name: `${name}.pdf` };
          // CSV and Excel stream from a cursor while the transaction is open
          const send = await openDownload(ctx, region, format as 'csv' | 'xlsx');
          const out = new PassThrough();
          reply
            .header('content-disposition', `attachment; filename="${name}.${format}"`)
            .header('cache-control', 'private, no-store')
            .type(format === 'xlsx' ? XLSX_TYPE : 'text/csv; charset=utf-8')
            .send(out);
          try {
            await send((chunk) => writeOut(out, chunk));
            out.end();
          } catch (e) {
            // the client went away, or the query failed after the first rows: the download ends short
            req.log.warn({ err: e }, 'report download stopped');
            out.destroy();
          }
          return { streamed: true };
        }
        return { html: await timed(ctx, 4, 'page', 'render page', () => renderPage(ctx)) };
      });
    } catch (e) {
      if (e instanceof StepUp) return stepUp(ctx, reply, req.url);
      if (e instanceof Forbidden) return forbidden(ctx, reply, e.message, `page ${ctx.page.page_no}`);
      throw e;
    }
    if (prefetch) {
      // a redirect (a branch, a sign-in) or anything but the page itself is not kept on the device
      logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'page_prefetch', ip: ctx.ip, elapsedMs: Math.round(performance.now() - started) });
      if (result.html === undefined) return reply.code(409).header('cache-control', 'no-store').send('Not kept for offline use.');
      return reply.type('text/html').header('cache-control', 'private, no-store').send(result.html);
    }
    // (sprint 249, MG-22) the page shown is the user's last page (APP_PREVIOUS_PAGE on the next one)
    if (result.html !== undefined) notePageView(ctx);
    await saveState(ctx.session);
    if (result.redirect) return reply.redirect(result.redirect, 303);
    if (result.below) return reply.type('text/html').send(dialogClosePage(ctx, undefined, result.below));
    logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'page_view', ip: ctx.ip, elapsedMs: Math.round(performance.now() - started) });
    if (result.streamed) return reply;
    if (result.download) return reply.headers(downloadHeaders(result.download)).send(result.download.content);
    if (result.file)
      return reply.header('content-disposition', `attachment; filename="${result.name}"`).header('cache-control', 'private, no-store').type(result.type!).send(result.file);
    return reply.type('text/html').send(result.html);
  });

  // ---------------------------------------------------------------- submit page
  app.post('/a/:alias/:page', async (req: Req, reply) => {
    // a page with file items posts multipart/form-data
    let files = new Map<string, Upload[]>();
    if (req.isMultipart()) {
      const parsed = await readMultipart(req);
      req.body = parsed.body as Body;
      files = parsed.lists;
    }
    const ctx = await loadContext(req, reply);
    if (!ctx) return;
    const body = req.body ?? {};
    ctx.body = body;
    ctx.dialog = body.__dialog === '1';
    const self = `${ctx.base}/${ctx.page.page_no}${ctx.dialog ? '?dialog=1' : ''}`;
    if (body.__csrf !== ctx.session.csrf_token)
      return simplePage(reply, 403, ctx.locale.t('error.session_changed_title'), ctx.locale.t('error.session_changed'), self, ctx.locale);
    // Every page form carries a submission id. A form sent again (an offline queue resending after a
    // dropped connection, a double click) is not processed twice in the same session.
    const submitId = typeof body.__submit_id === 'string' && /^[0-9a-f-]{36}$/.test(body.__submit_id) ? body.__submit_id : null;
    const submitted = (ctx.session.state.__SUBMITS ?? '').split(',').filter(Boolean);
    if (submitId && submitted.includes(submitId)) {
      ctx.session.state.__FLASH = ctx.locale.t('pwa.already_sent');
      await saveState(ctx.session);
      return reply.redirect(self, 303);
    }
    const remember = () => {
      if (submitId) ctx.session.state.__SUBMITS = [...submitted, submitId].slice(-50).join(',');
    };
    // the record each form was opened for (signed when the page was rendered; see render.ts formKeys)
    for (const r of ctx.page.regions) {
      if (r.type !== 'form' || !r.pk_item) continue;
      const pk = body[`__pk_${r.id}`];
      const cs = body[`__pkcs_${r.id}`];
      if (typeof pk === 'string' && typeof cs === 'string' && checksumValid(urlChecksum(ctx.app.id, ctx.page.page_no, ctx.user, { [`F${r.id}`]: pk }), cs))
        ctx.session.state[r.pk_item] = pk === '' ? null : pk;
      // (076) the checksum of the row as it was shown (lost update detection in form_dml)
      const rv = body[`__rv_${r.id}`];
      if (typeof rv === 'string' && /^[0-9a-f]{32}$/.test(rv)) (ctx.rowVersions ??= new Map()).set(r.id, rv);
    }

    let messages: string[] = [];
    let button;
    let branchTo: string | null = null;
    // (sprint 240, MG-7) the branch taken stays in the dialog (stay_in_dialog)
    let branchStays = false;
    // (sprint 249, MG-23) the branch taken sends the page below the dialog to its target (in_page_below)
    let branchBelow = false;
    let snapshot: Session['state'] = {};
    try {
      button = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await timed(ctx, 4, 'page', 'page authorization', () => checkPageAccess(ctx));
        await timed(ctx, 4, 'page', 'application processes (before page)', () => runAppProcesses(ctx, 'before_page'));
        // Visibility is decided on the state the page was rendered with,
        // BEFORE the posted values are applied.
        const vis = await timed(ctx, 4, 'page', 'visibility (authorization, conditions)', () => computeVisibility(ctx));
        const requested = body.__request ?? '';
        const pressed = requested ? vis.buttons.get(requested) : undefined;
        if (requested && pressed?.action !== 'submit') throw new Forbidden(ctx.locale.t('error.action_unavailable'));
        dbg(ctx, 4, 'submit', requested ? `button ${requested}` : 'submit without a button');
        applyPostedItems(ctx, body);
        // (sprint 246, MG-19) each JSON form's answers into its item, checked against its schema (shown by validate())
        await applyJsonForms(ctx, body);
        await applyUploads(ctx, files, body, txContext);
        if (Object.keys(ctx.errors.items).length) throw new ValidationFailed(ctx.errors);
        if (!pressed) {
          await savePreferences(ctx);
          return undefined;
        }
        ctx.request = pressed.name;
        snapshot = { ...ctx.session.state };
        try {
          await timed(ctx, 4, 'page', 'computations (after submit)', () => runComputations(ctx, 'after_submit'));
        } catch (e) {
          if (e instanceof ComputationFailed) throw new ProcessFailed(e.message, null);
          throw e;
        }
        // (a DELETE runs only the validations made for it: see validate())
        await timed(ctx, 4, 'page', 'validations', () => validate(ctx));
        messages = await timed(ctx, 4, 'page', 'processes (submit)', () => runProcesses(ctx, 'submit'));
        // (252) multiple file items with a "parent_item": their files, once the processes have saved the record
        await saveParentItemFiles(ctx);
        // after processing: the first branch that applies; else the button's target page
        const taken = await branchTaken(ctx, 'after_processing');
        branchTo = taken?.href ?? null;
        branchStays = !!taken && staysInDialog(taken.branch);
        branchBelow = !!taken && inPageBelow(taken.branch);
        if (branchTo) dbg(ctx, 4, 'branch', `after processing: ${branchTo.split('?')[0]}`);
        // (086) items kept per user: saved with the page's changes
        await savePreferences(ctx);
        return pressed;
      });
    } catch (e) {
      // the second step expired while the page was open: ask again, then back to the page (the input is lost)
      if (e instanceof StepUp) return stepUp(ctx, reply, `${ctx.base}/${ctx.page.page_no}`);
      if (e instanceof Forbidden) return forbidden(ctx, reply, e.message, `forged or unavailable request "${body.__request}" on page ${ctx.page.page_no}`);
      if (e instanceof ValidationFailed) {
        ctx.errors = e.errors;
        dbg(ctx, 2, 'validation', `failed: ${[...e.errors.page, ...Object.entries(e.errors.items).map(([k, v]) => `${k}: ${v}`)].join('; ')}`);
      } else if (e instanceof ProcessFailed) {
        dbg(ctx, 1, 'process', `failed, rolled back: ${e.message}`);
        ctx.session.state = { ...snapshot };
        if (e.item) ctx.errors.items[e.item] = e.message;
        else ctx.errors.page.push(e.message);
      } else throw e;
      // (sprint 238, MG-14) an error inside an inline dialog: the page comes back with that dialog open
      openAfterError(ctx, body.__request);
      return renderResponse(ctx, reply, 422);
    }

    // the page's cached regions may show what the submit changed
    invalidatePage(ctx.app.id, ctx.page.page_no);
    // A plain submit (e.g. a select list with submit_on_change) just stores state.
    remember();
    if (!button) {
      await saveState(ctx.session);
      return reply.redirect(self, 303);
    }
    // a download process: the file is the answer (the page stays as it is in the browser)
    if (ctx.download) {
      await saveState(ctx.session);
      logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'download', ip: ctx.ip, detail: ctx.download.name.slice(0, 200) });
      return reply.headers(downloadHeaders(ctx.download)).send(ctx.download.content);
    }
    if (messages.length) ctx.session.state.__FLASH = messages.join(' ');
    // (sprint 240, MG-7) a submit in a modal page closes it, unless the button or the branch taken stays in it (a
    // close_dialog process still closes it): the dialog page comes back (or the branch's target, in the dialog)
    const stay = ctx.dialog && !ctx.closeDialog && (branchTo ? branchStays : !!button.stay_in_dialog);
    // (sprint 249, MG-23) or it closes and the page below goes to the branch's target
    const below = ctx.dialog && !stay && branchBelow ? branchTo : null;
    // (161) the page that comes back runs the saved grids' grid_save dynamic actions
    if (ctx.savedGrids?.length && (!ctx.dialog || stay)) ctx.session.state.__GRID_SAVED = ctx.savedGrids.join(',');
    // (sprint 238, MG-14) a process's or branch's open_region: the page that comes back opens that inline dialog
    // (not after a submit that closes a modal page: the page below may not reload; sprint 240: unless it stays open)
    if (ctx.openRegion && (!ctx.dialog || stay || below)) ctx.session.state.__OPEN_REGION = ctx.openRegion;
    await saveState(ctx.session);
    if (stay) {
      dbg(ctx, 4, 'branch', 'stays in the dialog');
      const back = branchTo ? '' : gridReturn(ctx, button.name);
      return reply.redirect(branchTo ? inDialog(branchTo) : back ? `${self}&${back}` : self, 303);
    }
    if (below) dbg(ctx, 4, 'branch', 'the dialog closes, the page below goes to the target');
    if (ctx.dialog) return reply.type('text/html').send(dialogClosePage(ctx, ctx.closeDialog, below));
    // (sprint 54) a grid's Save comes back to the grid's search, page, sort and view
    const back = branchTo || button.target_page || ctx.resetPagination ? '' : gridReturn(ctx, button.name);
    return reply.redirect(branchTo ?? (button.target_page ? `${ctx.base}/${button.target_page}` : back ? `${self}${self.includes('?') ? '&' : '?'}${back}` : self), 303);
  });

  // ---------------------------------------------------------------- file downloads
  fileRoutes(app, loadContext, txContext, forbidden);
  // (087) "Forgot password?"
  passwordResetRoutes(app);
  twoStepRoutes(app);
  // (sprint 273) native clients: authorization code with PKCE
  oauthAuthorizeRoutes(app);
  // (079) the developer toolbar's session state viewer and actions
  devbarRoutes(app, loadContext);
  // (084) users' feedback
  feedbackRoutes(app, loadContext, txContext);
  // (086) display image items' pictures, address items' geocoder
  dataItemRoutes(app, loadContext, txContext);
  // (085) Ajax callbacks and the dynamic action "download"
  ajaxRoutes(app, loadContext, txContext, applyPostedItems);
  // (sprint 230, AX-11) the Customize link: the user's choice of the page's customizable regions
  customizeRoutes(app, loadContext, txContext);
  // (085) "Stay signed in" of the session timeout warning: the session's last activity is now
  app.post('/a/:alias/session/extend', async (req: Req, reply) => {
    const a = await loadApp(req.params.alias);
    if (!a) return reply.code(404).send({ ok: false });
    const session = await getSession(req, reply, a.id, `/a/${a.alias}`);
    if (!session.username || req.body?.__csrf !== session.csrf_token) return reply.code(401).send({ ok: false });
    return reply.header('cache-control', 'no-store').send({ ok: true, idle: sessionLimits(a).idleMinutes * 60 });
  });

  // ---------------------------------------------------------------- dynamic actions (AJAX)
  app.post('/a/:alias/:page/da/:id', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    const body = req.body ?? {};
    if (body.__csrf !== ctx.session.csrf_token) return reply.code(403).send({ error: ctx.locale.t('error.session_reload') });
    ctx.params = new URLSearchParams(body.__url_params ?? '');
    try {
      const result = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        let vis = await computeVisibility(ctx);
        const da = ctx.page.dynamic_actions.find((d) => d.id === Number(req.params.id));
        if (!da || !vis.dynamicActions.has(da.id)) throw new Forbidden(ctx.locale.t('error.unknown_da'));
        // ai_generate without items to submit: the page items its process's prompts use
        const submitted = da.action === 'ai_generate' && !da.items_to_submit ? aiInputs(aiProcessOf(ctx.page, da.code)?.config, ctx.page) : list(da.items_to_submit);
        applyPostedItems(ctx, body, submitted);
        const out: { items: Record<string, string>; itemsHtml: Record<string, string>; regions: Record<string, string>; css?: string; flash?: string } = { items: {}, itemsHtml: {}, regions: {} };
        const affected = list(da.affected_items).filter((n) => vis.items.has(n));
        switch (da.action) {
          case 'set_value': {
            const sql = stripSemicolon(applyBinds(da.code ?? 'select null', bindValues(ctx)));
            const row = (await savepoint(c, () => c.query({ text: sql, rowMode: 'array' }))).rows[0] ?? [];
            affected.forEach((n, i) => (ctx.session.state[n] = toState(row[i])));
            break;
          }
          case 'execute_sql':
            await savepoint(c, async () => {
              await runSql(ctx, da.code ?? '');
              await renderPendingDocuments(ctx); // (sprint 237) meta.document_pdf for mail
            });
            // (sprint 240, MG-8) the web requests it queued: made now, so the next action reads meta.web_response()
            await makeWebRequests(ctx, INTERACTIVE_BUDGET_MS);
            break;
          case 'ai_generate': {
            // the page process it names, with that process's authorization and condition (not its button)
            const p = aiProcessOf(ctx.page, da.code);
            if (!p) throw new Error(`Dynamic action "${da.name}": there is no "Generate text with AI" process named "${(da.code ?? '').trim()}" on this page.`);
            if (!(await isAuthorized(ctx, p.authz))) throw new Forbidden(ctx.locale.t('error.unknown_da'));
            if (!(await processConditionHolds(ctx, p))) break;
            const r = await runAiProcess(ctx, p, assignable(ctx), 'dynamic_action');
            for (const n of r.items) if (vis.items.has(n) && !affected.includes(n)) affected.push(n);
            if (r.message) out.flash = r.message;
            break;
          }
          case 'refresh_region': {
            vis = await computeVisibility(ctx);
            // a refresh shows current data: a cached region is rendered anew (and cached again)
            ctx.cacheRefresh = true;
            const r = ctx.page.regions.find((x) => x.id === da.affected_region_id);
            if (r) out.regions[r.id] = (await renderRegion(ctx, r)).toString();
            out.css = ctx.css.text;
            break;
          }
          case 'refresh_item':
            vis = await computeVisibility(ctx);
            for (const n of affected) out.itemsHtml[n] = (await renderItem(ctx, ctx.page.items.find((i) => i.name === n)!)).toString();
            break;
        }
        for (const n of affected) out.items[n] = ctx.session.state[n] ?? '';
        // the first action after a dialog closed: the dialog's success message is shown here, not on the next page
        if (da.event === 'dialog_closed' && body.__dialog_closed === '1') {
          const flash = takeFlash(ctx.session);
          if (flash) out.flash = flash;
        }
        return out;
      });
      await saveState(ctx.session);
      return reply.send(result);
    } catch (e) {
      if (e instanceof Forbidden) return reply.code(403).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'dynamic action') });
    }
  });

  // ---------------------------------------------------------------- report row selection
  // (0.29) Selection across pages: app.js records each checked or cleared row
  // (or the rows of a page, for "select all") in the selection item's session
  // state, so the choice survives paging. Only the item the region's
  // "selection" names, on a visible report the user may see; CSRF; the values
  // are the user's input, as on a submit (bounded in number and length).
  const MAX_SELECTED = 5000;
  app.post('/a/:alias/:page/report/:id/select', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    const body = req.body ?? {};
    if (body.__csrf !== ctx.session.csrf_token) return reply.code(403).send({ error: ctx.locale.t('error.session_reload') });
    const raw = body.value as string | string[] | undefined;
    const values = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(String).filter((v) => v !== '' && v.length <= 400 && !v.includes(':'));
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        const r = ctx.page.regions.find((x) => x.id === Number(req.params.id) && x.type === 'report');
        const sel = r ? selectionOf(ctx.page, r) : null;
        if (!r || !sel || !vis.regions.has(r.id) || !vis.items.has(sel.item)) throw new Forbidden(ctx.locale.t('error.access_denied'));
        const now = new Set(splitValues(ctx.session.state[sel.item] ?? ''));
        for (const v of values) {
          if (body.checked === 'true') now.add(v);
          else now.delete(v);
        }
        const list = [...now].slice(0, MAX_SELECTED);
        ctx.session.state[sel.item] = list.length ? list.join(':') : null;
        return { count: list.length, text: list.length ? ctx.locale.t('report.selected_count', { n: list.length }) : '' };
      });
      await saveState(ctx.session);
      return reply.send(out);
    } catch (e) {
      if (e instanceof Forbidden) return reply.code(403).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'row selection') });
    }
  });

  // ---------------------------------------------------------------- a column heading's values
  // (sprint 76) The values of a report column with their counts, for its heading's menu: the report must be
  // visible and interactive; the query runs as the application's role with the request's search and filters;
  // only a column the user may see. Read only.
  app.get('/a/:alias/:page/report/:id/values', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    reply.header('cache-control', 'private, no-store');
    const column = String((req.query as Record<string, unknown>)?.col ?? '');
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        const r = ctx.page.regions.find((x) => x.id === Number(req.params.id) && x.type === 'report');
        if (!r || !vis.regions.has(r.id) || r.config.interactive === false || r.config.searchable === false) throw new Forbidden(ctx.locale.t('error.access_denied'));
        const list = column ? await columnValues(ctx, r, column) : null;
        if (!list) throw new Forbidden(ctx.locale.t('error.access_denied'));
        return { values: list };
      });
      return reply.send(out);
    } catch (e) {
      if (e instanceof Forbidden) return reply.code(403).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'column values') });
    }
  });

  // ---------------------------------------------------------------- map layers loaded by the browser
  // (0.31) A map layer with "visible_area" (JSON for ?bb=south,west,north,east)
  // or "tiles" (Mapbox Vector Tiles, …/tiles/<layer>/<z>/<x>/<y>.mvt). Page
  // access and the region's condition and authorization are checked as for
  // the page; the query runs as the application's role with the session's
  // item values (read only); the area condition is built on the server.
  const mapLayer = async (req: Req, reply: FastifyReply, how: 'area' | 'tiles', run: (ctx: PageContext, def: NonNullable<ReturnType<typeof servedLayer>>) => Promise<unknown>) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        const r = ctx.page.regions.find((x) => x.id === Number(req.params.id));
        const def = r && vis.regions.has(r.id) ? servedLayer(r, Number(req.params.n), how) : null;
        if (!def) throw new Forbidden(ctx.locale.t('error.access_denied'));
        return run(ctx, def);
      });
      return out;
    } catch (e) {
      if (e instanceof Forbidden) return reply.code(403).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'map layer') });
    }
  };
  app.get('/a/:alias/:page/map/:id/layer/:n', async (req: Req, reply) => {
    const area = parseArea(String((req.query as Record<string, unknown>)?.bb ?? ''));
    if (!area) return reply.code(400).send({ error: 'bb: south,west,north,east' });
    const out = await mapLayer(req, reply, 'area', (ctx, def) => layerInArea(ctx, def, area));
    if (reply.sent || !out) return;
    reply.header('cache-control', 'private, no-store');
    return reply.send(out);
  });
  app.get('/a/:alias/:page/map/:id/tiles/:n/:z/:x/:y', async (req: Req, reply) => {
    const t = parseTile(req.params.z ?? '', req.params.x ?? '', req.params.y ?? '');
    if (!t) return reply.code(404).send({ error: 'Not found' });
    const out = (await mapLayer(req, reply, 'tiles', (ctx, def) => layerTile(ctx, def, t))) as Awaited<ReturnType<typeof layerTile>> | undefined;
    if (reply.sent || !out) return;
    // the page's tile URLs carry a version (v=), so a minute in the browser's cache is safe
    reply.header('cache-control', 'private, max-age=60');
    reply.header('content-type', 'application/vnd.mapbox-vector-tile');
    if (out.truncated) reply.header('x-pgkiln-truncated', '1');
    return reply.send(out.tile);
  });

  // ---------------------------------------------------------------- lazy regions
  // A region with config.lazy, fetched by app.js once the page shows: the
  // page's query string (report paging, filters) comes along. Page access,
  // the region's condition and authorization are checked as for the page;
  // session state is only read (several regions load at the same time).
  // A detail region (master-detail.ts) is fetched the same way after a row
  // of its master grid was selected: the signed selection in the query
  // string goes into the master's item first (and is kept in the session).
  app.get('/a/:alias/:page/region/:id', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    ctx.params.delete('cs');
    ctx.dialog = ctx.params.get('dialog') === '1';
    reply.header('cache-control', 'private, no-store');
    let selected = false;
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const r = ctx.page.regions.find((x) => x.id === Number(req.params.id));
        const masters = r ? mastersOf(ctx.page, r) : [];
        if (masters.length) selected = applyRowSelection(ctx);
        const vis = await computeVisibility(ctx);
        const detail = masters.some((m) => vis.regions.has(m.id));
        // (080) a search region: its results for the text typed so far
        if (!r || !(lazyOf(r) || detail || r.type === 'search') || !vis.regions.has(r.id)) throw new Forbidden(ctx.locale.t('error.access_denied'));
        ctx.loadNow = r.id;
        const markup = (await renderRegion(ctx, r)).toString();
        // (sprint 235) the origins of its pictures: app.js loads the whole page when the page's CSP lacks one
        return { html: markup, css: ctx.css.text, detached: ctx.detached.map(String).join(''), img: [...(ctx.imgSrc ?? [])] };
      });
      if (selected) await saveState(ctx.session);
      return reply.send(out);
    } catch (e) {
      if (e instanceof Forbidden) return reply.code(403).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'region') });
    }
  });

  // ---------------------------------------------------------------- saved reports
  // Actions → Saved reports. Back to the page with the report's parameters.
  const savedReport = async (req: Req, reply: FastifyReply, run: (ctx: PageContext, regionId: number, params: URLSearchParams) => Promise<string>) => {
    const ctx = await loadContext(req, reply);
    if (!ctx) return;
    const body = req.body ?? {};
    if (body.__csrf !== ctx.session.csrf_token) return forbidden(ctx, reply, ctx.locale.t('error.session_reload'), 'saved report: csrf');
    if (ctx.user === 'nobody') return forbidden(ctx, reply, ctx.locale.t('error.access_denied'), 'saved report: not signed in');
    const regionId = Number(req.params.id);
    const region = ctx.page.regions.find((r) => r.id === regionId && (r.type === 'report' || r.type === 'grid'));
    // only the report's own parameters come back
    const params = region ? reportParams(region, new URLSearchParams(body.params ?? '')) : new URLSearchParams();
    try {
      const message = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        if (!region || !vis.regions.has(region.id) || region.config.saved_reports === false) throw new Forbidden(ctx.locale.t('error.report_unavailable'));
        return run(ctx, region.id, params);
      });
      ctx.session.state.__FLASH = message;
    } catch (e) {
      if (e instanceof Forbidden) return forbidden(ctx, reply, e.message, `saved report on page ${ctx.page.page_no}`);
      ctx.session.state.__FLASH = await publicError(ctx, e, 'saved report');
    }
    await saveState(ctx.session);
    const q = params.toString();
    return reply.redirect(`${ctx.base}/${ctx.page.page_no}${q ? `?${q}` : ''}`, 303);
  };

  app.post('/a/:alias/:page/report/:id/save', async (req: Req, reply) =>
    savedReport(req, reply, async (ctx, regionId, params) => {
      const t = ctx.locale.t;
      const name = (req.body?.name ?? '').trim().slice(0, 80);
      if (!name) return t('report.name_required');
      const region = ctx.page.regions.find((r) => r.id === regionId)!;
      const pub = req.body?.public === 'true' && typeof region.config.public_reports === 'string' && (await isAuthorized(ctx, region.config.public_reports));
      // a grid report keeps the user's column layout too
      if (region.type === 'grid') params.set(layoutParam(region), layoutJson((await currentLayout(ctx, region)).layout));
      else params.delete(layoutParam(region));
      await ctx.client!.query('select meta.save_report($1, $2, $3, $4)', [regionId, name, params.toString(), pub]);
      return t('report.saved', { name });
    }),
  );

  app.post('/a/:alias/:page/report/:id/saved/:sid/delete', async (req: Req, reply) =>
    savedReport(req, reply, async (ctx) => {
      await ctx.client!.query('select meta.delete_saved_report($1)', [Number(req.params.sid) || 0]);
      return ctx.locale.t('report.saved_deleted');
    }),
  );

  // ---------------------------------------------------------------- grid layout and grid reports
  // Actions → Columns (or app.js after dragging or resizing a column): the
  // user's own column layout of a grid; Reset goes back to the developer's.
  // Applying a saved grid report makes its layout the user's. Any user who
  // can see the grid may arrange it (the public user in the session only).
  const gridAction = async (req: Req, reply: FastifyReply, run: (ctx: PageContext, r: Region, back: URLSearchParams) => Promise<string | null>) => {
    const ctx = await loadContext(req, reply);
    if (!ctx) return;
    const body = req.body ?? {};
    const json = /application\/json/.test(String(req.headers.accept ?? ''));
    const refuse = async (detail: string) => {
      await logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'forbidden', ip: ctx.ip, detail });
      return json ? reply.code(403).send({ error: ctx.locale.t('error.access_denied') }) : forbidden(ctx, reply, ctx.locale.t('error.access_denied'), detail);
    };
    if (body.__csrf !== ctx.session.csrf_token)
      return json ? reply.code(403).send({ error: ctx.locale.t('error.session_reload') }) : forbidden(ctx, reply, ctx.locale.t('error.session_reload'), 'grid layout: csrf');
    const r = ctx.page.regions.find((x) => x.id === Number(req.params.id) && x.type === 'grid');
    // back to the page with the reports' and grids' own parameters only
    ctx.params = new URLSearchParams(typeof body.params === 'string' ? body.params.slice(0, 8000) : '');
    const back = statePart(ctx);
    let message: string | null = null;
    try {
      message = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        if (!r || !vis.regions.has(r.id) || r.config.actions === false) throw new Forbidden(ctx.locale.t('error.access_denied'));
        return run(ctx, r, back);
      });
    } catch (e) {
      if (e instanceof Forbidden) return refuse(`grid layout: region ${req.params.id} on page ${ctx.page.page_no}`);
      message = await publicError(ctx, e, 'grid layout');
      if (json) return reply.code(400).send({ error: message });
    }
    if (json) {
      await saveState(ctx.session);
      return reply.send({ ok: true });
    }
    if (message) ctx.session.state.__FLASH = message;
    await saveState(ctx.session);
    const q = back.toString();
    return reply.redirect(`${ctx.base}/${ctx.page.page_no}${q ? `?${q}` : ''}`, 303);
  };

  app.post('/a/:alias/:page/grid/:id/layout', async (req: Req, reply) =>
    gridAction(req, reply, async (ctx, r) => {
      const body = req.body ?? {};
      // app.js posts the layout as JSON; the Columns form posts one field per column
      const layout = typeof body.layout === 'string' ? parseLayout(body.layout) : layoutFromForm(body);
      if (!layout) throw new Forbidden('layout');
      await storeLayout(ctx, r, layout);
      return null;
    }),
  );

  app.post('/a/:alias/:page/grid/:id/layout/reset', async (req: Req, reply) =>
    gridAction(req, reply, async (ctx, r, back) => {
      await storeLayout(ctx, r, null);
      for (const k of [...back.keys()]) if (k.startsWith(`r${r.id}_`)) back.delete(k);
      return null;
    }),
  );

  app.post('/a/:alias/:page/grid/:id/saved/:sid/apply', async (req: Req, reply) =>
    gridAction(req, reply, async (ctx, r, back) => {
      const c = ctx.client!;
      // own or public reports of this grid only (the view shows no one else's)
      const row = (
        await c.query<{ params: string }>(`select params from meta.saved_reports where id = $1 and region_id = $2 and kind = 'report'`, [Number(req.params.sid) || 0, r.id])
      ).rows[0];
      if (!row) throw new Forbidden('saved report');
      const saved = new URLSearchParams(row.params);
      await storeLayout(ctx, r, parseLayout(saved.get(layoutParam(r))));
      for (const k of [...back.keys()]) if (k.startsWith(`r${r.id}_`)) back.delete(k);
      for (const [k, v] of saved) if (k.startsWith(`r${r.id}_`) && k !== layoutParam(r) && !/_(p|dup|sel|selcs)$/.test(k)) back.append(k, v);
      return null;
    }),
  );

  // Cascading list of values: re-render a select after its parent changed.
  app.post('/a/:alias/:page/lov/:item', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    const body = req.body ?? {};
    if (body.__csrf !== ctx.session.csrf_token) return reply.code(403).send({ error: ctx.locale.t('error.session_reload') });
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        const item = ctx.page.items.find((i) => i.name === req.params.item && i.config?.cascade_parents);
        if (!item || !vis.editable.has(item.name)) throw new Forbidden(ctx.locale.t('error.unknown_item'));
        applyPostedItems(ctx, body, list(item.config.cascade_parents));
        ctx.session.state[item.name] = null; // the old value may not be in the new list
        return { html: (await renderItem(ctx, item)).toString() };
      });
      await saveState(ctx.session);
      return reply.send(out);
    } catch (e) {
      if (e instanceof Forbidden) return reply.code(403).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'list of values') });
    }
  });

  // Popup LOV search: one page of the item's own list of values, matched on the
  // server. Page access and the item's condition and authorization are checked
  // as for the page; a cascading LOV reads its parents' posted values (not saved).
  app.post('/a/:alias/:page/lov/:item/search', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    const body = req.body ?? {};
    if (body.__csrf !== ctx.session.csrf_token) return reply.code(403).send({ error: ctx.locale.t('error.session_reload') });
    reply.header('cache-control', 'private, no-store');
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        const item = ctx.page.items.find((i) => i.name === req.params.item && i.type === 'popup_lov');
        if (!item || !vis.editable.has(item.name)) throw new Forbidden(ctx.locale.t('error.unknown_item'));
        if (item.config?.cascade_parents) applyPostedItems(ctx, body, list(item.config.cascade_parents));
        const page = Math.min(Math.max(Math.floor(Number(body.p)) || 0, 0), 10_000);
        return searchLov(ctx, item, String(body.q ?? '').slice(0, 200), page, popupPageSize(item, body.n, ctx.app.component_settings));
      });
      return reply.send(out);
    } catch (e) {
      if (e instanceof Forbidden) return reply.code(403).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'list of values') });
    }
  });

  // Calendar drag and drop (calendar.ts): move an event, answer with the re-rendered region.
  app.post('/a/:alias/:page/calendar/:id/move', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    const body = req.body ?? {};
    if (body.__csrf !== ctx.session.csrf_token) return reply.code(403).send({ error: ctx.locale.t('error.session_reload') });
    ctx.params = new URLSearchParams(typeof body.__url_params === 'string' ? body.__url_params : '');
    const key = typeof body.key === 'string' ? body.key : '';
    const to = typeof body.to === 'string' ? body.to : '';
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        const r = ctx.page.regions.find((x) => x.id === Number(req.params.id) && x.type === 'calendar');
        if (!r || !vis.regions.has(r.id) || !key || key.length > 200) throw new Forbidden(ctx.locale.t('calendar.cannot_move'));
        const moved = await moveCalendarEvent(ctx, r, key, to);
        await computeVisibility(ctx);
        return {
          region: (await renderRegion(ctx, r)).toString(),
          css: ctx.css.text,
          message: ctx.locale.t('calendar.moved', { title: moved.title, date: moved.start }),
        };
      });
      await saveState(ctx.session);
      await logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'calendar_move', ip: ctx.ip, detail: `region ${req.params.id}, key ${key} to ${to}` });
      return reply.send(out);
    } catch (e) {
      if (e instanceof Forbidden) {
        await logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'forbidden', ip: ctx.ip, detail: `calendar move: region ${req.params.id}` });
        return reply.code(403).send({ error: e.message });
      }
      if (e instanceof RangeError) return reply.code(400).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'calendar move') });
    }
  });

  // (sprint 69) Gantt drag and drop (gantt-move.ts): new dates for a task, answer with the re-rendered region.
  app.post('/a/:alias/:page/chart/:id/move', async (req: Req, reply) => {
    const ctx = await loadContext(req, reply, { json: true });
    if (!ctx) return;
    const body = req.body ?? {};
    if (body.__csrf !== ctx.session.csrf_token) return reply.code(403).send({ error: ctx.locale.t('error.session_reload') });
    ctx.params = new URLSearchParams(typeof body.__url_params === 'string' ? body.__url_params : '');
    const task = typeof body.task === 'string' ? body.task : '';
    const start = typeof body.start === 'string' ? body.start : '';
    const end = typeof body.end === 'string' ? body.end : '';
    try {
      const out = await appTx(txContext(ctx), async (c) => {
        ctx.client = c;
        await checkPageAccess(ctx);
        const vis = await computeVisibility(ctx);
        const r = ctx.page.regions.find((x) => x.id === Number(req.params.id) && x.type === 'chart');
        if (!r || !vis.regions.has(r.id) || !task || task.length > 200) throw new Forbidden(ctx.locale.t('chart.gantt_cannot_move'));
        const moved = await moveGanttTask(ctx, r, task, start, end);
        await computeVisibility(ctx);
        return {
          region: (await renderRegion(ctx, r)).toString(),
          css: ctx.css.text,
          message: ctx.locale.t('chart.gantt_moved', { task: moved.label, start: start.replace('T', ' '), end: end.replace('T', ' ') }),
        };
      });
      await saveState(ctx.session);
      await logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'gantt_move', ip: ctx.ip, detail: `region ${req.params.id}, task ${task}: ${start} – ${end}` });
      return reply.send(out);
    } catch (e) {
      if (e instanceof Forbidden) {
        await logActivity({ appId: ctx.app.id, pageNo: ctx.page.page_no, username: ctx.user, event: 'forbidden', ip: ctx.ip, detail: `gantt move: region ${req.params.id}` });
        return reply.code(403).send({ error: e.message });
      }
      if (e instanceof RangeError) return reply.code(400).send({ error: e.message });
      return reply.code(400).send({ error: await publicError(ctx, e, 'gantt move') });
    }
  });

  // ---------------------------------------------------------------- login / logout
  // (sprint 199, NX-U6) the application's icon and theme colours on the card, "Sign in with a passkey" above the fields
  const loginPage = async (req: FastifyRequest, app: App, locale: Locale, session: Session, next: string, error?: string) => {
    const t = locale.t;
    const nextQs = next ? `?next=${encodeURIComponent(next)}` : '';
    return documentShell(
      `${t('login.title')} · ${app.name}`,
      html`<main class="login">
        <div class="card login-card">
          <div class="login-brand">${appMark(app)}<h1>${app.name}</h1></div>
          ${await signInForm(app, locale, session, next, { error, host: passkeyHost(req), remembered: rememberedUsername(req, app) })}
          ${languagePicker(app, locale, `/a/${app.alias}/login${nextQs}`)}
        </div>
      </main>`,
      'login-body',
      {},
      html`${pwaHead(app) || themeColorMeta(app)}${signInStyle(app, session, req.cspNonce)}`,
      rootAttrs(locale),
    );
  };

  /** Change an expired password (or one that must change at first use) before signing in. */
  const expiredPage = (app: App, locale: Locale, session: Session, username: string, next: string, error?: string) => {
    const t = locale.t;
    return documentShell(
      `${t('password.expired.title')} · ${app.name}`,
      html`<main class="login">
        <div class="card login-card">
          <h1>${t('password.expired.title')}</h1>
          ${error ? html`<div class="alert alert-error" role="alert">${error}</div>` : html`<p class="muted">${t('password.expired.text')}</p>`}
          <form method="post" action="/a/${app.alias}/password" class="login-form">
            <input type="hidden" name="__csrf" value="${session.csrf_token}">
            <input type="hidden" name="next" value="${next}">
            <div class="field"><label class="label" for="username">${t('login.username')}</label><input id="username" name="username" value="${username}" autocomplete="username" readonly></div>
            <div class="field"><label class="label" for="password">${t('password.current')}</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200" autofocus></div>
            <div class="field"><label class="label" for="new_password">${t('password.new')}</label><input id="new_password" name="new_password" type="password" autocomplete="new-password" required maxlength="200"></div>
            <div class="field"><label class="label" for="confirm_password">${t('password.confirm')}</label><input id="confirm_password" name="confirm_password" type="password" autocomplete="new-password" required maxlength="200"></div>
            <button class="btn btn-hot">${t('password.change')}</button>
          </form>
        </div>
      </main>`,
      'login-body',
      {},
      '',
      rootAttrs(locale),
    );
  };

  /** (087) The application's own login page: a page that exists and needs no sign-in, else null (the built-in page). */
  const ownLoginPage = (a: App) => {
    const p = a.login_page ? a.pages.find((x) => x.page_no === a.login_page) : undefined;
    return p && !p.requires_auth && a.authentication !== 'header' ? p.page_no : null;
  };

  /** Common start of the sign-in POST handlers: app, session, CSRF, throttling. */
  const loginRequest = async (req: Req, reply: FastifyReply) => {
    const loaded = await appWithLocale(req, req.params.alias);
    if (!loaded) return simplePage(reply, 404, english('error.not_found'), english('error.app_not_found', { app: req.params.alias })), null;
    const { app: a, locale } = loaded;
    const session = await getSession(req, reply, a.id, `/a/${a.alias}`);
    const { username = '', next } = req.body ?? {};
    const ip = clientIp(req);
    const fail = async (msg: string, code = 401) => {
      // (087) the application's own login page: back there with the message and user name, shown once
      const own = ownLoginPage(a);
      if (own) {
        session.state[LOGIN_ERROR] = msg;
        session.state[LOGIN_USER] = username.slice(0, 100);
        await saveState(session);
        return reply.redirect(`/a/${a.alias}/${own}${next ? `?next=${encodeURIComponent(safeNext(a, next))}` : ''}`, 303);
      }
      return reply.code(code).type('text/html').send(await loginPage(req, a, locale, session, safeNext(a, next), msg));
    };
    if (req.body?.__csrf !== session.csrf_token) return (await fail(locale.t('login.expired_session'), 403), null);
    // automatic time zone: app.js filled in the browser's (signIn() keeps it for the new session)
    if (a.time_zone_auto) {
      const zone = await validTimeZone(req.body?.__tz);
      if (zone) session.state.__TZ = zone;
    }
    if (a.authentication === 'header') return (await fail(locale.t('login.method_unavailable'), 403), null);
    if (!a.local_login && a.authentication !== 'database' && a.authentication !== 'custom') return (await fail(locale.t('login.password_disabled'), 403), null);
    // a NUL byte can't be a user name (and PostgreSQL text refuses it)
    if (username.includes('\0')) return (await fail(locale.t('login.invalid'), 400), null);
    if (await loginThrottled(a.id, username, ip)) {
      logActivity({ appId: a.id, username, event: 'login_locked', ip });
      return (await fail(locale.t('login.throttled', { minutes: loginWindowMinutes() }), 429), null);
    }
    return { a, locale, session, username: username.slice(0, 100), next, ip, fail };
  };

  // (sprint 199, NX-U6) a passkey alone (passkey-signin.ts): the same start as the password form
  await passkeySigninRoutes(app, { loginRequest: (req, reply) => loginRequest(req as Req, reply), signIn, safeNext });

  app.get<{ Params: Params; Querystring: { next?: string } }>('/a/:alias/login', async (req, reply) => {
    const a0 = await loadApp(req.params.alias);
    if (!a0) return simplePage(reply, 404, english('error.not_found'), english('error.app_not_found', { app: req.params.alias }));
    if (a0.authentication === 'none') return reply.redirect(`/a/${a0.alias}`);
    // (083) unavailable or for developers only: no sign-in form either (restricted: users sign in, then are checked)
    const closed = availabilityRefusal(a0, { username: 'x', developer: !!(await devbarOf(req, a0.id)) });
    if (closed && closed.status === 503) return simplePage(reply, 503, english('app.unavailable_title'), closed.message ?? english(closed.key));
    // header authentication has no sign-in form: the proxy signs the user in on any page
    if (a0.authentication === 'header') return reply.redirect(safeNext(a0, req.query.next));
    // (087) the application's own login page
    const own = ownLoginPage(a0);
    if (own) return reply.redirect(`/a/${a0.alias}/${own}${req.query.next ? `?next=${encodeURIComponent(safeNext(a0, req.query.next))}` : ''}`);
    const session = await getSession(req, reply, a0.id, `/a/${a0.alias}`);
    const { app: a, locale } = (await appWithLocale(req, req.params.alias, session))!;
    const body = await loginPage(req, a, locale, session, safeNext(a, req.query.next));
    await saveState(session);
    return reply.type('text/html').send(body);
  });

  app.post('/a/:alias/login', async (req: Req, reply) => {
    const r0 = await loginRequest(req, reply);
    if (!r0) return;
    const { a, locale, session, username, next, ip, fail } = r0;
    const password = (req.body?.password ?? '').slice(0, 200);
    const remember = req.body?.remember === 'true';
    // (sprint 231, AX-13) "Remember username": kept (or forgotten) once the password is right
    const keepName = () => rememberUsernameChoice(reply, a, username, req.body?.remember_username === 'true');
    if (a.authentication === 'database') {
      // database accounts: a connection attempt as the role checks the password (never logged)
      const r = await dbAuthenticate(a, username, password);
      if (!r.ok) {
        await logActivity({ appId: a.id, username, event: 'login_failed', ip, detail: `database: ${r.detail}` });
        return fail(r.reason === 'unavailable' ? locale.t('login.db_unavailable') : locale.t('login.invalid'), r.reason === 'unavailable' ? 503 : 401);
      }
      keepName();
      return completeLogin(req, reply, a, session, r.role, { next, method: 'database', detail: 'database' });
    }
    if (a.authentication === 'custom') {
      // custom authentication: the app's own function decides, as the app's role (the password is never logged)
      const r = await customAuthenticate(a, username, password);
      if (!r.ok) {
        await logActivity({ appId: a.id, username, event: 'login_failed', ip, detail: `custom: ${r.detail}` });
        return fail(locale.t('login.invalid'), 401);
      }
      keepName();
      // (sprint 241, MG-15) post-authentication named the user (meta.set_auth_user): the activity log keeps what was typed
      const detail = r.typed === undefined ? 'custom' : `custom; signed in as typed: ${r.typed.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?').slice(0, 100)}`;
      return completeLogin(req, reply, a, session, r.username, { next, method: 'custom', detail });
    }
    const r = await runtime.one<{ username: string | null }>('select meta.authenticate($1, $2, $3) as username', [a.id, username, password]);
    if (!r?.username) {
      // not a local password: the app's LDAP directories, in order
      let unreachable = false;
      for (const d of await appDirectories(a.ldap_directories)) {
        let user;
        try {
          user = await ldapAuthenticate(d, username, password);
        } catch (e) {
          req.log.warn({ err: e, directory: d.name }, 'ldap sign-in failed');
          unreachable = true;
          continue;
        }
        if (!user) continue;
        let account: string;
        try {
          account = await resolveLdapAccount(d, user);
        } catch (e) {
          if (!(e instanceof LdapError)) throw e;
          logActivity({ appId: a.id, username, event: 'login_failed', ip, detail: `ldap:${d.name}: ${e.message}` });
          return fail(e.message, 403);
        }
        const access = await ssoAccess(a.id, account, user.groups);
        if (!access.allowed) {
          logActivity({ appId: a.id, username: account, event: 'login_failed', ip, detail: `ldap:${d.name}: no access` });
          return fail(locale.t('login.no_access', { user: account, app: a.name }), 403);
        }
        keepName();
        return passwordSignIn(req, reply, a, session, account, {
          next, remember, extraRoles: access.roles, groups: user.groups, method: `ldap:${d.name}`, detail: `ldap:${d.name}`,
        });
      }
      await logActivity({ appId: a.id, username, event: 'login_failed', ip, detail: unreachable ? 'ldap unreachable' : undefined });
      return fail(unreachable ? locale.t('login.ldap_unavailable') : locale.t('login.invalid'));
    }
    keepName();
    if ((await passwordDaysLeft(r.username, a.id)) === 0) {
      logActivity({ appId: a.id, username: r.username, event: 'password_expired', ip });
      return reply.type('text/html').send(expiredPage(a, locale, session, r.username, safeNext(a, next)));
    }
    return passwordSignIn(req, reply, a, session, r.username, { next, remember });
  });

  app.post('/a/:alias/password', async (req: Req, reply) => {
    const r0 = await loginRequest(req, reply);
    if (!r0) return;
    const { a, locale, session, username, next, ip } = r0;
    if (a.authentication === 'database' || a.authentication === 'custom') return reply.code(403).type('text/html').send(await loginPage(req, a, locale, session, safeNext(a, next), locale.t('login.method_unavailable')));
    const b = req.body ?? {};
    const again = (msg: string, code = 422) => reply.code(code).type('text/html').send(expiredPage(a, locale, session, username, safeNext(a, next), msg));
    if (b.new_password !== b.confirm_password) return again(locale.t('password.mismatch'));
    const problem = await passwordProblem(b.new_password, { username, t: locale.t, appId: a.id });
    if (problem) return again(problem);
    let ok = false;
    try {
      ok = !!(await runtime.one('select meta.change_password($1, $2, $3, $4) as ok', [a.id, username, (b.password ?? '').slice(0, 200), b.new_password]))?.ok;
    } catch (e) {
      if ((e as { code?: string }).code === 'P0001') return again(locale.t('password.same_as_old'));
      throw e;
    }
    if (!ok) {
      await logActivity({ appId: a.id, username, event: 'login_failed', ip, detail: 'password change' });
      return again(locale.t('password.wrong_current'), 401);
    }
    logActivity({ appId: a.id, username, event: 'password_changed', ip });
    const canonical = (await runtime.one<{ username: string }>('select username from meta.account where lower(username) = lower($1)', [username]))!.username;
    return passwordSignIn(req, reply, a, session, canonical, { next });
  });

  // ---------------------------------------------------------------- single sign-on (OpenID Connect)
  const SSO_COOKIE = 'pgkiln_sso';

  app.get<{ Params: { alias: string; provider: string }; Querystring: { next?: string } }>('/a/:alias/sso/:provider', async (req, reply) => {
    const loaded = await appWithLocale(req, req.params.alias);
    if (!loaded) return simplePage(reply, 404, english('error.not_found'), english('error.app_not_found', { app: req.params.alias }));
    const { app: a, locale } = loaded;
    const p = a.authentication === 'app_users' && a.sso_providers.includes(req.params.provider) ? await loadProvider(req.params.provider) : undefined;
    if (!p) return simplePage(reply, 404, locale.t('error.not_found'), locale.t('login.method_unavailable'), `/a/${a.alias}/login`, locale);
    try {
      const { url, browserKey } = p.protocol === 'saml' ? await startSamlSignIn(p, a.id, safeNext(a, req.query.next)) : await startSignIn(p, a.id, safeNext(a, req.query.next));
      reply.setCookie(SSO_COOKIE, browserKey, { path: '/sso', httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', maxAge: 600 });
      return reply.redirect(url);
    } catch (e) {
      req.log.warn({ err: e }, 'sso start failed');
      return simplePage(reply, 502, locale.t('login.unavailable_title'), locale.t('login.sso_unavailable', { provider: p.display_name }), `/a/${a.alias}/login`, locale);
    }
  });

  /** (sprint 132) A step-up through the identity provider the session signed in with (two-step.ts). */
  ssoStepUp = async (reply: FastifyReply, a: App, s: Session, p: Provider, next: string) => {
    const { url, browserKey } = p.protocol === 'saml' ? await startSamlSignIn(p, a.id, next, undefined, s.id) : await startSignIn(p, a.id, next, undefined, s.id);
    reply.setCookie(SSO_COOKIE, browserKey, { path: '/sso', httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', maxAge: 600 });
    return reply.redirect(url, 303);
  };

  app.get<{ Params: { provider: string } }>('/sso/callback/:provider', async (req, reply) => {
    const ip = clientIp(req);
    const p = await loadProvider(req.params.provider);
    if (!p || p.protocol !== 'oidc') return simplePage(reply, 404, english('error.not_found'), english('login.unknown_provider'));
    const browserKey = req.cookies[SSO_COOKIE];
    reply.clearCookie(SSO_COOKIE, { path: '/sso' });
    let result;
    try {
      result = await finishSignIn(p, new URLSearchParams(req.url.split('?')[1] ?? ''), browserKey);
    } catch (e) {
      const msg = e instanceof SsoError ? e.message : english('login.sso_incomplete');
      if (!(e instanceof SsoError)) req.log.warn({ err: e }, 'sso callback failed');
      logActivity({ event: 'login_failed', ip, detail: `sso:${p.name}: ${msg}` });
      return simplePage(reply, 403, english('login.sso_failed'), msg);
    }
    return finishSso(req, reply, p, result, ip);
  });

  /** The end of a single sign-on (OpenID Connect or SAML): the app's access rules, then the session. */
  const finishSso = (req: FastifyRequest, reply: FastifyReply, p: Provider, result: SsoResult, ip: string) => {
    // (sprint 129) a sign-in to the builder
    if (result.appId === null) {
      const builder = builderSsoFinish();
      if (!builder) return simplePage(reply, 404, english('error.not_found'), english('login.method_unavailable'));
      return builder(req, reply, p, result, ip).catch((e) => {
        if (!(e instanceof SsoError)) throw e;
        logActivity({ username: result.link ?? result.username.slice(0, 100), event: 'login_failed', ip, detail: `builder sso:${p.name}: ${e.message}` });
        return simplePage(reply, 403, english('login.sso_failed'), e.message, result.link ? '/builder/security' : '/builder/login');
      });
    }
    if (result.stepup) return withAppDb(result.appId, () => finishSsoStepUp(req, reply, p, result, ip));
    return withAppDb(result.appId, () => finishSsoForApp(req, reply, p, result, ip));
  };
  /** (sprint 132) A step-up confirmed by the provider: the session that asked for it gets its second step. */
  const finishSsoStepUp = async (req: FastifyRequest, reply: FastifyReply, p: Provider, result: SsoResult, ip: string) => {
    const s = await runtime.one<{ id: string; app_id: number; username: string | null; state: Record<string, unknown> }>(
      'select id, app_id, username, state from meta.session where id = $1', [result.stepup]);
    const a = s ? await loadApp((await runtime.one<{ alias: string }>('select alias from meta.app where id = $1', [s.app_id]))?.alias ?? '') : undefined;
    if (!s || !a || s.app_id !== result.appId || s.username?.toLowerCase() !== result.username.toLowerCase()) {
      logActivity({ appId: result.appId, username: result.username, event: 'login_failed', ip, detail: `sso:${p.name}: step-up for another session or user` });
      return simplePage(reply, 403, english('login.sso_failed'), english('login.sso_incomplete'));
    }
    markSecondStep(s.state);
    await runtime.query('update meta.session set state = $2 where id = $1', [s.id, s.state]);
    await logActivity({ appId: a.id, username: s.username, event: '2fa_stepup', ip, detail: `sso:${p.name}` });
    return reply.redirect(safeNext(a, result.next ?? undefined), 303);
  };
  const finishSsoForApp = async (req: FastifyRequest, reply: FastifyReply, p: Provider, result: SsoResult, ip: string) => {
    const alias = (await runtime.one<{ alias: string }>('select alias from meta.app where id = $1', [result.appId]))?.alias;
    const loaded = alias ? await appWithLocale(req, alias) : undefined;
    if (!loaded || loaded.app.authentication !== 'app_users' || !loaded.app.sso_providers.includes(p.name)) return simplePage(reply, 403, english('login.sso_failed'), english('login.method_unavailable'));
    const { app: a, locale } = loaded;
    const access = await ssoAccess(a.id, result.username, result.groups);
    if (!access.allowed) {
      logActivity({ appId: a.id, username: result.username, event: 'login_failed', ip, detail: `sso:${p.name}: no access` });
      return simplePage(reply, 403, locale.t('login.no_access_title'), locale.t('login.no_access', { user: result.username, app: a.name }), `/a/${a.alias}/login`, locale);
    }
    const session = await getSession(req, reply, a.id, `/a/${a.alias}`);
    const opts = { extraRoles: access.roles, next: result.next ?? undefined, method: `sso:${p.name}`, detail: `sso:${p.name}${result.mfa ? ' (mfa)' : ''}` };
    // (sprint 132) pgkiln's own second step after the provider, as after a password
    if (p.local_second_step) return passwordSignIn(req, reply, a, session, result.username, opts);
    const s = await signIn(req, reply, a, session, result.username, opts);
    // the provider's second factor counts for step-up (authorization schemes with mfa_minutes)
    if (result.mfa) {
      markSecondStep(s.state);
      await saveState(s);
    }
    return reply.redirect(safeNext(a, opts.next), 303);
  };

  // SAML: the IdP posts the response cross-site, where SameSite=Lax cookies aren't sent; post it on
  // (same-site) so the browser-binding cookie comes along. app.js submits the form at once.
  app.post<{ Params: { provider: string } }>('/sso/saml/:provider', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string>;
    return reply.type('text/html').send(
      documentShell(english('login.sso_continue'), html`<main class="login"><div class="login-card">
        <form method="post" action="/sso/saml/${req.params.provider}/finish" data-autosubmit>
          <input type="hidden" name="SAMLResponse" value="${String(b.SAMLResponse ?? '').slice(0, 500_000)}">
          <input type="hidden" name="RelayState" value="${String(b.RelayState ?? '').slice(0, 200)}">
          <p>${english('login.sso_continue')}</p>
          <button class="btn btn-hot">${english('dialog.continue')}</button>
        </form></div></main>`, 'login-body'),
    );
  });

  app.post<{ Params: { provider: string } }>('/sso/saml/:provider/finish', async (req, reply) => {
    const ip = clientIp(req);
    const p = await loadProvider(req.params.provider);
    if (!p || p.protocol !== 'saml') return simplePage(reply, 404, english('error.not_found'), english('login.unknown_provider'));
    const browserKey = req.cookies[SSO_COOKIE];
    reply.clearCookie(SSO_COOKIE, { path: '/sso' });
    let result;
    try {
      result = await finishSamlSignIn(p, (req.body ?? {}) as Record<string, string>, browserKey);
    } catch (e) {
      const msg = e instanceof SsoError ? e.message : english('login.sso_incomplete');
      if (!(e instanceof SsoError)) req.log.warn({ err: e }, 'saml sign-in failed');
      logActivity({ event: 'login_failed', ip, detail: `saml:${p.name}: ${msg}` });
      return simplePage(reply, 403, english('login.sso_failed'), msg);
    }
    return finishSso(req, reply, p, result, ip);
  });

  app.get<{ Params: { provider: string } }>('/sso/saml/:provider/metadata', async (req, reply) => {
    const p = await loadProvider(req.params.provider);
    if (!p || p.protocol !== 'saml') return simplePage(reply, 404, english('error.not_found'), english('login.unknown_provider'));
    return reply.type('application/samlmetadata+xml').send(samlMetadata(p));
  });

  // Sign-out is a POST with a CSRF token (a GET could be triggered by any site).
  app.post('/a/:alias/logout', async (req: Req, reply) => {
    const a = await loadApp(req.params.alias);
    if (!a) return simplePage(reply, 404, english('error.not_found'), english('error.app_not_found', { app: req.params.alias }));
    const base = `/a/${a.alias}`;
    const session = await getSession(req, reply, a.id, base);
    if (req.body?.__csrf !== session.csrf_token) return reply.redirect(`${base}/${a.home_page}`, 303);
    if (session.username) logActivity({ appId: a.id, username: session.username, event: 'logout', ip: clientIp(req) });
    await forgetRemember(req, reply, a);
    await endShared(req, reply, a);
    await destroySession(reply, session, base);
    if (a.authentication === 'header') {
      // the proxy would sign the user in again at once: go to its sign-out page, if any
      if (a.logout_url) return reply.redirect(a.logout_url, 303);
      const loaded = await appWithLocale(req, a.alias);
      return simplePage(reply, 200, loaded?.locale.t('login.sign_out') ?? 'Sign out', loaded?.locale.t('login.signed_out') ?? 'You are signed out.', undefined, loaded?.locale);
    }
    return reply.redirect(`${base}/login`, 303);
  });
}

