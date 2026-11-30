// Sprint 265: link buttons (redirect, document) carry data-button like submit buttons, so a dynamic action can
// enable / disable / show / hide them by name and a click dynamic action fires on them. HR page 3 shows it (part 125).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import '../src/env.ts';
import { buildApp } from '../src/app.ts';
import { closePools, owner } from '../src/db.ts';
import { Browser } from './helpers.ts';

let app: FastifyInstance;
const alias = 'ts-s265';

before(async () => {
  app = await buildApp({ logger: false });
  await owner.query(`delete from meta.app where alias = $1`, [alias]);
  const appId = (await owner.one(`insert into meta.app (alias, name, authentication, db_role) values ($1, 'Sprint 265', 'none', 'hr_app') returning id`, [alias])).id;
  const pageId = (await owner.one(`insert into meta.page (app_id, page_no, name, title, requires_auth) values ($1, 1, 'Form', 'Form', false) returning id`, [appId])).id;
  await owner.query(`insert into meta.page (app_id, page_no, name, title, requires_auth) values ($1, 2, 'Other', 'Other', false)`, [appId]);
  const r = (await owner.one(`insert into meta.region (page_id, seq, title, type) values ($1, 10, 'Form', 'static') returning id`, [pageId])).id;
  await owner.query(`insert into meta.button (page_id, region_id, seq, name, label, action, target_page) values ($1, $2, 10, 'GO', 'Go', 'redirect', 2)`, [pageId, r]);
});

after(async () => {
  await owner.query(`delete from meta.app where alias = $1`, [alias]);
  await app.close();
  await closePools();
});

test('a link button carries its name in data-button', async () => {
  const body = (await new Browser(app).get(`/a/${alias}/1`)).body;
  assert.match(body, /<a class="btn" data-button="GO" href="\/a\/ts-s265\/2[^"]*">Go<\/a>/);
});
