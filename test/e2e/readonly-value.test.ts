// A read-only item has no field, only its display: pgkiln.getValue reads its value from the display (data-value),
// so a dynamic action's client-side condition on it holds as on an editable item (a read-only select list
// "Project" shows the project field; before, the empty value hid it).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import '../../src/env.ts';
import { buildApp } from '../../src/app.ts';
import { closePools, owner } from '../../src/db.ts';

let base = '';
let browser: Browser;
let close: () => Promise<void>;
const alias = 'ro-value';

before(async () => {
  const app = await buildApp({ logger: false });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
  await owner.query(`delete from meta.app where alias = $1`, [alias]);
  const appId = (await owner.one(`insert into meta.app (alias, name, authentication, db_role) values ($1, 'Read-only values', 'none', 'hr_app') returning id`, [alias])).id;
  const p = (await owner.one(`insert into meta.page (app_id, page_no, name, requires_auth) values ($1, 1, 'Home', false) returning id`, [appId])).id;
  const r = (await owner.one(`insert into meta.region (page_id, seq, title, type, source) values ($1, 1, 'Form', 'static', '') returning id`, [p])).id;
  await owner.query(`insert into meta.item (page_id, region_id, seq, name, label, type, lov, default_value, readonly_condition) values
    ($1, $2, 1, 'P1_KIND', 'Kind', 'select', 'STATIC:Project;P,Other;O', 'P', 'true'),
    ($1, $2, 2, 'P1_PROJECT', 'Project', 'text', null, 'North', 'true')`, [p, r]);
  await owner.query(`insert into meta.dynamic_action (page_id, seq, name, event, trigger_element, condition_type, condition_value, action, affected_items)
    values ($1, 1, 'Project shown', 'change', 'P1_KIND', 'equals', 'P', 'show', 'P1_PROJECT')`, [p]);
  close = async () => {
    await owner.query(`delete from meta.app where alias = $1`, [alias]);
    await browser.close();
    await app.close();
    await closePools();
  };
});
after(() => close());

describe('read-only items in client-side conditions', () => {
  test('getValue reads a read-only item; its show condition holds on page load', async () => {
    const page = await browser.newPage();
    await page.goto(`${base}/a/${alias}/1`);
    assert.equal(await page.locator('#P1_KIND').textContent(), 'Project');
    assert.equal(await page.evaluate(() => (window as any).pgkiln.getValue('P1_KIND')), 'P');
    await page.locator('[data-item="P1_PROJECT"]').waitFor({ state: 'visible' });
    // setValue on a read-only item: the display and getValue follow
    assert.equal(await page.evaluate(() => { const k = (window as any).pgkiln; k.setValue('P1_PROJECT', 'South'); return k.getValue('P1_PROJECT'); }), 'South');
    await page.close();
  });
});
