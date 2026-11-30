// Sprint 266: button position body (APEX: Body) puts a region button among its items in sequence order, in a cell of
// its own (.field-button); in a report it joins the filter items in the toolbar; templates without positions and grid
// regions show it with the region's other buttons. HR page 29 shows it (part 126).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import '../src/env.ts';
import { buildApp } from '../src/app.ts';
import { closePools, owner } from '../src/db.ts';
import { Browser } from './helpers.ts';

let app: FastifyInstance;
const alias = 'ts-s266';

before(async () => {
  app = await buildApp({ logger: false });
  await owner.query(`delete from meta.app where alias = $1`, [alias]);
  const appId = (await owner.one(`insert into meta.app (alias, name, authentication, db_role) values ($1, 'Sprint 266', 'none', 'hr_app') returning id`, [alias])).id;
  const pageId = (await owner.one(`insert into meta.page (app_id, page_no, name, title, requires_auth) values ($1, 1, 'Form', 'Form', false) returning id`, [appId])).id;
  const add = async (title: string, type: string, template: string, seq: number, source: string | null = null) => {
    const r = (await owner.one(`insert into meta.region (page_id, seq, title, type, template, source) values ($1, $2, $3, $4, $5, $6) returning id`, [pageId, seq, title, type, template, source])).id;
    await owner.query(`insert into meta.item (page_id, region_id, seq, name, label, type) values ($1, $2, 10, $3, 'First', 'text'), ($1, $2, 30, $4, 'Second', 'text')`, [pageId, r, `P1_A${seq}`, `P1_B${seq}`]);
    await owner.query(`insert into meta.button (page_id, region_id, seq, name, label, action, slot) values ($1, $2, 20, $3, 'Go', 'submit', 'body')`, [pageId, r, `GO${seq}`]);
  };
  await add('Static', 'static', 'standard', 10);
  await add('Report', 'classic_report', 'standard', 20, 'select 1 as n');
  await add('Hero', 'static', 'hero', 30);
});

after(async () => {
  await owner.query(`delete from meta.app where alias = $1`, [alias]);
  await app.close();
  await closePools();
});

test('a body button sits among the items in sequence order', async () => {
  const body = (await new Browser(app).get(`/a/${alias}/1`)).body;
  assert.match(body, /data-item="P1_A10"[\s\S]*?<div class="field field-button"><button type="submit" class="btn" name="__request" value="GO10"[\s\S]*?data-item="P1_B10"/);
  // in a report: in the toolbar with the filter items
  assert.match(body, /<div class="report-toolbar">[\s\S]*?data-item="P1_A20"[\s\S]*?field-button"><button[^>]*value="GO20"[\s\S]*?data-item="P1_B20"/);
});

test('a template without button positions shows a body button with its other buttons', async () => {
  const body = (await new Browser(app).get(`/a/${alias}/1`)).body;
  assert.doesNotMatch(body, /field-button"><button[^>]*value="GO30"/);
  assert.match(body, /value="GO30"/);
});

test('the database accepts slot body and nothing new besides', async () => {
  await assert.rejects(owner.query(`update meta.button set slot = 'among' where name = 'GO10' and page_id in (select p.id from meta.page p join meta.app a on a.id = p.app_id where a.alias = $1)`, [alias]), /button_slot_check/);
});
