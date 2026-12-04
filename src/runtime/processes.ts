import { declarativeProblems, DECLARATIVE_PROCESS_TYPES } from './process-types.ts';
import { zipSync, type Zippable } from 'fflate';
import { applyBinds } from '../binds.ts';
import { esc } from '../html.ts';
import type { Process } from '../metadata.ts';
import { bindValues, stripSemicolon, substitute, toState, type PageContext } from './context.ts';
import { exportDownload, exportProblems, type ExportConfig } from './data-export.ts';
import { documentFilename } from './document.ts';
import { storedObject } from '../objectstore.ts';
import { documentAttachment } from './document-pdf.ts';

// Declarative page processes of migration 039: download (a file from a
// query), workflow (start / terminate / retry) and the configuration checks
// of chains. They run inside the request's transaction as the application's
// database role, like every other process; item values reach SQL as escaped
// literals (binds) or query parameters, never as SQL text.

// ---------------------------------------------------------------- download

export interface Download {
  content: Buffer;
  name: string;
  type: string;
  inline: boolean;
}

interface DownloadConfig extends ExportConfig {
  content_column?: string;
  filename_column?: string;
  mime_column?: string;
  /** several rows: the name of the zip file (&ITEM. substitutions) */
  zip_name?: string;
  /** one row of a type a browser shows (images, PDF): "inline" opens it */
  disposition?: 'attachment' | 'inline';
  /** (sprint 269) a row without content but with a key in key_column: fetched from this file item's object store */
  stored_item?: string;
  key_column?: string;
}

/** Types a browser may show inline (sandboxed); everything else is an attachment. */
export const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);
export const DOWNLOAD_MAX_BYTES = 100 * 1024 * 1024;
export const DOWNLOAD_MAX_FILES = 1000;
const COLUMN = /^[a-z_][a-z0-9_$]{0,62}$/;
const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;
// already compressed: stored in the zip as they are
const COMPRESSED = /^(image\/(png|jpeg|gif|webp)|application\/(pdf|zip|gzip|x-7z-compressed)|video\/|audio\/)/;

/** A file name that is safe in a header and in a zip: no paths, no control characters. */
export function safeFileName(name: unknown, fallback = 'download') {
  const s = String(name ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f/\\:*?"<>|]+/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 200);
  return s || fallback;
}

/** A MIME type as sent, or application/octet-stream when it doesn't look like one. */
export function safeMime(mime: unknown) {
  const m = String(mime ?? '').trim().toLowerCase().split(';')[0].trim();
  return MIME.test(m) ? m : 'application/octet-stream';
}

export function downloadProblems(conf: unknown): string[] {
  const c = (conf ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  for (const k of ['content_column', 'filename_column', 'mime_column'])
    if (c[k] !== undefined && !(typeof c[k] === 'string' && COLUMN.test(c[k] as string))) out.push(`"${k}" is a column name of the query.`);
  if (c.zip_name !== undefined && typeof c.zip_name !== 'string') out.push('"zip_name" is a file name.');
  if (c.disposition !== undefined && !['attachment', 'inline'].includes(c.disposition as string)) out.push('"disposition" is attachment or inline.');
  if (c.key_column !== undefined && !(typeof c.key_column === 'string' && COLUMN.test(c.key_column))) out.push('"key_column" is a column name of the query.');
  if (c.stored_item !== undefined && !(typeof c.stored_item === 'string' && /^[A-Za-z][A-Za-z0-9_$]{0,127}$/.test(c.stored_item))) out.push('"stored_item" is the name of a file item with an object store.');
  if ((c.stored_item === undefined) !== (c.key_column === undefined)) out.push('"stored_item" and "key_column" go together.');
  // (086) the rows as a file
  out.push(...exportProblems(c));
  return out;
}

const asBuffer = (v: unknown) =>
  v === null || v === undefined ? null : Buffer.isBuffer(v) ? v : Buffer.from(typeof v === 'object' ? JSON.stringify(v) : String(v), 'utf8');

/**
 * download: the process's query returns the file: its content (bytea, or
 * text as UTF-8), its name and its MIME type, by column name (config) or
 * else the first three columns. One row is sent as it is; several rows go
 * into one zip file. (sprint 269) With stored_item and key_column, a row
 * whose content is null is fetched from that file item's object store by
 * its key (a file that is no longer there is left out). The rows are read from a cursor, so the size limits
 * stop a large result early.
 */
export async function downloadFile(ctx: PageContext, p: Process): Promise<Download> {
  const t = ctx.locale.t;
  const conf = (p.config ?? {}) as DownloadConfig;
  const problems = downloadProblems(conf);
  if (problems.length) throw new Error(`Process "${p.name}": ${problems.join(' ')}`);
  // (086) {"export": "xlsx"}: the query's rows as a file, not a file from the query
  if (conf.export) return exportDownload(ctx, p, conf);
  const sql = stripSemicolon(applyBinds(p.code ?? '', bindValues(ctx)));
  if (!sql) throw new Error(`Process "${p.name}" needs a query in its code.`);
  const c = ctx.client!;
  const cursor = `pgkiln_download_${p.id}`;
  const files: { content: Buffer; name: string; type: string }[] = [];
  let bytes = 0;
  await c.query(`declare ${cursor} no scroll cursor for ${sql}`);
  try {
    for (;;) {
      const res = await c.query(`fetch 20 from ${cursor}`);
      if (!res.rows.length) break;
      const names = res.fields.map((f) => f.name);
      const col = (wanted: string | undefined, fallback: number) => (wanted ? names.indexOf(wanted) : fallback < names.length ? fallback : -1);
      const [ci, ni, mi] = [col(conf.content_column, 0), col(conf.filename_column, 1), col(conf.mime_column, 2)];
      if (ci < 0) throw new Error(`Process "${p.name}": the query has no column ${conf.content_column}.`);
      const ki = conf.key_column ? names.indexOf(conf.key_column) : -1;
      if (conf.key_column && ki < 0) throw new Error(`Process "${p.name}": the query has no column ${conf.key_column}.`);
      for (const row of res.rows) {
        const key = ki >= 0 ? row[names[ki]] : null;
        const content = asBuffer(row[names[ci]]) ?? (key != null && String(key) !== '' ? await storedObject(ctx.app.id, conf.stored_item!, String(key)) : null);
        if (!content) continue;
        bytes += content.length;
        if (files.length >= DOWNLOAD_MAX_FILES || bytes > DOWNLOAD_MAX_BYTES) throw new Error(t('download.too_large'));
        files.push({
          content,
          name: safeFileName(ni >= 0 ? row[names[ni]] : null, `file${files.length + 1}`),
          type: safeMime(mi >= 0 ? row[names[mi]] : null),
        });
      }
    }
  } finally {
    await c.query(`close ${cursor}`).catch(() => {});
  }
  if (!files.length) throw new Error(t('download.none'));
  if (files.length === 1) {
    const f = files[0];
    return { ...f, inline: conf.disposition === 'inline' && INLINE_TYPES.has(f.type) };
  }
  // several files: one zip; names made unique ("a.pdf", "a (2).pdf")
  const zip: Zippable = {};
  const used = new Set<string>();
  for (const f of files) {
    let name = f.name;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      const dot = f.name.lastIndexOf('.');
      name = dot > 0 ? `${f.name.slice(0, dot)} (${n})${f.name.slice(dot)}` : `${f.name} (${n})`;
    }
    used.add(name.toLowerCase());
    zip[name] = [new Uint8Array(f.content.buffer, f.content.byteOffset, f.content.length), { level: COMPRESSED.test(f.type) ? 0 : 6 }];
  }
  let zipName = safeFileName(substitute(conf.zip_name ?? '', ctx, (x) => x), 'download');
  if (!/\.zip$/i.test(zipName)) zipName += '.zip';
  return { content: Buffer.from(zipSync(zip)), name: zipName, type: 'application/zip', inline: false };
}

/** Content-Disposition with an ASCII fallback and the UTF-8 name (RFC 6266 / 5987). */
export function disposition(type: 'inline' | 'attachment', filename: string) {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const utf8 = encodeURIComponent(filename).replace(/['()*!]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/** Headers of a download: never sniffed, sandboxed, not cached. */
export function downloadHeaders(d: Download): Record<string, string> {
  return {
    'content-type': d.type,
    'content-disposition': disposition(d.inline ? 'inline' : 'attachment', d.name),
    'x-content-type-options': 'nosniff',
    // sandboxed unless it's a PDF shown inline (the browser's PDF viewer refuses to run sandboxed)
    'content-security-policy': `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'${d.inline && d.type === 'application/pdf' ? '' : '; sandbox'}`,
    'cache-control': 'private, no-store',
  };
}

// ---------------------------------------------------------------- chains

export interface ChainConfig {
  /** queue the chain as a background job (meta.process_job) */
  background?: boolean;
  /** background: the item that receives the job's id */
  status_item?: string;
}

const ITEM = /^[A-Z][A-Z0-9_]*$/;

export function chainProblems(conf: unknown): string[] {
  const c = (conf ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  if (c.background !== undefined && typeof c.background !== 'boolean') out.push('"background" is true or false.');
  if (c.status_item !== undefined && !(typeof c.status_item === 'string' && ITEM.test(c.status_item))) out.push('"status_item" is an item name like P5_JOB_ID.');
  return out;
}

/** Process types a background chain can run (nothing that needs the request: forms, grids, uploads, files). */
export const BACKGROUND_TYPES = new Set<Process['type']>(['sql', 'invoke_api', 'workflow', 'chain', 'send_push', 'send_email', 'send_notification']);

// ---------------------------------------------------------------- workflows

interface WorkflowConfig {
  action?: 'start' | 'terminate' | 'retry';
  definition?: string;
  version?: string;
  detail_pk?: string;
  variables?: Record<string, string>;
  id_item?: string;
  instance?: string;
  comment?: string;
}

export function workflowProblems(conf: unknown): string[] {
  const c = (conf ?? {}) as Record<string, any>;
  const out: string[] = [];
  const action = c.action ?? 'start';
  if (!['start', 'terminate', 'retry'].includes(action)) out.push('"action" is start, terminate or retry.');
  if (action === 'start') {
    if (typeof c.definition !== 'string' || !ITEM.test(c.definition.toUpperCase())) out.push('"definition" names a workflow definition, e.g. ONBOARDING.');
    if (c.version !== undefined && !(typeof c.version === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/.test(c.version))) out.push('"version" is a version label (empty: the active version).');
    if (c.detail_pk !== undefined && typeof c.detail_pk !== 'string') out.push('"detail_pk" is text, e.g. "&P5_ID.".');
    if (c.variables !== undefined && (typeof c.variables !== 'object' || Array.isArray(c.variables) || c.variables === null || Object.values(c.variables).some((v) => typeof v !== 'string')))
      out.push('"variables" maps variable names to values, e.g. {"AMOUNT": "&P5_AMOUNT."}.');
    if (c.id_item !== undefined && !(typeof c.id_item === 'string' && ITEM.test(c.id_item))) out.push('"id_item" is an item name.');
  } else {
    if (typeof c.instance !== 'string' || !c.instance) out.push('"instance" is the workflow id, e.g. "&P5_WORKFLOW_ID.".');
    if (c.comment !== undefined && typeof c.comment !== 'string') out.push('"comment" is text.');
  }
  return out;
}

/**
 * workflow: start a workflow (meta.start_workflow_version) with variables
 * from items, or terminate / retry an instance (whose id an item holds). The
 * database functions check that the user may (initiator or administrator).
 */
export async function workflowProcess(ctx: PageContext, p: Process, assignable: Set<string>): Promise<string | null> {
  const conf = (p.config ?? {}) as WorkflowConfig;
  const problems = workflowProblems(conf);
  if (problems.length) throw new Error(`Process "${p.name}": ${problems.join(' ')}`);
  const c = ctx.client!;
  const value = (s: string | undefined) => (s === undefined ? null : substitute(s, ctx, (x) => x));
  const action = conf.action ?? 'start';
  if (action === 'start') {
    const vars = Object.fromEntries(Object.entries(conf.variables ?? {}).map(([k, v]) => [k.toUpperCase(), value(v) || null]));
    const res = await c.query('select meta.start_workflow_version($1, $2, $3, $4::jsonb)::text as id', [
      conf.definition, conf.version ?? null, value(conf.detail_pk) || null, JSON.stringify(vars),
    ]);
    const id = res.rows[0].id as string;
    if (conf.id_item) {
      const name = conf.id_item.toUpperCase();
      if (!assignable.has(name)) throw new Error(`Process "${p.name}": ${name} is not an item of this page or an application item.`);
      ctx.session.state[name] = toState(id);
    }
    return p.success_message ?? ctx.locale.t('workflow.started', { id });
  }
  const id = (value(conf.instance) ?? '').trim();
  if (!/^\d{1,18}$/.test(id)) throw new Error(ctx.locale.t('workflow.no_instance'));
  if (action === 'terminate') await c.query('select meta.terminate_workflow($1::bigint, $2)', [id, value(conf.comment) || null]);
  else await c.query('select meta.retry_workflow($1::bigint)', [id]);
  return p.success_message ?? ctx.locale.t(action === 'terminate' ? 'workflow.terminated' : 'workflow.retried', { id });
}

/** Problems with a process's configuration (builder), by type. */
export function processProblems(type: string, conf: unknown): string[] {
  if (type === 'download') return downloadProblems(conf);
  if (type === 'chain') return chainProblems(conf);
  if (type === 'workflow') return workflowProblems(conf);
  if (type === 'send_push') return sendPushProblems(conf);
  if (type === 'send_notification') return sendNotificationProblems(conf);
  if (type === 'send_email') return sendEmailProblems(conf);
  if (DECLARATIVE_PROCESS_TYPES.has(type)) return declarativeProblems(type, conf);
  return [];
}

// ---------------------------------------------------------------- send_push (074)

interface SendPushConfig {
  to: string;
  title: string;
  body?: string;
  page?: number;
  items?: Record<string, string>;
  tag?: string;
  urgency?: string;
}

export function sendPushProblems(conf: unknown): string[] {
  const c = (conf ?? {}) as Record<string, any>;
  const out: string[] = [];
  if (typeof c.to !== 'string' || !c.to.trim()) out.push('"to" is the user name, e.g. "&P5_OWNER." or "&APP_USER.".');
  if (typeof c.title !== 'string' || !c.title.trim()) out.push('"title" is the notification\'s title.');
  if (c.body !== undefined && typeof c.body !== 'string') out.push('"body" is text.');
  if (c.page !== undefined && !(Number.isInteger(c.page) && c.page > 0)) out.push('"page" is a page number of this application.');
  if (c.items !== undefined && (typeof c.items !== 'object' || Array.isArray(c.items) || c.items === null || Object.entries(c.items).some(([k, v]) => !ITEM.test(k.toUpperCase()) || typeof v !== 'string')))
    out.push('"items" maps item names of the page to values, e.g. {"P5_ID": "&P5_ID."}.');
  if (c.items !== undefined && c.page === undefined) out.push('"items" needs a "page".');
  if (c.tag !== undefined && typeof c.tag !== 'string') out.push('"tag" is text (a newer notification with the same tag replaces the older one).');
  if (c.urgency !== undefined && !['very-low', 'low', 'normal', 'high'].includes(c.urgency)) out.push('"urgency" is very-low, low, normal or high.');
  return out;
}

/**
 * send_push (APEX: Send Push Notification): queues a notification for the
 * user's devices with meta.send_push, in the page's transaction, so it is
 * sent only when the submit commits. Values take &ITEM. substitutions.
 */
export async function sendPushProcess(ctx: PageContext, p: Process): Promise<string | null> {
  const conf = (p.config ?? {}) as unknown as SendPushConfig;
  const problems = sendPushProblems(conf);
  if (problems.length) throw new Error(`Process "${p.name}": ${problems.join(' ')}`);
  const value = (s: string | undefined) => (s === undefined ? null : substitute(s, ctx, (x) => x));
  const items = Object.fromEntries(Object.entries(conf.items ?? {}).map(([k, v]) => [k.toUpperCase(), value(v) ?? '']));
  const tag = value(conf.tag)?.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 32) || null;
  await ctx.client!.query('select meta.send_push($1, $2, $3, $4, $5::jsonb, $6, $7)', [
    (value(conf.to) ?? '').trim(), value(conf.title), value(conf.body) || null, conf.page ?? null, JSON.stringify(items), tag, conf.urgency ?? 'normal',
  ]);
  return p.success_message ?? null;
}

// ---------------------------------------------------------------- send_notification (154)

interface SendNotificationConfig {
  to: string;
  title: string;
  body?: string;
  page?: number;
  items?: Record<string, string>;
  icon?: string;
  push?: boolean;
}

export function sendNotificationProblems(conf: unknown): string[] {
  const c = (conf ?? {}) as Record<string, any>;
  const out: string[] = [];
  if (typeof c.to !== 'string' || !c.to.trim()) out.push('"to" is the user name, e.g. "&P5_OWNER." or "&APP_USER.".');
  if (typeof c.title !== 'string' || !c.title.trim()) out.push('"title" is the notification\'s title.');
  if (c.body !== undefined && typeof c.body !== 'string') out.push('"body" is text.');
  if (c.page !== undefined && !(Number.isInteger(c.page) && c.page > 0)) out.push('"page" is a page number of this application.');
  if (c.items !== undefined && (typeof c.items !== 'object' || Array.isArray(c.items) || c.items === null || Object.entries(c.items).some(([k, v]) => !ITEM.test(k.toUpperCase()) || typeof v !== 'string')))
    out.push('"items" maps item names of the page to values, e.g. {"P5_ID": "&P5_ID."}.');
  if (c.items !== undefined && c.page === undefined) out.push('"items" needs a "page".');
  if (c.icon !== undefined && (typeof c.icon !== 'string' || !/^[a-z0-9-]{1,40}$/.test(c.icon))) out.push('"icon" is an icon name, e.g. "bell" or "check".');
  if (c.push !== undefined && typeof c.push !== 'boolean') out.push('"push" is true or false (also to the user\'s devices when push notifications are on).');
  return out;
}

/**
 * send_notification: adds an in-app notification (the bell) for a user with meta.notify, in the page's
 * transaction, so it exists only when the submit commits. Values take &ITEM. substitutions.
 */
export async function sendNotificationProcess(ctx: PageContext, p: Process): Promise<string | null> {
  const conf = (p.config ?? {}) as unknown as SendNotificationConfig;
  const problems = sendNotificationProblems(conf);
  if (problems.length) throw new Error(`Process "${p.name}": ${problems.join(' ')}`);
  const value = (s: string | undefined) => (s === undefined ? null : substitute(s, ctx, (x) => x));
  const items = Object.fromEntries(Object.entries(conf.items ?? {}).map(([k, v]) => [k.toUpperCase(), value(v) ?? '']));
  await ctx.client!.query('select meta.notify($1, $2, $3, $4, $5::jsonb, $6, $7)', [
    (value(conf.to) ?? '').trim(), value(conf.title)?.slice(0, 200), value(conf.body)?.slice(0, 1000) || null, conf.page ?? null, JSON.stringify(items), conf.icon ?? null, conf.push === true,
  ]);
  return p.success_message ?? null;
}

// ---------------------------------------------------------------- send_email (081)

interface SendEmailConfig {
  to: string;
  cc?: string;
  bcc?: string;
  from?: string;
  reply_to?: string;
  subject?: string;
  body?: string;
  body_html?: string;
  template?: string;
  placeholders?: Record<string, string>;
  /** a SELECT of content, filename and mime; (sprint 237) or a document template, or a list of both */
  attachments?: string | DocumentAttachment | (string | DocumentAttachment)[];
}

/** (sprint 237, MG-3) a document template drawn as PDF: {"document": "INVOICE", "items": {"P5_ID": "&P5_ID."}, "filename": "…"} */
interface DocumentAttachment {
  document: string;
  items?: Record<string, string>;
  filename?: string;
}

const ATTACHMENT_HELP = '"attachments" is a SELECT of content (bytea), filename and mime, a document template ({"document": "INVOICE", "items": {"P5_ID": "&P5_ID."}, "filename": "invoice-&P5_ID."}), or a list of these.';

function attachmentProblem(a: unknown): string | null {
  if (typeof a === 'string') return /^\s*(select|with)\b/i.test(a) ? null : ATTACHMENT_HELP;
  if (typeof a !== 'object' || a === null || Array.isArray(a)) return ATTACHMENT_HELP;
  const d = a as Record<string, unknown>;
  if (Object.keys(d).some((k) => !['document', 'items', 'filename'].includes(k))) return `${ATTACHMENT_HELP} A document attachment has "document", "items" and "filename" only.`;
  if (typeof d.document !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,99}$/.test(d.document)) return '"document" is the name of a document template (Shared Components → Document templates).';
  if (d.items !== undefined && (typeof d.items !== 'object' || d.items === null || Array.isArray(d.items)
      || Object.entries(d.items).some(([k, v]) => !/^[A-Za-z][A-Za-z0-9_$]{0,127}$/.test(k) || typeof v !== 'string')))
    return '"items" of a document attachment maps item names to values, e.g. {"P5_ID": "&P5_ID."}.';
  if (d.filename !== undefined && typeof d.filename !== 'string') return '"filename" of a document attachment is text.';
  return null;
}

const PLACEHOLDER = /^[A-Za-z][A-Za-z0-9_]{0,59}$/;

export function sendEmailProblems(conf: unknown): string[] {
  const c = (conf ?? {}) as Record<string, any>;
  const out: string[] = [];
  const text = (k: string) => c[k] !== undefined && typeof c[k] !== 'string' && out.push(`"${k}" is text.`);
  if (typeof c.to !== 'string' || !c.to.trim()) out.push('"to" is the recipients, e.g. "&P5_EMAIL." (several: separated by commas).');
  for (const k of ['cc', 'bcc', 'from', 'reply_to', 'subject', 'body', 'body_html', 'template']) text(k);
  if (c.template !== undefined) {
    if (typeof c.template === 'string' && !/^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(c.template)) out.push('"template" is the name of an e-mail template (Shared Components → E-mail templates).');
    if (c.subject !== undefined || c.body !== undefined || c.body_html !== undefined) out.push('With a "template", the subject and bodies come from it: leave out "subject", "body" and "body_html".');
  } else {
    if (typeof c.subject !== 'string' || !c.subject.trim()) out.push('"subject" is required (or a "template").');
    if (c.body === undefined && c.body_html === undefined) out.push('"body" (plain text) or "body_html" is required (or a "template").');
  }
  if (c.placeholders !== undefined && (typeof c.placeholders !== 'object' || Array.isArray(c.placeholders) || c.placeholders === null
      || Object.entries(c.placeholders).some(([k, v]) => !PLACEHOLDER.test(k) || typeof v !== 'string')))
    out.push('"placeholders" maps the template\'s #NAMES# to values, e.g. {"NAME": "&P5_NAME."}.');
  if (c.attachments !== undefined) {
    const list = Array.isArray(c.attachments) ? c.attachments : [c.attachments];
    if (list.length > 20) out.push('At most 20 attachments.');
    const problem = list.map(attachmentProblem).find((x) => x);
    if (problem) out.push(problem);
  }
  return out;
}

/**
 * send_email (APEX: Send E-Mail): queues a mail with meta.send_mail or
 * meta.send_mail_template in the page's transaction, so it is sent only when
 * the submit commits. Values take &ITEM. substitutions (escaped in the HTML
 * body); "attachments" is a SELECT (binds allowed) of content, filename and
 * mime, one attachment per row, (sprint 237) a document template drawn as PDF,
 * or a list of these.
 */
export async function sendEmailProcess(ctx: PageContext, p: Process): Promise<string | null> {
  const conf = (p.config ?? {}) as unknown as SendEmailConfig;
  const problems = sendEmailProblems(conf);
  if (problems.length) throw new Error(`Process "${p.name}": ${problems.join(' ')}`);
  const value = (s: string | undefined) => (s === undefined ? null : substitute(s, ctx, (x) => x));
  const c = ctx.client!;
  let id: string;
  if (conf.template) {
    const placeholders = Object.fromEntries(Object.entries(conf.placeholders ?? {}).map(([k, v]) => [k.toUpperCase(), value(v) ?? '']));
    id = (await c.query('select meta.send_mail_template($1, $2::jsonb, $3, $4, $5, $6, $7)::text as id', [
      conf.template, JSON.stringify(placeholders), value(conf.to), value(conf.cc), value(conf.bcc), value(conf.from), value(conf.reply_to),
    ])).rows[0].id;
  } else {
    id = (await c.query('select meta.send_mail($1, $2, $3, $4, $5, $6, $7, $8)::text as id', [
      value(conf.to), value(conf.subject), value(conf.body),
      conf.body_html === undefined ? null : substitute(conf.body_html, ctx, esc),
      value(conf.from), value(conf.cc), value(conf.bcc), value(conf.reply_to),
    ])).rows[0].id;
  }
  for (const a of conf.attachments === undefined ? [] : Array.isArray(conf.attachments) ? conf.attachments : [conf.attachments]) {
    if (typeof a !== 'string') {
      // (sprint 237) a document template, drawn now with its items (&ITEM. substituted) over the session state
      const items = Object.fromEntries(Object.entries(a.items ?? {}).map(([k, v]) => [k.toUpperCase(), value(v)]));
      const doc = await documentAttachment(ctx, a.document, items);
      const filename = a.filename ? documentFilename(value(a.filename) ?? '') : doc.name;
      await c.query('select meta.add_mail_attachment($1, $2, $3, $4)', [id, doc.file, filename, 'application/pdf']);
      continue;
    }
    const rows = (await c.query(stripSemicolon(applyBinds(a, bindValues(ctx))))).rows as Record<string, unknown>[];
    for (const row of rows) {
      const get = (name: string) => Object.entries(row).find(([k]) => k.toLowerCase() === name)?.[1];
      await c.query('select meta.add_mail_attachment($1, $2, $3, $4)', [id, get('content'), get('filename') ?? 'attachment', get('mime') ?? 'application/octet-stream']);
    }
  }
  return p.success_message ?? null;
}
