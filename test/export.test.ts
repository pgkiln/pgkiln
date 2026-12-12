// Application export/import (format pgkiln/2): round trip and coverage of
// every metadata table.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/env.ts';
import { closePools, owner } from '../src/db.ts';

after(closePools);

/** Tables that belong to an app or page but are deliberately not exported. */
const NOT_EXPORTED = new Set([
  'app_access', // who may sign in: accounts are per installation
  'api_client', // OAuth clients carry secrets
  'oauth_native_client', // (214) native clients and their sign-ins are installation data
  'session',
  'activity_log',
  'sso_pending',
  'web_credential_pending', // (184) authorization code flows in flight: one-time, ten minutes
  'saved_report', // users' saved interactive reports
  'persistent_login', // "Remember me" tokens of this installation's accounts
  'password_reset', // (087) password reset links of this installation's accounts
  'task', // task instances are data, not application definition
  'workflow', // workflow instances likewise
  'process_job', // background runs of chain processes: data of this installation
  'builder_lock', // page and application locks of this installation's developers
  'dev_comment', // developer comments: builder notes of this installation
  'debug_view', // debug messages: requests recorded by this installation
  'web_request_log', // web requests queued from SQL and their responses (kept 24 hours)
  'push_key', // (074) the VAPID key pair: the private key is a secret of this installation
  'push_subscription', // (074) users' devices (installation data, like sessions)
  'push_message', // (074) notifications queued with meta.send_push (kept 7 days)
  'account_style', // the style variant each user chose (installation data, like accounts)
  'working_copy', // working copies: builder state of this installation
  'subscription', // subscribed components: links between this installation's applications
  'data_report', // users' Data Reporter reports: user data, like saved reports (the sources travel in the region's config)
  'user_form', // (106) Form Designer forms built in the running application: installation data, like Data Reporter reports
  'app_ai_service', // which AI services an application may use: installation data (services and keys are never exported)
  'ai_usage', // the AI usage log of this installation
  'ai_tool_call', // (121) the log of AI tool calls with their arguments (agents and tools travel in meta.app)
  'ai_request', // AI requests queued from SQL and their answers (kept 24 hours)
  'blueprint', // saved blueprints: builder data of this installation (app_id: the application created from one)
  'ai_conversation', // AI assistant conversations: per session, user data (the assistant's settings travel in the region's config)
  'workspace_app', // the workspace of an application: installation data (an import goes into the importer's workspace)
  'app_group', 'app_group_member', // (092) application groups: a workspace's, not the application's
  'workspace_link', // (093) extension links: a workspace's
  'task_vacation', // (094) vacation rules: user data, like the tasks themselves
  'app_mail_service', // (081) the mail service an application sends through: installation data (services and secrets are never exported)
  'mail_queue', // (081) mail queued with meta.send_mail and its outcome (kept 30 days)
  'user_preference', // (086) users' preferences: user data of this installation, like saved reports
  'app_backup', // (082) backups of the application kept by this installation
  'app_script', // (sprint 271) which of the application's database scripts ran on this database: installation data
  'feedback', // (084) users' feedback and the developers' answers: data of this installation
  'notification', // (154) users' in-app notifications: data of this installation
  'rest_object', // (113) AutoREST: tables and views published from the SQL Workshop, installation data like OAuth clients (they name this database's objects)
  'team_issue', // (122) Team Development issues: workspace data (the workspace export's "team" part links them to the application by alias)
  'workflow_migration', // (123) the log of running instances migrated to a newer version: runtime data, like the instances
  'page_change', // (170) who changed each page last: builder state of this installation, like app_change
  'app_change', // (125) the developer who changed the application last: builder state of this installation, like locks
  'network_refusal', // (126) outgoing calls the network access lists refused: a log of this installation (7 days)
  'embedding_queue', // (136) rows queued for their embeddings: work of this installation (the vector providers travel in meta.app)
  'app_snapshot', // (138) the export after the last recorded change: what the change history compares with
  'component_change', // (138) the change history: who changed which component here, a record of this installation
  'webhook_event', // (161) events received by webhook handlers: data of this installation (the handler travels in meta.rest_module)
]);

/** Where each exported table appears in the document. */
const SECTIONS: Record<string, string> = {
  authz_scheme: 'authz_schemes',
  app_item: 'app_items',
  app_process: 'app_processes',
  app_computation: 'app_computations',
  shortcut: 'shortcuts',
  report_query: 'report_queries',
  component_group: 'component_groups',
  lov: 'lovs',
  app_group_role: 'group_roles',
  text_message: 'text_messages',
  translation: 'translations',
  report_layout: 'report_layouts',
  automation: 'automations',
  automation_action: 'automation_actions',
  document_template: 'document_templates',
  task_definition: 'task_definitions',
  workflow_definition: 'workflow_definitions',
  rest_module: 'rest_modules',
  template_component: 'template_components',
  build_option: 'build_options',
  web_credential: 'web_credentials',
  rest_source: 'rest_sources',
  data_load_def: 'data_load_definitions',
  list: 'lists',
  list_entry: 'list_entries',
  supporting_script: 'supporting_scripts',
  static_file: 'static_files',
  plugin: 'plugins',
  search_config: 'search_configs',
  email_template: 'email_templates',
  app_setting: 'app_settings',
  page_group: 'page_groups',
  dynamic_translation: 'dynamic_translations',
  nav_entry: 'nav',
  page: 'pages',
  region: 'pages[].regions',
  item: 'pages[].items',
  button: 'pages[].buttons',
  dynamic_action: 'pages[].dynamic_actions',
  validation: 'pages[].validations',
  process: 'pages[].processes',
  computation: 'pages[].computations',
  branch: 'pages[].branches',
};

/** A document without ids and the references between them (they change on import). */
function normalise(doc: any) {
  const strip = (x: any) => {
    const { id, parent_id, region_id, affected_region_id, ...rest } = x;
    if (rest.config?.report !== undefined) rest.config = { ...rest.config, report: '(region)' };
    return rest;
  };
  return {
    ...doc,
    app: { ...doc.app, alias: '(alias)' },
    // imported automations are switched off on purpose
    automations: doc.automations.map((a: any) => ({ ...a, enabled: '(any)' })),
    nav: doc.nav.map(strip),
    list_entries: (doc.list_entries ?? []).map(strip),
    pages: doc.pages.map((p: any) => ({
      ...p,
      regions: p.regions.map(strip),
      items: p.items.map(strip),
      buttons: p.buttons.map(strip),
      dynamic_actions: p.dynamic_actions.map(strip),
      validations: p.validations.map(strip),
      processes: p.processes.map(strip),
    })),
  };
}

describe('application export', () => {
  test('every table of an app or page is exported, or listed as not exported', async () => {
    const tables = (
      await owner.query(
        `select distinct c.relname as name
           from pg_constraint k
           join pg_class c on c.oid = k.conrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'meta' and k.contype = 'f' and c.relkind = 'r'
            and k.confrelid in ('meta.app'::regclass, 'meta.page'::regclass)
          order by 1`,
      )
    ).rows.map((r) => r.name as string);
    const missing = tables.filter((t) => !SECTIONS[t] && !NOT_EXPORTED.has(t));
    assert.deepEqual(missing, [], 'add the table to export_app/import_app (and SECTIONS here), or to NOT_EXPORTED with a reason');
  });

  test('export → import → export gives the same document', async () => {
    const doc = (await owner.one(`select meta.export_app('hr') as d`)).d;
    assert.equal(doc.format, 'pgkiln/2');
    for (const key of ['app', 'authz_schemes', 'app_items', 'app_processes', 'lovs', 'group_roles', 'text_messages', 'translations', 'report_layouts', 'automations', 'document_templates', 'task_definitions', 'workflow_definitions', 'rest_modules', 'template_components', 'build_options', 'nav', 'pages'])
      assert.ok(key in doc, `section ${key}`);
    assert.ok(doc.report_layouts.length && doc.pages.some((p: any) => p.regions.some((r: any) => r.type === 'facets')), 'the HR sample covers layouts and facets');
    assert.ok(doc.template_components.length >= 3, 'the HR sample covers template components');
    assert.ok(doc.build_options.length >= 1, 'the HR sample covers build options');
    assert.ok(doc.pages.some((p: any) => p.computations.length && p.branches.length), 'the HR sample covers computations and branches');
    const id = (await owner.one(`select meta.import_app($1::jsonb, 'hr_roundtrip') as id`, [JSON.stringify(doc)])).id;
    try {
      const again = (await owner.one(`select meta.export_app('hr_roundtrip') as d`)).d;
      assert.deepEqual(normalise(again), normalise(doc));
      // references point inside the copy
      const facets = await owner.query(
        `select r.config->>'report' as report,
                (select p2.app_id from meta.region r2 join meta.page p2 on p2.id = r2.page_id where r2.id = (r.config->>'report')::int) as report_app
           from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and r.type in ('facets', 'smart_filters', 'map') and r.config ? 'report'`,
        [id],
      );
      assert.ok(facets.rows.length >= 3, 'the HR sample has facets, smart filters and a map that filters a report');
      for (const f of facets.rows) assert.equal(f.report_app, id, 'facets and maps point at the copied report');
      const parents = await owner.one(
        `select count(*)::int as n from meta.nav_entry c join meta.nav_entry p on p.id = c.parent_id where c.app_id = $1 and p.app_id <> $1`,
        [id],
      );
      assert.equal(parents.n, 0, 'navigation parents inside the copy');
    } finally {
      await owner.query('delete from meta.app where id = $1', [id]);
    }
  });

  test('older files without the newer sections still import', async () => {
    const doc = (await owner.one(`select meta.export_app('hr') as d`)).d;
    // as exported by 0.2.0: no LOVs, group roles, texts, translations or layouts
    for (const k of ['lovs', 'group_roles', 'text_messages', 'translations', 'report_layouts', 'automations', 'automation_actions']) delete doc[k];
    const id = (await owner.one(`select meta.import_app($1::jsonb, 'hr_old_format') as id`, [JSON.stringify(doc)])).id;
    try {
      assert.ok((await owner.one('select count(*)::int as n from meta.page where app_id = $1', [id])).n > 5);
    } finally {
      await owner.query('delete from meta.app where id = $1', [id]);
    }
  });

  test('an export made before 050–056 (v0.24.0) still imports with the column defaults', async () => {
    const doc = (await owner.one(`select meta.export_app('hr') as d`)).d;
    delete doc.app.debug_level; // 051
    delete doc.app.debug_retention_days;
    delete doc.app.app_type; // 056
    for (const p of doc.pages) for (const c of [...p.regions, ...p.buttons]) delete c.template_options; // 053
    const restKeys = ['key_columns', 'operations', 'sync_table', 'sync_mode', 'sync_delete', 'sync_schedule', 'sync_time_zone', 'sync_enabled']; // 050
    for (const s of doc.rest_sources ?? []) for (const k of restKeys) delete s[k];
    for (const c of doc.web_credentials ?? []) for (const k of ['grant_type', 'oauth_username']) delete c[k];
    const id = (await owner.one(`select meta.import_app($1::jsonb, 'hr_v024') as id`, [JSON.stringify(doc)])).id;
    try {
      const app = await owner.one('select debug_level, debug_retention_days, app_type from meta.app where id = $1', [id]);
      assert.deepEqual(app, { debug_level: 0, debug_retention_days: 7, app_type: 'standard' });
      const opts = await owner.one(
        `select count(*)::int as n from meta.region r join meta.page p on p.id = r.page_id where p.app_id = $1 and r.template_options <> '{}'`,
        [id],
      );
      assert.equal(opts.n, 0);
    } finally {
      await owner.query('delete from meta.app where id = $1', [id]);
    }
  });

  test('unknown formats and accounts are refused or left out', async () => {
    await assert.rejects(owner.query(`select meta.import_app('{"format": "pgkiln/9"}'::jsonb, 'x')`), /unsupported export format pgkiln\/9/);
    await assert.rejects(owner.query(`select meta.import_app('{}'::jsonb, 'x')`), /unsupported export format \(none\)/);
    const text = JSON.stringify((await owner.one(`select meta.export_app('hr') as d`)).d);
    for (const secret of ['password_hash', 'secret_hash', 'client_secret']) assert.ok(!text.includes(secret), `no ${secret}`);
  });
});
