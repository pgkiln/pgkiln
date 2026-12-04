// Sprint 270 in a real browser: a PDF viewer region on a phone (390 px, as Android Chrome, which shows no PDF inside a
// page) draws every page of the PDF onto canvases with the bundled pdf.js, fitted to the width, inside the page's CSP;
// zoom makes the pages wider; a SELECT that finds no document says so.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import '../../src/env.ts';
import { buildApp } from '../../src/app.ts';
import { closePools, owner } from '../../src/db.ts';
import { documentPdf } from '../../src/runtime/document.ts';
import { BUILT_IN } from '../../src/runtime/pdf.ts';

let base = '';
let browser: Browser;
let close: () => Promise<void>;
const alias = 'pdf-e2e-270';
const ROLE = 'pgkiln_e2e270_pdf';

before(async () => {
  const app = await buildApp({ logger: false });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
  await owner.query(`delete from meta.app where alias = $1`, [alias]);
  await owner.query(`drop role if exists ${ROLE}`);
  await owner.query(`create role ${ROLE} nologin`);
  await owner.query(`grant ${ROLE} to pgkiln_runtime`);
  const pdf = await documentPdf({ html: '<h1>PAGE ONE</h1><div class="page-break"></div><h1>PAGE TWO</h1>', layout: { ...BUILT_IN }, title: 't', author: 'a', footer: 'f', pageLabel: () => 'p' });
  const appId = (await owner.one(`insert into meta.app (alias, name, authentication, db_role) values ($1, 'PDF', 'none', $2) returning id`, [alias, ROLE])).id;
  const p1 = (await owner.one(`insert into meta.page (app_id, page_no, name, requires_auth, protection) values ($1, 1, 'Viewer', false, 'unrestricted') returning id`, [appId])).id;
  await owner.query(`insert into meta.region (page_id, seq, title, type, source, config) values
      ($1, 1, 'Document', 'pdf', $2, '{"height": 700}'),
      ($1, 2, 'None', 'pdf', 'select null::text', '{}')`, [p1, `/a/${alias}/2`]);
  const p2 = (await owner.one(`insert into meta.page (app_id, page_no, name, requires_auth, protection) values ($1, 2, 'File', false, 'unrestricted') returning id`, [appId])).id;
  await owner.query(`insert into meta.process (page_id, seq, name, type, point, code, config) values ($1, 1, 'File', 'download', 'load', $2, '{"disposition": "inline"}')`,
    [p2, `select decode('${pdf.toString('base64')}', 'base64'), 'doc.pdf', 'application/pdf'`]);
  close = async () => {
    await owner.query(`delete from meta.app where alias = $1`, [alias]);
    await owner.query(`drop role if exists ${ROLE}`);
    await browser.close();
    await app.close();
    await closePools();
  };
});
after(() => close());

describe('PDF viewer region (sprint 270)', () => {
  test('on a phone: both pages drawn on canvases, fitted to the width; zoom; no document; nothing outside the CSP', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await context.addInitScript(() => {
      (window as any).__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => (window as any).__csp.push(`${e.violatedDirective}: ${e.blockedURI || e.sample || 'inline'}`));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}/a/${alias}/1`);
    const viewer = page.locator('[data-pdf-viewer]');
    await page.waitForFunction(() => document.querySelectorAll('.pdf-viewer-page').length === 2, null, { timeout: 30_000 });
    const first = page.locator('.pdf-viewer-page').first();
    const { css, pixels, inked } = await first.evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let ink = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) ink++;
      return { css: c.getBoundingClientRect().width, pixels: c.width, inked: ink };
    });
    const pagesWidth = await page.locator('.pdf-viewer-pages').evaluate((e) => e.clientWidth);
    assert.ok(css <= pagesWidth && css > pagesWidth - 40, `fitted to the width (${css} of ${pagesWidth})`);
    assert.ok(pixels >= css * 1.9, 'drawn at the device pixel ratio');
    assert.ok(inked > 100, 'the page has text on it');
    assert.equal(await viewer.locator('.pdf-viewer-status').isHidden(), true);
    assert.equal(await viewer.locator('.pdf-viewer-zoom').textContent(), '100%');
    await viewer.locator('[data-pdf-zoom="1"]').click();
    await page.waitForFunction((w) => (document.querySelector('.pdf-viewer-page') as HTMLElement)?.getBoundingClientRect().width > w * 1.2, css);
    assert.equal(await viewer.locator('.pdf-viewer-zoom').textContent(), '125%');
    assert.match(await page.locator('.pdf-viewer-none').textContent() ?? '', /no document/);
    assert.deepEqual(await page.evaluate(() => (window as any).__csp), []);
    assert.deepEqual(errors, []);
    await context.close();
  });
});
