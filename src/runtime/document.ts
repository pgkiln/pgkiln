import PDFDocument from 'pdfkit';
import { PDFDocument as PdfLib } from 'pdf-lib';
import { existsSync } from 'node:fs';
import { DATE_OID, type Formatter } from './format.ts';
import { PAPER, printable, textOn, type PdfLayout } from './pdf.ts';
import { storedObject } from '../objectstore.ts';

// Document templates (APEX: Document Generator): letters, invoices,
// certificates, employee sheets. A template is a small subset of HTML with
// Mustache-style tags, filled with the rows of a SQL query, and drawn as a
// PDF with a report layout (paper, margins, font size, colors, logo, footer).
//
// Tags (every value is HTML-escaped; there is no "raw" tag):
//   {{name}}  {{order.customer}}  {{.}}          a value (dotted path; "." = the current item)
//   {{amount|number:2}}  {{hiredate|date}}       with a filter: number[:decimals], date, datetime,
//                                                upper, lower, default:text
//   {{#lines}}…{{/lines}}                        a list (repeated), an object (entered) or a flag
//   {{^lines}}…{{/lines}}                        when empty / false
//   {{@index}}                                   the position in the current list (1, 2, …)
//   {{! a comment }}
// Data: the query's first row at the top level, all rows as "rows"; json and
// jsonb columns (e.g. json_agg(...) for invoice lines) become lists and
// objects. Built in: APP_USER, APP_NAME, TODAY, NOW.
//
// HTML: h1–h4, p, div, span, br, b/strong, i/em, u, small, a, ul/ol/li, hr,
// table (thead/tbody/tfoot, tr, th, td; width="30%" on the first row,
// align, colspan, class="plain" for no lines), img src="logo" (the layout's
// logo; width="40mm"), class="page-break" (on div or hr), align="right|center"
// on blocks and cells, class="muted" (grey) and class="right" / "center".
// (sprint 245) Inside a table cell or a paragraph: <br> breaks the line, an <img> (width in mm, % or px) is
// drawn between the text around it, a heading is bold at its size.
// (sprint 253, MG-30) img src="stored:ITEM:key": the file `key` in the object store of the application's file item
// ITEM (OneDrive / SharePoint, S3), fetched by the server while drawing; a missing or failing one is left out (logged).
// (sprint 267) A top-level <header> / <footer> on every page (&PAGE., &PAGES.); style="…" with font-size, color,
// background-color, border(-top/-bottom), margin-top/-bottom, height and padding; <colgroup><col width>, border="1",
// class="keep" on tables; an <img> with width and height drawn at exactly that size.
// (sprint 268) A top-level <pdf src="data:application/pdf;base64,…"> (or src="stored:ITEM:key") draws on that PDF
// instead: each <stamp page="2" x="70mm" y="250mm" width="60mm"> inside it puts its content (text, images, tables:
// anything above) on that page (or page="last", page="all"), its top left corner x and y from the page's top left. The rest of the
// template is not drawn; the PDF keeps its own pages, size and content.
// Anything else is shown as its text.

// ------------------------------------------------------------------ template

export class TemplateError extends Error {}

type Ctx = unknown[];
interface Tok {
  kind: 'text' | 'var' | 'open' | 'inverted' | 'close';
  value: string;
  pos: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function tokenize(tpl: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < tpl.length) {
    const start = tpl.indexOf('{{', i);
    if (start === -1) {
      out.push({ kind: 'text', value: tpl.slice(i), pos: i });
      break;
    }
    if (start > i) out.push({ kind: 'text', value: tpl.slice(i, start), pos: i });
    const end = tpl.indexOf('}}', start + 2);
    if (end === -1) throw new TemplateError(`A tag that starts at position ${start} is not closed with }}.`);
    const raw = tpl.slice(start + 2, end).trim();
    i = end + 2;
    if (raw.startsWith('!')) continue;
    if (raw.startsWith('#')) out.push({ kind: 'open', value: raw.slice(1).trim(), pos: start });
    else if (raw.startsWith('^')) out.push({ kind: 'inverted', value: raw.slice(1).trim(), pos: start });
    else if (raw.startsWith('/')) out.push({ kind: 'close', value: raw.slice(1).trim(), pos: start });
    else if (raw.startsWith('{') || raw.startsWith('&')) throw new TemplateError(`Unescaped output ({{${raw}}}) is not supported: every value is escaped.`);
    else out.push({ kind: 'var', value: raw, pos: start });
  }
  return out;
}

type Node = { t: 'text'; v: string } | { t: 'var'; name: string; filters: [string, string?][] } | { t: 'section'; name: string; inverted: boolean; body: Node[] };

function parse(tokens: Tok[]): Node[] {
  const root: Node[] = [];
  const stack: { name: string; body: Node[]; pos: number }[] = [{ name: '', body: root, pos: 0 }];
  for (const tk of tokens) {
    const body = stack[stack.length - 1].body;
    if (tk.kind === 'text') body.push({ t: 'text', v: tk.value });
    else if (tk.kind === 'var') {
      const [name, ...filters] = tk.value.split('|').map((x) => x.trim());
      if (!name) throw new TemplateError(`An empty tag at position ${tk.pos}.`);
      body.push({ t: 'var', name, filters: filters.map((f) => { const [fn, ...arg] = f.split(':'); return [fn.trim(), arg.length ? arg.join(':') : undefined]; }) });
    } else if (tk.kind === 'open' || tk.kind === 'inverted') {
      const sec: Node = { t: 'section', name: tk.value, inverted: tk.kind === 'inverted', body: [] };
      body.push(sec);
      stack.push({ name: tk.value, body: sec.body, pos: tk.pos });
      if (stack.length > 20) throw new TemplateError('Sections are nested more than 20 deep.');
    } else {
      const top = stack.pop()!;
      if (!top.name || top.name !== tk.value) throw new TemplateError(`{{/${tk.value}}} at position ${tk.pos} closes ${top.name ? `{{#${top.name}}}` : 'nothing'}.`);
    }
  }
  if (stack.length > 1) throw new TemplateError(`{{#${stack[stack.length - 1].name}}} is not closed.`);
  return root;
}

function lookup(stack: Ctx, path: string): unknown {
  if (path === '.') return stack[stack.length - 1];
  const parts = path.split('.');
  for (let i = stack.length - 1; i >= 0; i--) {
    const frame = stack[i];
    if (frame && typeof frame === 'object' && !Array.isArray(frame) && parts[0] in (frame as object)) {
      let v: unknown = frame;
      for (const p of parts) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[p] : undefined;
      return v;
    }
  }
  return undefined;
}

export interface TemplateOptions {
  fmt?: Formatter;
  lang?: string;
}

function format(v: unknown, filters: [string, string?][], o: TemplateOptions): string {
  let out: unknown = v;
  for (const [fn, arg] of filters) {
    switch (fn) {
      case 'number': {
        const n = typeof out === 'number' ? out : Number(out);
        if (out === null || out === undefined || out === '' || Number.isNaN(n)) break;
        const d = arg === undefined ? undefined : Math.min(Math.max(Number(arg) || 0, 0), 10);
        out = new Intl.NumberFormat(o.lang ?? 'en', d === undefined ? { maximumFractionDigits: 10 } : { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
        break;
      }
      case 'date':
      case 'datetime':
        if (out !== null && out !== undefined && out !== '') out = o.fmt?.(String(out), fn === 'date' ? DATE_OID : 1184) ?? String(out).slice(0, fn === 'date' ? 10 : 16).replace('T', ' ');
        break;
      case 'upper':
        out = out === null || out === undefined ? out : String(out).toUpperCase();
        break;
      case 'lower':
        out = out === null || out === undefined ? out : String(out).toLowerCase();
        break;
      case 'default':
        if (out === null || out === undefined || out === '') out = arg ?? '';
        break;
      default:
        throw new TemplateError(`Unknown filter "${fn}". Filters: number, date, datetime, upper, lower, default.`);
    }
  }
  if (out === null || out === undefined) return '';
  if (typeof out === 'boolean') return out ? 'Yes' : 'No';
  if (typeof out === 'object') return JSON.stringify(out);
  return String(out);
}

const truthy = (v: unknown) => !(v === null || v === undefined || v === false || v === '' || v === 0 || (Array.isArray(v) && v.length === 0));

function render(nodes: Node[], stack: Ctx, o: TemplateOptions, depth = 0): string {
  let out = '';
  for (const n of nodes) {
    if (n.t === 'text') out += n.v;
    else if (n.t === 'var') out += esc(format(n.name === '@index' ? lookup(stack, '@index') : lookup(stack, n.name), n.filters, o));
    else {
      const v = lookup(stack, n.name);
      if (n.inverted) {
        if (!truthy(v)) out += render(n.body, stack, o, depth + 1);
      } else if (Array.isArray(v)) {
        if (v.length > 10_000) throw new TemplateError(`{{#${n.name}}} has more than 10,000 items.`);
        v.forEach((item, i) => (out += render(n.body, [...stack, { '@index': i + 1 }, item], o, depth + 1)));
      } else if (truthy(v)) out += render(n.body, typeof v === 'object' ? [...stack, v] : stack, o, depth + 1);
    }
    if (out.length > 5_000_000) throw new TemplateError('The document is larger than 5 MB.');
  }
  return out;
}

/** Fill a template with data; the result is HTML in which every value is escaped. */
export function fillTemplate(template: string, data: Record<string, unknown>, o: TemplateOptions = {}) {
  return render(parse(tokenize(template)), [data], o);
}

/** Problems in a template's tags (for the builder), or null. */
export function templateProblem(template: string): string | null {
  try {
    const check = (nodes: Node[]) => {
      for (const n of nodes) {
        if (n.t === 'var') format('1', n.filters, {});
        if (n.t === 'section') check(n.body);
      }
    };
    check(parse(tokenize(template)));
    return null;
  } catch (e) {
    if (e instanceof TemplateError) return e.message;
    throw e;
  }
}

// ------------------------------------------------------------------ HTML subset

export interface El {
  tag: string;
  attrs: Record<string, string>;
  children: (El | string)[];
}

const VOID = new Set(['br', 'hr', 'img', 'col']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', copy: '©', hellip: '…', ndash: '–', mdash: '—' };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m));

/** A tolerant parser for the supported HTML: tags, attributes, text and entities. */
export function parseHtml(html: string): El {
  const root: El = { tag: 'root', attrs: {}, children: [] };
  const stack: El[] = [root];
  const re = /<!--[\s\S]*?-->|<\/\s*([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[a-z_:][-a-z0-9_:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|([^<]+|<)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs: Record<string, string> = {};
      for (const a of m[3].matchAll(/([a-z_:][-a-z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi))
        attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      const el: El = { tag, attrs, children: [] };
      top.children.push(el);
      if (!VOID.has(tag)) stack.push(el);
    } else top.children.push(decode(m[4]));
  }
  return root;
}

// ------------------------------------------------------------------ PDF

const FONT = process.env.PDF_FONT && existsSync(process.env.PDF_FONT) ? process.env.PDF_FONT : null;
const FONT_BOLD = process.env.PDF_FONT_BOLD && existsSync(process.env.PDF_FONT_BOLD) ? process.env.PDF_FONT_BOLD : FONT;
const MM = 72 / 25.4;
const PAD = 3;
const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'table', 'hr', 'img', 'blockquote', 'section', 'header', 'footer', 'address']);
const HEADING: Record<string, number> = { h1: 2.1, h2: 1.6, h3: 1.3, h4: 1.1 };
const MAX_IMAGE = 2 * 1024 * 1024;

interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  muted: boolean;
  scale: number;
  link?: string;
  /** (sprint 245, MG-26) an image in the text (a table cell, a paragraph): drawn between the lines around it */
  img?: El;
  /** (sprint 267) style="font-size: 14pt" and style="color: #rrggbb" */
  pt?: number;
  color?: string;
}

// (sprint 267) A small subset of inline CSS, enough to redraw a hand-placed jsPDF form: font-size, color,
// background-color, border / border-top / border-bottom, margin-top / margin-bottom and height. Lengths in pt
// (the default), mm or px; colours as #rgb / #rrggbb. Anything else in the attribute is ignored.
interface Line {
  w: number;
  color: string;
}
interface Css {
  fontSize?: number;
  color?: string;
  bg?: string;
  border?: Line;
  borderTop?: Line;
  borderBottom?: Line;
  marginTop?: number;
  marginBottom?: number;
  height?: number;
  padding?: number;
}
const COLOR = /^#(?:[0-9a-f]{3}){1,2}$/i;
/** A length in points: "12", "12pt", "4mm", "16px" (null: not a length). */
const length = (v: string | undefined): number | null => {
  const m = /^(-?\d+(?:\.\d+)?)(pt|mm|px)?$/i.exec((v ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return m[2]?.toLowerCase() === 'mm' ? n * MM : m[2]?.toLowerCase() === 'px' ? n * 0.75 : n;
};
/** "0.5mm solid #000": a line (width 0 for "none"); a border without a width is 0.57pt (jsPDF's 0.2 mm), black. */
const lineOf = (v: string): Line => {
  const parts = v.trim().split(/\s+/);
  if (parts.includes('none')) return { w: 0, color: '#000000' };
  const w = parts.map(length).find((n) => n !== null && n >= 0);
  return { w: Math.min(w ?? 0.57, 20), color: parts.find((p) => COLOR.test(p)) ?? '#000000' };
};
export function styleOf(el: El): Css {
  const out: Css = {};
  for (const decl of (el.attrs.style ?? '').split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).trim();
    const n = length(value);
    if (prop === 'font-size' && n !== null && n >= 4 && n <= 72) out.fontSize = n;
    else if (prop === 'color' && COLOR.test(value)) out.color = value;
    else if ((prop === 'background-color' || prop === 'background') && COLOR.test(value)) out.bg = value;
    else if (prop === 'border') out.border = lineOf(value);
    else if (prop === 'border-top') out.borderTop = lineOf(value);
    else if (prop === 'border-bottom') out.borderBottom = lineOf(value);
    else if (prop === 'margin-top' && n !== null) out.marginTop = Math.max(-200, Math.min(n, 400));
    else if (prop === 'margin-bottom' && n !== null) out.marginBottom = Math.max(-200, Math.min(n, 400));
    else if (prop === 'height' && n !== null && n > 0) out.height = Math.min(n, 700);
    else if (prop === 'padding' && n !== null && n >= 0) out.padding = Math.min(n, 60);
  }
  const h = length(el.attrs.height);
  if (out.height === undefined && h !== null && h > 0) out.height = Math.min(h, 700);
  return out;
}
/** The run style with an element's own font-size and color. */
const withStyle = (el: El, style: Omit<Run, 'text'>): Omit<Run, 'text'> => {
  const st = styleOf(el);
  return { ...style, ...(st.fontSize ? { pt: st.fontSize } : {}), ...(st.color ? { color: st.color } : {}) };
};

const classes = (el: El) => new Set((el.attrs.class ?? '').split(/\s+/).filter(Boolean));
const alignOf = (el: El, inherited: 'left' | 'center' | 'right' = 'left'): 'left' | 'center' | 'right' => {
  const a = (el.attrs.align ?? '').toLowerCase();
  const c = classes(el);
  return a === 'right' || c.has('right') ? 'right' : a === 'center' || c.has('center') ? 'center' : a === 'left' ? 'left' : inherited;
};

/** The inline text of an element as styled runs (whitespace collapsed as in HTML). */
function runsOf(nodes: (El | string)[], style: Omit<Run, 'text'>, out: Run[] = []): Run[] {
  for (const n of nodes) {
    if (typeof n === 'string') {
      const text = n.replace(/[ \t\r\n]+/g, ' ');
      if (text) out.push({ ...style, text });
      continue;
    }
    if (n.tag === 'br') {
      out.push({ ...style, text: '\n' });
      continue;
    }
    if (n.tag === 'img') {
      out.push({ ...style, text: '', img: n });
      continue;
    }
    const c = classes(n);
    const s = withStyle(n, style);
    if (n.tag === 'b' || n.tag === 'strong' || n.tag === 'th') s.bold = true;
    if (n.tag === 'i' || n.tag === 'em') s.italic = true;
    if (n.tag === 'u') s.underline = true;
    if (n.tag === 'small') s.scale *= 0.85;
    if (c.has('muted')) s.muted = true;
    if (n.tag === 'a' && /^(https?:|mailto:)/i.test(n.attrs.href ?? '')) s.link = n.attrs.href;
    // (sprint 245) a heading inside inline content (a table cell): bold and at its size
    if (HEADING[n.tag]) {
      s.bold = true;
      s.scale *= HEADING[n.tag];
    }
    // a block inside inline content (e.g. a <p> in a table cell) starts a new line, and (sprint 245) what follows it too
    const isBlock = BLOCK.has(n.tag);
    const newline = () => {
      if (out.length && !out[out.length - 1].text.endsWith('\n')) out.push({ ...style, text: '\n' });
    };
    if (isBlock) newline();
    runsOf(n.children, s, out);
    if (isBlock) newline();
  }
  return out;
}

/** Runs without leading/trailing blanks and without blanks around line breaks. */
function tidy(runs: Run[]): Run[] {
  const out = runs.map((r) => ({ ...r }));
  for (let i = 0; i < out.length; i++) {
    const prevEndsBlank = i === 0 || /[\s\n]$/.test(out[i - 1].text);
    if (prevEndsBlank) out[i].text = out[i].text.replace(/^ +/, '');
    out[i].text = out[i].text.replace(/ +\n/g, '\n').replace(/\n +/g, '\n');
  }
  // (a no-break space is content: <p>&nbsp;</p> is an empty line, as in a browser)
  while (out.length && !out[out.length - 1].text.replace(/[ \n]/g, '')) out.pop();
  if (out.length) out[out.length - 1].text = out[out.length - 1].text.replace(/[ \n]+$/, '');
  return out.filter((r) => r.text);
}

export interface DocumentInput {
  html: string;
  layout: PdfLayout;
  title: string;
  author: string;
  /** footer text and page label */
  footer: string;
  pageLabel: (page: number, pages: number) => string;
  /** (sprint 253) the application: <img src="stored:ITEM:key"> fetches from its file items' object stores */
  appId?: number;
}

/** (sprint 253, MG-30) <img src="stored:ITEM:key">. */
const STORED = /^stored:([A-Za-z][A-Za-z0-9_]*):(.+)$/s;

/** The images (and (sprint 268) the <pdf>) of the tree that are stored files, fetched (null: missing, refused or failed; logged). */
async function storedImages(appId: number | undefined, root: El) {
  const out = new Map<string, Buffer | null>();
  const walk = async (el: El) => {
    const m = el.tag === 'img' || el.tag === 'pdf' ? STORED.exec(el.attrs.src ?? '') : null;
    if (m && !out.has(el.attrs.src)) {
      out.set(el.attrs.src, null);
      if (appId)
        out.set(el.attrs.src, await storedObject(appId, m[1], m[2]).catch((e) => {
          console.warn(`pgkiln: document file ${el.attrs.src.slice(0, 200)} left out: ${(e as Error).message}`);
          return null;
        }));
    }
    for (const c of el.children) if (typeof c !== 'string') await walk(c);
  };
  await walk(root);
  return out;
}

/** (sprint 267) The nodes with &PAGE. and &PAGES. replaced (a page header or footer). */
const pageText = (nodes: (El | string)[], page: number, pages: number | null): (El | string)[] =>
  nodes.map((n) =>
    typeof n === 'string'
      ? n.replace(/&PAGE\./g, String(page)).replace(/&PAGES\./g, pages === null ? '' : String(pages))
      : { ...n, children: pageText(n.children, page, pages) },
  );

/** Draw the filled template as a PDF. */
export async function documentPdf(input: DocumentInput): Promise<Buffer> {
  const tree = parseHtml(input.html);
  const stored = await storedImages(input.appId, tree);
  // (sprint 267) a <header> or <footer> at the top level is drawn on every page: twice, the first time to know
  // their heights and the number of pages (&PAGES.)
  const isChrome = (n: El | string, tag: string): n is El => typeof n !== 'string' && n.tag === tag;
  const header = tree.children.find((n) => isChrome(n, 'header')) as El | undefined;
  const footer = tree.children.find((n) => isChrome(n, 'footer')) as El | undefined;
  const base = tree.children.find((n) => isChrome(n, 'pdf')) as El | undefined;
  if (base) return stampPdf(input, base, stored);
  const body = { ...tree, children: tree.children.filter((n) => n !== header && n !== footer) };
  if (!header && !footer) return (await drawDocument(input, body, stored, {})).file;
  let known = await drawDocument(input, body, stored, { header, footer });
  // again while the reserved header and footer change the number of pages (at most twice more)
  for (let pass = 0; pass < 2; pass++) {
    const next = await drawDocument(input, body, stored, { header, footer, known });
    if (next.pages === known.pages || pass === 1) return next.file;
    known = { ...next, headerH: known.headerH, footerH: known.footerH };
  }
  return (await drawDocument(input, body, stored, { header, footer, known })).file;
}

interface Chrome {
  header?: El;
  footer?: El;
  /** what the first pass measured */
  known?: { pages: number; headerH: number; footerH: number };
  /** (sprint 268) only the stamps, each on its page, on pages of these sizes (no margins, footer or page label) */
  overlay?: { sizes: [number, number][]; stamps: Stamp[] };
}
interface Stamp {
  /** 0-based */
  page: number;
  x: number;
  y: number;
  width: number;
  el: El;
}

const MAX_PDF = 10 * 1024 * 1024;

/**
 * (sprint 268) A template's top-level <pdf>: the PDF of its src with its <stamp>s drawn on its pages. pdfkit draws the
 * stamps as the rest of a template (fonts, styles, images) on pages of the PDF's sizes; pdf-lib lays those pages over
 * the PDF's. shortcut: a page with /Rotate gets the stamps in its unrotated coordinates; turn them if a form needs it.
 */
async function stampPdf(input: DocumentInput, el: El, stored: Map<string, Buffer | null>): Promise<Buffer> {
  const src = el.attrs.src ?? '';
  const uri = /^data:application\/pdf;base64,([a-z0-9+/=\s]+)$/i.exec(src);
  const bytes = STORED.test(src) ? (stored.get(src) ?? null) : uri ? Buffer.from(uri[1].replace(/\s+/g, ''), 'base64') : null;
  if (!bytes?.length) throw new TemplateError('<pdf>: src is no PDF (a data:application/pdf;base64,… URI or stored:ITEM:key)');
  if (bytes.length > MAX_PDF) throw new TemplateError('<pdf>: the PDF is larger than 10 MB');
  let pdf: PdfLib;
  try {
    pdf = await PdfLib.load(bytes, { updateMetadata: false });
  } catch (e) {
    // also an encrypted PDF (pdf-lib refuses those unless told to ignore the encryption)
    throw new TemplateError(`<pdf>: the PDF can't be read (${(e as Error).message.split('\n')[0].slice(0, 200)})`);
  }
  const pages = pdf.getPages();
  const boxes = pages.map((p) => p.getMediaBox());
  const stamps: Stamp[] = [];
  for (const s of el.children) {
    if (typeof s === 'string' || s.tag !== 'stamp') continue;
    const at = (s.attrs.page ?? '1').trim().toLowerCase();
    for (const i of at === 'all' ? pages.map((_, i) => i) : at === 'last' ? [pages.length - 1] : [Number(at) - 1]) {
      if (!Number.isInteger(i) || i < 0 || i >= pages.length) throw new TemplateError(`<stamp page="${at.slice(0, 20)}">: the PDF has ${pages.length} page(s)`);
      const x = length(s.attrs.x) ?? 0;
      const bottom = length(s.attrs.bottom); // from the bottom edge: the same place on a page of any height
      stamps.push({ page: i, x, y: bottom !== null ? boxes[i].height - bottom : length(s.attrs.y) ?? 0, width: Math.max(1, length(s.attrs.width) ?? boxes[i].width - x), el: s });
    }
  }
  if (stamps.length) {
    const overlay = await drawDocument(input, el, stored, { overlay: { sizes: boxes.map((b) => [b.width, b.height]), stamps } });
    const used = [...new Set(stamps.map((s) => s.page))];
    const drawn = await pdf.embedPdf(overlay.file, used);
    used.forEach((i, k) => pages[i].drawPage(drawn[k], { x: boxes[i].x, y: boxes[i].y }));
  }
  pdf.setTitle(input.title);
  pdf.setAuthor(input.author);
  return Buffer.from(await pdf.save());
}

async function drawDocument(input: DocumentInput, tree: El, stored: Map<string, Buffer | null>, chrome: Chrome) {
  const { layout } = input;
  const margin = layout.margin_mm * MM;
  const base = Math.max(layout.font_size, 5) * 1.15; // documents read at a slightly larger size than tables
  const [pw, ph] = PAPER[layout.paper] ?? PAPER.A4;
  const landscape = layout.orientation === 'landscape';
  const [pageW, pageH] = landscape ? [ph, pw] : [pw, ph];
  const usable = pageW - 2 * margin;
  const headerH = chrome.known?.headerH ?? 0;
  const footerHeight = chrome.footer ? (chrome.known?.footerH ?? base * 1.6) + 8 : base + 8;
  const top = margin + headerH;
  // (sprint 267) while a page header or footer is drawn, nothing breaks onto a new page
  let fixed = false;
  const bottom = () => (fixed ? Infinity : pageH - margin - footerHeight);
  const info = { Title: input.title, Author: input.author, Creator: 'pgkiln' };
  const { overlay } = chrome;
  const doc = overlay
    ? new PDFDocument({ size: overlay.sizes[0], margin: 0, bufferPages: true, info })
    : new PDFDocument({ size: [pw, ph], layout: landscape ? 'landscape' : 'portrait', margin, bufferPages: true, info });
  // text that runs past the footer goes onto a new page below the header
  const margins = () => {
    doc.page.margins.bottom = margin + footerHeight;
    doc.page.margins.top = top;
  };
  if (!overlay) {
    margins();
    doc.on('pageAdded', margins);
  }
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const finished = new Promise<void>((resolve, reject) => {
    doc.on('end', resolve);
    doc.on('error', reject);
  });

  const font = (bold: boolean, italic: boolean) => {
    if (FONT) return doc.font(bold && FONT_BOLD ? FONT_BOLD : FONT);
    return doc.font(bold ? (italic ? 'Helvetica-BoldOblique' : 'Helvetica-Bold') : italic ? 'Helvetica-Oblique' : 'Helvetica');
  };
  const newPage = () => {
    doc.addPage();
    doc.y = top;
  };
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) newPage();
  };
  const sizeOf = (r: Run, size: number) => r.pt ?? size * r.scale;

  /**
   * Write runs as one paragraph at x with width; continued text keeps the styles inline. (sprint 245, MG-26)
   * pdfkit drops a line break inside continued text, so each line of a <br> is written as its own line.
   */
  const writeRuns = (runs: Run[], x: number, width: number, size: number, align: 'left' | 'center' | 'right', color = layout.text_color, y?: number) => {
    const list = tidy(runs);
    if (!list.length) return;
    const lines: Run[][] = [[]];
    for (const r of list)
      r.text.split('\n').forEach((t, i) => {
        if (i) lines.push([]);
        if (t) lines[lines.length - 1].push({ ...r, text: t });
      });
    let at = y;
    for (const line of lines) {
      const lineTop = at ?? doc.y;
      at = undefined;
      if (!line.length) {
        // an empty line (<br><br>)
        font(false, false).fontSize(size).text(' ', x, lineTop, { width, lineGap: size * 0.15 });
        continue;
      }
      line.forEach((r, i) => {
        font(r.bold, r.italic).fontSize(sizeOf(r, size)).fillColor(r.muted ? '#666666' : r.link ? '#0b57d0' : (r.color ?? color));
        const opts = { continued: i < line.length - 1, underline: r.underline || !!r.link, align, width, link: r.link ?? null, lineGap: size * 0.15 };
        const text = printable(r.text);
        if (i === 0) doc.text(text, x, lineTop, opts);
        else doc.text(text, opts);
      });
    }
  };
  const plain = (runs: Run[]) => tidy(runs).map((r) => r.text).join('');

  /** An image of the template (src="logo" or a PNG/JPEG data: URI) at its width (mm, % of `width`, px) within `width`. */
  const picture = (el: El, width: number) => {
    let data: Buffer | null = null;
    const src = el.attrs.src ?? '';
    if (src === 'logo') data = layout.logo;
    // (sprint 253) a stored file: up to the upload size (a phone's photo), not the 2 MB of a data: URI
    else if (STORED.test(src)) data = stored.get(src) ?? null;
    else {
      const m = /^data:image\/(png|jpe?g);base64,([a-z0-9+/=\s]+)$/i.exec(src);
      if (m) data = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    }
    if (!data || (data.length > MAX_IMAGE && !STORED.test(src))) return null;
    const wAttr = /^(\d+(?:\.\d+)?)(mm|%)?$/.exec(el.attrs.width ?? '');
    const w = Math.max(1, Math.min(wAttr ? (wAttr[2] === '%' ? (Number(wAttr[1]) / 100) * width : wAttr[2] === 'mm' ? Number(wAttr[1]) * MM : Number(wAttr[1]) * 0.75) : layout.logo_width_mm * MM, width));
    try {
      const img = (doc as unknown as { openImage(src: Buffer): { width: number; height: number } }).openImage(data);
      // (sprint 267) height="22mm" with a width: the image at exactly that size, as jsPDF's addImage(x, y, w, h)
      const hAttr = length(el.attrs.height);
      return { img, w, h: hAttr && hAttr > 0 && el.attrs.width ? Math.min(hAttr, 700) : (img.height / img.width) * w };
    } catch {
      // not a PNG/JPEG: left out
      return null;
    }
  };
  const put = (p: Picture, x: number, y: number) =>
    doc.image(p.img as unknown as Buffer, x, y, Math.abs(p.h - (p.img.height / p.img.width) * p.w) > 0.5 ? { width: p.w, height: p.h } : { width: p.w });

  const image = (el: El, x: number, width: number, align: 'left' | 'center' | 'right') => {
    const p = picture(el, width);
    if (!p) return;
    ensure(p.h);
    const ix = align === 'right' ? x + width - p.w : align === 'center' ? x + (width - p.w) / 2 : x;
    put(p, ix, doc.y);
    doc.y += p.h + base * 0.4;
  };

  // (sprint 245, MG-26) text with images in it (a table cell, a paragraph): lines of text and rows of images,
  // one under the other; images next to each other share a row while they fit the width
  type Picture = NonNullable<ReturnType<typeof picture>>;
  type Part = { runs: Run[]; h: number } | { pics: Picture[]; h: number };
  const GAP = 3;
  const partsOf = (runs: Run[], width: number, size: number): Part[] => {
    const parts: Part[] = [];
    let text: Run[] = [];
    const flushText = () => {
      if (tidy(text).length) {
        const bold = text.some((r) => r.bold);
        // (measured at the largest size of the text: a heading in a cell; (sprint 268) and small text at its own size,
        // not the base size, which made a row of 8pt text as tall as if it wrapped at 10pt)
        font(bold, false).fontSize(Math.max(...text.map((r) => sizeOf(r, size))));
        parts.push({ runs: text, h: doc.heightOfString(printable(plain(text)) || ' ', { width, lineGap: size * 0.15 }) });
      }
      text = [];
    };
    for (const r of runs) {
      if (!r.img) {
        text.push(r);
        continue;
      }
      flushText();
      const p = picture(r.img, width);
      if (!p) continue;
      const last = parts[parts.length - 1];
      if (last && 'pics' in last && last.pics.reduce((a, q) => a + q.w + GAP, 0) + p.w <= width) {
        last.pics.push(p);
        last.h = Math.max(last.h, p.h);
      } else parts.push({ pics: [p], h: p.h });
    }
    flushText();
    return parts;
  };
  const partsHeight = (parts: Part[]) => parts.reduce((a, p, i) => a + p.h + (i ? GAP : 0), 0);
  const drawParts = (parts: Part[], x: number, y: number, width: number, size: number, align: 'left' | 'center' | 'right', color: string) => {
    for (const p of parts) {
      if ('runs' in p) writeRuns(p.runs, x, width, size, align, color, y);
      else {
        const total = p.pics.reduce((a, q) => a + q.w, 0) + GAP * (p.pics.length - 1);
        let ix = align === 'right' ? x + width - total : align === 'center' ? x + (width - total) / 2 : x;
        for (const q of p.pics) {
          put(q, ix, y);
          ix += q.w + GAP;
        }
      }
      y += p.h + GAP;
    }
    doc.x = x;
    doc.y = y - (parts.length ? GAP : 0);
  };
  const plainStyle = { bold: false, italic: false, underline: false, muted: false, scale: 1 };
  const hline = (x: number, y: number, width: number, l: Line) => {
    if (l.w > 0) doc.moveTo(x, y).lineTo(x + width, y).lineWidth(l.w).strokeColor(l.color).stroke();
  };

  const table = (el: El, x: number, width: number, inherited: Omit<Run, 'text'> = plainStyle) => {
    const rows: { tr: El | null; cells: El[]; head: boolean }[] = [];
    const collect = (e: El, head: boolean) => {
      for (const c of e.children)
        if (typeof c !== 'string') {
          if (c.tag === 'tr') rows.push({ tr: c, cells: c.children.filter((k): k is El => typeof k !== 'string' && (k.tag === 'td' || k.tag === 'th')), head: head || c.children.every((k) => typeof k === 'string' || k.tag === 'th') });
          else if (c.tag === 'thead') collect(c, true);
          else if (c.tag === 'tbody' || c.tag === 'tfoot') collect(c, false);
        }
    };
    collect(el, false);
    // (sprint 267) <colgroup><col width="30mm">…</colgroup>: the column widths, instead of the first row's
    const cols = el.children.flatMap((c) => (typeof c !== 'string' && c.tag === 'colgroup' ? c.children : [c])).filter((c): c is El => typeof c !== 'string' && c.tag === 'col');
    if (!rows.length) return;
    const lines = !classes(el).has('plain');
    // (sprint 267) border="1": a line around every cell (jsPDF's rect per cell); its value is the width in pt
    const gridW = Number(el.attrs.border) > 0 ? Math.min(Number(el.attrs.border), 5) * 0.57 : 0;
    const ncols = Math.max(...rows.map((r) => r.cells.reduce((n, c) => n + Math.max(1, Math.min(Number(c.attrs.colspan) || 1, 20)), 0)));
    // widths from the first row's width="30%" / "40mm", the rest shared
    const fixedW: (number | null)[] = Array(ncols).fill(null);
    let ci = 0;
    for (const c of cols.length ? cols : rows[0].cells) {
      const m = /^(\d+(?:\.\d+)?)(%|mm)?$/.exec(c.attrs.width ?? '');
      if (m && (Number(c.attrs.colspan) || 1) === 1) fixedW[ci] = m[2] === 'mm' ? Number(m[1]) * MM : (Number(m[1]) / 100) * width;
      ci += Math.max(1, Number(c.attrs.colspan) || 1);
    }
    const fixedTotal = fixedW.reduce<number>((a, w) => a + (w ?? 0), 0);
    const free = fixedW.filter((w) => w === null).length;
    const share = free ? Math.max(width - fixedTotal, 20 * free) / free : 0;
    let widths = fixedW.map((w) => w ?? share);
    const sum = widths.reduce((a, b) => a + b, 0);
    if (sum > width) widths = widths.map((w) => (w * width) / sum);
    const total = widths.reduce((a, b) => a + b, 0);
    const headRows = rows.filter((r, i) => r.head && rows.slice(0, i).every((p) => p.head));

    const layoutRow = (r: (typeof rows)[number]) => {
      let col = 0;
      const tableStyle = withStyle(el, { ...inherited, bold: r.head });
      const rowStyle = r.tr ? withStyle(r.tr, tableStyle) : tableStyle;
      return r.cells.map((c) => {
        const span = Math.max(1, Math.min(Number(c.attrs.colspan) || 1, ncols - col));
        const w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
        const cx = x + widths.slice(0, col).reduce((a, b) => a + b, 0);
        col += span;
        const runs = runsOf(c.children, withStyle(c, { ...rowStyle, bold: c.tag === 'th' || r.head }));
        const align = alignOf(c, 'left');
        // (sprint 245, MG-26) the cell's text and images
        // (sprint 267) style="padding: 2mm" on the cell or its row
        const st = styleOf(c);
        const pad = st.padding ?? (r.tr ? styleOf(r.tr).padding : undefined) ?? PAD;
        const parts = partsOf(runs, w - 2 * pad, base);
        font(c.tag === 'th' || r.head, false).fontSize(base);
        const h = Math.max((parts.length ? partsHeight(parts) : doc.heightOfString(' ', { width: w - 2 * pad, lineGap: base * 0.15 })) + 2 * pad, st.height ?? 0);
        return { parts, cx, w, align, h, st, pad };
      });
    };
    const drawRow = (r: (typeof rows)[number]) => {
      const cells = layoutRow(r);
      const rst = r.tr ? styleOf(r.tr) : {};
      const h = Math.max(base + 2 * PAD, rst.height ?? 0, ...cells.map((c) => c.h));
      // (sprint 267) a row's or a cell's own background wins over the heading colour
      const rowBg = rst.bg ?? (r.head && lines ? layout.heading_color : undefined);
      return {
        h,
        draw: (y: number) => {
          if (rowBg) doc.rect(x, y, total, h).fill(rowBg);
          for (const c of cells) {
            const bg = c.st.bg ?? rowBg;
            if (c.st.bg) doc.rect(c.cx, y, c.w, h).fill(c.st.bg);
            drawParts(c.parts, c.cx + c.pad, y + c.pad, c.w - 2 * c.pad, base, c.align, bg ? textOn(bg, layout.text_color) : layout.text_color);
            if (gridW) doc.rect(c.cx, y, c.w, h).lineWidth(gridW).strokeColor('#000000').stroke();
            if (c.st.border && c.st.border.w > 0) doc.rect(c.cx, y, c.w, h).lineWidth(c.st.border.w).strokeColor(c.st.border.color).stroke();
            if (c.st.borderBottom) hline(c.cx, y + h, c.w, c.st.borderBottom);
            if (c.st.borderTop) hline(c.cx, y, c.w, c.st.borderTop);
          }
          if (rst.borderTop) hline(x, y, total, rst.borderTop);
          if (rst.borderBottom) hline(x, y + h, total, rst.borderBottom);
          else if (lines && !gridW) doc.moveTo(x, y + h).lineTo(x + total, y + h).lineWidth(0.4).strokeColor('#c9ced6').stroke();
        },
      };
    };
    let y = doc.y;
    // (sprint 267) class="keep": the table on a new page when the rest of this one is too short for it
    if (classes(el).has('keep')) {
      const all = rows.reduce((a, r) => a + drawRow(r).h, 0);
      if (y + all > bottom() && top + all <= bottom()) {
        newPage();
        y = doc.y;
      }
    }
    rows.forEach((r) => {
      const row = drawRow(r);
      if (y + row.h > bottom()) {
        newPage();
        y = doc.y;
        // the header rows again on the new page
        if (!headRows.includes(r))
          for (const hr of headRows) {
            const hrow = drawRow(hr);
            hrow.draw(y);
            y += hrow.h;
          }
      }
      row.draw(y);
      y += row.h;
    });
    doc.x = x;
    doc.y = y + base * 0.6;
  };

  const block = (nodes: (El | string)[], x: number, width: number, align: 'left' | 'center' | 'right', inherited: Omit<Run, 'text'> = plainStyle) => {
    /** (sprint 245) a paragraph with images in it: part by part, each on a new page when it doesn't fit */
    const para = (runs: Run[], a: 'left' | 'center' | 'right') => {
      for (const p of partsOf(runs, width, base)) {
        ensure(p.h);
        drawParts([p], x, doc.y, width, base, a, layout.text_color);
        doc.y += GAP;
      }
    };
    /** (sprint 267) a paragraph or heading with a background, a border or lines above or below */
    const boxed = (runs: Run[], size: number, a: 'left' | 'center' | 'right', st: Css) => {
      const pad = st.bg || (st.border && st.border.w > 0) ? PAD : 0;
      const parts = partsOf(runs, width - 2 * pad, size);
      const h = Math.max((parts.length ? partsHeight(parts) : 0) + 2 * pad, st.height ?? 0);
      ensure(h + (st.borderTop?.w ?? 0) + (st.borderBottom?.w ?? 0) + 4);
      if (st.borderTop) {
        hline(x, doc.y, width, st.borderTop);
        doc.y += st.borderTop.w + 2;
      }
      const y = doc.y;
      if (st.bg) doc.rect(x, y, width, h).fill(st.bg);
      if (st.border && st.border.w > 0) doc.rect(x, y, width, h).lineWidth(st.border.w).strokeColor(st.border.color).stroke();
      drawParts(parts, x + pad, y + pad, width - 2 * pad, size, a, st.bg ? textOn(st.bg, layout.text_color) : layout.text_color);
      doc.y = y + h;
      if (st.borderBottom) {
        doc.y += 2;
        hline(x, doc.y, width, st.borderBottom);
        doc.y += st.borderBottom.w;
      }
    };
    let pending: (El | string)[] = [];
    const flush = () => {
      const runs = runsOf(pending, inherited);
      pending = [];
      if (!tidy(runs).length) return;
      ensure(base * 1.4);
      writeRuns(runs, x, width, base, align);
      doc.y += base * 0.5;
    };
    for (const n of nodes) {
      if (typeof n === 'string' || !BLOCK.has(n.tag)) {
        pending.push(n);
        continue;
      }
      flush();
      const c = classes(n);
      if (c.has('page-break')) {
        newPage();
        if (n.tag === 'hr') continue;
      }
      const a = alignOf(n, align);
      const st = styleOf(n);
      const decorated = !!(st.bg || st.border || st.borderTop || st.borderBottom);
      if (st.marginTop) doc.y += st.marginTop;
      switch (n.tag) {
        case 'h1':
        case 'h2':
        case 'h3':
        case 'h4': {
          const size = st.fontSize ?? base * HEADING[n.tag];
          const runs = runsOf(n.children, { ...withStyle(n, { ...inherited, bold: true }), pt: undefined });
          ensure(size * 2.4);
          doc.y += n.tag === 'h1' || st.marginTop !== undefined ? 0 : size * 0.3;
          if (decorated) boxed(runs, size, a, st);
          else writeRuns(runs, x, width, size, a, st.color ?? layout.text_color);
          doc.y += st.marginBottom !== undefined ? 0 : size * 0.35;
          break;
        }
        case 'p': {
          const runs = runsOf(n.children, withStyle(n, { ...inherited, muted: inherited.muted || c.has('muted') }));
          if (decorated) boxed(runs, base, a, st);
          else if (runs.some((r) => r.img)) para(runs, a);
          else {
            ensure(base * 1.4);
            writeRuns(runs, x, width, base, a);
          }
          doc.y += st.marginBottom !== undefined ? 0 : base * 0.6;
          break;
        }
        case 'ul':
        case 'ol': {
          let i = 0;
          for (const li of n.children) {
            if (typeof li === 'string' || li.tag !== 'li') continue;
            i++;
            ensure(base * 1.4);
            const y = doc.y;
            font(false, false).fontSize(base).fillColor(layout.text_color).text(n.tag === 'ol' ? `${i}.` : '•', x + 4, y, { width: 14, align: 'right' });
            doc.y = y;
            const inner = li.children.some((k) => typeof k !== 'string' && BLOCK.has(k.tag));
            if (inner) block(li.children, x + 22, width - 22, a, withStyle(n, inherited));
            else writeRuns(runsOf(li.children, withStyle(n, inherited)), x + 22, width - 22, base, a, layout.text_color, y);
            doc.y += base * 0.25;
          }
          doc.y += base * 0.4;
          break;
        }
        case 'hr': {
          // (sprint 267) style="border-top: 0.5mm solid #000": its width and colour
          const l = st.borderTop ?? st.border ?? { w: 0.6, color: '#c9ced6' };
          ensure(base);
          hline(x, doc.y + 2, width, l);
          doc.y += st.marginBottom !== undefined ? 2 + l.w : base * 0.8;
          break;
        }
        case 'img':
          image(n, x, width, a);
          break;
        case 'table':
          table(n, x, width, inherited);
          break;
        case 'blockquote':
          block(n.children, x + 18, width - 18, a, withStyle(n, inherited));
          break;
        default:
          // div, section, li outside a list, …: their content, in order (and their font-size / color)
          block(n.children, x, width, a, withStyle(n, inherited));
      }
      if (st.marginBottom) doc.y += st.marginBottom;
    }
    flush();
  };

  if (overlay) {
    // (sprint 268) each stamp where it says, nothing breaks onto a new page
    fixed = true;
    for (const size of overlay.sizes.slice(1)) doc.addPage({ size, margin: 0 });
    for (const s of overlay.stamps) {
      doc.switchToPage(s.page);
      doc.y = s.y;
      block(s.el.children, s.x, s.width, alignOf(s.el), withStyle(s.el, plainStyle));
    }
    doc.end();
    await finished;
    return { file: Buffer.concat(chunks), pages: overlay.sizes.length, headerH: 0, footerH: 0 };
  }

  doc.y = top;
  block(tree.children, margin, usable, 'left');

  // the page header and footer on every page: a <header> / <footer> of the template, or the layout's footer text
  // and "page n of m"
  const range = doc.bufferedPageRange();
  let headerMeasured = 0;
  let footerMeasured = 0;
  fixed = true;
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    const saved = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    if (chrome.header) {
      doc.y = margin;
      block(pageText(chrome.header.children, i + 1, chrome.known?.pages ?? null), margin, usable, 'left');
      headerMeasured = Math.max(headerMeasured, doc.y - margin);
    }
    if (chrome.footer) {
      const fy = pageH - margin - footerHeight + 8;
      doc.y = fy;
      block(pageText(chrome.footer.children, i + 1, chrome.known?.pages ?? range.count), margin, usable, 'left');
      footerMeasured = Math.max(footerMeasured, doc.y - fy);
    } else {
      font(false, false).fontSize(Math.max(layout.font_size - 1, 5)).fillColor('#777777');
      const fy = pageH - margin - footerHeight + 8;
      doc.text(printable(input.footer.replace(/\s*\n\s*/g, ' ')), margin, fy, { width: usable * 0.7, lineBreak: false, ellipsis: true });
      doc.text(input.pageLabel(i + 1, range.count), margin + usable * 0.7, fy, { width: usable * 0.3, align: 'right', lineBreak: false });
    }
    doc.page.margins.bottom = saved;
  }
  doc.end();
  await finished;
  return { file: Buffer.concat(chunks), pages: range.count, headerH: headerMeasured, footerH: footerMeasured };
}


// ------------------------------------------------------------------ in an application

export interface DocumentTemplate {
  id: number;
  name: string;
  description: string | null;
  query: string;
  template: string;
  layout: string | null;
  filename: string | null;
  authz: string | null;
}

const MAX_ROWS = Number(process.env.DOCUMENT_MAX_ROWS ?? 10_000);

/** (sprint 245, MG-26) the names the data of every template has besides its query's columns */
export const DOCUMENT_BUILT_INS = ['rows', 'APP_USER', 'APP_NAME', 'TODAY', 'NOW'] as const;

/**
 * (sprint 245, MG-26) The query columns that take the place of a built-in name (exactly that name: tags are
 * case-sensitive), each with what the template then gets: a column wins over APP_USER, APP_NAME, TODAY and NOW;
 * "rows" stays the list of all rows, so a column of that name is never seen.
 */
export function shadowedBuiltIns(columns: string[]): string[] {
  return DOCUMENT_BUILT_INS.filter((b) => columns.includes(b)).map((b) =>
    b === 'rows'
      ? 'The query has a column "rows": {{rows}} is the list of all rows, so the column is never seen. Rename it (e.g. "rows_" or "row_count").'
      : `The query has a column "${b}": {{${b}}} is that column, not the built-in ${b}. Rename the column, or leave it out to use the built-in.`);
}

/** The data of a template: its query's first row at the top level, all rows as "rows", plus built-ins. */
export async function documentData(c: { query: (q: { text: string }) => Promise<{ rows: Record<string, unknown>[] }> }, sql: string, builtIns: Record<string, string>) {
  const res = await c.query({ text: `select * from (\n${sql}\n) "__d" limit ${MAX_ROWS}` });
  return { ...builtIns, ...(res.rows[0] ?? {}), rows: res.rows };
}

/** A file name from the template's pattern (or name): letters, digits, - and _ only. */
export const documentFilename = (pattern: string) => `${pattern.replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 100) || 'document'}.pdf`;
