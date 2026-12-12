// Browser tests: every application and builder page must fit phone, tablet
// and desktop widths without horizontal page scrolling, and the key
// interactions must work on touch-sized screens.
//   npx playwright install chromium   (once)
//   npm run test:e2e                  (SCREENSHOTS=1 saves them to test-results/)
// (sprint 208) The tests are run by one file per width, responsive-<width>.test.ts: the four widths took a third of
// the e2e run, and as separate files CI's shards (--test-shard) run them in parallel.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser, type Page } from 'playwright';
import '../../src/env.ts';
import { buildApp } from '../../src/app.ts';
import { closePools, owner } from '../../src/db.ts';
import { createCopy } from '../../src/workingcopy.ts';
import { subscribe } from '../../src/subscriptions.ts';
import { workbook } from '../xlsxbook.ts';

export const VIEWPORTS = {
  phone: { width: 390, height: 844 },
  'tablet-portrait': { width: 768, height: 1024 },
  'tablet-landscape': { width: 1024, height: 768 },
  desktop: { width: 1440, height: 900 },
} as const;

let base = '';
let browser: Browser;
let close: () => Promise<void>;
const shots = process.env.SCREENSHOTS === '1';
if (shots) mkdirSync('test-results', { recursive: true });

before(async () => {
  const app = await buildApp({ logger: false });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
  close = async () => {
    try {
      // (sprint 198) the subscription apps of 'builder pages fit the screen' run as hr_app: left behind, they would
      // break data-security.test.ts and e2e/autorest.test.ts on the next run
      await owner.query(`delete from meta.app where alias in ('e2e-library', 'e2e-subscriber')`);
    } finally {
      await browser.close();
      await app.close();
      await closePools();
    }
  };
});
after(async () => close());

async function login(page: Page, url: string, user: string, password: string, userField = '#username', passField = '#password') {
  await page.goto(`${base}${url}`);
  await page.fill(userField, user);
  await page.fill(passField, password);
  await Promise.all([page.waitForNavigation(), page.click('button.btn-hot')]);
}

/** Widest element sticking out of the viewport, for a helpful failure message. */
/** A browser context that records Content-Security-Policy violations (checked in check()). */
async function newContext(options: Parameters<Browser['newContext']>[0]) {
  const context = await browser.newContext(options);
  await context.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as any).__csp.push(`${e.violatedDirective}: ${e.blockedURI || e.sample || 'inline'}`));
  });
  return context;
}

async function overflow(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= vw + 1) return null;
    let worst: { tag: string; cls: string; right: number } | null = null;
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > vw + 1 && (!worst || r.right > worst.right)) worst = { tag: el.tagName, cls: el.className?.toString?.() ?? '', right: Math.round(r.right) };
    }
    return { scrollWidth: document.documentElement.scrollWidth, vw, worst };
  });
}

async function check(page: Page, name: string, vp: string) {
  if (shots) await page.screenshot({ path: `test-results/${vp}-${name}.png`, fullPage: true });
  const csp = await page.evaluate(() => (window as any).__csp ?? []);
  assert.deepEqual(csp, [], `${name} violates the Content-Security-Policy at ${vp}`);
  const o = await overflow(page);
  assert.equal(o, null, `${name} overflows at ${vp}: ${JSON.stringify(o)}`);
}

/** The tests at one width (registered by test/e2e/responsive-<width>.test.ts). */
export function viewportTests(vp: keyof typeof VIEWPORTS) {
  const size = VIEWPORTS[vp];
  describe(`${vp} (${size.width}px)`, () => {
    test('application pages fit the screen', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      const pages = (await owner.query(`select p.page_no from meta.page p join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.mode = 'normal' and p.page_no > 0 order by 1`)).rows;
      for (const { page_no: p } of pages) {
        const res = await page.goto(`${base}/a/hr/${p}`);
        assert.equal(res?.status(), 200, `page ${p}`);
        await check(page, `app-${p}`, vp);
      }
      // the Iris base style (the default for new applications): same layout, its own colours
      await owner.query(`update meta.app set theme = theme || '{"base": "iris"}' where alias = 'hr'`);
      try {
        for (const p of [1, 2, 3]) {
          await page.goto(`${base}/a/hr/${p}`);
          assert.equal(await page.getAttribute('html', 'data-style'), 'iris');
          // (sprint 72) APEX's Iris: 4 px corners, a dark menu
          assert.equal((await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--radius'))).trim(), '4px');
          await check(page, `app-${p}-iris`, vp);
        }
        // the earlier Iris, kept as Lavender
        await owner.query(`update meta.app set theme = theme || '{"base": "lavender"}' where alias = 'hr'`);
        await page.goto(`${base}/a/hr/2`);
        assert.equal(await page.getAttribute('html', 'data-style'), 'lavender');
        assert.equal((await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--radius'))).trim(), '12px');
        await check(page, 'app-2-lavender', vp);
      } finally {
        await owner.query(`update meta.app set theme = theme - 'base' where alias = 'hr'`);
      }
      // a review on page 20: the rich text and Markdown editors, tags, stars, date range and QR code
      await page.goto(`${base}/a/hr/20`);
      await Promise.all([page.waitForNavigation(), page.locator('table a', { hasText: /^\d+$/ }).first().click()]);
      await page.locator('svg.qr-code').waitFor();
      await check(page, 'app-20-review', vp);
      // (sprint 140) page 50: a department chosen in the Select One fills the shuttle; the Select Many's list open
      await page.goto(`${base}/a/hr/50`);
      await page.locator('#P50_DEPTNO_search').click();
      await page.locator('#P50_DEPTNO_search').fill('sales');
      await page.locator('#P50_DEPTNO_search').press('Enter');
      await page.waitForFunction(() => document.querySelectorAll('#P50_MEMBERS_available option').length > 0);
      await page.locator('#P50_SKILLS_search').click();
      await check(page, 'app-50-pickers', vp);
      // (sprint 142) page 51: an employee's profile from the report's link (the form and the skills and languages grids)
      await page.goto(`${base}/a/hr/51`);
      await Promise.all([page.waitForNavigation(), page.locator('table a', { hasText: /^7839$/ }).first().click()]);
      await page.locator('input[name="P51_TITLE"]').waitFor();
      await check(page, 'app-51-profile', vp);
      // the report's Actions menu fits
      await page.goto(`${base}/a/hr/2`);
      await page.click('summary:has-text("Actions")');
      await check(page, 'app-2-actions', vp);
      // the other report views: a computed column, group by, pivot and chart
      const rid = (await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 2 and r.type = 'report'`)).id;
      const views: Record<string, [string, string][]> = {
        compute: [['c', 'Year pay|sal * 12']],
        group: [['g', 'department'], ['g', 'job'], ['ga', 'sum|sal'], ['ga', 'avg|sal'], ['v', 'group']],
        pivot: [['pv', 'department|job|sum|sal'], ['v', 'pivot']],
        chart: [['ch', 'column|job|sum|sal'], ['v', 'chart']],
      };
      for (const [name, params] of Object.entries(views)) {
        const res = await page.goto(`${base}/a/hr/2?${new URLSearchParams(params.map(([k, v]) => [`r${rid}_${k}`, v]))}`);
        assert.equal(res?.status(), 200, name);
        assert.equal(await page.locator('.alert-error').count(), 0, `${name}: no errors`);
        await check(page, `app-2-${name}`, vp);
      }
      // (sprint 112) the report's settings as chips under "Ask in your own words", one chip's Edit open
      await page.goto(`${base}/a/hr/2?${new URLSearchParams([...views.group, ['f', 'job|eq|CLERK'], ['h', 'sal|gt|green|2000'], ['c', 'A rather long computed column name|sal * 12 + coalesce(comm, 0)']].map(([k, v]) => [`r${rid}_${k}`, v]))}`);
      await page.locator('details.ask-edit > summary').first().click();
      await check(page, 'app-2-ask-chips', vp);
      // the planner's calendar views (page 24; the week view is its first, already checked above)
      const cal = (await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 24 and r.type = 'calendar'`)).id;
      for (const v of ['month', 'day', 'list']) {
        const res = await page.goto(`${base}/a/hr/24?r${cal}_v=${v}`);
        assert.equal(res?.status(), 200, `calendar ${v}`);
        await check(page, `app-24-${v}`, vp);
      }
      // page 27: the interactive grid with a selected master row, a row actions menu and its Actions menu
      const masterId = (await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 27 and r.title = 'Departments'`)).id;
      await page.goto(`${base}/a/hr/27`);
      await Promise.all([page.waitForURL(new RegExp(`r${masterId}_sel=20&`)), page.locator(`#R${masterId} a.grid-pick-link[href*="_sel=20&"]`).click()]);
      await page.locator('.region-grid:not([aria-busy]) tr[data-row] .row-menu').first().waitFor();
      await check(page, 'app-27-selected', vp);
      await page.locator('.region-grid tr[data-row] .row-menu > summary').last().click();
      // app.js places the panel on the toggle event, which comes after the click
      await page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('.row-menu[open] .menu-panel')].every((m) => m.style.position === 'fixed'));
      await check(page, 'app-27-row-menu', vp);
      await page.locator('.region-grid .grid-actions-menu > summary').last().click();
      await check(page, 'app-27-actions', vp);
      // row selection: select all checks every row
      const before = (await owner.one('select config from meta.region where id = $1', [rid])).config;
      const pageId = (await owner.one('select page_id from meta.region where id = $1', [rid])).page_id;
      await owner.query(`insert into meta.item (page_id, name, type) values ($1, 'P2_SELECTED', 'hidden')`, [pageId]);
      await owner.query('update meta.region set config = config || $2 where id = $1', [rid, JSON.stringify({ selection: { column: 'empno', item: 'P2_SELECTED' } })]);
      try {
        await page.goto(`${base}/a/hr/2`);
        await page.locator('[data-select-all]').check();
        const boxes = page.locator('input[name="P2_SELECTED"]');
        assert.ok((await boxes.count()) > 0);
        assert.equal(await page.locator('input[name="P2_SELECTED"]:not(:checked)').count(), 0, 'all rows checked');
        await check(page, 'app-2-selection', vp);
      } finally {
        await owner.query('update meta.region set config = $2 where id = $1', [rid, JSON.stringify(before)]);
        await owner.query(`delete from meta.item where page_id = $1 and name = 'P2_SELECTED'`, [pageId]);
      }
      // (sprint 51) the feedback page (the HR example has it on, with one answered idea of king's)
      await page.goto(`${base}/a/hr/2/feedback`);
      assert.equal(await page.locator('.feedback-response').count() > 0, true);
      await check(page, 'app-2-feedback', vp);
      // (sprint 50) page 42: the search region with results of three configurations
      const search = (await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 42 and r.type = 'search'`)).id;
      await page.goto(`${base}/a/hr/42?s${search}=a`);
      assert.ok((await page.locator('.search-hit').count()) > 3);
      await check(page, 'app-42-results', vp);
      // (sprint 50) the developer toolbar and the session state viewer, with a builder session in the same browser
      await login(page, '/builder/login', 'admin', 'admin', '#f_username', '#f_password');
      await page.goto(`${base}/a/hr/2`);
      assert.equal(await page.locator('.devbar').count(), 1);
      await check(page, 'app-2-devbar', vp);
      // (sprint 72) the bar covers neither the menu's last entry nor the report's pager; unused, it shrinks to a slim tab
      const bar = (await page.locator('.devbar').boundingBox())!;
      const pager = page.locator('.pager, .report-footer, nav.pagination').last();
      if (await pager.count()) {
        // at the end of the page the pager is above the bar (the page keeps room for it)
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const p = (await pager.boundingBox())!;
        const b2 = (await page.locator('.devbar').boundingBox())!;
        assert.ok(p.y + p.height <= b2.y + 1 || p.x + p.width <= b2.x || p.x >= b2.x + b2.width, `pager ${JSON.stringify(p)} under the bar ${JSON.stringify(b2)}`);
      }
      assert.ok(bar.width < size.width, 'a compact bar');
      await page.waitForSelector('.devbar.is-idle', { timeout: 6000 });
      // the bar slides down to its tab: wait for the end of the transition (a slow machine measured it half-way)
      await page.waitForFunction(() => document.querySelector('.devbar')!.getBoundingClientRect().top > window.innerHeight - 20, null, { timeout: 3000 }).catch(() => {});
      const tab = (await page.locator('.devbar').boundingBox())!;
      assert.ok(tab.y > size.height - 20, `the tab stays at the bottom edge (${tab.y})`);
      await page.mouse.move(tab.x + tab.width / 2, size.height - 3);
      await page.waitForSelector('.devbar:not(.is-idle)');
      await page.goto(`${base}/a/hr/2/devbar/session`);
      await check(page, 'app-2-session-state', vp);
      await page.context().close();
    });

    test('page 21: display selector tabs, smart filters and range facets', async () => {
      const ids = Object.fromEntries((await owner.query(`select r.title, r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id
                                                          where a.alias = 'hr' and p.page_no = 21`)).rows.map((r) => [r.title, r.id]));
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      await page.goto(`${base}/a/hr/21`);
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`${base}/a/hr/21`);
      // JavaScript turns the links into tabs; "Show all" is first and shows everything
      assert.equal(await page.locator('.rds-list[role="tablist"] [role="tab"]').count(), 4);
      assert.equal(await page.locator('.rds-hidden').count(), 0);
      await page.click('.rds-tab:has-text("Faceted search")');
      assert.equal(await page.locator(`#R${ids['Employee list']}`).isVisible(), true);
      assert.equal(await page.locator(`#R${ids['Employees']}`).isVisible(), false, 'the other tab is hidden');
      assert.equal(await page.locator('.rds-tab:has-text("Faceted search")').getAttribute('aria-selected'), 'true');
      await check(page, 'app-21-facets', vp);
      // arrow keys move between tabs
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator(`#R${ids['Average salary by job']}`).isVisible(), true);
      // the choice is remembered; a predefined range applies on change
      await page.goto(`${base}/a/hr/21`);
      assert.equal(await page.locator(`#R${ids['Average salary by job']}`).isVisible(), true, 'remembered');
      await page.click('.rds-tab:has-text("Faceted search")');
      await Promise.all([page.waitForNavigation(), page.locator(`#R${ids['Filter']} input[type="radio"][value="3000|"]`).check()]);
      assert.equal(await page.locator(`#R${ids['Employee list']} tbody tr`).count(), 3);
      assert.equal(await page.locator(`#R${ids['Employee list']}`).isVisible(), true, 'the tab stays after the reload');
      // smart filters: a suggestion becomes a chip
      await page.click('.rds-tab:has-text("Smart filters")');
      await Promise.all([page.waitForNavigation(), page.click(`#R${ids['Find employees']} .chip-suggest >> nth=0`)]);
      assert.equal(await page.locator(`#R${ids['Find employees']} .sf-chip`).count(), 1);
      await check(page, 'app-21-smart', vp);
      await page.context().close();
    });

    test('page 25: lazy regions load after the page shows; without JavaScript a link shows them', async () => {
      const ids = Object.fromEntries((await owner.query(`select r.title, r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id
                                                          where a.alias = 'hr' and p.page_no = 25`)).rows.map((r) => [r.title, r.id]));
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      await page.goto(`${base}/a/hr/25`);
      await page.waitForFunction(() => !document.querySelector('[data-lazy]'));
      assert.equal(await page.locator(`#R${ids['Readings of sensor A']} table.report tbody tr`).count(), 10);
      assert.equal(await page.locator(`#R${ids['Average per sensor']} .bar-row`).count(), 8);
      // the lazy report's search box works (its form came along)
      await page.fill(`#R${ids['Readings of sensor A']} input[type="search"]`, '23');
      await Promise.all([page.waitForNavigation(), page.press(`#R${ids['Readings of sensor A']} input[type="search"]`, 'Enter')]);
      await page.waitForFunction(() => !document.querySelector('[data-lazy]'));
      assert.match(page.url(), new RegExp(`r${ids['Readings of sensor A']}_q=23`));
      await check(page, 'app-25-large', vp);
      await page.context().close();
      const plain = await browser.newContext({ viewport: size, javaScriptEnabled: false });
      const nojs = await plain.newPage();
      await login(nojs, '/a/hr/login', 'king', 'king');
      await nojs.goto(`${base}/a/hr/25`);
      const show = nojs.locator(`#R${ids['Readings of sensor A']} .region-lazy-link`);
      assert.equal(await show.isVisible(), true);
      await Promise.all([nojs.waitForNavigation(), show.click()]);
      assert.equal(await nojs.locator(`#R${ids['Readings of sensor A']} table.report tbody tr`).count(), 10);
      await plain.close();
    });

    test('a refreshed chart region brings its styles through the CSSOM', async () => {
      const r = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id
                                  where a.alias = 'hr' and p.page_no = 1 and r.type = 'chart' order by r.seq, r.id limit 1`);
      const da = await owner.one(`insert into meta.dynamic_action (page_id, name, event, action, affected_region_id) values ($1, 'e2e refresh', 'load', 'refresh_region', $2) returning id`, [r.page_id, r.id]);
      try {
        const page = await (await newContext({ viewport: size })).newPage();
        await login(page, '/a/hr/login', 'king', 'king');
        const done = page.waitForResponse((res) => res.url().includes(`/da/${da.id}`));
        await page.goto(`${base}/a/hr/1`);
        await done;
        await page.waitForTimeout(200);
        const { inline, rules, height } = await page.evaluate((id) => {
          const el = document.getElementById('pgkiln-css') as HTMLStyleElement;
          const col = document.querySelector(`#R${id} .col`) as HTMLElement;
          return { inline: el.textContent!.split('\n').filter(Boolean).length, rules: el.sheet!.cssRules.length, height: col.getBoundingClientRect().height };
        }, r.id);
        assert.ok(rules > inline, `the refresh added rules (${rules} > ${inline})`);
        assert.ok(height > 0, 'the refreshed columns have their height');
        await check(page, 'app-1-refreshed', vp);
        await page.context().close();
      } finally {
        await owner.query('delete from meta.dynamic_action where id = $1', [da.id]);
      }
    });

    test('project plan (page 32): Gantt bars and dependencies line up with their rows; pyramid, polar, range, box plot and stock draw', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      const res = await page.goto(`${base}/a/hr/32`);
      assert.equal(res?.status(), 200);
      const g = await page.evaluate(() => {
        const chart = document.querySelector('.chart-gantt')!;
        const labels = [...chart.querySelectorAll('.gantt-labels li')].map((li) => li.getBoundingClientRect());
        const lanes = [...chart.querySelectorAll('.gantt-lane')].map((l) => l.getBoundingClientRect());
        const bar = chart.querySelector('.gantt-bar')!.getBoundingClientRect();
        const deps = chart.querySelector('.gantt-deps')!.getBoundingClientRect();
        const plot = chart.querySelector('.gantt-plot')!.getBoundingClientRect();
        return { offsets: labels.map((l, i) => Math.abs(l.top - lanes[i].top)), bar: bar.width, depsH: deps.height, plotH: plot.height };
      });
      assert.ok(g.offsets.every((d) => d < 1), `labels and lanes share their rows: ${g.offsets}`);
      assert.ok(g.bar > 4, 'a bar has a width');
      assert.ok(Math.abs(g.depsH - g.plotH) < 1, 'the dependency layer covers the rows');
      assert.ok((await page.locator('.chart-pyramid .pyramid-seg').count()) >= 3);
      assert.ok((await page.locator('.chart-polar .polar-sector').count()) >= 3);
      // (sprint 63) range, box plot and stock: the marks have a size and stay inside their plot
      const marks = await page.evaluate(() => Object.fromEntries(
        [['range', '.chart-range .range-col'], ['box', '.chart-boxplot .box-iqr'], ['candle', '.chart-stock .stock-body'], ['wick', '.chart-stock .stock-wick']].map(([k, sel]) => {
          const els = [...document.querySelectorAll(sel)].map((e) => [e.getBoundingClientRect(), e.closest('.chart-plot')!.getBoundingClientRect()]);
          return [k, { n: els.length, sized: els.every(([r]) => r.height > 0.5 && (k === 'wick' || r.width > 2)), inside: els.every(([r, p]) => r.top >= p.top - 1 && r.bottom <= p.bottom + 1) }];
        })));
      assert.ok(marks.range.n >= 3 && marks.box.n >= 3 && marks.candle.n >= 20 && marks.wick.n >= 20, JSON.stringify(marks));
      for (const [k, m] of Object.entries(marks)) assert.ok(m.sized && m.inside, `${k}: ${JSON.stringify(m)}`);
      await page.locator('.chart-gantt .gantt-bar').first().hover();
      await check(page, 'app-32-charts', vp);
      await page.context().close();
    });

    test('contacts (page 34): a grid and a form on a REST data source read and write the service', async () => {
      const env = { allowed: process.env.PGKILN_REST_ALLOWED_HOSTS, priv: process.env.PGKILN_REST_PRIVATE_HOSTS };
      process.env.PGKILN_REST_ALLOWED_HOSTS = '127.0.0.1';
      process.env.PGKILN_REST_PRIVATE_HOSTS = '127.0.0.1';
      const url = (await owner.one(`select s.url from meta.rest_source s join meta.app a on a.id = s.app_id where a.alias = 'hr' and s.name = 'CRM_CONTACTS'`)).url;
      await owner.query(`update meta.rest_source s set url = $1 from meta.app a where a.id = s.app_id and a.alias = 'hr' and s.name = 'CRM_CONTACTS'`, [`${base}/a/hr/rest/crm/contacts`]);
      const page = await (await newContext({ viewport: size })).newPage();
      try {
        await login(page, '/a/hr/login', 'king', 'king');
        const res = await page.goto(`${base}/a/hr/34`);
        assert.equal(res?.status(), 200);
        assert.equal(await page.locator('.region-grid .alert-error').count(), 0);
        assert.ok((await page.locator('.region-grid tr[data-row]').count()) >= 4, 'the contacts of the service');
        await check(page, 'app-34-rest-grid', vp);
        // the form: a new contact through the service's POST, then its row is fetched
        const name = `E2E ${vp}`;
        await page.fill('#P34_NAME', name);
        await page.fill('#P34_COMPANY', 'Playwright');
        await Promise.all([page.waitForNavigation(), page.click('button[data-button="CREATE"]')]);
        assert.equal(await page.inputValue('#P34_NAME'), name);
        assert.ok(await owner.one(`select 1 from hr.crm_contact where name = $1`, [name]));
        await check(page, 'app-34-rest-form', vp);
      } finally {
        await owner.query(`delete from hr.crm_contact where name like 'E2E %'`);
        await owner.query(`update meta.rest_source s set url = $1 from meta.app a where a.id = s.app_id and a.alias = 'hr' and s.name = 'CRM_CONTACTS'`, [url]);
        for (const [k, v] of [['PGKILN_REST_ALLOWED_HOSTS', env.allowed], ['PGKILN_REST_PRIVATE_HOSTS', env.priv]] as const)
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        await page.context().close();
      }
    });

    test('parse and fetch (page 35): the parsed file and the response of a web request from SQL', async () => {
      const env = { allowed: process.env.PGKILN_REST_ALLOWED_HOSTS, priv: process.env.PGKILN_REST_PRIVATE_HOSTS, url: process.env.PUBLIC_URL };
      process.env.PGKILN_REST_ALLOWED_HOSTS = '127.0.0.1';
      process.env.PGKILN_REST_PRIVATE_HOSTS = '127.0.0.1';
      process.env.PUBLIC_URL = base;
      const page = await (await newContext({ viewport: size })).newPage();
      try {
        await login(page, '/a/hr/login', 'king', 'king');
        const res = await page.goto(`${base}/a/hr/35`);
        assert.equal(res?.status(), 200);
        assert.ok((await page.locator('table.report td, .report-reflow td').filter({ hasText: 'hire_date' }).count()) >= 1, 'the columns of the sample file');
        await Promise.all([page.waitForNavigation(), page.click('button[data-button="FETCH"]')]);
        assert.match(await page.locator('body').innerText(), /HTTP 200/);
        assert.equal(await page.locator('.alert-error').count(), 0);
        await check(page, 'app-35-fetched', vp);
      } finally {
        for (const [k, v] of [['PGKILN_REST_ALLOWED_HOSTS', env.allowed], ['PGKILN_REST_PRIVATE_HOSTS', env.priv], ['PUBLIC_URL', env.url]] as const)
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        await page.context().close();
      }
    });

    test('data reporter (page 36): a saved report with its chart, and a new report with the editor open', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      const r = await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 36 and r.type = 'data_reporter'`);
      const saved = (await owner.one(`select id from meta.data_report where region_id = $1 and name = 'Salary by department'`, [r.id])).id;
      await page.goto(`${base}/a/hr/36?dr${r.id}_open=${saved}`);
      assert.equal(await page.locator('.reporter figure.chart').count(), 1);
      await check(page, 'app-36-saved', vp);
      // the editor without JavaScript-only parts: pick the source, open the editor, filter and run
      await page.goto(`${base}/a/hr/36`);
      // (sprint 68) the welcome page: a card per source starts a report
      await check(page, 'app-36-welcome', vp);
      await Promise.all([page.waitForNavigation(), page.locator('.reporter-card').first().click()]);
      await page.locator(`select[name="dr${r.id}_fc"]`).first().selectOption('job');
      await page.locator(`input[name="dr${r.id}_fv"]`).first().fill('CLERK');
      await Promise.all([page.waitForNavigation(), page.locator('.reporter-editor button.btn-hot').click()]);
      assert.equal(await page.locator('.reporter-table tbody tr').count(), 4);
      await check(page, 'app-36-editor', vp);
      await page.context().close();
    });

    test('form designer (page 45): the forms, a form\'s rows, a row\'s form and the designer', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      const r = await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 45 and r.type = 'form_designer'`);
      const form = (await owner.one(`select id from meta.user_form where region_id = $1 and name = 'Departments'`, [r.id])).id;
      await page.goto(`${base}/a/hr/45`);
      await check(page, 'app-45-forms', vp);
      await page.goto(`${base}/a/hr/45?fd${r.id}_form=${form}`);
      assert.ok((await page.locator('.fd-rows tbody tr').count()) >= 4);
      await check(page, 'app-45-rows', vp);
      await Promise.all([page.waitForNavigation(), page.locator('.fd-rows tbody a').first().click()]);
      assert.equal(await page.locator('.fd-form input[name="c:dname"]').count(), 1);
      await check(page, 'app-45-row', vp);
      await page.goto(`${base}/a/hr/45?fd${r.id}_design=${form}`);
      assert.ok((await page.locator('.fd-fields tbody tr').count()) >= 2);
      await check(page, 'app-45-design', vp);
      await page.context().close();
    });

    test('page logic (page 22): the menu button opens and fits; the badge shows', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      const res = await page.goto(`${base}/a/hr/22`);
      assert.equal(res?.status(), 200);
      assert.equal(await page.locator('.btn-badge').count(), 1, 'the Check button has a badge');
      await page.click('details.btn-menu > summary');
      await page.locator('details.btn-menu .menu-panel').waitFor({ state: 'visible' });
      await check(page, 'app-22-menu', vp);
      const box = await page.locator('details.btn-menu .menu-panel').boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= size.width + 1, `the menu fits: ${JSON.stringify(box)}`);
      await page.context().close();
    });

    test('account pages fit; the theme switch and Dutch work', async () => {
      const anon = await (await newContext({ viewport: size, locale: 'nl-NL' })).newPage();
      await anon.goto(`${base}/a/hr/login`);
      assert.equal(await anon.locator('html').getAttribute('lang'), 'nl');
      await check(anon, 'app-login-nl', vp);
      await anon.context().close();

      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      await page.goto(`${base}/a/hr/account`);
      await check(page, 'app-account', vp);
      await page.click('.t-user summary');
      await check(page, 'app-user-menu', vp);
      await Promise.all([page.waitForNavigation(), page.click('.theme-switch button[value="dark"]')]);
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      assert.notEqual(bg, 'rgb(243, 244, 246)', 'dark background');
      await check(page, 'app-account-dark', vp);
      await owner.query(`update meta.account set theme_pref = 'auto' where username = 'king'`);
      await page.context().close();
    });

    test('navigation is reachable', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      const nav = page.locator('#t-nav');
      if (size.width < 1024) {
        assert.equal(await nav.isVisible(), false, 'menu starts closed on small screens');
        await page.click('.t-nav-toggle');
        await nav.waitFor({ state: 'visible', timeout: 2000 }); // slides in
        await page.waitForTimeout(300);
        await check(page, 'app-nav-open', vp);
        await page.mouse.click(size.width - 10, size.height / 2); // the backdrop
        await nav.waitFor({ state: 'hidden', timeout: 2000 });
      } else {
        assert.equal(await nav.isVisible(), true, 'menu starts open on large screens');
      }
      await page.context().close();
    });

    test('modal dialog form fits and saves', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      await page.goto(`${base}/a/hr/2`);
      await page.locator('table.report a, .report-reflow a').filter({ hasText: '7839' }).first().click();
      const frame = page.frameLocator('#t-dialog iframe');
      await frame.locator('#P3_ENAME').waitFor();
      const box = await page.locator('#t-dialog').boundingBox();
      assert.ok(box && box.width <= size.width && box.height <= size.height, `dialog fits: ${JSON.stringify(box)}`);
      const saveVisible = await frame.locator('button.btn[value="SAVE"]').isVisible();
      assert.ok(saveVisible, 'save button reachable');
      if (shots) await page.screenshot({ path: `test-results/${vp}-app-dialog.png` });
      await page.context().close();
    });

    test('report rows chosen on one page stay chosen on the next', async () => {
      if (vp !== 'desktop') return;
      const r = await owner.one(`select r.id, r.page_id, r.config from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 2 and r.type = 'report'`);
      await owner.query(`insert into meta.item (page_id, name, type) values ($1, 'P2_E2E_SEL', 'hidden')`, [r.page_id]);
      await owner.query('update meta.region set config = config || $2 where id = $1', [r.id, JSON.stringify({ selection: { column: 'empno', item: 'P2_E2E_SEL' } })]);
      const page = await (await newContext({ viewport: size })).newPage();
      try {
        await login(page, '/a/hr/login', 'king', 'king');
        await page.goto(`${base}/a/hr/2?r${r.id}_n=5`);
        const first = page.locator('input[type=checkbox][name="P2_E2E_SEL"]').first();
        const value = await first.getAttribute('value');
        const done = page.waitForResponse((res) => res.url().includes(`/report/${r.id}/select`));
        await first.check();
        await done;
        await page.locator(`[data-sel-count="${r.id}"]`).filter({ hasText: '1 selected' }).waitFor();
        await page.goto(`${base}/a/hr/2?r${r.id}_n=5&r${r.id}_p=2`);
        assert.equal(await page.locator(`input[type=hidden][name="P2_E2E_SEL"][value="${value}"]`).count(), 1, 'carried as a hidden value');
        await page.goto(`${base}/a/hr/2?r${r.id}_n=5`);
        assert.equal(await page.locator(`input[type=checkbox][name="P2_E2E_SEL"][value="${value}"]`).isChecked(), true);
      } finally {
        await page.context().close();
        await owner.query('update meta.region set config = $2 where id = $1', [r.id, JSON.stringify(r.config)]);
        await owner.query(`delete from meta.item where page_id = $1 and name = 'P2_E2E_SEL'`, [r.page_id]);
      }
    });

    test('rows per page: the pager select sends its own form, not the page form, and stays narrow', async () => {
      if (vp !== 'desktop') return;
      const r = await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 2 and r.type = 'report'`);
      const page = await (await newContext({ viewport: size })).newPage();
      try {
        await login(page, '/a/hr/login', 'king', 'king');
        await page.goto(`${base}/a/hr/2`);
        const select = page.locator(`#r${r.id}_size`);
        // (0.43.1) the form was nested in the page's form: the browser dropped it and the select joined the page's form
        assert.equal(await select.evaluate((el) => (el as HTMLSelectElement).form?.id), `rn${r.id}`);
        const box = await select.boundingBox();
        assert.ok(box && box.width < 120, `the select is not stretched: ${JSON.stringify(box)}`);
        // (sprint 78, IR-3) the label on one line
        const lbl = await page.locator(`label[for="r${r.id}_size"]`).boundingBox();
        assert.ok(lbl && lbl.height < 30, `Rows per page on one line: ${JSON.stringify(lbl)}`);
        await Promise.all([page.waitForURL(new RegExp(`r${r.id}_n=5`)), select.selectOption('5')]);
        await page.locator('.pager').filter({ hasText: /1–5 of/ }).first().waitFor();
      } finally {
        await page.context().close();
      }
    });

    test('report search: the column scope is the magnifier in the field, Enter searches, no Go button', async () => {
      if (vp !== 'desktop') return;
      const r = await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 2 and r.type = 'report'`);
      const page = await (await newContext({ viewport: size })).newPage();
      try {
        await login(page, '/a/hr/login', 'king', 'king');
        await page.goto(`${base}/a/hr/2`);
        const scope = page.locator(`#r${r.id}_qc`);
        const box = await scope.boundingBox();
        assert.ok(box && box.width < 50, `all columns: the magnifier only (${JSON.stringify(box)})`);
        assert.equal(await page.locator(`button[form="rs${r.id}"]`).isVisible(), false, 'no Go button with JavaScript');
        await scope.selectOption({ label: 'Job' });
        assert.ok(((await scope.boundingBox())?.width ?? 0) > 50, 'a column: its name shows');
        const field = page.locator(`input[name="r${r.id}_q"]`);
        await field.fill('CLERK');
        await Promise.all([page.waitForURL(new RegExp(`r${r.id}_q=CLERK`)), field.press('Enter')]);
        assert.match(page.url(), new RegExp(`r${r.id}_qc=job`));
      } finally {
        await page.context().close();
      }
    });

    test('a drawer page slides in from the right (full screen on phones)', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'allen', 'allen');
      await page.goto(`${base}/a/hr/6`);
      await page.locator('a, button').filter({ hasText: 'Request leave' }).first().click();
      await page.frameLocator('#t-dialog iframe').locator('form').first().waitFor();
      const dlg = page.locator('#t-dialog');
      assert.match(String(await dlg.getAttribute('class')), /\bt-drawer\b.*|.*\bt-dialog-right\b/);
      await page.waitForTimeout(300); // the slide-in animation
      const box = (await dlg.boundingBox())!;
      assert.ok(Math.abs(box.x + box.width - size.width) <= 1, `docked to the right edge: ${JSON.stringify(box)}`);
      assert.ok(Math.abs(box.height - size.height) <= 1, `full height: ${JSON.stringify(box)}`);
      if (size.width <= 640) assert.ok(box.width >= size.width - 1, 'full width on phones');
      else assert.ok(box.width < size.width, 'narrower than the screen');
      if (shots) await page.screenshot({ path: `test-results/${vp}-app-drawer.png` });
      await page.context().close();
    });

    test('several files can be chosen in the dialog form and are listed after saving', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      const open = async () => {
        await page.goto(`${base}/a/hr/2`);
        await page.locator('table.report a, .report-reflow a').filter({ hasText: '7934' }).first().click();
        const frame = page.frameLocator('#t-dialog iframe');
        await frame.locator('#P3_DOCUMENTS').waitFor();
        return frame;
      };
      try {
        let frame = await open();
        await frame.locator('#P3_DOCUMENTS').setInputFiles([
          { name: 'contract.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') },
          { name: 'a-rather-long-file-name-for-a-certificate-of-employment-2026.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') },
        ]);
        await frame.locator('button.btn[value="SAVE"]').click();
        await page.locator('#t-dialog iframe').waitFor({ state: 'detached' }).catch(() => {});
        frame = await open();
        assert.equal(await frame.locator('.file-list li').count(), 2);
        const inner = page.frames().find((f) => f.url().includes('/a/hr/3'))!;
        const wide = await inner.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
        assert.equal(wide, false, 'the file list fits the dialog');
        await frame.locator('#P3_DOCUMENTS').scrollIntoViewIfNeeded();
        if (shots) await page.screenshot({ path: `test-results/${vp}-app-dialog-files.png` });
      } finally {
        await owner.query(`delete from hr.emp_document where empno = 7934`);
        await page.context().close();
      }
    });

    test('style variants and template options: the user menu switch, the CSS, the fit', async () => {
      const app = await owner.one(`select id, theme from meta.app where alias = 'hr'`);
      const r = await owner.one(`select r.id, r.template_options from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 1 order by r.seq limit 1`, [app.id]);
      await owner.query(`update meta.app set theme = theme || $2::jsonb where id = $1`, [app.id, JSON.stringify({
        styles: [{ name: 'Square serif', accent: '#7a1f5c', font: 'serif', font_size: 'large', radius: 'none' }, { name: 'Round', radius: 'large' }],
        style_choice: true,
      })]);
      await owner.query(`update meta.region set template_options = '{to-accent,to-compact}' where id = $1`, [r.id]);
      const page = await (await newContext({ viewport: size })).newPage();
      try {
        await login(page, '/a/hr/login', 'king', 'king');
        await page.goto(`${base}/a/hr/1`);
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--radius').trim()), '8px');
        await page.click('details.t-user > summary');
        await check(page, 'app-style-menu', vp);
        await Promise.all([page.waitForNavigation(), page.click('.style-switch button[value="Square serif"]')]);
        const look = await page.evaluate((id) => ({
          radius: getComputedStyle(document.documentElement).getPropertyValue('--radius').trim(),
          font: getComputedStyle(document.body).fontFamily,
          size: getComputedStyle(document.body).fontSize,
          border: getComputedStyle(document.getElementById(`R${id}`)!).borderTopWidth,
        }), r.id);
        assert.deepEqual({ ...look, font: /Charter|Georgia|serif/.test(look.font) }, { radius: '0px', font: true, size: '16px', border: '3px' });
        await check(page, 'app-style-square-serif', vp);
        // back to Standard
        await page.click('details.t-user > summary');
        await Promise.all([page.waitForNavigation(), page.click('.style-switch button[value=""]')]);
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--radius').trim()), '8px');
      } finally {
        await page.context().close();
        await owner.query(`update meta.app set theme = $2 where id = $1`, [app.id, JSON.stringify(app.theme)]);
        await owner.query(`update meta.region set template_options = $2 where id = $1`, [r.id, r.template_options]);
        await owner.query(`delete from meta.account_style where app_id = $1`, [app.id]);
      }
    });

    test('builder pages fit the screen', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      // (sprint 61) the sign-in page itself
      await page.goto(`${base}/builder/login`);
      await check(page, 'builder-login', vp);
      // (sprint 68) Find my workspace, before signing in
      await page.goto(`${base}/builder/find-workspace`);
      await check(page, 'builder-find-workspace', vp);
      await login(page, '/builder/login', 'admin', 'admin', '#f_username', '#f_password');
      const appId = (await owner.one(`select id from meta.app where alias = 'hr'`)).id;
      const pageId = (await owner.one(`select id from meta.page where app_id = $1 and page_no = 3`, [appId])).id;
      const urls = {
        home: '/builder',
        home_cards: '/builder?view=grid',
        create: '/builder/create',
        create_full: '/builder/create/full',
        import: '/builder/import',
        dashboard: '/builder/dashboard',
        utilities: '/builder/utilities',
        app: `/builder/apps/${appId}`,
        shared: `/builder/apps/${appId}/shared`,
        layout: `/builder/apps/${appId}/shared?c=report_layout-${(await owner.one(`select id from meta.report_layout where app_id = $1 and name = 'HR_DIRECTORY'`, [appId])).id}`,
        automation: `/builder/apps/${appId}/shared?c=automation-${(await owner.one(`select id from meta.automation where app_id = $1 and name = 'Remind managers'`, [appId])).id}`,
        automation_action: `/builder/apps/${appId}/shared?c=automation_action-${(await owner.one(`select id from meta.automation_action where app_id = $1 and automation_name = 'Remind managers' and seq = 20`, [appId])).id}`,
        automation_action_new: `/builder/apps/${appId}/shared?new=automation_action&automation=Remind%20managers`,
        settings: `/builder/apps/${appId}/settings`,
        theme_roller: `/builder/apps/${appId}/theme`,
        activity: `/builder/apps/${appId}/activity`,
        api: `/builder/apps/${appId}/api`,
        // the REST API page's tabs open from the address (#id): the client tables are checked too
        api_server: `/builder/apps/${appId}/api#api-server`,
        api_app: `/builder/apps/${appId}/api#api-app`,
        search: `/builder/apps/${appId}/search?q=empno`,
        advisor: `/builder/apps/${appId}/advisor`,
        // (sprint 138) an application's Utilities: the page, object dependencies, change history (a change with its diff), upgrade, UI defaults, icons
        app_utilities: `/builder/apps/${appId}/utilities`,
        utilities_dependencies: `/builder/apps/${appId}/utilities/dependencies`,
        utilities_history: await (async () => {
          const id = (await owner.one(`insert into meta.component_change (app_id, component, label, page_no, op, before, after, changed_by)
            values ($1, 'pages/0003/items/p3_sal', 'Page 3 › item p3_sal', 3, 'changed', $2, $3, 'admin') returning id`,
            [appId, JSON.stringify({ 'pages/0003-employee/items/p3_sal.yaml': `name: P3_SAL\nlabel: Salary\nhelp: ${'a long help text without spaces '.repeat(3)}${'x'.repeat(200)}\n` }),
              JSON.stringify({ 'pages/0003-employee/items/p3_sal.yaml': 'name: P3_SAL\nlabel: Monthly salary\n' })])).id;
          return `/builder/apps/${appId}/utilities/history?c=${id}`;
        })(),
        utilities_upgrade: `/builder/apps/${appId}/utilities/upgrade`,
        ui_defaults: '/builder/ui-defaults?schema=hr&table=leave_request',
        icons: '/builder/icons?q=arrow',
        top_sql: `/builder/apps/${appId}/top-sql`,
        debug: `/builder/apps/${appId}/debug`,
        debug_view: `/builder/apps/${appId}/debug/${await (async () => {
          const v = (await owner.one(`insert into meta.debug_view (app_id, page_no, username, method, path, status, level, elapsed_ms, entries)
            values ($1, 3, 'king', 'GET', '/a/hr/3', 200, 9, 42.5, 3) returning id`, [appId])).id;
          await owner.query(`insert into meta.debug_message (view_id, seq, elapsed_ms, duration_ms, level, component, message) values
            ($1, 1, 0, null, 4, 'request', 'GET /a/hr/3 (parameters: P3_EMPNO, cs)'), ($1, 2, 1.2, 38.1, 6, 'region', 'region "Employees" (report)'),
            ($1, 3, 40, null, 4, 'meta.debug', repeat('a long message without spaces ', 3) || repeat('x', 300))`, [v]);
          return v;
        })()}`,
        installation: '/builder/installation',
        workspaces: '/builder/workspaces',
        workspace: '/builder/workspaces/1',
        // (sprint 61) the screens like APEX's
        workspace_utilization: '/builder/workspaces/1/utilization',
        sql_home: '/builder/sql',
        sql_commands: '/builder/sql/commands',
        // (sprint 91) the SQL Worksheet
        sql_worksheet: '/builder/sql/worksheet?schema=hr',
        // (sprint 95) Table Properties
        table_editor: '/builder/sql/objects/table?o=hr.emp',
        // (sprint 135) Table Properties › Add full-text search
        table_fulltext: '/builder/sql/objects/fulltext?o=hr.emp',
        // (sprint 136) Table Properties › Add vector column (hr.policy: its vector column with progress), Workspace utilities › Vector providers
        table_vector: '/builder/sql/objects/vector?o=hr.policy',
        table_vector_new: '/builder/sql/objects/vector?o=hr.emp',
        vector_utilities: '/builder/vector-providers',
        // (sprint 119) a table's Security
        table_security: '/builder/sql/objects/security?o=hr.emp',
        // (sprint 97) Charts
        sql_charts: '/builder/sql/charts',
        // (sprint 176) share links for query results
        sql_shared: '/builder/sql/shared',
        gallery: '/builder/gallery',
        gallery_starters: '/builder/gallery?tab=starters',
        app_groups: '/builder/app-groups',
        report_attributes: '/builder/utilities/reports/attributes',
        report_authentication: '/builder/utilities/reports/authentication',
        // (sprint 62) Manage backups across the workspace's applications
        workspace_backups: '/builder/backups',
        sql_utilities: '/builder/sql/utilities',
        sql_object_report: '/builder/sql/utilities/reports?r=unindexed-foreign-keys',
        sql_about: '/builder/sql/utilities/about',
        // (sprint 102) SQL Monitor: sessions and Top SQL
        sql_monitor: '/builder/sql/monitor',
        sql_top: '/builder/sql/monitor/top',
        // (sprint 100) RESTful Services: the list and a published object
        sql_rest: '/builder/sql/rest',
        sql_rest_object: `/builder/sql/rest/${(await owner.one(`insert into meta.rest_object (app_id, schema_name, object_name, alias, methods, roles)
          values ($1, 'hr', 'dept', 'dept', '{GET,POST,PUT,DELETE}', '{manager}') on conflict (app_id, schema_name, object_name) do update set enabled = true returning id`, [appId])).id}`,
        // (sprint 104) RESTful Services modules: the list, the HR module, a template and a PL/pgSQL handler
        ...(await (async () => {
          const m = (await owner.one(`select id from meta.rest_module where app_id = $1 and name = 'hr'`, [appId])).id;
          return { rest_modules: '/builder/sql/rest/modules', rest_module_tree: `/builder/sql/rest/modules/${m}`,
            rest_template: `/builder/sql/rest/modules/${m}/template?t=${encodeURIComponent('emp/:id')}`,
            rest_handler: `/builder/sql/rest/modules/${m}/handler?t=leave&m=POST` };
        })()),
        // (sprint 177) the web request outbox and webhook events (a request that gave up, a failed event with long texts), a webhook handler
        ...(await (async () => {
          const m = (await owner.one(`select id from meta.rest_module where app_id = $1 and name = 'hr'`, [appId])).id;
          await owner.query(`delete from meta.web_request_log where app_id = $1 and url like '%e2e-responsive%'`, [appId]);
          await owner.query(`insert into meta.web_request_log (app_id, url, method, status, attempts, max_attempts, status_code, finished_at, message, ordering_key, callback, callback_state, callback_error)
            values ($1, 'https://api.example.org/e2e-responsive/averyveryverylongpathsegmentwithoutanyspacesinitaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'POST', 'gave_up', 5, 5, 503, now(),
                    'The web service answered 503.', 'e2e-responsive-ordering-key', 'hr.contacts_fetched', 'failed', 'a_rather_long_error_without_spaces_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
                   ($1, 'https://api.example.org/e2e-responsive/waiting', 'GET', 'retry', 1, null, 503, null, 'The web service answered 503.', null, null, null, null)`, [appId]);
          await owner.query(`update meta.web_request_log set next_attempt_at = now() + interval '1 hour' where app_id = $1 and status = 'retry' and url like '%e2e-responsive%'`, [appId]);
          await owner.query(`delete from meta.webhook_event where app_id = $1 and event_key like 'e2e-responsive%'`, [appId]);
          const ev = (await owner.one(`insert into meta.webhook_event (app_id, module, path, event_key, headers, content_type, body, state, attempts, error)
            values ($1, 'hr', 'events/crm', 'e2e-responsive-event-with-a-rather-long-identifier-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '{"x-crm-event": "contact.updated"}', 'application/json',
                    convert_to('{"id": "e2e", "note": "averyveryverylongvaluewithoutanyspacesaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}', 'UTF8'), 'failed', 3,
                    '[P0001] a_rather_long_error_without_spaces_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') returning id`, [appId])).id;
          return { rest_requests: '/builder/sql/rest/requests', rest_events: '/builder/sql/rest/events', rest_event: `/builder/sql/rest/events/${ev}`,
            rest_webhook_handler: `/builder/sql/rest/modules/${m}/handler?t=${encodeURIComponent('events/crm')}&m=POST` };
        })()),
        // (sprint 106) the change log, with a long change set
        sql_changes: await (async () => {
          await owner.query(`delete from meta.change_set where schema_name = 'hr' and name = 'e2e_responsive_change_with_a_rather_long_name'`);
          await owner.query(`insert into meta.change_set (workspace_id, schema_name, name, author, source, sql, object_name) values (1, 'hr', 'e2e_responsive_change_with_a_rather_long_name', 'admin', 'worksheet',
            'comment on table hr.emp is ''A rather long comment without spaces: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'';', 'emp')`);
          return '/builder/sql/changes?schema=hr';
        })(),
        // (sprint 67) REST source catalogs, a data source from one, the workspace's export and import
        rest_catalogs: '/builder/rest-catalogs',
        ...(await (async () => {
          await owner.query(`delete from meta.rest_catalog where workspace_id = 1 and name = 'E2E catalog'`);
          const c = (await owner.one(`insert into meta.rest_catalog (workspace_id, name, description, base_url, source, api_version)
            values (1, 'E2E catalog', 'A catalog with a long base URL and a long path, to see that they wrap', 'https://a-rather-long-host-name.api.example.com/version-one/with/a/long/base/path', 'openapi', '1.0.0') returning id`)).id;
          const sid = (await owner.one(`insert into meta.rest_catalog_service (catalog_id, name, description, path, params, columns, key_columns, operations)
            values ($1, 'LIST_THINGS_WITH_A_RATHER_LONG_NAME', 'List the things', '/things/{thing_id}/children-of-the-thing?expand=everything-there-is',
                    '[{"name": "thing_id", "in": "path", "required": true}, {"name": "page_size", "in": "query", "key": "pageSize"}]', '[{"name": "id", "path": "id", "type": "integer"}]',
                    '{id}', '{"update": {"method": "PUT", "path": "/{id}"}}') returning id`, [c])).id;
          return { rest_catalog: `/builder/rest-catalogs/${c}`, rest_catalog_service: `/builder/rest-catalogs/${c}?service=${sid}`, rest_source_new: `/builder/apps/${appId}/shared?new=rest_source` };
        })()),
        workspace_export: '/builder/workspace-export',
        rest_module: `/builder/apps/${appId}/shared?c=rest_module-${(await owner.one(`select id from meta.rest_module where app_id = $1 and name = 'v1'`, [appId])).id}`,
        workflow: `/builder/apps/${appId}/shared?c=workflow_definition-${(await owner.one(`select id from meta.workflow_definition where app_id = $1 and name = 'ONBOARDING'`, [appId])).id}`,
        // (sprint 114) a workflow with a draft step in its development version, and migrating an instance of version 1 (a preview)
        ...(await (async () => {
          const def = (await owner.one(`select id from meta.workflow_definition where app_id = $1 and name = 'SALARY_CHANGE'`, [appId])).id;
          await owner.query(`delete from meta.workflow where app_id = $1 and name = 'SALARY_CHANGE' and title like 'Salary of E2E%'`, [appId]);
          const wf = await owner.tx(async (c) => {
            await c.query(`select set_config('pgkiln.app_id', $1, true), set_config('pgkiln.app_user', 'blake', true)`, [String(appId)]);
            return (await c.query(`select meta.start_workflow('SALARY_CHANGE', '7499', '{"ENAME": "E2E with a rather long name for a phone", "NEW_SAL": 1700}') as id`)).rows[0].id;
          });
          await owner.query(`update meta.workflow w set version = '1', state = 'faulted', error = 'e2e: kept still', steps = (select x->'steps' from meta.workflow_definition d, jsonb_array_elements(d.inactive_versions) x
                              where d.id = w.definition_id and x->>'version' = '1') where w.id = $1`, [wf]);
          const migrate = `/builder/apps/${appId}/shared/workflow_definition/${def}/migrate`;
          return { workflow_drafts: `/builder/apps/${appId}/shared?c=workflow_definition-${def}`, workflow_migrate: migrate,
            workflow_migrate_preview: `${migrate}?preview=1&to=2&wf=${wf}&m.APPROVE=APPROVE` };
        })()),
        task_definition: `/builder/apps/${appId}/shared?c=task_definition-${(await owner.one(`select id from meta.task_definition where app_id = $1 and name = 'LEAVE_APPROVAL'`, [appId])).id}`,
        document: `/builder/apps/${appId}/shared?c=document_template-${(await owner.one(`select id from meta.document_template where app_id = $1 and name = 'EMPLOYEE_SHEET'`, [appId])).id}`,
        used_in: `/builder/apps/${appId}/shared?c=lov-${(await owner.one(`select id from meta.lov where app_id = $1 and name = 'DEPARTMENTS'`, [appId])).id}`,
        globalization: `/builder/apps/${appId}/globalization?lang=nl`,
        designer: `/builder/pages/${pageId}`,
        report_region: await (async () => {
          const r = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 2 and r.type = 'report'`, [appId]);
          return `/builder/pages/${r.page_id}?c=region-${r.id}`;
        })(),
        ...Object.fromEntries(
          (await owner.query(`select distinct on (r.type) r.type, r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id
                               where p.app_id = $1 and r.type in ('grid', 'chart', 'cards', 'calendar', 'facets', 'template_component') order by r.type, r.id`, [appId])).rows
            .map((r) => [`${r.type}_region`, `/builder/pages/${r.page_id}?c=region-${r.id}`]),
        ),
        template_component: `/builder/apps/${appId}/shared?c=template_component-${(await owner.one(`select id from meta.template_component where app_id = $1 and static_id = 'contact_card'`, [appId])).id}`,
        template_import: `/builder/apps/${appId}/shared?new=template_component`,
        web_credential: `/builder/apps/${appId}/shared?c=web_credential-${(await owner.one(`select id from meta.web_credential where app_id = $1 and name = 'HR_API'`, [appId])).id}`,
        rest_source: `/builder/apps/${appId}/shared?c=rest_source-${(await owner.one(`select id from meta.rest_source where app_id = $1 and name = 'DEPARTMENT'`, [appId])).id}`,
        rest_region: await (async () => {
          const r = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 23 and r.rest_source is not null and r.type = 'report'`, [appId]);
          return `/builder/pages/${r.page_id}?c=region-${r.id}`;
        })(),
        column_templates: await (async () => {
          const r = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 19 and r.type = 'report'`, [appId]);
          return `/builder/pages/${r.page_id}?c=region-${r.id}`;
        })(),
        build_option: `/builder/apps/${appId}/shared?c=build_option-${(await owner.one(`select id from meta.build_option where app_id = $1 and name = 'LEAVE_FORECAST'`, [appId])).id}`,
        ...Object.fromEntries(
          await Promise.all(['computation', 'branch'].map(async (k) => {
            const r = await owner.one(`select x.id, x.page_id from meta.${k} x join meta.page p on p.id = x.page_id where p.app_id = $1 and p.page_no = 22 order by x.seq limit 1`, [appId]);
            return [k, `/builder/pages/${r.page_id}?c=${k}-${r.id}`];
          })),
        ),
        sql: '/builder/sql',
        // (sprint 179) the tour of the SQL Workshop: its first and last step
        sql_tour: '/builder/sql/tour', sql_tour_last: '/builder/sql/tour?step=99',
        objects: '/builder/sql/objects?schema=hr&k=table&o=hr.emp',
        objects_ddl: '/builder/sql/objects?schema=hr&k=table&o=hr.emp&tab=ddl',
        objects_home: '/builder/sql/objects?schema=hr&q=emp',
        // (sprint 74) Shared Components, a type's list, Settings tabs, Breadcrumbs, the app home's icon view
        shared_grid: `/builder/apps/${appId}/shared`,
        shared_list: `/builder/apps/${appId}/shared?type=nav_entry`,
        settings_security: `/builder/apps/${appId}/settings?tab=security`,
        breadcrumbs: `/builder/apps/${appId}/breadcrumbs`,
        app_icons: `/builder/apps/${appId}?view=icons`,
        load: '/builder/sql/load',
        unload: '/builder/sql/unload',
        unload_table: '/builder/sql/unload?table=hr.emp',
        unload_query: '/builder/sql/unload?source=query',
        // (sprint 35) Sample Data: the start page, the tables of a schema, the generator form and a saved generator (HR example part 40)
        sample_data: '/builder/sql/sample-data',
        sample_data_tables: '/builder/sql/sample-data?schema=hr',
        sample_data_form: '/builder/sql/sample-data?schema=hr&t=dept&t=emp&t=leave_request',
        sample_data_saved: `/builder/sql/sample-data/${(await owner.one(`select id from meta.data_generator where name = 'HR demo staff'`)).id}`,
        scripts: '/builder/sql/scripts',
        script_new: '/builder/sql/scripts/new',
        script: `/builder/sql/scripts/${(await owner.one(`insert into meta.sql_script (name, content) values ('E2E script', 'select empno, ename, job, hiredate, sal, comm, deptno from hr.emp;\nselect 1/0;')
          on conflict (workspace_id, name) do update set content = excluded.content returning id`)).id}`,
        script_run: `/builder/sql/scripts/runs/${(await owner.one(`insert into meta.sql_script_run (script_name, run_by, statements, succeeded, failed, results) values ('E2E script', 'admin', 2, 1, 1, $1) returning id`, [JSON.stringify([
          { n: 1, line: 1, sql: 'select empno, ename, job, hiredate, sal, comm, deptno from hr.emp', status: 'ok', command: 'SELECT', rows: 2, ms: 1,
            columns: ['empno', 'ename', 'job', 'hiredate', 'sal', 'comm', 'deptno'], sample: [['7369', 'SMITH', 'CLERK', '1980-12-17', '850.00', null, '20'], ['7499', 'ALLEN', 'SALESMAN', '1981-02-20', '1600.00', '300.00', '30']] },
          { n: 2, line: 2, sql: 'select 1/0', status: 'error', error: 'division by zero', ms: 0 },
        ])])).id}`,
        quick_sql: '/builder/sql/quick',
        query_builder: '/builder/sql/query?schema=hr&t=emp&t=dept&c=t1.ename&c=t1.job&c=t2.dname&wc=t1.sal&wo=%3E&wv=1000&oc=t1.ename',
        // (sprint 98) the Data Modeler: the diagrams, a diagram, its data dictionary
        data_modeler: '/builder/sql/modeler',
        ...await (async () => {
          const id = (await owner.one(`insert into meta.sql_diagram (name, schema_name, objects, created_by) values ('E2E diagram', 'hr', '[{"name":"emp","x":20,"y":20},{"name":"dept","x":20,"y":420},{"name":"leave_request","x":320,"y":20}]', 'admin')
            on conflict (workspace_id, name) do update set objects = excluded.objects returning id`)).id;
          return { data_modeler_diagram: `/builder/sql/modeler/${id}`, data_modeler_dictionary: `/builder/sql/modeler/${id}/dictionary`, data_modeler_ddl: `/builder/sql/modeler/${id}/ddl` };
        })(),
        data_load_def: `/builder/apps/${appId}/shared?c=data_load_def-${(await owner.one(`select id from meta.data_load_def where app_id = $1 and name = 'EMP_XML'`, [appId])).id}`,
        developers: '/builder/developers',
        security: '/builder/security',
        // (sprint 133) Instance settings with the lockout checks
        instance: '/builder/instance',
        users: '/builder/users',
        providers: '/builder/users/providers',
        directories: '/builder/users/directories',
        user: `/builder/users/${(await owner.one(`select id from meta.account where username = 'king'`)).id}`,
        // (sprint 31) lists, the list region, supporting objects, a locked page with comments
        list: `/builder/apps/${appId}/shared?c=list-${(await owner.one(`select id from meta.list where app_id = $1 and name = 'HR_SHORTCUTS'`, [appId])).id}`,
        list_entry: `/builder/apps/${appId}/shared?c=list_entry-${(await owner.one(`select id from meta.list_entry where app_id = $1 and list_name = 'HR_SHORTCUTS' order by seq limit 1`, [appId])).id}`,
        list_region: await (async () => {
          const r = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 31 and r.type = 'list' order by r.seq, r.id limit 1`, [appId]);
          return `/builder/pages/${r.page_id}?c=region-${r.id}`;
        })(),
        supporting_objects: `/builder/apps/${appId}/supporting-objects?imported=1`,
        locked_page: `/builder/pages/${(await owner.one('select id from meta.page where app_id = $1 and page_no = 31', [appId])).id}`,
        // (sprint 32) step 2 of the create page wizards
        ...Object.fromEntries(
          [['form', 'hr.emp'], ['cards', 'hr.emp'], ['calendar', 'hr.leave_request'], ['chart', 'hr.emp'], ['map', 'hr.dept'], ['facets', 'hr.emp'], ['master_detail', 'hr.dept'], ['report_form', 'hr.dept']]
            .map(([kind, table]) => [`wizard_${kind}`, `/builder/apps/${appId}/wizard?kind=${kind}&table=${table}`]),
        ),
        // (sprint 137) Create page: the grid (Component, Feature, Copy), a type's table step, step 2 of the new types,
        // a feature's review, and the copy steps (HR page 3 with its shared components)
        create_page: `/builder/apps/${appId}/create-page`,
        create_page_feature: `/builder/apps/${appId}/create-page?tab=feature`,
        create_page_copy: `/builder/apps/${appId}/create-page?tab=copy`,
        create_page_tree: `/builder/apps/${appId}/create-page?type=tree`,
        create_page_blank: `/builder/apps/${appId}/create-page?type=blank`,
        ...Object.fromEntries(
          [['report', 'hr.emp'], ['smart_filters', 'hr.emp'], ['tree', 'hr.emp'], ['timeline', 'hr.leave_request'], ['media_list', 'hr.dept'], ['content_row', 'hr.emp'],
            ['comments', 'hr.leave_request'], ['data_load', 'hr.dept'], ['wizard', 'hr.emp'], ['search', ''], ['tasks', ''], ['workflows', ''], ['dashboard', '']]
            .map(([kind, table]) => [`wizard_${kind}`, `/builder/apps/${appId}/wizard?kind=${kind}${table ? `&table=${table}` : ''}`]),
        ),
        feature_config: `/builder/apps/${appId}/features/config`,
        feature_email: `/builder/apps/${appId}/features/email`,
        copy_page_pages: `/builder/apps/${appId}/copy-page?from=${appId}`,
        copy_page_map: `/builder/apps/${appId}/copy-page?from=${appId}&page=3`,
        // (sprint 34) working copies: the list, and a copy compared with a long difference shown
        working_copies: `/builder/apps/${appId}/working-copies`,
        working_copy_compare: await (async () => {
          await owner.query(`delete from meta.app where alias in ('hr-e2e', 'e2e-library', 'e2e-subscriber')`);
          const id = await createCopy(appId, 'e2e', 'admin');
          await owner.query(`update meta.lov set query = $2 where app_id = $1 and name = 'JOBS'`, [id, 'select job_title as d, job_id as r from hr.job where job_title is not null and job_id is not null order by job_title, job_id -- a long changed line']);
          await owner.query(`update meta.page set name = 'Staff' where app_id = $1 and page_no = 2`, [id]);
          return `/builder/apps/${id}/compare?c=shared%2Flovs%2Fjobs`;
        })(),
        // (sprint 34) subscriptions: a library application and a subscriber
        ...(await (async () => {
          await owner.query(`delete from meta.app where alias in ('e2e-library', 'e2e-subscriber')`);
          const lib = (await owner.one(`insert into meta.app (alias, name, app_type, db_role) values ('e2e-library', 'E2E shared components library', 'library', 'hr_app') returning id`)).id;
          const sub = (await owner.one(`insert into meta.app (alias, name, db_role) values ('e2e-subscriber', 'E2E subscriber', 'hr_app') returning id`)).id;
          await owner.query(`insert into meta.lov (app_id, name, query) values ($1, 'DEPARTMENTS_WITH_A_LONG_NAME', 'select dname as d, deptno as r from hr.dept')`, [lib]);
          await owner.query(`insert into meta.authz_scheme (app_id, name, type, value, error_message) values ($1, 'MANAGERS', 'role', 'manager', 'Managers only.')`, [lib]);
          await subscribe(sub, lib, 'lov', 'DEPARTMENTS_WITH_A_LONG_NAME', 'admin');
          return { subscriptions: `/builder/apps/${sub}/subscriptions`, subscribers: `/builder/apps/${lib}/subscriptions` };
        })()),
        // (sprint 35) create application from pasted data and from existing tables
        create_paste: '/builder/create/paste',
        create_tables: '/builder/create/tables?schema=hr',
        // (sprint 35) the Data Reporter region's settings (data sources and their columns)
        data_reporter_region: await (async () => {
          const r = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 36 and r.type = 'data_reporter'`, [appId]);
          return `/builder/pages/${r.page_id}?c=region-${r.id}`;
        })(),
        // (sprint 36) AI services (a service with usage rows), one service, and an application's AI usage
        ...(await (async () => {
          await owner.query(`delete from meta.ai_service where name = 'E2E_CLAUDE_WITH_A_LONG_SERVICE_NAME'`);
          const svc = (await owner.one(`insert into meta.ai_service (name, description, provider, model, effort, base_url)
            values ('E2E_CLAUDE_WITH_A_LONG_SERVICE_NAME', 'A service for the responsive tests', 'anthropic', 'claude-opus-5-5', 'medium', 'https://gateway.example.com/a/very/long/path/without/breaks') returning id`)).id;
          await owner.query(`insert into meta.app_ai_service (app_id, service_id, max_requests, max_tokens) values ($1, $2, 100, 200000)`, [appId, svc]);
          await owner.query(`insert into meta.ai_usage (app_id, page_no, username, service_id, service, provider, model, source, input_tokens, output_tokens, duration_ms, status, message)
            values ($1, 37, 'king', $2, 'E2E_CLAUDE_WITH_A_LONG_SERVICE_NAME', 'anthropic', 'claude-opus-5-5', 'process', 1234, 567, 2345, 'ok', null),
                   ($1, 37, 'king', $2, 'E2E_CLAUDE_WITH_A_LONG_SERVICE_NAME', 'anthropic', 'claude-opus-5-5', 'dynamic_action', 0, 0, 120, 'error', 'rate_limit 429')`, [appId, svc]);
          return { ai_services: '/builder/ai', ai_service: `/builder/ai/${svc}`, ai_usage: `/builder/apps/${appId}/ai` };
        })()),
        // (sprint 36) the AI assistant region's settings and a report's "Ask in your own words" (HR page 38)
        ...(await (async () => {
          const rs = (await owner.query(`select r.id, r.page_id, r.type from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 38 and r.type in ('ai_assistant', 'report')`, [appId])).rows;
          const at = (type: string) => { const r = rs.find((x) => x.type === type); return `/builder/pages/${r.page_id}?c=region-${r.id}`; };
          return { ai_assistant_region: at('ai_assistant'), ai_filter_region: at('report') };
        })()),
        // (sprint 36) App Builder AI: SQL Workshop → AI, describe a table, create pages with AI
        sql_ai: '/builder/sql/ai',
        sql_ai_describe: '/builder/sql/ai/describe?schema=hr&table=leave_request',
        ai_pages: `/builder/apps/${appId}/ai-pages`,
        // (sprint 36) blueprints: the list and the editor with the example
        blueprints: '/builder/blueprints',
        blueprint_new: '/builder/blueprints/new',
        // (sprint 50) mail services, one service (the HR example's), an application's mail (with a long row);
        // a search configuration and an e-mail template in Shared Components
        ...(await (async () => {
          const svc = (await owner.one(`select id from meta.mail_service where name = 'DEVELOPMENT_LOG'`)).id;
          await owner.query(`insert into meta.mail_queue (app_id, from_address, to_addresses, cc_addresses, subject, body_text, status, attempts, message)
            values ($1, 'hr@example.com', $2, '{c@example.com}', $3, 'x', 'error', 5, $4)`,
            [appId, ['a.very.long.address.without.spaces.for.the.responsive.test@example.com', 'b@example.com'], 'E2E a subject that is rather long ' + 'y'.repeat(80), 'The mail service refused the message (HTTP 422): ' + 'z'.repeat(120)]);
          const search = (await owner.one(`select id from meta.search_config where app_id = $1 and name = 'EMPLOYEES'`, [appId])).id;
          const template = (await owner.one(`select id from meta.email_template where app_id = $1 and name = 'LEAVE_DECIDED'`, [appId])).id;
          const r = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 42 and r.type = 'search'`, [appId]);
          return {
            mail_services: '/builder/mail', mail_service: `/builder/mail/${svc}`, app_mail: `/builder/apps/${appId}/mail`,
            mail_new: '/builder/mail/new', mail_new_smtp: '/builder/mail/new?provider=smtp', mail_new_graph: '/builder/mail/new?provider=graph',
            search_config: `/builder/apps/${appId}/shared?c=search_config-${search}`, email_template: `/builder/apps/${appId}/shared?c=email_template-${template}`,
            search_region: `/builder/pages/${r.page_id}?c=region-${r.id}`,
            // (sprint 51) backups, availability and feedback
            backups: `/builder/apps/${appId}/backups`, availability: `/builder/apps/${appId}/availability`, feedback: `/builder/apps/${appId}/feedback`,
          };
        })()),
        // (sprint 99) Administration → Database Users: the list, a new role's form and a role
        db_users: '/builder/db-users', db_user_new: '/builder/db-users/new', db_user: '/builder/db-users/role/hr_app',
        // (sprint 103) Schema Export / Import: the jobs, the export form, the import page, a job with a long log, an upload's import form
        ...(await (async () => {
          const ids = (await owner.query(`insert into meta.dump_job (kind, status, username, schema_name, options, file_name, original_name, bytes, log, error, started_at, finished_at, expires_at) values
            ('export', 'failed', 'e2e_dump', 'hr', '{"format":"custom","content":"all","tables":[],"exclude":[],"privileges":true}', null, null, 123456,
             $1, 'pg_dump ended with exit code 1', now() - interval '1 minute', now(), null),
            ('import', 'uploaded', 'e2e_dump', null, '{}', 'upload-e2e-0.dump', $2, 2048, '', null, null, null, now() + interval '1 day') returning id::int`,
            ['pg_dump: dumping contents of table "hr.a_table_with_a_rather_long_name_for_the_responsive_test"\n'.repeat(40) + 'x'.repeat(300), 'an-uploaded-dump-file-with-a-long-name-without-spaces-' + 'y'.repeat(60) + '.dump'])).rows.map((r) => r.id);
          return { data_pump: '/builder/sql/data-pump', data_pump_export: '/builder/sql/data-pump/export?schema=hr', data_pump_import: '/builder/sql/data-pump/import',
            data_pump_job: `/builder/sql/data-pump/job/${ids[0]}`, data_pump_import_form: `/builder/sql/data-pump/job/${ids[1]}/import` };
        })()),
        // (sprint 101) SQL Workshop › Scheduling: pg_cron (or test/pgcron-mock.ts) with a job, a long one and runs
        ...(await (async () => {
          const { mockPgCron, addRun } = await import('../pgcron-mock.ts');
          await mockPgCron();
          await owner.query(`select cron.unschedule(jobid) from cron.job where jobname like 'e2e %'`);
          const id = (await owner.one(`select cron.schedule_in_database('e2e nightly vacuum', '0 2 * * *', 'vacuum analyze', current_database()) as id`)).id;
          await owner.query(`select cron.schedule_in_database($1, '*/15 8-18 * jan-mar 1-5', $2, current_database(), active := false)`,
            ['e2e a job with a rather long name to see how it wraps on a phone ' + 'x'.repeat(60), 'select ' + 'a_long_column_name_without_spaces, '.repeat(12) + '1']);
          await addRun(String(id), 'succeeded', 'VACUUM');
          await addRun(String(id), 'failed', 'ERROR: a long error message without spaces ' + 'e'.repeat(120));
          return { scheduling: '/builder/sql/scheduling', scheduling_new: '/builder/sql/scheduling/new', scheduling_job: `/builder/sql/scheduling/job/${id}`,
            scheduling_history: '/builder/sql/scheduling/history', scheduling_purge: '/builder/sql/scheduling/history/purge' };
        })()),
        // (sprint 109) the Workspace home and the App Builder at /builder/apps
        workspace_home: '/builder/home',
        app_builder: '/builder/apps',
        // (sprint 111) Shared Components → AI Agents (the HR example's agent and tools), a tool call with long arguments on AI usage
        ...(await (async () => {
          await owner.query(`insert into meta.ai_tool_call (app_id, page_no, username, agent, tool, type, arguments, status, duration_ms, message)
            values ($1, 46, 'king', 'HR_AGENT', 'top_earners', 'sql', $2, 'error', 12, $3)`,
            [appId, JSON.stringify({ DNAME: 'a-long-department-name-without-any-spaces-'.repeat(4) }), 'The query failed: ' + 'q'.repeat(150)]);
          return {
            ai_agents: `/builder/apps/${appId}/ai-agents`, ai_agent: `/builder/apps/${appId}/ai-agents/agent?name=HR_AGENT`, ai_agent_new: `/builder/apps/${appId}/ai-agents/agent`,
            ai_tool: `/builder/apps/${appId}/ai-agents/tool?name=top_earners`, ai_tool_navigate: `/builder/apps/${appId}/ai-agents/tool?name=open_employee`,
            ai_usage_tool_calls: `/builder/apps/${appId}/ai`,
            // (sprint 136) Shared Components → Vector providers, a provider, a Retrieve tool
            vector_providers: `/builder/apps/${appId}/vector-providers`, vector_provider: `/builder/apps/${appId}/vector-providers/provider?name=POLICY_EMBEDDINGS`,
            ai_tool_retrieve: `/builder/apps/${appId}/ai-agents/tool?name=policy_search`,
          };
        })()),
        // (sprint 110) App Builder → Data Reporter: datasets, a new one (schema step), the HR dataset with a preview, import, a reporting application
        ...(await (async () => {
          const id = (await owner.one(`select id from meta.dataset where workspace_id = 1 and name = 'hr'`)).id;
          return { reporter: '/builder/reporter', reporter_new: '/builder/reporter/datasets/new?schema=hr', reporter_dataset: `/builder/reporter/datasets/${id}?preview=1`,
            reporter_import: '/builder/reporter/import', reporter_app_new: '/builder/reporter/apps/new?dataset=hr' };
        })()),
        // (sprint 113) Team Development: the issues, the board by label and by milestone, the HR example's issue (part 66),
        // a new issue from a template, labels, milestones, templates and the set-up wizard
        ...(await (async () => {
          const id = (await owner.one(`select id from meta.team_issue where workspace_id = 1 and title = 'Salary rounding on page 12'`)).id;
          await owner.query(`delete from meta.team_issue_comment where issue_id = $1 and author = 'e2e_other_developer'`, [id]);
          await owner.query(`insert into meta.team_issue_comment (issue_id, author, body) values ($1, 'e2e_other_developer', $2)`, [id, 'A long comment without spaces: ' + 'y'.repeat(120) + '\n\n```\n' + 'select ' + 'z'.repeat(150) + '\n```']);
          const tpl = (await owner.one(`select id from meta.team_template where workspace_id = 1 and kind = 'issue' order by id limit 1`)).id;
          return { team: '/builder/team', team_board: '/builder/team/board', team_board_milestone: '/builder/team/board?by=milestone', team_issue: `/builder/team/issues/${id}`,
            team_new: `/builder/team/issues/new?template=${tpl}`, team_labels: '/builder/team/labels', team_milestones: '/builder/team/milestones',
            team_templates: '/builder/team/templates', team_setup: '/builder/team/setup', hr_page_12: `/builder/apps/${appId}/pages/12` };
        })()),
        // (sprint 118) Administration → Mail queue (a slow call, a long failure), Network access (a long refusal, a URL check), the workspace's mail service
        ...(await (async () => {
          await owner.query(`insert into meta.mail_queue (app_id, to_addresses, subject, body_text, status, attempts, message, service, provider, duration_ms, last_attempt_at, sent_at)
            values ($1, '{a.rather.long.address.for.the.mail.queue.on.a.phone@example.com}', 'E2E a slow one with a long subject ' || repeat('s', 60), 'x', 'sent', 1, null, 'DEVELOPMENT_LOG', 'log', 4321, now(), now()),
                   ($1, '{x@example.com}', 'E2E failed yesterday', 'x', 'error', 5, 'The SMTP server refused the message: 550 5.1.1 ' || repeat('n', 120), 'DEVELOPMENT_LOG', 'smtp', 812, now() - interval '1 day', null)`, [appId]);
          await owner.query(`insert into meta.network_refusal (workspace_id, app_id, what, host, url, list, message) values (1, $1, 'e2e REST data source WITH_A_RATHER_LONG_NAME', $2, $3, 'workspace', 'refused')`,
            [appId, 'a-rather-long-host-name-without-spaces.api.example.com:8443', 'https://a-rather-long-host-name-without-spaces.api.example.com:8443/v1/' + 'p'.repeat(120)]);
          return { mail_queue: '/builder/mail-queue', mail_queue_week: `/builder/mail-queue?period=168&app=${appId}`, network: '/builder/network',
            network_check: `/builder/network?ws=1&url=${encodeURIComponent('https://a-rather-long-host-name-without-spaces.api.example.com/v1/items')}`,
            workspace_mail: '/builder/workspaces/1/mail', workspace_mail_graph: '/builder/workspaces/1/mail?provider=graph' };
        })()),
        // (sprint 139, AP-6) OpenTelemetry: a long collector URL, a long problem, a workspace with its own collector
        ...(await (async () => {
          await owner.query(`insert into meta.setting (name, value) values ('otel_endpoint', $1), ('otel_enabled', 'false'), ('metrics_endpoint', 'true')
            on conflict (name) do update set value = excluded.value`, ['https://a-rather-long-collector-host-name-without-spaces.otel.example.com:4318/' + 'p'.repeat(60)]);
          await owner.query(`update meta.workspace set telemetry = 'own', telemetry_endpoint = $1 where id = 1`, ['https://a-rather-long-collector-host-name-without-spaces.otel.example.com/' + 'q'.repeat(60)]);
          return { telemetry: '/builder/telemetry', workspace_telemetry: '/builder/workspaces/1/telemetry' };
        })()),
        // (sprint 140, AP-4) HR page 50 in the Page Designer: a shuttle, a classic report, the page's help text
        ...(await (async () => {
          const rs = (await owner.query(`select i.id, i.page_id from meta.item i join meta.page p on p.id = i.page_id where p.app_id = $1 and p.page_no = 50 and i.type = 'shuttle'`, [appId])).rows;
          const cr = await owner.one(`select r.id, r.page_id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 50 and r.type = 'classic_report' order by r.seq limit 1`, [appId]);
          return { hr_page_50: `/builder/apps/${appId}/pages/50`, shuttle_item: `/builder/pages/${rs[0].page_id}?c=item-${rs[0].id}`, classic_report_region: `/builder/pages/${cr.page_id}?c=region-${cr.id}` };
        })()),
        // (sprint 141, AP-7) static workspace files, remote servers (a long URL, a refused host), workspace web credentials (a long "valid for")
        ...(await (async () => {
          await owner.query(`insert into meta.workspace_file (workspace_id, name, mime, content) values (1, 'a-rather-long-workspace-file-name-without-spaces.css', 'text/css', 'body{}')
            on conflict (workspace_id, name) do nothing`);
          await owner.query(`insert into meta.remote_server (workspace_id, static_id, name, description, base_url, env_var) values
            (1, 'E2E_SERVER_WITH_A_RATHER_LONG_STATIC_ID', 'E2E server', 'A server with a long URL', 'https://a-rather-long-host-name-without-spaces.api.example.com/version-one/with/a/long/base/path', 'PGKILN_SERVER_E2E_WITH_A_LONG_NAME')
            on conflict (workspace_id, static_id) do nothing`);
          const cred = (await owner.one(`insert into meta.workspace_credential (workspace_id, name, description, type, header_name, valid_for) values
            (1, 'E2E_WORKSPACE_KEY_WITH_A_LONG_NAME', 'An API key of the workspace', 'header', 'X-Api-Key', '{https://a-rather-long-host-name-without-spaces.api.example.com/version-one/}')
            on conflict (workspace_id, name) do update set description = excluded.description returning id`)).id;
          const srv = (await owner.one(`select id from meta.remote_server where workspace_id = 1 and static_id = 'E2E_SERVER_WITH_A_RATHER_LONG_STATIC_ID'`)).id;
          return { workspace_files: '/builder/workspace-files', workspace_file_new: '/builder/workspace-files?new=1', remote_servers: '/builder/remote-servers',
            remote_server_edit: `/builder/remote-servers?edit=${srv}`, workspace_credentials: '/builder/workspace-credentials', workspace_credential_edit: `/builder/workspace-credentials?edit=${cred}` };
        })()),
        // (sprint 142, AP-8) Shared Components → JSON sources (the list, HR's EMP_PROFILE with its arrays and DDL, a new one) and Table Properties › Document view
        json_sources: `/builder/apps/${appId}/json-sources`, json_source: `/builder/apps/${appId}/json-sources/source?name=EMP_PROFILE`,
        json_source_new: `/builder/apps/${appId}/json-sources/source`, document_view: '/builder/sql/objects/document?o=hr.dept',
        // (sprint 206, AX-5) the Page Designer's Utilities on the open page: View as text with the page checksum, the copy form of the page
        page_text: `/builder/apps/${appId}/pages/3/text`, page_copy: `/builder/apps/${appId}/copy-page?from=${appId}&page=3`,
        // (sprint 229, AX-8) HR's Global Page in the Page Designer, its text, and the Global Page step of Create page
        global_page: `/builder/apps/${appId}/pages/0`, global_page_text: `/builder/apps/${appId}/pages/0/text`,
        create_page_global: `/builder/apps/${(await owner.one(`insert into meta.app (alias, name, authentication, db_role) values ('e2e-global229', 'E2E Global Page', 'none', 'hr_app')
                                                                on conflict (alias) do update set name = excluded.name returning id`)).id}/create-page?type=global`,
        // (sprint 205, AX-1) HR page 2 in the Page Designer: a report column, and several columns at once
        ...(await (async () => {
          const r = await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and p.page_no = 2 and r.type = 'report'`, [appId]);
          return { report_column: `/builder/apps/${appId}/pages/2?c=column-${r.id}&col=sal`, report_columns: `/builder/apps/${appId}/pages/2?c=column-${r.id}&col=sal&col=job&col=hiredate` };
        })()),
      };
      await owner.query(`insert into meta.builder_lock (app_id, page_no, locked_by, note) values ($1, 31, 'e2e_other_developer', 'reworking the shortcuts') on conflict do nothing`, [appId]);
      await owner.query(`insert into meta.dev_comment (app_id, page_no, author, body) values ($1, 31, 'e2e_other_developer', $2), ($1, 0, 'e2e_other_developer', 'An application comment')`, [appId, 'A long comment without spaces: ' + 'x'.repeat(120)]);
      try {
        for (const [name, url] of Object.entries(urls)) {
          const res = await page.goto(`${base}${url}`);
          // a change of #hash alone stays on the page: no response
          if (!(String(url).includes('#') && res === null)) assert.equal(res?.status(), 200, name);
          await check(page, `builder-${name}`, vp);
          // (sprint 75) the SQL Workshop's tabs never scroll sideways (main tabs and a More menu)
          if (await page.locator('.sw-tabs').count())
            assert.ok(await page.locator('.sw-tabs').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${name}: the SQL Workshop tabs fit`);
          // the Workspace home keeps room between the Activity regions and the System message
          if (name === 'workspace_home') {
            const gap = await page.locator('.wh-top').evaluate((el) => el.nextElementSibling!.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
            assert.ok(gap >= 12, `workspace_home: ${gap}px between Activity and the System message`);
          }
        }
      } finally {
        await owner.query(`delete from meta.builder_lock where app_id = $1 and locked_by = 'e2e_other_developer'`, [appId]);
        await owner.query(`delete from meta.setting where name in ('otel_endpoint', 'otel_enabled', 'metrics_endpoint')`);
        await owner.query(`update meta.workspace set telemetry = 'instance', telemetry_endpoint = null where id = 1`);
        await owner.query(`delete from meta.workflow where app_id = $1 and name = 'SALARY_CHANGE' and title like 'Salary of E2E%'`, [appId]);
        await owner.query(`delete from meta.dump_job where username = 'e2e_dump'`);
        await owner.query(`delete from meta.app where alias = any('{hr-e2e,e2e-global229}')`);
        await owner.query(`delete from meta.dev_comment where app_id = $1 and author = 'e2e_other_developer'`, [appId]);
        await owner.query(`delete from meta.team_issue_comment where author = 'e2e_other_developer'`);
        await owner.query(`delete from meta.debug_view where app_id = $1 and path = '/a/hr/3' and username = 'king'`, [appId]);
        await owner.query(`delete from meta.ai_tool_call where app_id = $1 and agent = 'HR_AGENT' and duration_ms = 12`, [appId]);
        await owner.query(`delete from meta.ai_usage where service = 'E2E_CLAUDE_WITH_A_LONG_SERVICE_NAME'`);
        await owner.query(`delete from meta.ai_service where name = 'E2E_CLAUDE_WITH_A_LONG_SERVICE_NAME'`);
        await owner.query(`delete from meta.mail_queue where app_id = $1 and subject like 'E2E %'`, [appId]);
        await owner.query(`delete from meta.network_refusal where what like 'e2e %'`);
        await owner.query(`select cron.unschedule(jobid) from cron.job where jobname like 'e2e %'`);
        await (await import('../pgcron-mock.ts')).dropMockPgCron();
      }
      // (sprint 35) Sample Data: a preview (inserted and rolled back) of the HR example's saved generator
      {
        // (sprint 185, NX-S1) the HR tables have row level security and belong to the owner: the developer login's
        // insert is refused, so this preview runs on the Owner connection (with a reason), then goes back
        const runAs = async (form: Record<string, string>) => {
          const csrf = (await page.locator('input[name=__csrf]').first().getAttribute('value'))!;
          const res = await page.request.post(`${base}/builder/sql/run-as`, { form: { __csrf: csrf, ...form }, maxRedirects: 0 });
          assert.equal(res.status(), 303);
        };
        await page.goto(`${base}${urls.sample_data_saved}`);
        await runAs({ as: 'owner', reason: 'e2e: sample data into the owner\'s RLS tables' });
        await page.goto(`${base}${urls.sample_data_saved}`);
        await Promise.all([page.waitForNavigation(), page.click('button[name=action][value=preview]')]);
        assert.match(await page.content(), /Rolled back: nothing was saved/);
        await check(page, 'builder-sample_data_preview', vp);
        await runAs({ as: 'developer' });
      }
      // (sprint 32) create an application from a file: upload, step 2, the result and the generated pages
      const alias = `e2e-ff-${size.width}`;
      const schema = alias.replace(/-/g, '_');
      const dropApp = async () => {
        await owner.query('delete from meta.app where alias = $1', [alias]);
        await owner.query(`drop schema if exists ${schema} cascade`);
        if ((await owner.query('select 1 from pg_roles where rolname = $1', [`app_${schema}`])).rowCount) {
          await owner.query(`drop owned by app_${schema}`);
          await owner.query(`drop role app_${schema}`);
        }
      };
      await dropApp();
      try {
        await page.goto(`${base}/builder/create/file`);
        await check(page, 'builder-create_file', vp);
        const csv = ['Product name,Category,Description of the product,Price,In stock,Released', ...Array.from({ length: 12 }, (_, i) =>
          `Product ${i + 1},${['Tools', 'Toys', 'Garden'][i % 3]},A rather long description of product number ${i + 1} to see how wide text fits,${(i * 3.5 + 1).toFixed(2)},${i % 2 ? 'yes' : 'no'},2026-0${(i % 9) + 1}-1${i % 9}`)].join('\n');
        await page.setInputFiles('#f_file', { name: 'e2e-products.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
        await Promise.all([page.waitForURL(/\/builder\/create\/file\/[0-9a-f-]{36}/), page.locator('main button.btn-hot').click()]);
        await check(page, 'builder-create_file_step2', vp);
        await page.fill('#f_alias', alias);
        await page.selectOption('#f_authentication', 'none');
        await Promise.all([page.waitForNavigation(), page.locator('main button.btn-hot').click()]);
        assert.match(await page.locator('main').innerText(), /12 row\(s\) loaded/);
        await check(page, 'builder-create_file_done', vp);
        for (const p of [2, 4, 5]) {
          const res = await page.goto(`${base}/a/${alias}/${p}`);
          assert.equal(res?.status(), 200, `${alias} page ${p}`);
          await check(page, `app-from-file-${p}`, vp);
        }
      } finally {
        await dropApp();
      }
      // (sprint 182) Import → From Oracle APEX: the upload, the report (a wide table) and the import
      const apexAlias = `e2e-apex-${size.width}`;
      await owner.query('delete from meta.app where alias = $1', [apexAlias]);
      try {
        await page.goto(`${base}/builder/import/apex`);
        await check(page, 'builder-import_apex', vp);
        await page.setInputFiles('#f_file', { name: 'f100.sql', mimeType: 'application/sql', buffer: readFileSync(new URL('../fixtures/apex/f100.sql', import.meta.url)) });
        await Promise.all([page.waitForURL(/\/builder\/import\/apex\/[0-9a-f-]{36}/), page.locator('main button.btn-hot').click()]);
        assert.match(await page.locator('main').innerText(), /PLSQL_ERROR/);
        await check(page, 'builder-import_apex_report', vp);
        await page.locator('details.apx-mapped > summary').click();
        await check(page, 'builder-import_apex_report_all', vp);
        await page.fill('#f_alias', apexAlias);
        await Promise.all([page.waitForURL(/\/builder\/apps\/\d+$/), page.locator('main button.btn-hot').click()]);
        assert.match(await page.locator('body').innerText(), /imported from APEX/);
      } finally {
        await owner.query('delete from meta.app where alias = $1', [apexAlias]);
      }
      // (sprint 35) a workbook with several sheets: step 2 with a section per sheet and foreign keys, the result, the dashboard
      const wbAlias = `e2e-wb-${size.width}`;
      const dropWb = async () => {
        const sch = wbAlias.replace(/-/g, '_');
        await owner.query('delete from meta.app where alias = $1', [wbAlias]);
        await owner.query(`drop schema if exists ${sch} cascade`);
        if ((await owner.query('select 1 from pg_roles where rolname = $1', [`app_${sch}`])).rowCount) {
          await owner.query(`drop owned by app_${sch}`);
          await owner.query(`drop role app_${sch}`);
        }
      };
      await dropWb();
      try {
        const book = workbook([
          { name: 'Departments with a rather long sheet name', rows: [['ID', 'Name', 'City'], ...Array.from({ length: 6 }, (_, i) => [i + 1, `Department ${i + 1}`, ['Utrecht', 'Delft'][i % 2]])] },
          { name: 'Employees', rows: [['Employee ID', 'Name', 'Department ID', 'A rather long column heading without breaks_to_wrap'], ...Array.from({ length: 12 }, (_, i) => [i + 1, `Person ${i + 1}`, [1, 1, 1, 1, 2, 2, 3, 4, 5, 6, 6, 6][i], 'x'.repeat(40)])] },
        ]);
        await page.goto(`${base}/builder/create/file`);
        await page.setInputFiles('#f_file', { name: 'e2e-company.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: book });
        await Promise.all([page.waitForURL(/\/builder\/create\/file\/[0-9a-f-]{36}/), page.locator('main button.btn-hot').click()]);
        await check(page, 'builder-create_file_sheets', vp);
        await page.fill('#f_alias', wbAlias);
        await page.fill('#f_s0_table', 'departments');
        await page.selectOption('#f_authentication', 'none');
        // without JavaScript: the form is posted to redraw the proposals for the new table name
        await Promise.all([page.waitForNavigation(), page.getByRole('button', { name: 'Update the proposals' }).click()]);
        assert.equal(await page.isChecked('input[name="fk_1_2"]'), true, 'employees.department_id → departments.id');
        await Promise.all([page.waitForNavigation(), page.locator('main button.btn-hot').click()]);
        assert.match(await page.locator('main').innerText(), /12 row\(s\) loaded/);
        await check(page, 'builder-create_file_sheets_done', vp);
        // (sprint 79) an uneven spread: a dashboard chart only says something when the groups differ
        const res = await page.goto(`${base}/a/${wbAlias}/6`);
        assert.equal(res?.status(), 200, `${wbAlias} dashboard`);
        await check(page, 'app-from-sheets-dashboard', vp);
      } finally {
        await dropWb();
      }
      await page.context().close();
    });

    // (sprint 110) a reporting application on the HR dataset: an editor's welcome page and report editor with a chart,
    // the published report as a viewer (by its stable URL), with and without JavaScript
    test('reporting application pages fit the screen', async () => {
      const alias = `e2e-rep-${size.width}`;
      const role = `app_${alias.replace(/-/g, '_')}`;
      const drop = async () => {
        await owner.query('delete from meta.app where alias = $1', [alias]);
        if ((await owner.query('select 1 from pg_roles where rolname = $1', [role])).rowCount) {
          await owner.query(`drop owned by ${role}`);
          await owner.query(`drop role ${role}`);
        }
      };
      await drop();
      try {
        const { checkNewApp } = await import('../../src/builder/newapp.ts');
        const { createReportingApp } = await import('../../src/reporting-app.ts');
        const sets = (await owner.query(`select * from meta.dataset where workspace_id = 1 and name = 'hr'`)).rows;
        const checked = await checkNewApp({ name: 'HR reports with a rather long name for a phone', alias, schema: 'hr', authentication: 'app_users', admin_user: 'king' }, 1);
        const id = (await owner.tx((c) => createReportingApp(c, checked, sets))).id;
        await owner.query(`insert into meta.app_access (app_id, account_id, roles) select $1, id, '{}' from meta.account where username = 'allen'`, [id]);
        const rid = (await owner.one(`select r.id from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and r.type = 'data_reporter'`, [id])).id;
        const rep = (await owner.one(`insert into meta.data_report (app_id, region_id, username, name, description, shared, definition) values ($1, $2, 'king', 'Salary by department', 'Head count and salaries per department.', true,
          '{"source": "hr", "columns": [], "filters": [], "group": ["dname"], "aggregates": [{"fn": "count", "column": ""}, {"fn": "sum", "column": "sal"}], "sort": [], "chart": "bar"}') returning id`, [id, rid])).id;
        for (const js of [true, false]) {
          const page = await (await newContext({ viewport: size, javaScriptEnabled: js })).newPage();
          await login(page, `/a/${alias}/login`, 'king', 'king');
          for (const [name, url] of [['home', `/a/${alias}/1`], ['editor', `/a/${alias}/1?dr${rid}_src=hr&dr${rid}_g=dname&dr${rid}_af=sum&dr${rid}_ac=sal&dr${rid}_ch=bar`], ['report', `/a/${alias}/reports/${rep}`]]) {
            const res = await page.goto(`${base}${url}`);
            assert.equal(res?.status(), 200, name);
            await check(page, `app-reporting-${name}${js ? '' : '-nojs'}`, vp);
          }
          await page.context().close();
        }
        const viewer = await (await newContext({ viewport: size })).newPage();
        await login(viewer, `/a/${alias}/login`, 'allen', 'allen');
        await viewer.goto(`${base}/a/${alias}/reports/${rep}`);
        assert.match(await viewer.locator('main').innerText(), /Salary by department/);
        assert.equal(await viewer.locator('.reporter-editor').count(), 0);
        await check(viewer, 'app-reporting-viewer', vp);
        await viewer.context().close();
      } finally {
        await drop();
      }
    });

    // (sprint 116, WS-12) the App Builder list with Updated by, a working copy and the application lock, report and
    // cards, with and without JavaScript
    test('App Builder list: updated by, working copies and the lock fit', async () => {
      const hr = (await owner.one(`select id from meta.app where alias = 'hr'`)).id;
      const copyAlias = `hr-e2e116-${size.width}`;
      await owner.query('delete from meta.app where alias = $1', [copyAlias]);
      const copy = (await owner.one(`insert into meta.app (alias, name, authentication, db_role) values ($1, 'HR Demo e2e116', 'none', 'hr_app') returning id`, [copyAlias])).id;
      await owner.query(`insert into meta.working_copy (app_id, main_app_id, name, base, created_by) values ($1, $2, 'e2e116', '{}', 'admin')`, [copy, hr]);
      await owner.query(`insert into meta.app_change (app_id, updated_by) values ($1, 'admin') on conflict (app_id) do update set updated_by = 'admin', updated_at = now()`, [hr]);
      await owner.query(`insert into meta.builder_lock (app_id, page_no, locked_by) values ($1, 0, 'admin') on conflict do nothing`, [hr]);
      try {
        for (const js of [true, false]) {
          const page = await (await newContext({ viewport: size, javaScriptEnabled: js })).newPage();
          await login(page, '/builder/login', 'admin', 'admin', '#f_username', '#f_password');
          await page.goto(`${base}/builder/apps?q=HR+Demo&view=report`);
          const row = page.locator(`tr[data-filter-row]:has(td.num:text-is("${hr}"))`);
          assert.equal(await row.locator('.ab-lock[role="img"][aria-label="Locked by admin"]').count(), 1);
          if (size.width >= 1024) {
            assert.equal((await row.locator('td.ab-by').innerText()).trim(), 'admin');
            assert.equal((await row.locator(`a[href="/builder/apps/${hr}/working-copies"]`).innerText()).trim(), '1');
          }
          await check(page, `builder-app-list-details${js ? '' : '-nojs'}`, vp);
          await page.goto(`${base}/builder/apps?q=HR+Demo&view=grid`);
          const card = page.locator(`.ab-card:has(a[href="/builder/apps/${hr}"])`);
          assert.match(await card.innerText(), /by admin[\s\S]*1 working copy[\s\S]*Locked by admin/);
          await check(page, `builder-app-list-details-cards${js ? '' : '-nojs'}`, vp);
          await page.goto(`${base}/builder/apps?q=&view=report`);
          await page.context().close();
        }
      } finally {
        await owner.query('delete from meta.app where alias = $1', [copyAlias]);
        await owner.query(`delete from meta.builder_lock where app_id = $1 and page_no = 0 and locked_by = 'admin'`, [hr]);
      }
    });

    test('sprint 240: the import dialog (page 67) with a file item in its grid\'s toolbar fits', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      await page.goto(`${base}/a/hr/67?dialog=1`);
      await page.locator('.grid-toolbar #P67_FILE').waitFor({ state: 'attached' });
      await check(page, 'app-67-import-dialog', vp);
      await page.context().close();
    });

    test('sprint 249: the Find an employee dialog (page 76) and the profile\'s Back button fit', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      await page.goto(`${base}/a/hr/76?dialog=1`);
      await page.locator('#P76_EMPNO').waitFor({ state: 'attached' });
      await check(page, 'app-76-find-dialog', vp);
      await page.goto(`${base}/a/hr/51`);
      await page.locator('button:has-text("Back to page")').waitFor({ state: 'attached' });
      await check(page, 'app-51-back-button', vp);
      await page.context().close();
    });

    test('sprint 243: Send a file (page 71) fits', async () => {
      const page = await (await newContext({ viewport: size })).newPage();
      await login(page, '/a/hr/login', 'king', 'king');
      await page.goto(`${base}/a/hr/71`);
      await page.locator('#P71_FILE').waitFor({ state: 'attached' });
      await check(page, 'app-71-send-file', vp);
      await page.context().close();
    });
  });
}

/** The layout tests that need only one width (registered by test/e2e/responsive-desktop.test.ts). */
export function layoutTests() {
  // Regions stacked in the builder never touch: Team Development milestones (two regions in the page), a DB user's
  // form (regions inside a form) and Shared Components (a grid with its own gap, no extra margin).
  describe('builder region spacing', () => {
    test('stacked regions keep 1rem between them; a grid keeps only its gap', async () => {
      const page = await (await newContext({ viewport: VIEWPORTS.desktop })).newPage();
      await login(page, '/builder/login', 'admin', 'admin', '#f_username', '#f_password');
      const gaps = () => page.$$eval('.ide-page .region + .region', (els) => els.map((e) => {
        const prev = e.previousElementSibling!.getBoundingClientRect(), r = e.getBoundingClientRect();
        return Math.round(prev.right <= r.left ? 16 : r.top - prev.bottom);
      }));
      for (const url of ['/builder/team/milestones', '/builder/db-users/new']) {
        await page.goto(`${base}${url}`);
        const g = await gaps();
        assert.ok(g.length > 0, url);
        for (const x of g) assert.ok(x >= 16, `${url}: regions ${x}px apart`);
      }
      const hr = (await owner.one(`select id from meta.app where alias = 'hr'`)).id;
      await page.goto(`${base}/builder/apps/${hr}/shared`);
      assert.ok(await page.locator('.sc-grid > .region').count() > 1);
      for (const m of await page.$$eval('.sc-grid > .region', (els) => els.map((e) => getComputedStyle(e).marginTop))) assert.equal(m, '0px');
      await page.context().close();
    });
  });

  // (sprint 186) the new screens at a phone's width, and at 360 px (CI's fonts render wider than a developer's):
  // Settings → Security of an application without a role (the red line and Create app_<alias>), the worksheet's hint
  // after a refusal by row level security, and the page an end user gets for an application without a role.
  describe('sprint 186 an application\'s own role and the RLS hint fit a phone', () => {
    const ALIAS = 'e2e186-legacy';
    const T = 'public.e2e186_rls';
    before(async () => {
      await owner.query('delete from meta.app where alias = $1', [ALIAS]);
      await owner.query(`drop table if exists ${T}`);
      await owner.tx(async (c) => {
        await c.query('alter table meta.app disable trigger app_role_check');
        const id = (await c.query(`insert into meta.app (alias, name, authentication) values ($1, 'E2E 186 an application made before 0.97 without a role', 'none') returning id`, [ALIAS])).rows[0].id;
        await c.query('set constraints all immediate'); // the deferred workspace check first: ALTER TABLE refuses pending trigger events
        await c.query('alter table meta.app enable trigger app_role_check');
        await c.query(`insert into meta.page (app_id, page_no, name, title, requires_auth) values ($1, 1, 'Home', 'Home', false)`, [id]);
      });
      const dev = (await owner.one<{ d: string }>('select dev_role as d from meta.workspace where id = 1'))!.d;
      await owner.query(`create table ${T} (id int); alter table ${T} enable row level security; grant insert on ${T} to ${dev}`);
    });
    after(async () => {
      await owner.query('delete from meta.app where alias = $1', [ALIAS]);
      await owner.query(`drop table if exists ${T}`);
    });
    for (const [vp, size] of [['phone-360', { width: 360, height: 780 }], ['phone', VIEWPORTS.phone]] as const) {
      test(`at ${vp}`, async () => {
        const page = await (await newContext({ viewport: size })).newPage();
        // the end user's page
        const res = await page.goto(`${base}/a/${ALIAS}/1`);
        assert.equal(res?.status(), 503);
        await check(page, 'app-without-role', vp);
        await login(page, '/builder/login', 'admin', 'admin', '#f_username', '#f_password');
        const id = (await owner.one(`select id from meta.app where alias = $1`, [ALIAS])).id;
        await page.goto(`${base}/builder/apps/${id}/settings?tab=security`);
        assert.ok(await page.locator('#make-role').isVisible());
        assert.ok(await page.locator('.checklist .ck-error').isVisible());
        await check(page, 'settings-security-no-role', vp);
        await page.goto(`${base}/builder/sql/worksheet`);
        await page.evaluate((t) => {
          const ta = document.querySelector<HTMLTextAreaElement>('textarea[name=sql]')!;
          ta.value = t;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          ta.focus();
          ta.setSelectionRange(0, 0);
        }, `insert into ${T} values (1)`);
        await Promise.all([page.waitForNavigation(), page.keyboard.press('Control+Enter')]);
        await page.locator('.rls-hint:visible').first().waitFor(); // (the Result pane's; the Output pane has one too)
        await check(page, 'worksheet-rls-hint', vp);
        await page.context().close();
      });
    }
  });

  // (sprint 199, NX-U6) the sign-in card with the application's mark and "Sign in with a passkey" (HR has it on, part 91):
  // the button needs a host name (WebAuthn has no IP relying parties), so these pages are opened at localhost
  describe('the sign-in page with a passkey button (sprint 199)', () => {
    let was = true;
    before(async () => {
      was = (await owner.one(`select passkey_signin from meta.app where alias = 'hr'`))!.passkey_signin;
      await owner.query(`update meta.app set passkey_signin = true where alias = 'hr'`);
    });
    after(async () => {
      await owner.query(`update meta.app set passkey_signin = $1 where alias = 'hr'`, [was]);
    });
    for (const [vp, size] of [['phone-360', { width: 360, height: 780 }], ...Object.entries(VIEWPORTS)] as [string, { width: number; height: number }][]) {
      test(`at ${vp}`, async () => {
        const page = await (await newContext({ viewport: size })).newPage();
        const host = base.replace('127.0.0.1', 'localhost');
        await page.goto(`${host}/a/hr/login`);
        await page.locator('.login-passkey-button').waitFor({ state: 'visible' });
        assert.ok(await page.locator('.login-card .login-mark').isVisible());
        await check(page, 'app-login-passkey', vp);
        // HR's other language
        await page.goto(`${host}/a/hr/login?lang=nl`);
        await page.locator('.login-passkey-button').waitFor({ state: 'visible' });
        assert.match((await page.locator('.login-passkey-button').textContent()) ?? '', /Aanmelden met een passkey/);
        await check(page, 'app-login-passkey-nl', vp);
        await page.context().close();
      });
    }
  });
}
