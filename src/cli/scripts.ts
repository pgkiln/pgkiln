// (sprint 271) pgkiln scripts: an application's own database scripts (db/NNN_*.sql in its repository) and whether they
// ran on this database (meta.app_script). Pending ones run in the order of their numbers, each in its own transaction
// with its record, as the connection's user (DATABASE_URL: the schema's owner when the scripts change its objects).
// A script that ran and was changed since is reported, never run again: write a new script instead.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { byNumber } from '../migrate.ts';
import type { Db } from './apps.ts';

export type ScriptState = 'ran' | 'changed' | 'pending';
export interface Script { file: string; state: ScriptState; checksum: string }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** The scripts of <dir> with their state for the application; throws when the application doesn't exist. */
export async function scriptStates(db: Db, alias: string, dir: string): Promise<{ appId: number; scripts: Script[] }> {
  const app = (await db.query('select id from meta.app where alias = $1', [alias])).rows[0];
  if (!app) throw new Error(`application ${alias} not found (pgkiln apps lists them)`);
  const done = new Map<string, string>((await db.query('select file, checksum from meta.app_script where app_id = $1', [app.id])).rows.map((r) => [r.file, r.checksum]));
  const files = byNumber(readdirSync(dir).filter((f) => /\.sql$/i.test(f) && statSync(join(dir, f)).isFile()));
  return {
    appId: app.id,
    scripts: files.map((file) => {
      const checksum = sha(readFileSync(join(dir, file), 'utf8'));
      const was = done.get(file);
      return { file, checksum, state: was === undefined ? 'pending' : was === checksum ? 'ran' : 'changed' };
    }),
  };
}

/** Runs (or, baseline, only records) the pending scripts in order; stops at the first that fails (rolled back). */
export async function runScripts(db: Db, alias: string, dir: string, o: { baseline?: boolean; log: (s: string) => void }): Promise<{ ran: string[]; failed: string | null }> {
  const { appId, scripts } = await scriptStates(db, alias, dir);
  const ran: string[] = [];
  for (const s of scripts.filter((x) => x.state === 'pending')) {
    o.log(`${o.baseline ? 'marking' : 'running'} ${s.file} ... `);
    try {
      await db.query('begin');
      if (!o.baseline) await db.query(readFileSync(join(dir, s.file), 'utf8'));
      await db.query('insert into meta.app_script (app_id, file, checksum, baseline) values ($1, $2, $3, $4)', [appId, s.file, s.checksum, !!o.baseline]);
      await db.query('commit');
      o.log('ok\n');
      ran.push(s.file);
    } catch (e) {
      await db.query('rollback');
      o.log('FAILED\n');
      return { ran, failed: `${s.file}: ${(e as Error).message}` };
    }
  }
  return { ran, failed: null };
}

/** The db/ directory beside an application directory (<repo>/app → <repo>/db), when there is one. */
export function scriptsDirOf(appPath: string): string | null {
  const d = join(appPath, '..', 'db');
  return existsSync(appPath) && statSync(appPath).isDirectory() && existsSync(d) && statSync(d).isDirectory() ? d : null;
}
