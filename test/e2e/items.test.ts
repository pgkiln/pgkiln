// The sprint 26 item types in a real browser: the rich text editor, the
// Markdown toolbar, tags, star rating, date range and password reveal are
// progressive enhancements that save what the plain form would, without
// breaking the Content-Security-Policy; and the page works without JavaScript.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser, type Page } from 'playwright';
import '../../src/env.ts';
import { buildApp } from '../../src/app.ts';
import { closePools, owner } from '../../src/db.ts';

let base = '';
let browser: Browser;
let close: () => Promise<void>;
let id: string;

before(async () => {
  const app = await buildApp({ logger: false });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
  id = String(
    (await owner.one(`insert into hr.review (empno, period, rating, skills, summary, notes, created_by)
                      values (7566, '2025-01-01:2025-12-31', 2, 'SQL', '<p>Start</p>', 'start', 'e2e') returning id`)).id,
  );
  close = async () => {
    await owner.query(`delete from hr.review where created_by = 'e2e'`);
    await browser.close();
    await app.close();
    await closePools();
  };
});
after(() => close());

async function open(javaScriptEnabled = true, serviceWorkers: 'allow' | 'block' = 'allow') {
  const context = await browser.newContext({ javaScriptEnabled, serviceWorkers });
  await context.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as any).__csp.push(`${e.violatedDirective}: ${e.blockedURI || e.sample || 'inline'}`));
  });
  const page = await context.newPage();
  await page.goto(`${base}/a/hr/login`);
  await page.fill('#username', 'king');
  await page.fill('#password', 'king');
  await Promise.all([page.waitForNavigation(), page.click('button.btn-hot')]);
  await page.goto(`${base}/a/hr/20`);
  // the review, through the report's link (the URL carries a checksum)
  await Promise.all([page.waitForNavigation(), page.locator('table a', { hasText: new RegExp(`^${id}$`) }).first().click()]);
  return page;
}

const violations = (page: Page) => page.evaluate(() => (window as any).__csp as string[]);

describe('sprint 26 item types', () => {
  test('editing with the enhanced controls saves the same values as the plain form', async () => {
    const page = await open();
    // rich text: an editable area with a toolbar instead of the textarea
    assert.equal(await page.locator('#P20_SUMMARY').isHidden(), true);
    const editor = page.locator('.rte-area');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.locator('[data-richtext] button[data-cmd=bold]').click();
    await page.keyboard.type('Bold');
    // Markdown: the toolbar wraps the selection
    await page.fill('#P20_NOTES', 'word');
    await page.locator('#P20_NOTES').selectText();
    await page.locator('[data-markdown] button[data-cmd=bold]').click();
    assert.equal(await page.inputValue('#P20_NOTES'), '**word**');
    // tags: add one, remove one
    const tagInput = page.locator('[data-tags] input[list]');
    await tagInput.fill('Planning');
    await tagInput.press('Enter');
    await tagInput.fill('Brand new');
    await tagInput.press('Enter');
    await page.locator('.tag-remove[aria-label="Remove SQL"]').click();
    assert.deepEqual((await page.locator('.tag-list .tag').allInnerTexts()).map((t) => t.replace(/\s*×$/, '')), ['Planning', 'Brand new']);
    // rating and dates
    await page.click('label[for="P20_RATING_5"]');
    // (sprint 84) pgkiln's date picker: the to date can't be before the from date; keys move and choose
    await page.fill('#P20_PERIOD', '2025-12-15');
    await page.click('[data-date-pick="P20_PERIOD_TO"]');
    const picker = page.locator('.date-picker[role="dialog"]');
    assert.equal(await picker.isVisible(), true);
    assert.equal(await picker.locator('button[data-iso="2025-12-14"]').isDisabled(), true);
    assert.equal(await picker.locator('button[data-iso="2025-12-20"]').isDisabled(), false);
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.iso), '2025-12-31', 'the chosen day has the focus');
    await page.evaluate(readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8'));
    const axe = await page.evaluate(() => (window as any).axe.run(document.querySelector('.date-picker'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
    assert.deepEqual(axe.violations.map((v: { id: string }) => v.id), []);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    assert.equal(await picker.count(), 0, 'closed');
    assert.equal(await page.inputValue('#P20_PERIOD_TO'), '2025-12-30');
    await page.click('[data-date-pick="P20_PERIOD"]');
    await page.keyboard.press('Escape');
    assert.equal(await picker.count(), 0);
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.datePick), 'P20_PERIOD', 'the focus back on its button');
    await page.fill('#P20_PERIOD', '2025-07-01');
    // password reveal
    await page.fill('#P20_PIN', 'abc');
    await page.click('[data-reveal="P20_PIN"]');
    assert.equal(await page.getAttribute('#P20_PIN', 'type'), 'text');
    assert.equal(await page.getAttribute('[data-reveal="P20_PIN"]', 'aria-pressed'), 'true');
    await page.click('[data-reveal="P20_PIN"]');
    assert.equal(await page.getAttribute('#P20_PIN', 'type'), 'password');

    await Promise.all([page.waitForNavigation(), page.click('button:has-text("Apply changes")')]);
    assert.equal(await page.locator('.alert-error').count(), 0);
    const row = await owner.one('select * from hr.review where id = $1', [id]);
    assert.equal(row.period, '2025-07-01:2025-12-30');
    assert.equal(row.rating, 5);
    assert.equal(row.skills, 'Planning:Brand new');
    assert.match(row.summary, /^<p>Start<\/p>.*<b>Bold<\/b>/);
    assert.equal(row.notes, '**word**');
    assert.equal(await page.locator('svg.qr-code').count(), 1);
    assert.deepEqual(await violations(page), []);
  });

  test('pasted HTML goes through the allow-list before it reaches the page', async () => {
    const page = await open();
    const editor = page.locator('.rte-area');
    await editor.click();
    await page.keyboard.press('Control+End');
    await editor.evaluate((el) => {
      const data = new DataTransfer();
      data.setData('text/html', '<p style="color:red" onclick="alert(1)">Pasted <b class="x">bold</b><img src="https://evil.example/x.png"><script>alert(1)</script></p><a href="javascript:alert(1)">bad</a> <a href="https://example.com/">good</a>');
      data.setData('text/plain', 'Pasted bold');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    const inner = await editor.innerHTML();
    assert.match(inner, /Pasted (<\/span>)?<b>bold<\/b>/); // Chrome may wrap the text in a bare span
    assert.doesNotMatch(inner, /style=|onclick|<img|<script|javascript:|class="x"/);
    assert.match(inner, /<a href="https:\/\/example.com\/" rel="noopener noreferrer nofollow">good<\/a>/);
    assert.equal(await page.inputValue('#P20_SUMMARY'), inner);
    assert.deepEqual(await violations(page), []);
  });

  test('without JavaScript the plain controls work', async () => {
    const page = await open(false);
    assert.equal(await page.locator('.rte-toolbar').first().isHidden(), true);
    await page.fill('#P20_SUMMARY', '<p>Plain <i>HTML</i></p><script>x</script>');
    await page.fill('#P20_SKILLS', 'A:B');
    await page.click('label[for="P20_RATING_3"]');
    await page.fill('#P20_PERIOD_TO', '2025-11-30');
    await Promise.all([page.waitForNavigation(), page.click('button:has-text("Apply changes")')]);
    const row = await owner.one('select * from hr.review where id = $1', [id]);
    assert.equal(row.summary, '<p>Plain <i>HTML</i></p>');
    assert.equal(row.skills, 'A:B');
    assert.equal(row.rating, 3);
    assert.equal(row.period, '2025-07-01:2025-11-30');
  });
});

describe('popup LOV', () => {
  test('search in the dialog, pick an employee and submit; no CSP violations', async () => {
    // (sprint 181) without the service worker: when its fetch of the page after the submit failed, it answered with
    // the copy of /a/hr/26 it kept on the first visit (empty value, same address): the CI flake this test had
    const page = await open(true, 'block');
    await page.goto(`${base}/a/hr/26`);
    assert.equal(await page.locator('#P26_EMPNO').isHidden(), true);
    await page.locator('[data-item="P26_EMPNO"] .popup-lov-open').click();
    const dlg = page.locator('dialog.popup-lov-dialog[open]');
    await dlg.locator('.popup-lov-table').waitFor();
    // five a page; (sprint 115) the next pages load while the end of the list is in view
    await page.waitForFunction(() => document.querySelectorAll('dialog.popup-lov-dialog[open] tbody tr').length === 14);
    assert.equal(await dlg.locator('.popup-lov-pages, .popup-lov-sentinel').count(), 0);
    await dlg.locator('.popup-lov-search').fill('analyst');
    await page.waitForFunction(() => document.querySelectorAll('dialog.popup-lov-dialog[open] tbody tr').length === 2);
    await dlg.locator('tbody tr', { hasText: 'Scott' }).waitFor();
    await dlg.locator('.popup-lov-pick', { hasText: 'Scott' }).click();
    assert.equal(await page.inputValue('[data-item="P26_EMPNO"] .popup-lov-display'), 'Scott');
    await Promise.all([page.waitForNavigation(), page.locator('button', { hasText: 'Show' }).click()]);
    assert.equal(await page.inputValue('#P26_EMPNO'), '7788', `P26_EMPNO after Show, at ${page.url()}`);
    assert.deepEqual(await violations(page), []);
    await page.context().close();
  });
});

describe('sprint 263 help as a tooltip', () => {
  test('HR page 3: Salary\'s help shows on hover and focus, Escape hides it', async () => {
    const page = await open();
    await page.goto(`${base}/a/hr/3`);
    const tip = page.locator('#P3_SAL_help');
    assert.equal(await tip.isVisible(), false, 'hidden at first');
    await page.hover('label[for="P3_SAL"]');
    assert.equal(await tip.isVisible(), true, 'shown on hover of the label');
    await page.mouse.move(0, 0);
    await page.focus('#P3_SAL');
    assert.equal(await tip.isVisible(), true, 'shown while the field has focus');
    await page.keyboard.press('Escape');
    assert.equal(await tip.isVisible(), false, 'Escape hides it');
    assert.deepEqual(await violations(page), []);
    await page.context().close();
  });
});

describe('sprint 264 a button grey until the fields it needs are filled in', () => {
  test('HR page 37: Request leave is disabled until First day and Last day have a value', async () => {
    const page = await open();
    await page.goto(`${base}/a/hr/37`);
    const request = page.locator('[data-button="REQUEST"]');
    assert.equal(await request.isDisabled(), true, 'disabled at first');
    await page.fill('#P37_START_DATE', '01-12-2026');
    await page.locator('#P37_START_DATE').dispatchEvent('change');
    assert.equal(await request.isDisabled(), true, 'still disabled with one day');
    await page.fill('#P37_END_DATE', '05-12-2026');
    await page.locator('#P37_END_DATE').dispatchEvent('change');
    assert.equal(await request.isDisabled(), false, 'enabled with both days');
    await page.fill('#P37_END_DATE', '');
    await page.locator('#P37_END_DATE').dispatchEvent('change');
    assert.equal(await request.isDisabled(), true, 'disabled again without the last day');
    assert.deepEqual(await violations(page), []);
    await page.context().close();
  });
});

describe('sprint 265 a link button grey until the field it needs is filled in', () => {
  test('HR page 3: Print (a document link) gets aria-disabled while the employee has no name', async () => {
    const page = await open();
    await page.goto(`${base}/a/hr/2`);
    // employee 7788, at the report link's URL (it carries a checksum; a click opens the page as a dialog)
    await page.goto(base + (await page.locator('a[href*="P3_EMPNO=7788"]').first().getAttribute('href'))!);
    const print = page.locator('[data-button="PRINT"]');
    assert.equal(await print.getAttribute('aria-disabled'), null, 'enabled with a name');
    await page.fill('#P3_ENAME', '');
    await page.locator('#P3_ENAME').dispatchEvent('change');
    assert.equal(await print.getAttribute('aria-disabled'), '', 'disabled without a name');
    assert.equal(await print.getAttribute('tabindex'), '-1', 'out of the tab order');
    await page.fill('#P3_ENAME', 'SCOTT');
    await page.locator('#P3_ENAME').dispatchEvent('change');
    assert.equal(await print.getAttribute('aria-disabled'), null, 'enabled again');
    assert.deepEqual(await violations(page), []);
    await page.context().close();
  });
});

describe('sprint 266 a button among the items', () => {
  test('HR page 37: Request leave after Reason, on the row of the leave fields', async () => {
    const page = await open();
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.goto(`${base}/a/hr/37`);
    const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
    const [start, reason, button] = [await box('[data-item="P37_START_DATE"]'), await box('[data-item="P37_REASON"]'), await box('.field-button [data-button="REQUEST"]')];
    assert.ok(start.x < reason.x && reason.x < button.x, 'in sequence order, left to right');
    assert.ok(Math.abs(reason.y + reason.height - (button.y + button.height)) < 4, 'level with the field before it');
    await page.context().close();
  });
});
