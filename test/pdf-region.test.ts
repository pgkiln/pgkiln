// (sprint 270) The PDF viewer region (type pdf): its checks, its markup (the PDF's address on this server only, pdf.js
// from public/vendor/pdfjs), the page's CSP, the empty case, and HR part 129 (page 3's newest PDF through page 79).
// The drawing itself is tested in a real browser: test/e2e/pdf-viewer-270.test.ts.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import '../src/env.ts';
import { buildApp } from '../src/app.ts';
import { closePools, owner } from '../src/db.ts';
import { PDFJS_VERSION, pdfRegionProblems } from '../src/runtime/pdf-region.ts';
import { documentPdf } from '../src/runtime/document.ts';
import { BUILT_IN } from '../src/runtime/pdf.ts';
import { Browser } from './helpers.ts';

let app: FastifyInstance;
const ALIAS = 't-pdf270';

before(async () => {
  app = await buildApp({ logger: false });
  await owner.query(`delete from meta.app where alias = $1`, [ALIAS]);
  const appId = (await owner.one(`insert into meta.app (alias, name, authentication, db_role) values ($1, 'PDF', 'none', 'hr_app') returning id`, [ALIAS])).id;
  const pid = (await owner.one(`insert into meta.page (app_id, page_no, name, requires_auth, protection) values ($1, 1, 'Viewer', false, 'unrestricted') returning id`, [appId])).id;
  await owner.query(`insert into meta.item (page_id, seq, name, type) values ($1, 1, 'P1_DOC', 'hidden')`, [pid]);
  await owner.query(`insert into meta.region (page_id, seq, title, type, source, config) values
      ($1, 10, 'Path', 'pdf', '/a/${ALIAS}/2?P2_DOC=&P1_DOC.', '{"height": 500}'),
      ($1, 20, 'Query', 'pdf', 'select ''/a/${ALIAS}/2?x='' || 1', '{}'),
      ($1, 30, 'Nothing', 'pdf', 'select null', '{}'),
      ($1, 40, 'Elsewhere', 'pdf', 'select ''https://evil.example/x.pdf''', '{}'),
      ($1, 50, 'Protocol relative', 'pdf', 'select ''//evil.example/x.pdf''', '{}')`, [pid]);
});

after(async () => {
  await owner.query(`delete from meta.app where alias = $1`, [ALIAS]);
  await owner.query(`delete from hr.emp_document where filename like 't270-%'`);
  await app.close();
  await closePools();
});

const regionHtml = (body: string, title: string) => {
  const i = body.indexOf(`>${title}<`);
  assert.ok(i > 0, title);
  return body.slice(i, body.indexOf('</section>', i));
};

describe('PDF viewer region (sprint 270)', () => {
  test('checks: a path on this server or a SELECT; height 200–4000', () => {
    assert.deepEqual(pdfRegionProblems('/a/hr/79?P79_ID=&P3_ID.', { height: 600 }), []);
    assert.deepEqual(pdfRegionProblems(' select meta.page_url(79)', {}), []);
    assert.match(pdfRegionProblems('', {})[0], /needs a source/);
    for (const s of ['https://evil.example/a.pdf', '//evil.example/a.pdf', '/\\evil.example', 'a.pdf']) assert.match(pdfRegionProblems(s, {})[0], /path starting with \//, s);
    assert.match(pdfRegionProblems('/a/x', { height: 50 })[0], /height/);
  });

  test('markup: the address (substitutions encoded), the bundled pdf.js; no row says so; another site is refused; the CSP allows its WebAssembly', async () => {
    const b = new Browser(app);
    const res = await b.get(`/a/${ALIAS}/1?P1_DOC=${encodeURIComponent('7&x=<y>')}`);
    assert.equal(res.statusCode, 200);
    const path = regionHtml(res.body, 'Path');
    assert.match(path, new RegExp(`data-pdf-viewer="/a/${ALIAS}/2\\?P2_DOC=7%26x%3D%3Cy%3E"`));
    assert.match(path, new RegExp(`data-pdfjs="/static/vendor/pdfjs/pdf.min.mjs\\?v=${PDFJS_VERSION.replace(/\./g, '\\.')}"`));
    assert.match(path, /data-pdf-zoom="1"/);
    assert.match(regionHtml(res.body, 'Query'), new RegExp(`data-pdf-viewer="/a/${ALIAS}/2\\?x=1"`));
    assert.match(regionHtml(res.body, 'Nothing'), /There is no document to show/);
    for (const t of ['Elsewhere', 'Protocol relative']) {
      assert.match(regionHtml(res.body, t), /not valid/, t);
      assert.doesNotMatch(regionHtml(res.body, t), /evil/, t);
    }
    assert.match(String(res.headers['content-security-policy']), /script-src 'self' 'wasm-unsafe-eval'/);
    for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs', 'wasm/openjpeg.wasm', 'standard_fonts/FoxitFixed.pfb']) {
      const s = await app.inject({ url: `/static/vendor/pdfjs/${f}` });
      assert.equal(s.statusCode, 200, f);
    }
    assert.match(String((await app.inject({ url: '/static/vendor/pdfjs/pdf.min.mjs' })).headers['content-type']), /javascript/);
  });

  test('HR part 129: page 3 shows the employee\'s newest PDF through page 79; without one the region is not shown', async () => {
    const pdf = await documentPdf({ html: '<p>T270</p>', layout: { ...BUILT_IN }, title: 't', author: 'a', footer: 'f', pageLabel: () => 'p' });
    const b = new Browser(app);
    await b.login('king');
    const list = (await b.get('/a/hr/2')).body;
    const href = (empno: number) => /href="(\/a\/hr\/3\?[^"]*)"/.exec(list.slice(list.indexOf(`P3_EMPNO=${empno}`) - 200))![1].replace(/&amp;/g, '&');
    const without = (await b.get(href(7839))).body;
    if (!(await owner.one(`select count(*)::int as n from hr.emp_document where empno = 7839 and mime_type = 'application/pdf'`)).n)
      assert.doesNotMatch(without, /data-pdf-viewer/);
    await owner.query(`insert into hr.emp_document (empno, filename, mime_type, content, uploaded_at) values (7788, 't270-newest.pdf', 'application/pdf', $1, now() + interval '2 days')`, [pdf]);
    const form = (await b.get(href(7788))).body;
    const m = /data-pdf-viewer="([^"]+)"/.exec(form);
    assert.ok(m, 'the viewer');
    const url = m![1].replace(/&amp;/g, '&');
    assert.match(url, /^\/a\/hr\/79\?/);
    const file = await b.get(url);
    assert.equal(file.statusCode, 200);
    assert.equal(file.headers['content-type'], 'application/pdf');
    assert.ok(Buffer.from(file.rawPayload).equals(pdf), 'the newest PDF');
  });
});
