// Import an application document *over* an existing application, keeping
// what belongs to this installation: the application's id and alias, who has
// access, API clients (and the REST modules they are limited to, by name), sessions, saved reports, running tasks and workflows,
// the on/off state of automations and REST synchronisations, and the secrets of web credentials. Components are matched by their static
// id (see src/appfiles.ts): saved reports follow their region (page number +
// region key), tasks and workflows their definition (name), automation logs and
// state their automation (name), background process jobs their chain (page + name).
//
// How: meta.import_app() loads the document as a temporary application; its
// rows then move to the existing application, whose old components are
// deleted, all in the caller's transaction.
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { regionKeys } from '../appfiles.ts';
import { ensureSnapshot, recordHistory } from '../history.ts';

/** Tables of an application that are its definition: replaced. */
export const REPLACED = [
  'authz_scheme', 'app_item', 'app_process', 'lov', 'app_group_role', 'text_message', 'translation',
  'report_layout', 'automation', 'automation_action', 'document_template', 'task_definition', 'workflow_definition',
  'rest_module', 'template_component', 'build_option', 'web_credential', 'rest_source', 'data_load_def', 'nav_entry', 'page',
  // (042) a list before its entries (they follow it by name), supporting objects
  'list', 'list_entry', 'supporting_script',
  // (068) static application files, (069) plug-ins
  'static_file', 'plugin',
  // (080) search configurations, (081) e-mail templates
  'search_config', 'email_template',
  // (086) application settings (installed values kept, see below), dynamic translations
  'app_setting', 'dynamic_translation',
  // (089) page groups, (102) application computations
  'page_group', 'app_computation',
  // (103) shortcuts, (104) report queries
  'shortcut', 'report_query',
  // (105) component groups
  'component_group',
];
/** Tables of an application that belong to the installation: kept. */
export const KEPT = ['app_access', 'api_client', 'session', 'sso_pending',
  // (214) native clients and their sign-ins (grants, codes hang off the client)
  'oauth_native_client',
  // (184) authorization code flows of web credentials in flight
  'web_credential_pending', 'saved_report', 'persistent_login', 'task', 'workflow', 'process_job',
  // (087) password reset links of this installation's accounts
  'password_reset',
  // (042) builder state of this installation: locks and developer comments (by page number)
  'builder_lock', 'dev_comment',
  // (051) debug messages recorded by this installation
  'debug_view',
  // (052) web requests queued from SQL and their responses
  'web_request_log',
  // (053) the style variant each user chose
  'account_style',
  // (055) working copies: the link between a copy and its main application
  'working_copy',
  // (056) subscriptions to other applications' components (by name)
  'subscription',
  // (057) users' Data Reporter reports (user data, like saved reports)
  'data_report',
  // (106) Form Designer forms, built by the application's administrators (installation data, like reports)
  'user_form',
  // (060) which AI services an application may use (installation data), its AI usage log and AI requests from SQL
  'app_ai_service', 'ai_usage', 'ai_request',
  // (061) AI assistant conversations (per session, follow their region)
  'ai_conversation',
  // (063) blueprints: the application created from one (builder data)
  'blueprint',
  // (064) the workspace of the application
  'workspace_app',
  // (092) the application's group in the App Builder
  'app_group_member',
  // (094) users' vacation rules (user data, like the tasks)
  'task_vacation',
  // (074) push notifications: the app's VAPID keys, users' devices, queued notifications
  'push_key', 'push_subscription', 'push_message',
  // (082) the application's backups, (084) users' feedback
  'app_backup', 'feedback',
  // (sprint 271) the application's database scripts that ran here (pgkiln scripts)
  'app_script',
  // (081) the mail service an application sends through, and its queued and sent mail
  'app_mail_service', 'mail_queue',
  // (086) users' preferences
  'user_preference',
  // (113) AutoREST: the tables and views the application publishes (SQL Workshop › RESTful Services)
  'rest_object',
  // (121) the log of AI tool calls (the agents and tools themselves travel in meta.app)
  'ai_tool_call',
  // (154) users' in-app notifications
  'notification',
  // (122) Team Development issues of the workspace, linked to the application (workspace data: the workspace export)
  'team_issue',
  // (123) the log of running workflow instances migrated to a newer version (runtime data, like the instances)
  'workflow_migration',
  // (125) who changed the application last in the builder (App Builder list: Updated by)
  'app_change',
  // (170) who changed each page last (by page number): builder state, like app_change
  'page_change',
  // (126) outgoing calls the network access lists refused (Administration → Network access; a log, 7 days)
  'network_refusal',
  // (136) rows queued for their embeddings (the vector providers travel in meta.app)
  'embedding_queue',
  // (138) the change history and the snapshot it compares with (this installation's record)
  'app_snapshot', 'component_change',
  // (161) events received by webhook handlers (the handlers travel in meta.rest_module)
  'webhook_event',
];
/** Children of pages (replaced with their page). */
const PAGE_CHILDREN = ['region', 'item', 'button', 'dynamic_action', 'validation', 'process', 'computation', 'branch'];
/** References into replaced tables from kept data, repointed below: "table.column". */
const REPOINTED = ['saved_report.region_id', 'task.definition_id', 'workflow.definition_id', 'automation_log.automation_id', 'process_job.process_id',
  // (050) synchronisation runs follow their REST data source (name)
  'rest_sync_log.source_id',
  // (057) Data Reporter reports follow their region like saved reports
  'data_report.region_id',
  // (106) Form Designer forms follow their region
  'user_form.region_id',
  // (061) AI assistant conversations follow their region
  'ai_conversation.region_id',
  // (165) an OAuth client's REST modules follow their module (name)
  'api_client_module.module_id',
  // (188) a region's Audit Information: the new region keeps the old one's creation (and, unchanged, its last change)
  'region_audit.region_id'];

type Db = pg.ClientBase | pg.Pool;

/** Refuse to run when the schema has tables this code does not know (a newer migration). */
export async function checkSchema(db: Db) {
  const fks = (
    await db.query<{ src: string; col: string; dst: string }>(
      `select c.relname as src, a.attname as col, f.relname as dst
         from pg_constraint k
         join pg_class c on c.oid = k.conrelid
         join pg_class f on f.oid = k.confrelid
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
        where n.nspname = 'meta' and k.contype = 'f'`,
    )
  ).rows;
  const replaced = new Set([...REPLACED, ...PAGE_CHILDREN]);
  const problems: string[] = [];
  for (const fk of fks) {
    if (fk.dst === 'app' && !REPLACED.includes(fk.src) && !KEPT.includes(fk.src)) problems.push(`meta.${fk.src} (belongs to an application)`);
    if (replaced.has(fk.dst) && !replaced.has(fk.src) && !REPOINTED.includes(`${fk.src}.${fk.col}`))
      problems.push(`meta.${fk.src}.${fk.col} (refers to meta.${fk.dst})`);
  }
  if (problems.length) throw new Error(`replace does not know these tables yet; update src/cli/replace.ts: ${problems.join(', ')}`);
}

/** Why the replaced version is backed up (082); null: no backup (a new application). */
export interface ReplaceOptions {
  backup?: { reason: 'import' | 'merge' | 'restore'; user?: string | null; note?: string | null } | null;
}

/**
 * Replace the components of application `alias` with those of doc. Returns the
 * application id. The version it replaces is backed up first (meta.backup_app,
 * migration 082) unless opts.backup is null.
 */
export async function replaceApp(db: Db, doc: unknown, alias: string, opts: ReplaceOptions = {}): Promise<number> {
  await checkSchema(db);
  const target = (await db.query<{ id: number }>('select id from meta.app where alias = $1 for update', [alias])).rows[0];
  if (!target) throw new Error(`application ${alias} not found`);
  const old = target.id;
  // (sprint 138) the change history compares the application before and after (src/history.ts); not on a bare pool
  const inTx = !('totalCount' in db);
  if (inTx) await ensureSnapshot(old, db as pg.ClientBase);
  const backup = opts.backup === undefined ? { reason: 'import' as const } : opts.backup;
  if (backup) await db.query('select meta.backup_app($1, $2, $3, $4)', [old, backup.reason, backup.user ?? null, backup.note ?? null]);
  // (sprint 186, NX-S2) a document without a database role keeps the installed application's
  const { importRole } = await import('../app-role.ts');
  await importRole(db, doc as { app?: Record<string, unknown> }, { alias });
  const tmpAlias = `pgkiln-replace-${randomBytes(6).toString('hex')}`;
  const neu = (await db.query<{ id: number }>('select meta.import_app($1::jsonb, $2) as id', [JSON.stringify(doc), tmpAlias])).rows[0].id;

  // kept data follows its component
  for (const [table, ref] of [['task', 'task_definition'], ['workflow', 'workflow_definition'], ['automation_log', 'automation'], ['rest_sync_log', 'rest_source']] as const) {
    const col = table === 'automation_log' ? 'automation_id' : table === 'rest_sync_log' ? 'source_id' : 'definition_id';
    await db.query(
      `update meta.${table} t set ${col} = n.id
         from meta.${ref} o join meta.${ref} n on n.name = o.name and n.app_id = $2
        where o.app_id = $1 and t.${col} = o.id`,
      [old, neu],
    );
  }
  // (165) an OAuth client limited to REST modules keeps the modules of the same name; one the document drops loses
  // its link with the old module (the client stays limited: a module is never granted by a name)
  await db.query(
    `update meta.api_client_module l set module_id = n.id
       from meta.rest_module o join meta.rest_module n on n.name = o.name and n.app_id = $2
      where o.app_id = $1 and l.module_id = o.id`,
    [old, neu],
  );
  // background jobs follow their chain process (page number + process name)
  await db.query(
    `update meta.process_job j set process_id = n.id
       from meta.process o join meta.page op on op.id = o.page_id,
            meta.process n join meta.page np on np.id = n.page_id
      where op.app_id = $1 and np.app_id = $2 and np.page_no = op.page_no and n.name = o.name and j.process_id = o.id`,
    [old, neu],
  );
  // web credentials keep this installation's secrets (an export has none), matched by name
  await db.query(
    `update meta.web_credential n set secret_enc = coalesce(n.secret_enc, o.secret_enc), password_enc = coalesce(n.password_enc, o.password_enc),
            refresh_token_enc = coalesce(n.refresh_token_enc, o.refresh_token_enc), token_refreshed_at = coalesce(n.token_refreshed_at, o.token_refreshed_at)
       from meta.web_credential o where o.app_id = $1 and n.app_id = $2 and n.name = o.name`,
    [old, neu],
  );
  // (050) REST synchronisations keep this installation's switch and schedule state
  await db.query(
    `update meta.rest_source n set sync_enabled = o.sync_enabled, sync_next_at = o.sync_next_at, sync_last_at = o.sync_last_at, sync_last_status = o.sync_last_status
       from meta.rest_source o where o.app_id = $1 and n.app_id = $2 and n.name = o.name`,
    [old, neu],
  );
  // automations keep this installation's switch and schedule state
  await db.query(
    `update meta.automation n set enabled = o.enabled, next_run_at = o.next_run_at, last_run_at = o.last_run_at, last_status = o.last_status
       from meta.automation o where o.app_id = $1 and n.app_id = $2 and n.name = o.name`,
    [old, neu],
  );
  // (086) application settings keep the installed value (keep_on_upgrade), when it is still valid
  await db.query(
    `update meta.app_setting n set value = o.value
       from meta.app_setting o
      where o.app_id = $1 and n.app_id = $2 and n.name = o.name and n.keep_on_upgrade
        and (o.value is null or n.valid_values is null or o.value = any(n.valid_values))
        and (not n.required or coalesce(o.value, '') <> '')`,
    [old, neu],
  );
  const regions = async (appId: number) => {
    const rows = (
      await db.query<{ id: number; page_no: number; title: string; type: string; static_id: string | null }>(
        `select r.id, p.page_no, r.title, r.type, r.static_id from meta.region r join meta.page p on p.id = r.page_id
          where p.app_id = $1 order by p.page_no, r.seq, r.id`,
        [appId],
      )
    ).rows;
    const byPage = new Map<number, typeof rows>();
    for (const r of rows) byPage.set(r.page_no, [...(byPage.get(r.page_no) ?? []), r]);
    const keys = new Map<string, number>();
    for (const [pageNo, rs] of byPage) regionKeys(rs).forEach((k, i) => keys.set(`${pageNo}/${k}`, rs[i].id));
    return keys;
  };
  const [oldRegions, newRegions] = await Promise.all([regions(old), regions(neu)]);
  const pairs = [...oldRegions].filter(([k]) => newRegions.has(k)).map(([k, id]) => [id, newRegions.get(k)!]);
  if (pairs.length)
    await db.query(
      `update meta.saved_report s set region_id = m.neu
         from unnest($1::int[], $2::int[]) as m(old, neu) where s.region_id = m.old`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
    );
  if (pairs.length)
    await db.query(
      `update meta.data_report s set region_id = m.neu
         from unnest($1::int[], $2::int[]) as m(old, neu) where s.region_id = m.old`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
    );
  if (pairs.length)
    await db.query(
      `update meta.user_form s set region_id = m.neu
         from unnest($1::int[], $2::int[]) as m(old, neu) where s.region_id = m.old`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
    );
  if (pairs.length)
    await db.query(
      `update meta.region_audit n set created_on = o.created_on, created_by = o.created_by,
              updated_on = case when same then o.updated_on else n.updated_on end, updated_by = case when same then o.updated_by else n.updated_by end
         from unnest($1::int[], $2::int[]) as m(old, neu)
         join meta.region_audit o on o.region_id = m.old
         cross join lateral (select (to_jsonb(ro) - 'id' - 'page_id' - 'parent_id') = (to_jsonb(rn) - 'id' - 'page_id' - 'parent_id') as same
                               from meta.region ro, meta.region rn where ro.id = m.old and rn.id = m.neu) x
        where n.region_id = m.neu`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
    );
  if (pairs.length)
    await db.query(
      `update meta.ai_conversation s set region_id = m.neu
         from unnest($1::int[], $2::int[]) as m(old, neu) where s.region_id = m.old`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
    );

  // swap the components
  for (const table of REPLACED) await db.query(`delete from meta.${table} where app_id = $1`, [old]);
  for (const table of REPLACED) await db.query(`update meta.${table} set app_id = $1 where app_id = $2`, [old, neu]);

  // the application's settings, except its identity
  const cols = (
    await db.query<{ c: string }>(
      `select quote_ident(column_name) as c from information_schema.columns
        where table_schema = 'meta' and table_name = 'app'
          -- (083) availability and build status belong to this installation
          and column_name not in ('id', 'alias', 'created_at', 'updated_at', 'availability', 'availability_message', 'availability_users', 'build_status')
        order by ordinal_position`,
    )
  ).rows.map((r) => r.c);
  await db.query(
    `update meta.app o set (${cols.join(', ')}) = (select ${cols.join(', ')} from meta.app n where n.id = $2), updated_at = now() where o.id = $1`,
    [old, neu],
  );
  await db.query('delete from meta.app where id = $1', [neu]);
  if (inTx) await recordHistory(old, opts.backup ? (opts.backup.user ?? null) : null, 'import', db as pg.ClientBase).catch(() => {});
  return old;
}
