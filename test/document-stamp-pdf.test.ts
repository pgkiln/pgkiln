// (sprint 268) Document templates that draw on an existing PDF: a top-level <pdf src> with <stamp page x y width>
// elements, drawn by pdfkit like the rest of a template and laid over the PDF's pages with pdf-lib.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { inflateSync } from 'node:zlib';
import '../src/env.ts';
import { buildApp } from '../src/app.ts';
import { closePools, owner } from '../src/db.ts';
import { documentPdf, TemplateError } from '../src/runtime/document.ts';
import { BUILT_IN } from '../src/runtime/pdf.ts';
import { Browser, pdfText } from './helpers.ts';

let app: FastifyInstance;

before(async () => {
  app = await buildApp({ logger: false });
});

after(async () => {
  await owner.query(`delete from hr.emp_document where filename like 't268-%'`);
  await app.close();
  await closePools();
});

const words = (pdf: Buffer | Uint8Array) => pdfText(Buffer.from(pdf)).replace(/\s+/g, ' ');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const draw = (html: string) => documentPdf({ html, layout: { ...BUILT_IN }, title: 'Stamped', author: 'king', footer: 'f', pageLabel: () => 'p' });

/** A PDF of two A4 pages with text of their own (made by pdfkit through a template). */
async function basePdf() {
  return draw('<p>BASE ONE</p><div class="page-break"></div><p>BASE TWO</p>');
}
const src = (pdf: Buffer) => `data:application/pdf;base64,${pdf.toString('base64')}`;

/** The y (from the bottom) of the first text line that is exactly `text`. */
const yOf = (pdf: Buffer, text: string) => {
  const raw = pdf.toString('latin1');
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const start = m.index! + m[0].length;
    let content: string;
    try {
      content = inflateSync(pdf.subarray(start, raw.indexOf('endstream', start))).toString('latin1');
    } catch {
      continue;
    }
    let y = NaN;
    for (const line of content.split('\n')) {
      const tm = /^1 0 0 1 [\d.-]+ ([\d.-]+) Tm$/.exec(line);
      if (tm) y = Number(tm[1]);
      if (/TJ$/.test(line) && [...line.matchAll(/<([0-9a-f]+)>/gi)].map((s) => Buffer.from(s[1], 'hex').toString('latin1')).join('') === text) return y;
    }
  }
  return NaN;
};

describe('<pdf> with <stamp>', () => {
  test('stamps are drawn on their pages; the PDF keeps its pages, sizes and content', async () => {
    const base = await basePdf();
    const out = await draw(`<p>not drawn</p><pdf src="${src(base)}">
      <stamp page="2" x="70mm" y="20mm" style="font-size: 12pt; color: #000066">Ann Smith</stamp>
      <stamp page="2" x="120mm" y="150mm"><img src="${PNG}" width="30mm" height="10mm"></stamp>
      <stamp page="all" x="10mm" y="5mm"><b>COPY</b></stamp>
      <stamp page="last" x="10mm" bottom="17mm">LAST PAGE</stamp></pdf>`);
    const before = await PDFDocument.load(base);
    const pdf = await PDFDocument.load(out);
    assert.equal(pdf.getPageCount(), before.getPageCount());
    assert.deepEqual(pdf.getPages().map((p) => p.getSize()), before.getPages().map((p) => p.getSize()));
    assert.equal(pdf.getTitle(), 'Stamped');
    const text = words(out);
    assert.match(text, /BASE ONE/);
    assert.match(text, /BASE TWO/);
    assert.match(text, /Ann Smith/);
    assert.match(text, /COPY/);
    assert.match(text, /BASE TWO.*LAST PAGE|LAST PAGE.*BASE TWO/s, 'page="last": on page 2');
    const last = yOf(out, 'LAST PAGE');
    assert.ok(last > 30 && last < 17 * 72 / 25.4, `bottom="17mm": just under 17 mm from the bottom edge (${last})`);
    assert.doesNotMatch(text, /not drawn/, 'only the <pdf> is drawn');
    assert.match(out.toString('latin1'), /\/Subtype \/Image/, 'the image');
  });

  test('without stamps the PDF comes back as it was', async () => {
    const out = await draw(`<pdf src="${src(await basePdf())}"></pdf>`);
    assert.match(words(out), /BASE ONE.*BASE TWO/);
  });

  test('a missing, broken or too short PDF, or a page it doesn\'t have, is a template error', async () => {
    const base = await basePdf();
    for (const [html, msg] of [
      ['<pdf src=""></pdf>', /src is no PDF/],
      ['<pdf src="https://example.com/a.pdf"></pdf>', /src is no PDF/],
      ['<pdf src="data:application/pdf;base64,AAAA"></pdf>', /can't be read/],
      [`<pdf src="${src(base)}"><stamp page="3">x</stamp></pdf>`, /page="3".*2 page/],
      [`<pdf src="${src(base)}"><stamp page="0">x</stamp></pdf>`, /page="0"/],
      [`<pdf src="${src(base)}"><stamp page="two">x</stamp></pdf>`, /page="two"/],
    ] as const)
      await assert.rejects(draw(html), (e: Error) => e instanceof TemplateError && msg.test(e.message), html.slice(0, 60));
  });

  test('a PDF larger than 10 MB is refused', async () => {
    const big = `data:application/pdf;base64,${Buffer.alloc(10 * 1024 * 1024 + 3).toString('base64')}`;
    await assert.rejects(draw(`<pdf src="${big}"></pdf>`), /larger than 10 MB/);
  });
});

describe('HR: Stamped copy', () => {
  test('the newest PDF among the employee\'s documents, with COPY on every page and who printed it', async () => {
    const base = await basePdf();
    await owner.query(`insert into hr.emp_document (empno, filename, mime_type, content, uploaded_at) values (7788, 't268-record.pdf', 'application/pdf', $1, now() + interval '1 day')`, [base]);
    const b = new Browser(app);
    await b.login('king');
    const list = (await b.get('/a/hr/2')).body;
    const href = /href="(\/a\/hr\/3\?[^"]*P3_EMPNO=7788[^"]*)"/.exec(list)![1].replace(/&amp;/g, '&');
    const form = (await b.get(href)).body;
    assert.match(form, /data-button="STAMPED_COPY" href="\/a\/hr\/3\?doc=EMPLOYEE_RECORD_COPY"/);
    const res = await b.get('/a/hr/3?doc=EMPLOYEE_RECORD_COPY');
    assert.equal(res.statusCode, 200, res.body.slice(0, 300));
    assert.equal(res.headers['content-type'], 'application/pdf');
    assert.equal(res.headers['content-disposition'], 'attachment; filename="employee-copy-7788.pdf"');
    const pdf = await PDFDocument.load(res.rawPayload);
    assert.equal(pdf.getPageCount(), 2);
    const text = words(res.rawPayload);
    assert.match(text, /BASE ONE.*BASE TWO/s);
    assert.ok((text.match(/COPY/g) ?? []).length >= 2, 'COPY on both pages');
    assert.match(text, /Copy of t268-record\.pdf/);
    assert.match(text, /by king/);
  });
});

describe('small text in a table cell (sprint 268)', () => {
  // 8pt text that fits on one line in 60mm but would wrap at the 10pt base size: the row is one 8pt line high
  test('is measured at its own size, so its row is not as tall as if it wrapped at the base size', async () => {
    const row = (label: string) => draw(`<table class="plain"><colgroup><col width="60mm"><col></colgroup>
      <tr style="font-size: 8pt"><td>${label}</td><td></td></tr></table><p>AFTER</p>`);
    const short = yOf(await row('Kort'), 'AFTER');
    const long = yOf(await row('Onvoldoende gekwalificeerd personeel'), 'AFTER');
    assert.ok(Number.isFinite(short) && Number.isFinite(long), `${short} ${long}`);
    assert.equal(long, short, `same height as a short label (${short} ${long})`);
  });
});
