// (sprint 271) pgkiln scripts: an application's own database scripts, which ran here (meta.app_script), and the
// warning of pgkiln import about the ones beside the application that didn't.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from '../src/env.ts';
import { closePools, owner } from '../src/db.ts';

const tmp = mkdtempSync(join(tmpdir(), 'pgkiln-scripts-'));
const A = 'scr271';
const app = join(tmp, 'repo', 'app');
const db = join(tmp, 'repo', 'db');

function cli(...args: string[]) {
  const r = spawnSync(process.execPath, [join(root, 'bin/pgkiln.js'), ...args], { cwd: tmp, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

before(async () => {
  await owner.query(`drop schema if exists scr271 cascade`);
  await owner.query(`delete from meta.app where alias = $1`, [A]);
  assert.equal(cli('export', 'hr', '--format', 'text', '--out', app).code, 0);
  mkdirSync(db);
  writeFileSync(join(db, '001_schema.sql'), 'create schema scr271; create table scr271.t (n int);');
  writeFileSync(join(db, '002_rows.sql'), 'insert into scr271.t values (1);');
  writeFileSync(join(db, '010_more.sql'), 'insert into scr271.t values (10);');
});

after(async () => {
  await owner.query(`drop schema if exists scr271 cascade`);
  await owner.query(`delete from meta.app where alias = $1`, [A]);
  await closePools();
  rmSync(tmp, { recursive: true, force: true });
});

test('import warns about scripts beside the application that did not run; scripts runs them once, in order', async () => {
  const imp = cli('import', app, '--alias', A);
  assert.equal(imp.code, 0, imp.err);
  assert.match(imp.err, /3 database script\(s\) .* did not run here: 001_schema\.sql, 002_rows\.sql, 010_more\.sql/);
  assert.match(imp.err, new RegExp(`pgkiln scripts ${A} .* --run`));

  const list = cli('scripts', A, db);
  assert.equal(list.code, 1);
  assert.match(list.out, /pending +001_schema\.sql/);

  const run = cli('scripts', A, db, '--run');
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /3 script\(s\) ran/);
  assert.deepEqual((await owner.query('select n from scr271.t order by n')).rows.map((r) => r.n), [1, 10]);

  // again: nothing runs twice, and the import no longer warns
  assert.match(cli('scripts', A, db, '--run').out, /Up to date/);
  assert.equal(cli('scripts', A, db).code, 0);
  assert.doesNotMatch(cli('import', app, '--alias', A, '--replace').err, /did not run/);
});

test('a failing script is rolled back and stops the run; a changed script is reported, never run again', async () => {
  writeFileSync(join(db, '011_bad.sql'), 'insert into scr271.t values (11); select 1/0;');
  writeFileSync(join(db, '012_after.sql'), 'insert into scr271.t values (12);');
  const r = cli('scripts', A, db, '--run');
  assert.equal(r.code, 3);
  assert.match(r.err, /011_bad\.sql: division by zero/);
  assert.deepEqual((await owner.query('select n from scr271.t order by n')).rows.map((x) => x.n), [1, 10]);

  rmSync(join(db, '011_bad.sql'));
  writeFileSync(join(db, '002_rows.sql'), 'insert into scr271.t values (2);');
  assert.equal(cli('scripts', A, db, '--run').code, 0);
  assert.deepEqual((await owner.query('select n from scr271.t order by n')).rows.map((x) => x.n), [1, 10, 12]);
  assert.match(cli('scripts', A, db).out, /changed +002_rows\.sql/);
  assert.match(cli('import', app, '--alias', A, '--replace').err, /changed since they ran here .*002_rows\.sql/);
});

test('--baseline records the pending scripts without running them', async () => {
  writeFileSync(join(db, '020_old.sql'), 'insert into scr271.t values (20);');
  const r = cli('scripts', A, db, '--baseline');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /1 script\(s\) recorded/);
  assert.equal((await owner.query('select count(*)::int as n from scr271.t where n = 20')).rows[0].n, 0);
  assert.equal((await owner.query(`select baseline from meta.app_script s join meta.app a on a.id = s.app_id where a.alias = $1 and file = '020_old.sql'`, [A])).rows[0].baseline, true);
  assert.equal(cli('scripts', A, db, '--run', '--baseline').code, 2);
});

test('(sprint 272) deploy: the pending scripts, then import --replace --check, its backup noting the git commit', async () => {
  const repo = join(tmp, 'repo');
  const git = (...a: string[]) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { encoding: 'utf8' });
  writeFileSync(join(db, '030_new.sql'), 'insert into scr271.t values (30);');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'x');
  const sha = git('rev-parse', '--short', 'HEAD').stdout.trim();

  const dry = cli('deploy', repo, '--alias', A, '--dry-run');
  assert.equal(dry.code, 0, dry.err + dry.out);
  assert.match(dry.err, /did not run here: 030_new\.sql \(not run: dry run\)/);
  assert.equal((await owner.query('select count(*)::int as n from scr271.t where n = 30')).rows[0].n, 0);

  const r = cli('deploy', repo, '--alias', A);
  assert.equal(r.code, 0, r.err + r.out);
  assert.match(r.out, /1 database script\(s\) ran[\s\S]*Replaced scr271/);
  assert.equal((await owner.query('select count(*)::int as n from scr271.t where n = 30')).rows[0].n, 1);
  const b = (await owner.query(`select b.note, b.created_by from meta.app_backup b join meta.app a on a.id = b.app_id where a.alias = $1 order by b.id desc limit 1`, [A])).rows[0];
  assert.equal(b.note, `deploy of ${sha}`);
  assert.match(b.created_by, /^pgkiln deploy/);

  // a failing script stops the deploy before the import
  writeFileSync(join(db, '031_bad.sql'), 'select 1/0;');
  const before = (await owner.query(`select count(*)::int as n from meta.app_backup b join meta.app a on a.id = b.app_id where a.alias = $1`, [A])).rows[0].n;
  const f = cli('deploy', repo, '--alias', A);
  assert.equal(f.code, 3);
  assert.match(f.err, /031_bad\.sql: division by zero\nNot imported/);
  assert.equal((await owner.query(`select count(*)::int as n from meta.app_backup b join meta.app a on a.id = b.app_id where a.alias = $1`, [A])).rows[0].n, before);
});

test('(sprint 272) deploy --commit notes the given commit (a copy without .git, an image without git)', async () => {
  rmSync(join(db, '031_bad.sql'));
  const r = cli('deploy', join(tmp, 'repo'), '--alias', A, '--commit', 'abc1234');
  assert.equal(r.code, 0, r.err + r.out);
  assert.equal((await owner.query(`select b.note from meta.app_backup b join meta.app a on a.id = b.app_id where a.alias = $1 order by b.id desc limit 1`, [A])).rows[0].note, 'deploy of abc1234');
});
