// (sprint 270) PDF viewer region: a PDF of this application shown in the page, its pages drawn by pdf.js onto
// canvases, with zoom. Browsers on phones have no PDF viewer of their own in a page (Android Chrome only downloads the
// file, iOS Safari shows the first page), so an <iframe> of a PDF shows nothing there.
//
// Source: a path on this server ("/a/hr/28?P28_DOC=&P27_DOC."; &ITEM. substitutions are URL-encoded), or a SELECT
// returning one row whose first column is that path (meta.page_url(…) for a checksummed link). No row or an empty
// value: the region says there is no document. Only paths on this server: the browser fetches the file with the
// user's session, and the page's Content-Security-Policy (connect-src 'self') allows nothing else.
//
// pdf.js (Apache-2.0) is vendored in public/vendor/pdfjs/ (scripts/vendor-pdfjs.sh): its legacy build, the worker,
// the WebAssembly image decoders (JPEG 2000, JBIG2, colour profiles; a page with this region may compile WebAssembly,
// 'wasm-unsafe-eval'), and the standard fonts. app.js loads it only when the page has a viewer, and never evaluates
// a PDF's scripts.
//
// Attributes: {"height": 600} (pixels, 200–4000; default 70% of the window's height).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../env.ts';
import { applyBinds } from '../binds.ts';
import { savepoint } from '../db.ts';
import { html, type Raw } from '../html.ts';
import type { Region } from '../metadata.ts';
import { bindValues, stripSemicolon, substitute, type PageContext } from './context.ts';

const ROOT = join(root, 'public', 'vendor', 'pdfjs');
export const PDFJS_VERSION = readFileSync(join(ROOT, 'VERSION'), 'utf8').trim();
const BASE = '/static/vendor/pdfjs/';

export interface PdfRegionConfig {
  height?: number;
}

const isQuery = (s: string) => /^\s*(select|with)\b/i.test(s);

/** The checks of the region (the Page Designer's Advisor shows them). */
export function pdfRegionProblems(source: string | null | undefined, config: unknown): string[] {
  const out: string[] = [];
  const s = (source ?? '').trim();
  if (!s) out.push('A PDF viewer region needs a source: a path on this server (/a/…) or a SELECT returning one.');
  else if (!isQuery(s) && !/^\/(?![/\\])/.test(s)) out.push('A PDF viewer region shows a PDF of this server: its source is a path starting with / (or a SELECT returning one).');
  const c = (config ?? {}) as PdfRegionConfig;
  if (c.height !== undefined && !(Number.isInteger(c.height) && c.height >= 200 && c.height <= 4000)) out.push('height: a whole number of pixels from 200 to 4000.');
  return out;
}

/** A path on this server, or null (an absolute URL, //host, or a path that leaves the origin once resolved). */
function samePath(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!/^\/(?![/\\])/.test(s)) return null;
  const u = new URL(s, 'https://same.origin.invalid');
  return u.origin === 'https://same.origin.invalid' ? u.pathname + u.search : null;
}

export async function renderPdfRegion(ctx: PageContext, r: Region): Promise<Raw> {
  const t = ctx.locale.t;
  const source = (r.source ?? '').trim();
  const problems = pdfRegionProblems(source, r.config);
  if (problems.length && !(problems.length === 1 && problems[0].startsWith('height')))
    return html`<div class="alert alert-error" role="alert">${problems[0]}</div>`;
  let path: string | null;
  if (isQuery(source)) {
    const c = ctx.client!;
    const sql = `select * from (\n${stripSemicolon(applyBinds(source, bindValues(ctx)))}\n) "__r" limit 1`;
    const row = (await savepoint(c, () => c.query({ text: sql, rowMode: 'array' }))).rows[0] as unknown[] | undefined;
    if (!row || row[0] == null || String(row[0]).trim() === '') return html`<p class="pdf-viewer-none">${t('region.pdf_none')}</p>`;
    path = samePath(row[0]);
  } else path = samePath(substitute(source, ctx, encodeURIComponent));
  if (!path) return html`<div class="alert alert-error" role="alert">${t('region.pdf_bad_url')}</div>`;
  const c = (r.config ?? {}) as PdfRegionConfig;
  const height = Number.isInteger(c.height) && c.height! >= 200 && c.height! <= 4000 ? ctx.css.cls(`height:${c.height}px`) : '';
  if (ctx.wasmEval) ctx.wasmEval.on = true;
  const v = `?v=${PDFJS_VERSION}`;
  return html`<div class="pdf-viewer ${height}" data-pdf-viewer="${path}" data-pdfjs="${BASE}pdf.min.mjs${v}" data-pdfjs-worker="${BASE}pdf.worker.min.mjs${v}"
      data-pdfjs-assets="${BASE}" data-pdf-error="${t('region.pdf_error')}" data-pdf-loading="${t('region.pdf_loading')}">
    <div class="pdf-viewer-bar">
      <button type="button" class="btn btn-sm" data-pdf-zoom="-1" aria-label="${t('region.pdf_zoom_out')}" title="${t('region.pdf_zoom_out')}">&minus;</button>
      <span class="pdf-viewer-zoom" aria-live="polite">100%</span>
      <button type="button" class="btn btn-sm" data-pdf-zoom="1" aria-label="${t('region.pdf_zoom_in')}" title="${t('region.pdf_zoom_in')}">+</button>
      <a class="pdf-viewer-open" href="${path}" target="_blank" rel="noopener">${t('region.pdf_open')}</a>
    </div>
    <div class="pdf-viewer-pages" tabindex="0" role="document" aria-label="${r.title ?? 'PDF'}"></div>
    <p class="pdf-viewer-status" role="status">${t('region.pdf_loading')}</p>
  </div>`;
}
