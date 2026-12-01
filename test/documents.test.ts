// Document templates: the template language, the HTML subset, the PDF and
// the download from a page (the HR sample's employee sheet).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import '../src/env.ts';
import { buildApp } from '../src/app.ts';
import { closePools, owner } from '../src/db.ts';
import { documentFilename, documentPdf, fillTemplate, parseHtml, styleOf, TemplateError, templateProblem } from '../src/runtime/document.ts';
import { BUILT_IN } from '../src/runtime/pdf.ts';
import { Browser, pdfText } from './helpers.ts';

let app: FastifyInstance;
let appId: number;

before(async () => {
  app = await buildApp({ logger: false });
  appId = (await owner.one(`select id from meta.app where alias = 'hr'`)).id;
});

after(async () => {
  await owner.query(`delete from meta.document_template where app_id = $1 and name like 'TEST_%'`, [appId]);
  await owner.query(`update meta.document_template set authz = null where app_id = $1 and name = 'EMPLOYEE_SHEET'`, [appId]);
  await app.close();
  await closePools();
});

/** The words of a PDF's text, so kerning splits don't matter. */
const words = (pdf: Buffer) => pdfText(pdf).replace(/\s+/g, ' ');

describe('template language', () => {
  test('values, paths, lists, objects, flags and escaping', () => {
    const data = {
      name: '<b>Ann & "Bob"</b>', zero: 0, list: [{ n: 'a' }, { n: 'b' }], empty: [], obj: { city: 'Delft' }, flag: true, tags: ['x', 'y'],
    };
    assert.equal(fillTemplate('{{name}}', data), '&lt;b&gt;Ann &amp; &quot;Bob&quot;&lt;/b&gt;');
    assert.equal(fillTemplate('{{#list}}[{{@index}}:{{n}}]{{/list}}', data), '[1:a][2:b]');
    assert.equal(fillTemplate('{{#empty}}x{{/empty}}{{^empty}}none{{/empty}}', data), 'none');
    assert.equal(fillTemplate('{{obj.city}} {{#obj}}{{city}}{{/obj}}', data), 'Delft Delft');
    assert.equal(fillTemplate('{{#flag}}yes{{/flag}}{{#zero}}no{{/zero}}{{^zero}}zero{{/zero}}', data), 'yeszero');
    assert.equal(fillTemplate('{{#tags}}{{.}};{{/tags}}', data), 'x;y;');
    assert.equal(fillTemplate('{{#list}}{{name}}{{/list}}', { ...data, name: 'outer' }).length > 0, true, 'outer values stay visible in a list');
    assert.equal(fillTemplate('{{missing}}|{{! comment }}|', data), '||');
  });

  test('filters', () => {
    assert.equal(fillTemplate('{{v|number:2}}', { v: '1234.5' }, { lang: 'en' }), '1,234.50');
    assert.equal(fillTemplate('{{v|number:2}}', { v: 1234.5 }, { lang: 'nl' }), '1.234,50');
    assert.equal(fillTemplate('{{v|number}}', { v: 'abc' }), 'abc');
    assert.equal(fillTemplate('{{d|date}}', { d: '2026-10-01' }, { fmt: (v) => `D:${v}` }), 'D:2026-10-01');
    assert.equal(fillTemplate('{{d|date}}', { d: '2026-10-01T12:00:00Z' }), '2026-10-01');
    assert.equal(fillTemplate('{{v|upper}} {{w|default:-}} {{w|default:n/a|upper}}', { v: 'ab', w: null }), 'AB - N/A');
  });

  test('mistakes are reported with their position', () => {
    for (const [tpl, re] of [
      ['{{#a}}x', /not closed/], ['{{#a}}x{{/b}}', /closes \{\{#a\}\}/], ['{{/a}}', /closes nothing/], ['{{a', /not closed with \}\}/],
      ['{{a|bogus}}', /Unknown filter "bogus"/], ['{{{a}}}', /Unescaped output/], ['{{&a}}', /Unescaped output/], ['{{}}', /empty tag/],
    ] as const) {
      assert.throws(() => fillTemplate(tpl, { a: 1 }), TemplateError, tpl);
      assert.match(templateProblem(tpl) ?? '', re, tpl);
    }
    assert.equal(templateProblem('<p>{{#a}}{{b|number:2}}{{/a}}</p>'), null);
  });

  test('the HTML parser is tolerant and decodes entities', () => {
    const root = parseHtml('<p>a &amp; b&nbsp;&#169;<br>c<b>d</p><table><tr><td width="30%">x</td></table><!-- skip -->');
    const p = root.children[0] as any;
    assert.equal(p.tag, 'p');
    assert.equal(p.children[0], 'a & b ©');
    assert.equal(p.children[1].tag, 'br');
    assert.equal((root.children[1] as any).children[0].children[0].attrs.width, '30%');
    assert.equal(root.children.length, 2);
  });

  test('file names are safe', () => {
    assert.equal(documentFilename('employee-7788'), 'employee-7788.pdf');
    assert.equal(documentFilename('../../etc/passwd'), 'etc_passwd.pdf');
    assert.equal(documentFilename('Rapport 2026 é.pdf'), 'Rapport_2026_é.pdf');
    assert.equal(documentFilename('///'), 'document.pdf');
  });
});

describe('PDF', () => {
  test('headings, paragraphs, lists, tables over several pages with repeated headers, page breaks', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => `<tr><td>Row ${i + 1}</td><td align="right">${i * 10}</td></tr>`).join('');
    const html = `<h1>Title</h1><p>Some <b>bold</b> and <i>italic</i> text, <a href="https://example.org">a link</a>.</p>
      <ul><li>first</li><li>second</li></ul><ol><li>one</li></ol>
      <table><thead><tr><th width="70%">Name</th><th align="right">Value</th></tr></thead>${rows}</table>
      <div class="page-break"></div><p class="muted">Last page</p><img src="logo"><img src="https://evil.example/x.png">`;
    const pdf = await documentPdf({ html, layout: BUILT_IN, title: 'T', author: 'me', footer: 'Footer text', pageLabel: (p, n) => `Page ${p} of ${n}` });
    const text = words(pdf);
    for (const w of ['Title', 'bold', 'italic', 'first', 'second', 'Row 1', 'Row 120', 'Last page', 'Footer text']) assert.match(text, new RegExp(w), w);
    const pages = Number(/Page \d+ of (\d+)/.exec(text)![1]);
    assert.ok(pages >= 3, `the table runs over pages and the page break adds one (${pages})`);
    assert.ok((text.match(/Name/g) ?? []).length >= pages - 1, 'the table header repeats on every page it runs over');
    assert.doesNotMatch(pdf.toString('latin1'), /evil\.example/, 'no remote images');
  });

  // (sprint 267) a page header and footer, inline styles, column widths, tables kept on one page
  test('a <header> and <footer> on every page with &PAGE. and &PAGES., replacing the layout footer', async () => {
    const rows = Array.from({ length: 150 }, (_, i) => `<tr><td>Line ${i + 1}</td></tr>`).join('');
    const html = `<header><p align="right">Sheet &PAGE.</p><hr style="border-top: 0.5mm solid #000"></header>
      <table class="plain">${rows}</table>
      <footer><p align="right" style="font-size: 8pt">Pagina &PAGE. van &PAGES.</p></footer>`;
    const pdf = await documentPdf({ html, layout: BUILT_IN, title: 'T', author: 'me', footer: 'Layout footer', pageLabel: (p, n) => `Page ${p} of ${n}` });
    const text = words(pdf);
    const pages = (text.match(/Pagina \d+ van/g) ?? []).length;
    assert.ok(pages >= 3, `the rows run over pages (${pages})`);
    for (let p = 1; p <= pages; p++) {
      assert.match(text, new RegExp(`Sheet ${p}(?!\\d)`), `the header on page ${p}`);
      assert.match(text, new RegExp(`Pagina ${p} van ${pages}(?!\\d)`), `the footer on page ${p} knows the number of pages`);
    }
    assert.doesNotMatch(text, /Layout footer|Page 1 of/, 'the template footer replaces the layout footer and page label');
    assert.match(text, /Line 150/);
  });

  test('inline styles: sizes, colours, backgrounds, borders, margins, padding, heights; anything else ignored', () => {
    const el = (style: string, extra: Record<string, string> = {}) => ({ tag: 'td', attrs: { style, ...extra }, children: [] });
    const mm = 72 / 25.4;
    assert.deepEqual(styleOf(el('font-size: 14pt; color: #0066cc; background-color: #e6e6e6')), { fontSize: 14, color: '#0066cc', bg: '#e6e6e6' });
    const b = styleOf(el('border: 0.5mm solid #000000; border-bottom: none; margin-top: -4mm; padding: 2mm; height: 35mm'));
    assert.ok(Math.abs(b.border!.w - 0.5 * mm) < 1e-9 && b.border!.color === '#000000');
    assert.equal(b.borderBottom!.w, 0);
    assert.ok(Math.abs(b.marginTop! + 4 * mm) < 1e-9 && Math.abs(b.padding! - 2 * mm) < 1e-9 && Math.abs(b.height! - 35 * mm) < 1e-9);
    assert.equal(styleOf(el('', { height: '8mm' })).height! > 0, true, 'the height attribute too');
    assert.deepEqual(styleOf(el('font-size: 900pt; color: red; background: url(x); position: absolute; height: -3mm')), {},
      'out of range sizes, colour names, urls and unknown properties are ignored');
    assert.equal(styleOf(el('margin-top: 99999mm')).marginTop, 400, 'margins are clamped');
  });

  test('styled blocks and tables, <colgroup> widths, class="keep", border="1" and fixed image sizes draw', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
    const filler = Array.from({ length: 52 }, (_, i) => `<p>Filler ${i}</p>`).join('');
    const html = `<div style="font-size: 11pt"><h3 style="font-size: 13pt; border-bottom: 0.4mm solid #b4b4b4">Section</h3>
      <p style="background-color: #0066cc; color: #ffffff; margin-bottom: 1mm"><b>BLUE BAR</b></p>
      <table class="plain"><colgroup><col width="30mm"><col></colgroup>
        <tr style="background-color: #e6e6e6; padding: 2pt"><td>Label</td><td>Value</td></tr>
        <tr style="border-bottom: 0.2mm solid #d2d2d2; height: 14mm"><td>Row</td><td><img src="${png}" width="40mm" height="10mm"></td></tr></table>
      <table border="1"><tr><td>Grid</td><td>Cells</td></tr></table></div>${filler}
      <table class="plain keep"><tr><td>Sign here</td></tr><tr><td style="border: 0.57pt solid #000; height: 35mm"></td></tr></table>`;
    const pdf = await documentPdf({ html, layout: BUILT_IN, title: 'T', author: 'me', footer: 'F', pageLabel: (p, n) => `Page ${p} of ${n}` });
    const text = words(pdf);
    for (const w of ['Section', 'BLUE BAR', 'Label', 'Value', 'Grid', 'Cells', 'Filler 51', 'Sign here']) assert.match(text, new RegExp(w), w);
    const lastPage = text.slice(text.lastIndexOf('Filler'));
    assert.match(lastPage, /Sign here/, 'the kept table follows the filler');
    assert.ok(text.indexOf('Sign here') > text.indexOf('Page 1 of'), 'class="keep" moved the signature table to the next page');
  });
});

describe('download from a page', () => {
  /** A browser on the employee form of 7788 (opened through the report's checksummed link). */
  async function onEmployee(user: string) {
    const b = new Browser(app);
    await b.login(user);
    const list = (await b.get('/a/hr/2')).body;
    const href = /href="(\/a\/hr\/3\?[^"]*P3_EMPNO=7788[^"]*)"/.exec(list)![1].replace(/&amp;/g, '&');
    return { b, form: (await b.get(href)).body };
  }

  test('the Print button downloads the employee sheet, filled with the page\'s values', async () => {
    const { b, form } = await onEmployee('king');
    assert.match(form, /<a class="btn" data-button="PRINT" href="\/a\/hr\/3\?doc=EMPLOYEE_SHEET" download>Print<\/a>/);
    const res = await b.get('/a/hr/3?doc=EMPLOYEE_SHEET');
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-type'], 'application/pdf');
    assert.equal(res.headers['content-disposition'], 'attachment; filename="employee-7788.pdf"');
    const text = words(res.rawPayload);
    assert.match(text, /Scott/);
    assert.match(text, /Analyst/);
    assert.match(text, /3,000\.00/);
    assert.match(text, /printed on .* by king/);
  });

  test('item values in the URL need their checksum; unknown and unauthorized templates are refused', async () => {
    const { b } = await onEmployee('king');
    assert.equal((await b.get('/a/hr/3?P3_EMPNO=7839&doc=EMPLOYEE_SHEET')).statusCode, 403, 'no checksum');
    assert.equal((await b.get('/a/hr/3?doc=NO_SUCH')).statusCode, 403);
    await owner.query(`update meta.document_template set authz = 'NO_SUCH_SCHEME' where app_id = $1 and name = 'EMPLOYEE_SHEET'`, [appId]);
    assert.equal((await b.get('/a/hr/3?doc=EMPLOYEE_SHEET')).statusCode, 403, 'authorization');
    await owner.query(`update meta.document_template set authz = null where app_id = $1 and name = 'EMPLOYEE_SHEET'`, [appId]);
  });

  test('the query runs as the app role: it cannot read what the app cannot', async () => {
    await owner.query(
      `insert into meta.document_template (app_id, name, query, template) values ($1, 'TEST_SECRET', 'select password_hash from meta.account', '{{password_hash}}')`,
      [appId],
    );
    const { b } = await onEmployee('king');
    const res = await b.get('/a/hr/3?doc=TEST_SECRET');
    assert.notEqual(res.statusCode, 200);
    assert.doesNotMatch(res.body, /\$2[aby]\$/);
  });
});

describe('builder', () => {
  test('a broken template is not saved; the preview renders as the app role', async () => {
    const dev = new Browser(app);
    await dev.get('/builder/login');
    await dev.submit('/builder/login', { username: 'admin', password: 'admin' });
    await dev.get(`/builder/apps/${appId}/shared?new=document_template`);
    const bad = await dev.submit(`/builder/apps/${appId}/shared/document_template`, { name: 'TEST_BAD', query: 'select 1 as x', template: '{{#x}}open' });
    assert.equal(bad.statusCode, 303);
    assert.equal(await owner.one(`select 1 from meta.document_template where name = 'TEST_BAD'`), undefined);
    const t = await owner.one(`select id from meta.document_template where app_id = $1 and name = 'EMPLOYEE_SHEET'`, [appId]);
    const page = (await dev.get(`/builder/apps/${appId}/shared?c=document_template-${t.id}`)).body;
    assert.match(page, /Preview PDF/);
    assert.match(page, /P3_EMPNO=/, 'the binds of the query are offered');
    assert.match(page, /Used in \(1\)/, 'the Print button');
    const pdf = await dev.get(`/builder/apps/${appId}/documents/${t.id}/preview?binds=${encodeURIComponent('P3_EMPNO=7839')}`);
    assert.equal(pdf.statusCode, 200);
    assert.match(words(pdf.rawPayload), /King/);
    await owner.query(`insert into meta.document_template (app_id, name, query, template) values ($1, 'TEST_DENIED', 'select password_hash from meta.account', 'x')`, [appId]);
    const denied = await owner.one(`select id from meta.document_template where name = 'TEST_DENIED'`);
    const res = await dev.get(`/builder/apps/${appId}/documents/${denied.id}/preview`);
    assert.equal(res.statusCode, 422);
    assert.match(res.body, /permission denied/);
    assert.equal((await new Browser(app).get(`/builder/apps/${appId}/documents/${t.id}/preview`)).statusCode, 302, 'developers only');
  });
});
