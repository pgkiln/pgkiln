// (sprint 274) meta.document_call: the PDF of a document template drawn when the process or REST handler ends and
// handed to the application's function(key, content, filename) in the same transaction; document templates after
// REST handlers (meta.document_pdf mail attachments too).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import '../src/env.ts';
import { buildApp } from '../src/app.ts';
import { issueApiToken } from '../src/api.ts';
import { closePools, owner } from '../src/db.ts';
import { Browser, pdfText } from './helpers.ts';

let app: FastifyInstance;
let appId: number;
let token: string;
let page3: number;
let restoreMail: () => Promise<void>;
const made: { processes: number[]; buttons: number[] } = { processes: [], buttons: [] };

/** HR sends through a "log only" service of the test's own (as document-pdf.test.ts). */
async function useLogService(name: string) {
  const before = (await owner.query('select service_id, from_address, max_per_day, is_default from meta.app_mail_service where app_id = $1 order by is_default desc', [appId])).rows;
  await owner.query('delete from meta.mail_service where name = $1', [name]);
  const sid = (await owner.one(`insert into meta.mail_service (name, provider, senders, settings) values ($1, 'log', '{@example.com}', '{"default_from": "hr@example.com"}') returning id`, [name])).id;
  await owner.query('delete from meta.app_mail_service where app_id = $1', [appId]);
  await owner.query(`insert into meta.app_mail_service (app_id, service_id, from_address, is_default) values ($1, $2, 'hr@example.com', true)`, [appId, sid]);
  return async () => {
    await owner.query('delete from meta.mail_service where name = $1', [name]);
    await owner.query('delete from meta.app_mail_service where app_id = $1', [appId]);
    for (const r of before)
      await owner.query('insert into meta.app_mail_service (app_id, service_id, from_address, max_per_day, is_default) values ($1, $2, $3, $4, $5)',
        [appId, r.service_id, r.from_address, r.max_per_day, r.is_default]);
  };
}

/** A REST module of HR with one plpgsql handler. */
async function handler(name: string, method: string, source: string) {
  await owner.query('delete from meta.rest_module where app_id = $1 and name = $2', [appId, name]);
  await owner.query(`insert into meta.rest_module (app_id, name, title, handlers) values ($1, $2, $2, $3)`,
    [appId, name, JSON.stringify([{ method, path: 'go', type: 'plpgsql', source }])]);
  return (body?: unknown) => app.inject({
    method, url: `/a/hr/rest/${name}/go`, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
}

before(async () => {
  app = await buildApp({ logger: false });
  appId = (await owner.one(`select id from meta.app where alias = 'hr'`)).id;
  token = (await issueApiToken(appId, 'king', 1)).token;
  page3 = (await owner.one('select id from meta.page where app_id = $1 and page_no = 3', [appId])).id;
  restoreMail = await useLogService('T274_LOG');
  // attach to the mail whose id is the key, and keep a copy
  await owner.query(`create or replace function hr.t274_mail(p_key text, p_content bytea, p_filename text) returns void
    language plpgsql as $$ begin
      perform meta.add_mail_attachment(p_key::bigint, p_content, p_filename, 'application/pdf');
      insert into hr.emp_document (empno, filename, mime_type, content) values (7788, 't274-' || p_filename, 'application/pdf', p_content);
    end $$`);
  // the application's own function the PDF is handed to: a copy in hr.emp_document, the key is the employee
  await owner.query(`create or replace function hr.t274_keep(p_key text, p_content bytea, p_filename text) returns void
    language sql as $$ insert into hr.emp_document (empno, filename, mime_type, content, uploaded_by)
                        values (p_key::int, 't274-' || p_filename, 'application/pdf', p_content, current_user) $$`);
  await owner.query(`create or replace function hr.t274_fail(p_key text, p_content bytea, p_filename text) returns void
    language plpgsql as $$ begin raise exception 't274 refused %', p_key; end $$`);
  // the right shape, but pgkiln's own schema: never handed a document
  await owner.query(`create or replace function meta.t274_inside(p_key text, p_content bytea, p_filename text) returns void
    language sql as $$ insert into hr.emp_document (empno, filename, mime_type, content) values (7788, 't274-inside', 'x', p_content) $$`);
  await owner.query('grant execute on function meta.t274_inside(text, bytea, text) to hr_app');
  await owner.query('grant execute on function hr.t274_keep(text, bytea, text), hr.t274_fail(text, bytea, text), hr.t274_mail(text, bytea, text) to hr_app');
});

after(async () => {
  for (const id of made.processes) await owner.query('delete from meta.process where id = $1', [id]);
  for (const id of made.buttons) await owner.query('delete from meta.button where id = $1', [id]);
  await owner.query(`delete from meta.rest_module where app_id = $1 and name like 't274%'`, [appId]);
  await owner.query(`delete from meta.mail_queue where app_id = $1 and subject like 'T274 %'`, [appId]);
  await restoreMail();
  await owner.query(`delete from hr.emp_document where filename like 't274-%'`);
  await owner.query('drop function if exists hr.t274_keep(text, bytea, text), hr.t274_fail(text, bytea, text), meta.t274_inside(text, bytea, text), hr.t274_mail(text, bytea, text)');
  await app.close();
  await closePools();
});

const copies = async () => (await owner.query(`select empno, filename, uploaded_by, content from hr.emp_document where filename like 't274-%' order by id`)).rows;

describe('meta.document_call', () => {
  test('from a REST handler: drawn after the handler and handed to the function, as the application role', async () => {
    await owner.query(`delete from hr.emp_document where filename like 't274-%'`);
    const go = await handler('t274a', 'POST', `begin
      perform meta.document_call('EMPLOYEE_RECORD', jsonb_build_object('P3_EMPNO', 7788), 'hr.t274_keep(text, bytea, text)', '7788');
      perform meta.rest_reply(jsonb_build_object('ok', true), 200);
    end`);
    const res = await go();
    assert.equal(res.statusCode, 200, res.body);
    const [c] = await copies();
    assert.equal(c.empno, 7788);
    assert.equal(c.uploaded_by, 'hr_app', 'called as the application role');
    assert.match(c.filename, /\.pdf$/);
    assert.equal(c.content.subarray(0, 4).toString(), '%PDF');
    assert.match(pdfText(c.content), /Scott · Analyst.*Employee 7788/s, 'the template drawn with its items');
  });

  test('the function failing fails the handler: nothing kept', async () => {
    await owner.query(`delete from hr.emp_document where filename like 't274-%'`);
    const go = await handler('t274b', 'POST', `begin
      insert into hr.emp_document (empno, filename, mime_type, content) values (7788, 't274-before.txt', 'text/plain', 'x');
      perform meta.document_call('EMPLOYEE_RECORD', jsonb_build_object('P3_EMPNO', 7788), 'hr.t274_fail(text, bytea, text)', 'k');
    end`);
    const res = await go();
    assert.equal(res.statusCode, 400, res.body);
    assert.match(res.body, /t274 refused k/, 'the error of the function, as of a handler');
    assert.deepEqual(await copies(), [], 'rolled back');
  });

  test('refused: a function of pgkiln, a wrong signature, a key too long; a forged registration is not called', async () => {
    await owner.query(`delete from hr.emp_document where filename like 't274-%'`);
    const call = (fn: string, key = 'k') => handler('t274c', 'POST', `begin
      perform meta.document_call('EMPLOYEE_RECORD', '{"P3_EMPNO": 7788}', '${fn}', '${key}');
    end`).then((go) => go());
    for (const fn of ['meta.t274_inside(text, bytea, text)', 'pg_catalog.concat_ws(text, "any")', 'hr.t274_none(text, bytea, text)']) {
      const res = await call(fn);
      assert.ok(res.statusCode >= 400, `${fn}: ${res.body}`);
    }
    assert.ok((await call('hr.t274_keep(text, bytea, text)', 'x'.repeat(1001))).statusCode >= 400, 'key too long');
    // the registration is a setting the application can write: one naming pgkiln's own function is skipped
    const fill = (await owner.one(`select 'meta.t274_inside(text, bytea, text)'::regprocedure::oid as oid`)).oid;
    const forged = await handler('t274d', 'POST', `begin
      perform set_config('pgkiln.document_pdf', jsonb_build_object(gen_random_uuid()::text, jsonb_build_object(
        'app', ${appId}, 'template', 'EMPLOYEE_RECORD', 'items', '{}'::jsonb, 'call', ${fill}, 'key', 'x'))::text, true);
      perform meta.rest_reply(jsonb_build_object('ok', true), 200);
    end`);
    assert.equal((await forged()).statusCode, 200);
    assert.deepEqual(await copies(), []);
  });

  test('a mail with its PDF from a REST handler: meta.document_pdf as an attachment, and meta.document_call keyed by the mail', async () => {
    await owner.query(`delete from hr.emp_document where filename like 't274-%'`);
    const go = await handler('t274m', 'POST', `declare v bigint; begin
      v := meta.send_mail('king@example.com', 'T274 rest', '<p>x</p>');
      perform meta.add_mail_attachment(v, meta.document_pdf('EMPLOYEE_SHEET', jsonb_build_object('P3_EMPNO', 7788)), 'sheet.pdf');
      perform meta.document_call('EMPLOYEE_RECORD', jsonb_build_object('P3_EMPNO', 7788), 'hr.t274_mail(text, bytea, text)', v::text);
      perform meta.rest_reply(jsonb_build_object('mail', v), 200);
    end`);
    const res = await go();
    assert.equal(res.statusCode, 200, res.body);
    const atts = (await owner.query(`select a.filename, a.content from meta.mail_attachment a where a.mail_id = $1 order by a.id`, [res.json().mail])).rows;
    assert.equal(atts.length, 2);
    assert.equal(atts[0].filename, 'sheet.pdf');
    assert.match(atts[1].filename, /\.pdf$/, 'the template\'s file name, handed to the function');
    for (const a of atts) assert.equal(a.content.subarray(0, 5).toString('latin1'), '%PDF-', `${a.filename} drawn`);
    assert.match(pdfText(atts[0].content), /Scott/);
    const [c] = await copies();
    assert.ok(c.content.equals(atts[1].content), 'the copy is the attached PDF');
  });

  test('from a page process: handed over once, after the process that asked for it', async () => {
    await owner.query(`delete from hr.emp_document where filename like 't274-%'`);
    made.buttons.push((await owner.one(
      `insert into meta.button (page_id, region_id, seq, name, label, action)
       select $1, r.id, 950, 'T274_KEEP', 'T274_KEEP', 'submit' from meta.region r where r.page_id = $1 and r.type = 'form' returning id`, [page3])).id);
    for (const [i, code] of [
      `select meta.document_call('EMPLOYEE_RECORD', jsonb_build_object('P3_EMPNO', :P3_EMPNO), 'hr.t274_keep(text, bytea, text)', :P3_EMPNO)`,
      `select 1 as x`,
    ].entries())
      made.processes.push((await owner.one(
        `insert into meta.process (page_id, seq, name, type, point, when_button, code) values ($1, $2, $3, 'sql', 'submit', 'T274_KEEP', $4) returning id`,
        [page3, 950 + i, `T274 ${i}`, code])).id);
    const b = new Browser(app);
    await b.login('king');
    const list = (await b.get('/a/hr/2')).body;
    await b.get(/href="(\/a\/hr\/3\?[^"]*P3_EMPNO=7788[^"]*)"/.exec(list)![1].replace(/&amp;/g, '&'));
    const res = await b.submit('/a/hr/3', { __request: 'T274_KEEP', P3_ENAME: 'SCOTT', P3_JOB: 'ANALYST', P3_DEPTNO: '20', P3_MGR: '7566',
      P3_HIREDATE: '1987-04-19', P3_SAL: '3000.00', P3_ACTIVE: 'true', P3_USERNAME: 'scott' });
    assert.equal(res.statusCode, 303, res.body);
    const kept = await copies();
    assert.equal(kept.length, 1, 'once, not again after the next process');
    assert.equal(kept[0].empno, 7788);
  });

  test('a handler that asks for nothing draws nothing (one query) and answers as before', async () => {
    const go = await handler('t274e', 'GET', `begin perform meta.rest_reply(jsonb_build_object('n', 1), 200); end`);
    const res = await go();
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { n: 1 });
  });
});
