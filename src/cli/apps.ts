// Database access shared by the command line (main.ts) and the MCP server
// (mcp.ts): connecting as the owner, exporting, reading and importing an
// application. Nothing here writes to standard output.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { filesToDoc, type Doc, type FileMap } from '../appfiles.ts';

/** A mistake of the caller (bad argument, missing file): exit code 2. */
export class UsageError extends Error {}

export async function connect() {
  const { default: pg } = await import('pg');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (use --db, the environment or .env)');
  // dates as Postgres sends them, like the server (src/db.ts)
  for (const oid of [1082, 1114, 1184, 1083, 1266]) pg.types.setTypeParser(oid, (v: string) => v);
  const client = new pg.Client({ connectionString: url, application_name: 'pgkiln-cli' });
  await client.connect();
  return client;
}

export type Db = Awaited<ReturnType<typeof connect>>;

export async function withDb<T>(fn: (db: Db) => Promise<T>) {
  const db = await connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

export async function exportDoc(db: Db, alias: string): Promise<Doc> {
  const r = await db.query('select meta.export_app($1) as doc', [alias]);
  if (!r.rows[0]?.doc) throw new Error(`application ${alias} not found (pgkiln apps lists them)`);
  return r.rows[0].doc;
}

/** A JSON export, an application directory or a .zip of one. */
export async function readSource(path: string): Promise<{ doc: Doc; files?: FileMap }> {
  if (!existsSync(path)) throw new UsageError(`${path} not found`);
  const { readDir, readZip } = await import('./files.ts');
  if (statSync(path).isDirectory()) {
    const files = readDir(path);
    return { doc: filesToDoc(files), files };
  }
  const buf = readFileSync(path);
  if (buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    const files = readZip(buf);
    return { doc: filesToDoc(files), files };
  }
  try {
    return { doc: JSON.parse(buf.toString('utf8')) };
  } catch (e) {
    throw new Error(`${path}: not a JSON export, a directory or a .zip (${(e as Error).message})`);
  }
}

/** One problem the Advisor found in an import (see src/builder/advisor.ts). */
export interface ImportFinding {
  severity: 'error' | 'warning' | 'info';
  where: string;
  field: string;
  message: string;
}

/**
 * How an import checks the application before it commits (sprint 51):
 *  - off:     no check;
 *  - check:   the Advisor runs in the import's transaction; errors refuse the import (nothing changes);
 *  - force:   the Advisor runs and reports, the import commits anyway;
 *  - dry-run: the Advisor runs and reports, the import is always rolled back.
 */
export type ImportCheck = 'off' | 'check' | 'force' | 'dry-run';

/**
 * Imports doc as alias in one transaction: a new application, or with replace
 * the existing one updated in place (see replace.ts). Returns its id, whether
 * it replaced one, its number of supporting object scripts (never run), the
 * Advisor's findings (with a check) and whether it was committed.
 */
export async function importDoc(db: Db, doc: Doc, { alias, replace, check = 'off', by = null, note = null, schema = null, workspace, planDb, guard }: {
  alias: string; replace: boolean; check?: ImportCheck; by?: string | null; note?: string | null; schema?: string | null;
  /** (sprint 194) the builder's API: only an application of this workspace is replaced, a new one is put in it */
  workspace?: number;
  /** (sprint 194) where the Advisor plans SQL (the workspace's developer login) instead of db */
  planDb?: import('../db.ts').Db;
  /** (sprint 194) checks before an application is replaced (locks); throws to refuse */
  guard?: (appId: number) => Promise<void>;
}) {
  await db.query('begin');
  try {
    // (sprint 242, MG-16) keys the files leave out take the column defaults (src/import-defaults.ts)
    const { fillDefaults, loadColumnDefaults } = await import('../import-defaults.ts');
    const filled = fillDefaults(doc, await loadColumnDefaults(db));
    const exists = (await db.query('select id, meta.app_workspace(id) as ws from meta.app where alias = $1', [alias])).rows[0];
    let id: number;
    if (exists && workspace !== undefined && exists.ws !== workspace) throw new UsageError(`the alias ${alias} is taken by an application of another workspace`);
    if (exists && !replace) throw new UsageError(`application ${alias} exists: use --replace to update it, or --alias for a copy`);
    if (exists && guard) await guard(exists.id);
    // (sprint 186, NX-S2) a file without a database role: the installed application's, or a new app_<alias>
    const { importRole } = await import('../app-role.ts');
    const roleNote = await importRole(db, doc as { app?: Record<string, unknown> }, { alias, schema, ...(workspace !== undefined ? { ws: workspace } : {}) });
    if (exists) {
      const { replaceApp } = await import('./replace.ts');
      id = await replaceApp(db, doc, alias, { backup: { reason: 'import', user: by, note } });
    } else {
      id = (await db.query('select meta.import_app($1::jsonb, $2) as id', [JSON.stringify(doc), alias])).rows[0].id;
      if (workspace !== undefined)
        await db.query(`insert into meta.workspace_app (app_id, workspace_id) values ($1, $2) on conflict (app_id) do update set workspace_id = excluded.workspace_id`, [id, workspace]);
    }
    const scripts: number = (await db.query('select count(*)::int as n from meta.supporting_script where app_id = $1', [id])).rows[0].n;
    let findings: ImportFinding[] = [];
    if (check !== 'off') {
      // the application as imported, before anything is committed: SQL planned as its role, references
      const { advise } = await import('../builder/advisor.ts');
      findings = (await advise(id, db, planDb ? { db: planDb } : {})).findings.map((f) => ({
        severity: f.severity,
        where: f.entry ? (f.entry.kind === 'page' ? f.entry.label : `${f.entry.pageNo !== null ? `page ${f.entry.pageNo}, ` : ''}${f.entry.kindLabel.toLowerCase()} ${f.entry.label}`) : 'database',
        field: f.field,
        message: f.message,
      }));
      if (check === 'dry-run' || (check === 'check' && findings.some((f) => f.severity === 'error'))) {
        await db.query('rollback');
        return { id, replaced: !!exists, scripts, findings, committed: false, roleNote, filled };
      }
    }
    await db.query('commit');
    return { id, replaced: !!exists, scripts, findings, committed: true, roleNote, filled };
  } catch (e) {
    await db.query('rollback').catch(() => {});
    // (sprint 242) a required key that a file leaves out, (sprint 251, MG-28) a value of the wrong type, a unique key
    // given twice, a value a check refuses: name the file, the component and the key (src/import-errors.ts)
    const { explainImportError } = await import('../import-errors.ts');
    const why = await explainImportError(e, doc, { db }).catch(() => null);
    if (why) throw new UsageError(why);
    throw e;
  }
}

/** The Advisor's findings of an import, one per line, errors first. */
export function formatFindings(findings: ImportFinding[]) {
  if (!findings.length) return 'Check: no problems found.\n';
  const count = (sev: ImportFinding['severity']) => findings.filter((f) => f.severity === sev).length;
  return findings.map((f) => `${f.severity.toUpperCase()}  ${f.where}${f.field ? ` (${f.field})` : ''}: ${f.message}\n`).join('') +
    `Check: ${count('error')} error(s), ${count('warning')} warning(s), ${count('info')} note(s).\n`;
}
