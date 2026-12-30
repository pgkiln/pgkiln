import { conditionWords, serverCondition } from './conditions.ts';
import { pageIssuesNote } from './team.ts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { owner } from '../db.ts';
import { html, raw, type Raw } from '../html.ts';
import { icon } from '../icons.ts';
import { COMPONENTS } from './components.ts';
import { back, BASE, bicon, csrf, designerUrl, developer, flash, input, select, send, shell, type Req } from './ui.ts';
import { wantsHtml } from './errors.ts';
import { scopedTx as tx, tr } from './i18n.ts';
import type { Session } from '../session.ts';
import { buildOptionChoices, componentForm, lookups, saveComponent } from './forms.ts';
import { withRegionAudit } from './region-props.ts';
import { regionConfigHelp } from './region-help.ts';
import { parseIncludes } from './static-files.ts';
import { pageAliasProblem, type AliasProblem } from '../page-alias.ts';
import type { BuilderKey } from './i18n.ts';
import { regionSettingsForm, saveRegionAttributes } from './region-settings.ts';
import { embedSettings } from './settings-save.ts';
import { optionName, typeName } from './type-names.ts';
import { applyComponentType, COMPONENT_TYPE_LABELS, isComponentType, newComponentRegion, regionTypeValue, takeComponentType, withComponentTypes } from './component-regions.ts';
import { codeAttrs } from './code-editor.ts';
import { usedInPanel } from './search.ts';
import { SLOTTED_TEMPLATES } from '../runtime/regions.ts';
import { columnProperties, COLUMN_REGION_TYPES, regionColumns, selectedColumns, type ColumnList } from './region-columns.ts';
import { processJobsPanel } from './process-jobs.ts';
import { appLocks, lockPanel, lockText } from './locks.ts';
import { pageCreateLinks, pageUtilityLinks } from './page-utilities.ts';
import { HEADER_POSITIONS, pageHasPosition, PAGE_POSITIONS, positionDropped } from '../page-positions.ts';
import { contentWidth } from '../runtime/styles.ts';
import { arrangeRoutes, CONTAINER_LABELS, CONTAINER_TEMPLATES, deleteRegion, BOTTOM_SLOTS, BUTTON_ACTIONS, BUTTON_LABELS, ITEM_LABELS, ITEM_TYPES, POSITION_LABELS, POSITIONS, REGION_LABELS, REGION_TYPES, SLOT_LABELS, TOP_SLOTS, undoState } from './arrange.ts';

/** (sprint 193) why an alias was refused, in the builder's words */
const ALIAS_PROBLEM: Record<AliasProblem, BuilderKey> = { length: 'pdz.alias_length', format: 'pdz.alias_format', numeric: 'pdz.alias_numeric', reserved: 'pdz.alias_reserved' };

// Page designer, laid out like APEX's Page Designer: the component tree on
// the left (Rendering / Dynamic actions / Processing / Shared components),
// the Layout in the middle (regions on the 12-column grid with their items
// and buttons, plus a gallery to drag new components from), and the
// property editor on the right. Layout changes go through arrange.ts.
//
// Without JavaScript the panes are stacked sections, every component is a
// link, the gallery entries open the create form and the Arrange buttons
// move things; builder.js adds tabs, the ARIA tree, drag and drop and the
// property filter on top.

const PAGE_KINDS = ['region', 'item', 'button', 'dynamic_action', 'validation', 'process', 'computation', 'branch'];

// (sprint 231, AX-14) a region of a built-in template component: the component's icon and name (component-regions.ts)
const regionIcon = (type: string) => REGION_LABELS[type]?.[1] ?? COMPONENT_TYPE_LABELS[type]?.[1] ?? 'region';
const regionType = (r: { type: string; config?: unknown }) => typeName('region', regionTypeValue(r));
const itemIcon = (type: string) => ITEM_LABELS[type]?.[1] ?? 'item';
const firstLine = (text: string | null | undefined, max = 90) => {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** A titled panel that builder.js turns into a tab of the surrounding [data-tabs]. */
/** active 'force': opened even where the box reopens the tab used last (Utilities → Show as JSON) */
const tab = (id: string, title: Raw | string, body: Raw | Raw[] | string, active: boolean | 'force' = false, ic = '') =>
  html`<section class="tab-panel" id="${id}" data-tab${active ? raw(active === 'force' ? ' data-tab-active data-tab-force' : ' data-tab-active') : ''}><h2 class="tab-title">${ic ? bicon(ic) : ''}<span>${title}</span></h2>${body}</section>`;

export async function designerRoutes(app: FastifyInstance) {
  await arrangeRoutes(app);

  // ---------------------------------------------------------------- go to page n of an app (toolbar page switcher)
  app.get(`${BASE}/apps/:id/goto`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    const appId = /^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : null;
    const no = /^\d{1,9}$/.test(req.query.page ?? '') ? Number(req.query.page) : -1;
    const p = appId === null ? null : await owner.one('select id from meta.page where app_id = $1 and page_no = $2', [appId, no]);
    if (p) return reply.redirect(designerUrl(appId!, no), 303);
    flash(s, tr(s)('pd.no_page', { page: req.query.page ?? '' }), 'error');
    return back(reply, s, appId === null ? BASE : `${BASE}/apps/${appId}`);
  });

  // ---------------------------------------------------------------- page designer
  // (sprint 86) its address is the application's id and the page's number; a browser that opens the
  // internal id (an old bookmark, a redirect after saving) is sent there with the same query
  app.get(`${BASE}/apps/:app/pages/:no`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    const page = /^\d{1,9}$/.test(req.params.app) && /^\d{1,9}$/.test(req.params.no)
      ? await owner.one<{ id: number }>('select id from meta.page where app_id = $1 and page_no = $2', [req.params.app, req.params.no])
      : undefined;
    if (!page) return reply.code(404).send('Not found');
    return pageDesigner(req, reply, s, page.id);
  });
  app.get(`${BASE}/pages/:pid`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    if (wantsHtml(req) && /^\d{1,9}$/.test(req.params.pid)) {
      const p = await owner.one<{ app_id: number; page_no: number }>('select app_id, page_no from meta.page where id = $1', [req.params.pid]);
      if (p) return reply.redirect(designerUrl(p.app_id, p.page_no, req.url.split('?')[1] ?? ''), 302);
    }
    return pageDesigner(req, reply, s, req.params.pid);
  });

  async function pageDesigner(req: Req, reply: FastifyReply, s: Session, pid: number | string) {
    const p = await owner.one('select p.*, p.alias as page_alias, a.alias, a.name as app_name, a.home_page from meta.page p join meta.app a on a.id = p.app_id where p.id = $1', [pid]);
    if (!p) return reply.code(404).send('Not found');
    const rows: Record<string, any[]> = {};
    for (const kind of PAGE_KINDS) rows[kind] = (await owner.query(`select * from ${COMPONENTS[kind].table} where page_id = $1 order by seq, id`, [p.id])).rows;
    // (sprint 230, AX-11) a region's Audit Information (meta.region_audit) for the property editor
    await withRegionAudit(rows.region ?? []);
    const [lk, pages, shared] = await Promise.all([
      lookups(p.app_id, p.id),
      owner.query('select id, page_no, name from meta.page where app_id = $1 order by page_no', [p.app_id]).then((r) => r.rows),
      Promise.all([
        owner.query('select id, name from meta.lov where app_id = $1 order by name', [p.app_id]),
        owner.query('select id, name from meta.authz_scheme where app_id = $1 order by name', [p.app_id]),
        owner.query('select id, label from meta.nav_entry where app_id = $1 order by seq, id', [p.app_id]),
        owner.query('select id, name from meta.app_item where app_id = $1 order by name', [p.app_id]),
      ]).then((r) => r.map((x) => x.rows)),
    ]);
    const sel = typeof req.query.c === 'string' ? req.query.c : '';
    // (sprint 121) the toolbar, menus, tree headings, pane titles and gallery in the builder language; the property
    // editor's fields and their help stay English (docs/guide/12-development.md)
    const tx = tr(s);
    const kindLabel = (k: string) => tx.dyn(`comp.${k}`, COMPONENTS[k].label);
    const posLabel = (pos: string) => tx.dyn(`pos.${pos}`, POSITION_LABELS[pos] ?? pos);
    const slotLabel = (sl: string) => tx.dyn(`slot.${sl}`, SLOT_LABELS[sl] ?? sl);
    const newKind = PAGE_KINDS.includes(req.query.new ?? '') ? req.query.new : '';
    const [kind, cid] = sel.split('-');
    // (sprint 205, AX-1) the columns of report, grid, cards and calendar regions (the query's, as the Attributes tab
    // reads them): the tree's Columns node; ?c=column-<region id>&col=<name> (one or several) selects columns
    const columnLists = new Map<number, ColumnList>(await Promise.all(rows.region.filter((r) => COLUMN_REGION_TYPES.has(r.type))
      .map(async (r): Promise<[number, ColumnList]> => [r.id, await regionColumns(p.app_id, r)])));
    const selColumns = kind === 'column' && columnLists.has(Number(cid)) ? selectedColumns(req.query.col, columnLists.get(Number(cid))!) : [];
    const url = (q: string) => designerUrl(p.app_id, p.page_no, q);
    // the page's forms post to its internal id (a page number can change)
    const post = `${BASE}/pages/${p.id}`;
    const isSel = (key: string) => sel === key || (key === 'page' && !sel && !newKind);
    const cur = (key: string) => (isSel(key) ? raw(' aria-current="true"') : '');
    const badges = (r: any) => html`${r.authz ? html`<span class="pd-tag" title="${tx('pd.badge.authz', { name: r.authz })}">${icon('shield')}<span class="sr-only">${tx('pd.badge.authz', { name: r.authz })}</span></span>` : ''}${condBadge(r)}${r.build_option ? html`<span class="pd-tag" title="${tx('pd.badge.build_option', { name: r.build_option })}">${icon('settings')}<span class="sr-only">${tx('pd.badge.build_option', { name: r.build_option })}</span></span>` : ''}`;
    // (154) the server-side condition in words ("When the request is SAVE, CREATE"); other conditions: "Has a condition"
    const condBadge = (r: any) => {
      const sc = serverCondition(r);
      if (!sc && !r.readonly_condition && !r.condition_type) return '';
      const words = sc ? conditionWords(tx, sc) : tx('pd.badge.condition');
      return html`<span class="pd-tag" title="${words}" data-condition="${sc?.condition_type ?? ''}">${icon('filter')}<span class="sr-only">${words}</span></span>`;
    };
    // (sprint 202, AX-3) types by their names (Interactive Report, Select List, Submit Page …), never their codes
    const regionTitle = (r: any) => r.title ?? `(${regionType(r)})`;

    // ------------------------------------------------------------ left: component tree
    // (sprint 77) data-kind and data-id: the node's context menu (Duplicate, Copy to other page, Delete…) and icon colour
    // (sprint 90) a commented-out component: struck through in the tree, Uncomment in its menu
    const commented = (r: any) => (r.build_option === 'COMMENTED_OUT' ? raw(' data-commented') : '');
    const leaf = (k: string, r: any, ic: Raw | '', label: string, note = '') =>
      html`<li><a class="pd-node" href="${url(`c=${k}-${r.id}`)}"${cur(`${k}-${r.id}`)} data-kind="${k}" data-id="${r.id}" title="${note ? `${label} (${note})` : label}"${commented(r)}>${ic}<span class="pd-label">${label}</span>${badges(r)}${note ? html`<span class="pd-note">${note}</span>` : ''}</a></li>`;
    const folder = (label: string, children: Raw[] | Raw, open = true) =>
      html`<li${open ? '' : raw(' data-collapsed')}><span class="pd-node pd-folder"><span class="pd-label">${label}</span></span><ul>${children}</ul></li>`;
    const none = (text: string) => html`<li class="pd-empty">${text}</li>`;
    const itemLeaf = (i: any) => leaf('item', i, bicon(itemIcon(i.type)), i.name, typeName('item', i.type));
    const buttonLeaf = (b: any) => leaf('button', b, bicon('button'), b.name, typeName('button', b.action));
    const subsOf = (r: any) => (r.parent_id == null ? rows.region.filter((x) => x.parent_id === r.id) : []);
    const colKey = (rid: number, names: string[]) => `c=column-${rid}${names.map((n) => `&col=${encodeURIComponent(n)}`).join('')}`;
    const columnLeaf = (r: any, c: ColumnList['columns'][number]) => {
      const on = kind === 'column' && cid === String(r.id) && selColumns.includes(c.name);
      const head = r.config?.headings?.[c.name];
      const note = [typeof head === 'string' ? head : '', c.type ?? ''].filter(Boolean).join(' · ');
      // (sprint 210) a column's authorization and condition: the same badges as a region's
      const acc = r.config?.column_access?.[c.name];
      return html`<li><a class="pd-node" href="${url(colKey(r.id, [c.name]))}"${on ? raw(' aria-current="true"') : ''} data-kind="column" data-id="${r.id}" data-col="${c.name}" title="${note ? `${c.name} (${note})` : c.name}">${icon('hash')}<span class="pd-label">${c.name}</span>${acc && typeof acc === 'object' ? badges({ authz: typeof acc.authz === 'string' ? acc.authz : null, condition_type: acc.condition_type, condition_expr: acc.condition_expr, condition_value: acc.condition_value }) : ''}${c.stale ? html`<span class="pd-tag pd-tag-stale" title="${tx('rs.not_in_query')}">${icon('alert')}<span class="sr-only">${tx('rs.not_in_query')}</span></span>` : ''}${note ? html`<span class="pd-note">${note}</span>` : ''}</a></li>`;
    };
    const columnsFolder = (r: any) => {
      const list = columnLists.get(r.id);
      if (!list) return [];
      const open = kind === 'column' && cid === String(r.id);
      return [folder(tx('pd.tree.columns'), list.columns.length ? list.columns.map((c) => columnLeaf(r, c)) : none(tx(list.error ? 'pd.tree.columns_unread' : 'pd.tree.no_columns')), open)];
    };
    const regionLeaf = (r: any, next: any): Raw => {
      const items = rows.item.filter((i) => i.region_id === r.id);
      // (172, APEX: Sub Regions) a container's sub regions, a branch of their own
      const subs = subsOf(r);
      const buttons = rows.button.filter((b) => b.region_id === r.id);
      // (sprint 77, APEX: region slots; sprint 207, AX-4: APEX's Region Buttons node) one Buttons folder, in it a folder
      // per button position in the layout's order (the header's, the region's own, the bottom bar's)
      const bySlot = [...TOP_SLOTS, 'body', 'region', ...BOTTOM_SLOTS].map((sl) => [sl, buttons.filter((b) => (b.slot ?? 'region') === sl)] as const).filter(([, list]) => list.length);
      const kids = [...columnsFolder(r), ...(subs.length ? [folder(tx('pd.tree.sub_regions'), subs.map((x, i) => regionLeaf(x, subs[i + 1])))] : []),
        ...(items.length ? [folder(tx('pd.tree.items'), items.map(itemLeaf))] : []),
        ...(bySlot.length ? [folder(tx('pd.tree.buttons'), bySlot.map(([sl, list]) => html`<li data-slot="${sl}"><span class="pd-node pd-folder"><span class="pd-label">${slotLabel(sl)}</span></span><ul>${list.map(buttonLeaf)}</ul></li>`))] : [])];
      return html`<li><a class="pd-node" href="${url(`c=region-${r.id}`)}"${cur(`region-${r.id}`)} data-kind="region" data-id="${r.id}" data-position="${r.position ?? ''}" data-parent="${r.parent_id ?? ''}"${r.parent_id == null ? raw(' data-container') : ''} data-next="${next?.id ?? ''}" title="${regionTitle(r)} (${regionType(r)})"${commented(r)}>${bicon(regionIcon(regionTypeValue(r)))}<span class="pd-label">${regionTitle(r)}</span>${badges(r)}<span class="pd-note">${typeName('region', r.type)}</span></a>${kids.length ? html`<ul>${kids}</ul>` : ''}</li>`;
    };
    // (sprint 77, APEX: the rendering tree by display position) the page template's positions, and others in use
    const treeSide = p.page_template === 'left_side_column' ? 'left' : p.page_template === 'right_side_column' ? 'right' : null;
    // (sprint 234, AX-12) every display position in APEX's order (page-positions.ts)
    const regionFolders = PAGE_POSITIONS.map((pos) => {
      const list = rows.region.filter((r) => r.parent_id == null && (r.position ?? 'body') === pos);
      if (!list.length && pos !== 'body' && pos !== treeSide) return '';
      return folder(posLabel(pos), list.length ? list.map((r, i) => regionLeaf(r, list[i + 1])) : none(tx(pos === 'body' ? 'pd.tree.no_regions_yet' : 'pd.tree.no_regions')), list.length > 0);
    });
    const pageItems = rows.item.filter((i) => i.region_id === null);
    const pageButtons = rows.button.filter((b) => b.region_id === null);
    const loadProcs = rows.process.filter((x) => x.point === 'load');
    const submitProcs = rows.process.filter((x) => x.point !== 'load');
    const headerComps = rows.computation.filter((x) => x.point === 'before_header');
    const submitComps = rows.computation.filter((x) => x.point !== 'before_header');
    const headerBranches = rows.branch.filter((x) => x.point === 'before_header');
    const branchNote = (b: any) => `${b.when_button ? `${b.when_button}: ` : ''}→ ${b.target_type === 'url' ? b.target_url : tx('pd.page_n', { n: b.target_page ?? p.page_no })}`;
    const compLeaf = (x: any) => leaf('computation', x, icon('activity'), x.item_name, optionName('computation', 'type', x.type) ?? x.type);
    const branchLeaf = (x: any) => leaf('branch', x, bicon('right'), x.name, branchNote(x));
    const preRendering = [...headerBranches.map(branchLeaf), ...headerComps.map(compLeaf), ...loadProcs.map((x) => leaf('process', x, icon('code'), x.name))];
    const createBar = (links: [string, string][]) =>
      html`<div class="pd-treebar">${links.map(([k, label]) => html`<a class="tb-btn tb-text" href="${url(`new=${k}`)}">${icon('plus')}<span>${label}</span></a>`)}</div>`;

    const rendering = html`${createBar([['region', kindLabel('region')], ['item', kindLabel('item')], ['button', kindLabel('button')]])}
      <ul class="pd-tree" aria-label="${tx('pd.tab.rendering')}" data-tree-menu data-page-id="${p.id}">
        <li><a class="pd-node" href="${url('c=page')}"${cur('page')}>${icon('file')}<span class="pd-label">${tx('pd.page_title', { n: p.page_no, name: p.name })}</span>${badges(p)}</a>
          <ul>
            ${folder(tx('pd.tree.pre_rendering'), preRendering.length ? preRendering : none(tx('pd.tree.no_pre_rendering')), preRendering.length > 0)}
            ${regionFolders}
            ${pageItems.length ? folder(tx('pd.tree.page_items'), pageItems.map(itemLeaf)) : ''}
            ${pageButtons.length ? folder(tx('pd.tree.page_buttons'), pageButtons.map(buttonLeaf)) : ''}
          </ul></li>
      </ul>
      <dialog class="pd-dialog" id="pd-copy-dialog" aria-labelledby="pd-copy-title">
        <form method="post" action="${post}/layout/copy">${csrf(s)}<input type="hidden" name="kind" value=""><input type="hidden" name="id" value="">
          <h2 id="pd-copy-title">${tx('pd.copy.title')}</h2>
          <p class="muted" data-copy-what></p>
          <div class="field"><label class="label" for="pd-copy-page">${tx('pd.copy.page')}</label>
            <select id="pd-copy-page" name="page">${pages.map((x) => html`<option value="${x.id}"${x.id === p.id ? raw(' selected') : ''}>${x.page_no}. ${x.name}</option>`)}</select>
            <small class="help">${tx('pd.copy.help', { prefix: `P${p.page_no}_…` })}</small></div>
          <div class="pd-dialog-buttons"><button type="button" class="btn" data-dialog-close>${tx('common.cancel')}</button><button class="btn btn-primary">${tx('pd.copy.copy')}</button></div>
        </form>
      </dialog>`;
    const events: [string, string][] = [['change', tx('pd.event.change')], ['click', tx('pd.event.click')], ['load', tx('pd.event.load')], ['menu_entry', tx('pd.event.menu_entry')]];
    const daAction = (d: any) => optionName('dynamic_action', 'action', d.action) ?? d.action;
    const daLeaf = (d: (typeof rows.dynamic_action)[number]) => leaf('dynamic_action', d, icon('bolt'), d.name, `${d.trigger_element ?? ''} → ${daAction(d)}`);
    // (sprint 115) the other events (focus, custom, before_submit, …) in one folder, when there are any
    const others = rows.dynamic_action.filter((d) => !events.some(([ev]) => ev === d.event));
    const dynamicActions = html`${createBar([['dynamic_action', kindLabel('dynamic_action')]])}
      <ul class="pd-tree" aria-label="${tx('pd.tab.da')}">
        ${events.map(([ev, label]) => {
          const list = rows.dynamic_action.filter((d) => d.event === ev);
          return folder(tx('pd.tree.events', { event: label }), list.length ? list.map(daLeaf) : none(tx('common.none')), list.length > 0);
        })}
        ${others.length ? folder(tx('pd.tree.events', { event: tx('pd.event.other') }), others.map((d) => leaf('dynamic_action', d, icon('bolt'), d.name, `${optionName('dynamic_action', 'event', d.event) ?? d.event}: ${d.trigger_element ?? ''} → ${daAction(d)}`)), true) : ''}
      </ul>`;
    // after processing: the branches in sequence, then (when none applies) the pressed button's target page
    const afterBranches = rows.branch.filter((x) => x.point !== 'before_header');
    const buttonTargets = rows.button.filter((b) => b.target_page && b.action === 'submit');
    const afterProcessing = [...afterBranches.map(branchLeaf), ...buttonTargets.map((b) => leaf('button', b, bicon('right'), `${b.name} → ${tx('pd.page_n', { n: b.target_page })}`, tx('pd.tree.button_target')))];
    const processing = html`${createBar([['computation', kindLabel('computation')], ['validation', kindLabel('validation')], ['process', kindLabel('process')], ['branch', kindLabel('branch')]])}
      <ul class="pd-tree" aria-label="${tx('pd.tab.processing')}">
        ${folder(tx('pd.tree.after_submit'), submitComps.length ? submitComps.map(compLeaf) : none(tx('pd.tree.no_computations')), submitComps.length > 0)}
        ${folder(tx('pd.tree.validating'), rows.validation.length ? rows.validation.map((v) => leaf('validation', v, icon('check'), v.name, v.when_button ?? '')) : none(tx('pd.tree.no_validations')))}
        ${folder(tx('pd.tab.processing'), submitProcs.length ? submitProcs.map((x) => leaf('process', x, icon('code'), x.name, x.when_button ?? '')) : none(tx('pd.tree.no_processes')))}
        ${folder(tx('pd.tree.after_processing'), afterProcessing.length ? afterProcessing : none(tx('pd.tree.no_branches')), afterProcessing.length > 0)}
      </ul>`;
    const sharedLink = (k: string, id: number, ic: string, label: string) =>
      html`<li><a class="pd-node" href="${BASE}/apps/${p.app_id}/shared?c=${k}-${id}">${icon(ic)}<span class="pd-label">${label}</span></a></li>`;
    const [lovs, schemes, navs, appItems] = shared;
    const sharedTree = html`<div class="pd-treebar"><a class="tb-btn tb-text" href="${BASE}/apps/${p.app_id}/shared">${bicon('shapes')}<span>${tx('pd.shared.all')}</span></a></div>
      <ul class="pd-tree" aria-label="${tx('pd.tab.shared')}">
        ${folder(tx('pd.shared.lovs'), lovs.length ? lovs.map((l) => sharedLink('lov', l.id, 'list', l.name)) : none(tx('common.none')), lovs.length > 0)}
        ${folder(tx('pd.shared.authz'), schemes.length ? schemes.map((a) => sharedLink('authz_scheme', a.id, 'shield', a.name)) : none(tx('common.none')), false)}
        ${folder(tx('pd.shared.nav'), navs.length ? navs.map((n) => sharedLink('nav_entry', n.id, 'menu', n.label)) : none(tx('common.none')), false)}
        ${folder(tx('pd.shared.app_items'), appItems.length ? appItems.map((n) => sharedLink('app_item', n.id, 'edit', n.name)) : none(tx('common.none')), false)}
      </ul>`;
    const selProcess = kind === 'process' ? rows.process.find((x) => String(x.id) === cid) : null;
    const selComp = kind === 'computation' ? rows.computation.find((x) => String(x.id) === cid) : null;
    const selBranch = kind === 'branch' ? rows.branch.find((x) => String(x.id) === cid) : null;
    const leftTab = kind === 'dynamic_action' || newKind === 'dynamic_action' ? 'da'
      : kind === 'validation' || ['validation', 'process', 'computation', 'branch'].includes(newKind ?? '') || (selProcess && selProcess.point !== 'load')
        || (selComp && selComp.point !== 'before_header') || (selBranch && selBranch.point !== 'before_header') ? 'proc' : 'rend';
    const left = html`<div class="pd-tabs pd-tabs-icons" data-tabs="pd-left" aria-label="${tx('pd.components')}">
      ${tab('pd-l-rendering', tx('pd.tab.rendering'), rendering, leftTab === 'rend', 'rendering')}
      ${tab('pd-l-da', tx('pd.tab.da'), dynamicActions, leftTab === 'da', 'bolt')}
      ${tab('pd-l-processing', tx('pd.tab.processing'), processing, leftTab === 'proc', 'processing')}
      ${tab('pd-l-shared', tx('pd.tab.shared'), sharedTree, false, 'shapes')}
    </div>`;

    // ------------------------------------------------------------ center: layout + gallery
    const chip = (k: 'item' | 'button', r: any) =>
      html`<a class="pd-chip pd-chip-${k}${isSel(`${k}-${r.id}`) ? ' is-selected' : ''}${k === 'button' && r.hot ? ' is-hot' : ''}" href="${url(`c=${k}-${r.id}`)}" draggable="true" data-kind="${k}" data-id="${r.id}"${cur(`${k}-${r.id}`)} aria-describedby="pd-kbd">${k === 'item' ? bicon(itemIcon(r.type)) : ''}<span>${r.label || r.name}</span>${k === 'item' ? html`<small>${r.name}</small>` : ''}</a>`;
    const slot = (k: 'item' | 'button', regionId: number | null, list: any[], buttonSlot = '') =>
      html`<div class="pd-slot pd-slot-${k}${buttonSlot && buttonSlot !== 'region' && !list.length ? ' pd-slot-spare' : ''}" data-drop="${k}" data-region="${regionId ?? ''}"${buttonSlot ? raw(` data-slot="${buttonSlot}"`) : ''}${buttonSlot && buttonSlot !== 'region' ? html` title="${tx('pd.slot_title', { slot: slotLabel(buttonSlot) })}"` : ''}>${list.length ? list.map((r) => chip(k, r)) : html`<span class="pd-slot-hint">${k === 'item' ? tx('pd.tree.items') : buttonSlot && buttonSlot !== 'region' ? slotLabel(buttonSlot) : tx('pd.tree.buttons')}</span>`}</div>`;
    // (sprint 77, APEX: region slots) a region's buttons by position: the header's, the region's own, the bottom bar's.
    // (sprint 207, AX-4) the positions the region's template places (SLOTTED_TEMPLATES), and any other that holds buttons
    const buttonSlots = (r: any) => {
      const mine = rows.button.filter((b) => b.region_id === r.id);
      const at = (sl: string) => mine.filter((b) => (b.slot ?? 'region') === sl);
      const offered = (sl: string) => SLOTTED_TEMPLATES.has(r.template) || at(sl).length > 0;
      const row = (list: string[], cls: string) => html`<div class="pd-slots ${cls}">${list.filter(offered).map((sl) => slot('button', r.id, at(sl), sl))}</div>`;
      // (sprint 266) Body: among the region's items
      return html`${row(TOP_SLOTS, 'pd-slots-top')}${offered('body') ? slot('button', r.id, at('body'), 'body') : ''}${slot('button', r.id, at('region'), 'region')}${row(BOTTOM_SLOTS, 'pd-slots-bottom')}`;
    };
    // (172, APEX: the Sub Regions slot) a region's sub regions: a grid of their own inside it, for a container template
    // or when it has sub regions. (sprint 207, AX-4) Other regions have the slot too, shown while a region is dragged
    // and when the layout is maximized (pd-sub-spare), as APEX draws it in every region
    const subGrid = (r: any) => {
      const subs = subsOf(r);
      const spare = !subs.length && !CONTAINER_TEMPLATES.has(r.template);
      return html`<div class="pd-sub${spare ? ' pd-sub-spare' : ''}">
          <div class="pd-sub-label">${tx('pd.tree.sub_regions')}${r.template === 'tabs_container' ? html` <small>${tx('pd.sub_tabs')}</small>` : ''}</div>
          <div class="pd-grid pd-subgrid" data-drop="region" data-position="${r.position ?? 'body'}" data-parent="${r.id}">
            ${subs.map(block)}
            <div class="pd-grid-end" data-end><a href="${url(`new=region&parent=${r.id}`)}">${icon('plus')} ${tx('pd.sub_region')}<span class="sr-only"> ${tx('pd.in_region', { region: regionTitle(r) })}</span></a></div>
          </div></div>`;
    };
    // data-holds: a region with sub regions stays at page level (one level of nesting): it is not dropped into a slot
    const block = (r: any): Raw => html`<div class="pd-region pd-span-${r.columns}${isSel(`region-${r.id}`) ? ' is-selected' : ''}" data-kind="region" data-id="${r.id}" data-span="${r.columns}"${subsOf(r).length ? raw(' data-holds') : ''}>
        <div class="pd-region-head" draggable="true" data-kind="region" data-id="${r.id}">
          <span class="pd-grip" title="${tx('pd.drag_move')}">${bicon('grip')}</span>
          <a class="pd-region-link" href="${url(`c=region-${r.id}`)}"${cur(`region-${r.id}`)} aria-describedby="pd-kbd">${bicon(regionIcon(regionTypeValue(r)))}<span>${regionTitle(r)}</span></a>
          <span class="pd-region-meta">${r.columns}/12</span>
        </div>
        <div class="pd-region-body">
          <div class="pd-region-type">${regionType(r)}${r.template !== 'standard' ? ` · ${optionName('region', 'template', r.template) ?? r.template}` : ''}</div>
          ${r.source || r.table_name ? html`<code class="pd-region-src">${firstLine(r.table_name ?? r.source)}</code>` : ''}
          ${slot('item', r.id, rows.item.filter((i) => i.region_id === r.id))}
          ${buttonSlots(r)}
          ${r.parent_id == null ? subGrid(r) : ''}
        </div>
        <span class="pd-resize" title="${tx('pd.drag_span')}" aria-hidden="true"></span>
      </div>`;
    // (sprint 77, APEX: the page template's display positions) a drop zone per position of the page template, and
    // for any other position that has regions (they show in the body when the page runs)
    const side = p.page_template === 'left_side_column' ? 'left' : p.page_template === 'right_side_column' ? 'right' : null;
    const byPos = (pos: string) => rows.region.filter((r) => r.parent_id == null && (r.position ?? 'body') === pos);
    const zone = (pos: string) => {
      const list = byPos(pos);
      const off = (pos === 'left' || pos === 'right') && pos !== side;
      // (sprint 234) a header position on a page without the header (minimal template, modal page): its regions don't show
      const dropped = positionDropped(p, pos);
      return html`<section class="pd-zone pd-zone-${pos}${list.length ? '' : ' is-empty'}${dropped ? ' is-off' : ''}" aria-label="${posLabel(pos)}">
        <div class="pd-zone-label">${posLabel(pos)}${off ? html` <small>${tx('pd.zone_off')}</small>` : dropped ? html` <small>${tx('pd.zone_dropped')}</small>` : ''}</div>
        <div class="pd-grid" data-drop="region" data-position="${pos}">
          ${list.map(block)}
          <div class="pd-grid-end" data-end><a href="${url(`new=region${pos === 'body' ? '' : `&position=${pos}`}`)}">${icon('plus')} ${kindLabel('region')}${pos === 'body' ? '' : html`<span class="sr-only"> ${tx('pd.in_position', { position: posLabel(pos) })}</span>`}</a></div>
        </div></section>`;
    };
    const extra = (pos: string) => pos !== side && byPos(pos).length > 0;
    // (sprint 234, AX-12; APEX: the page template's Slot list) in APEX's order: Banner; the header's After logo, Before
    // and After navigation bar side by side; Top navigation; Breadcrumb bar; Full width content; the columns; Footer;
    // Dialogs, drawers and popups. A position the page template doesn't have is drawn only while it holds regions.
    const shown = (pos: string) => pageHasPosition(p, pos) || byPos(pos).length > 0;
    const headerZones = HEADER_POSITIONS.filter((pos) => pos !== 'top_navigation' && shown(pos));
    const zones = html`${zone('banner')}
      ${headerZones.length ? html`<div class="pd-header-zones">${headerZones.map(zone)}</div>` : ''}
      ${shown('top_navigation') ? zone('top_navigation') : ''}${zone('breadcrumb')}${zone('full_width')}
      <div class="pd-columns${side ? ` pd-columns-${side}` : ''}">
        ${side === 'left' || extra('left') ? zone('left') : ''}${zone('body')}${side === 'right' || extra('right') ? zone('right') : ''}
      </div>${zone('footer')}${zone('dialogs')}`;
    const gallery = (k: 'region' | 'item' | 'button', types: string[], labels: Record<string, [string, string]>, listLabel?: 'pd.gallery.containers') =>
      html`<ul class="pd-gallery-list" aria-label="${listLabel ? tx(listLabel) : tx.dyn(`comp.${k}.plural`, COMPONENTS[k].plural)}">${types.map((t) => {
        const name = tx.dyn(`gallery.${k}.${t}`, labels[t]?.[0] ?? t);
        return html`<li><a class="pd-gal" href="${url(`new=${k}&type=${t}`)}" draggable="true" data-new="${k}" data-type="${t}" title="${tx('pd.gallery_title', { name })}">${bicon(labels[t]?.[1] ?? k)}<span>${name}</span></a></li>`;
      })}</ul>`;
    const layout = html`
      <div class="pd-canvas-bar" role="toolbar" aria-label="${tx('pd.layout')}">
        <button type="button" class="tb-btn" data-zoom="-1" title="${tx('pd.zoom_out')}" hidden>${bicon('zoom-out')}<span class="sr-only">${tx('pd.zoom_out')}</span></button>
        <button type="button" class="tb-btn" data-zoom="1" title="${tx('pd.zoom_in')}" hidden>${bicon('zoom-in')}<span class="sr-only">${tx('pd.zoom_in')}</span></button>
        <button type="button" class="tb-btn" data-maximize title="${tx('pd.maximize')}" aria-pressed="false" hidden>${bicon('expand')}<span class="sr-only">${tx('pd.maximize')}</span></button>
        <a class="tb-btn pd-canvas-help" href="#pd-c-help" data-show-tab="pd-c-help" title="${tx('pd.layout_help')}">${bicon('help')}<span class="sr-only">${tx('pd.layout_help')}</span></a>
      </div>
      <div class="pd-canvas" id="pd-layout" data-page-id="${p.id}">
        <div class="pd-page-label">${icon('file')} ${tx('pd.page_title', { n: p.page_no, name: p.name })}${p.mode === 'modal' ? ` ${tx('pd.modal')}` : ''}</div>
        ${zones}
        <div class="pd-pagelevel">
          <div class="pd-pagelevel-title">${tx('pd.page_level')}</div>
          ${slot('item', null, pageItems)}
          ${slot('button', null, pageButtons)}
        </div>
      </div>
      <div class="pd-gallery">
        <div class="pd-tabs" data-tabs="pd-gallery" data-tabs-remember aria-label="${tx('pd.gallery')}">
          ${tab('pd-g-regions', tx('pd.gallery.regions'), html`${gallery('region', Object.keys(CONTAINER_LABELS), CONTAINER_LABELS, 'pd.gallery.containers')}${gallery('region', withComponentTypes(REGION_TYPES()), { ...REGION_LABELS, ...COMPONENT_TYPE_LABELS })}`, true)}
          ${tab('pd-g-items', tx('pd.tree.items'), gallery('item', ITEM_TYPES(), ITEM_LABELS))}
          ${tab('pd-g-buttons', tx('pd.tree.buttons'), gallery('button', BUTTON_ACTIONS(), BUTTON_LABELS))}
        </div>
      </div>`;
    const help = html`<div class="pd-help">
      <h3>${tx('pdz.layout')}</h3>
      <p id="pd-kbd">${tx('pd.kbd_hint')}</p>
      <p>${tx.rich('pdz.grid_help', { span: html`<em>${tx('pdz.column_span')}</em>` })}</p>
      <ul>
        <li>${tx('pdz.drag_a_region_by_its')}</li>
        <li>${tx('pdz.drag_items_and_buttons_to')}</li>
        <li>${tx('pdz.drag_a_region_item_or')}</li>
        <li>${tx('pdz.slots_help')}</li>
        <li>${tx.rich('pdz.keyboard_help', { move: html`<kbd>${tx('pdz.alt')}</kbd>+<kbd>↑</kbd> / <kbd>↓</kbd>`, resize: html`<kbd>${tx('pdz.alt')}</kbd>+<kbd>${tx('pdz.shift')}</kbd>+<kbd>←</kbd> / <kbd>→</kbd>`, arrange: html`<strong>${tx('pdz.arrange')}</strong>` })}</li>
        <li>${tx.rich('pdz.undo_help', { undo: html`<strong>${tx('pdz.undo')}</strong>`, redo: html`<strong>${tx('pdz.redo')}</strong>` })}</li>
      </ul>
      <h3>${tx('pdz.cheat_sheet')}</h3>
      <p>${tx.code('pdz.p1_item_binds_an_item')}</p>
      <p>${tx.code('pdz.p1_item_substitutes_into_titles')}</p>
      <p>${tx.code('pdz.in_sql_pl_pgsql_and')}</p>
      <p>${tx.code('pdz.a_pl_pgsql_raise_exception')}</p>
    </div>`;
    const pageSearch = html`<form method="get" action="${BASE}/apps/${p.app_id}/search" class="pd-search" role="search">
        <label class="label" for="pd-q">${tx('pd.search_label')}</label>
        <div class="u-row"><input id="pd-q" name="q" type="search" placeholder="${tx('pd.search_placeholder', { prefix: `P${p.page_no}_` })}"><button class="btn btn-sm">${icon('search')} ${tx('common.search')}</button></div>
      </form>`;
    // a lock of another developer (on this page or the whole application) makes the page read-only
    const locks = (await appLocks(p.app_id)).filter((l) => l.page_no === 0 || l.page_no === p.page_no);
    // (083) a Run only application refuses every change, like a lock
    const runOnly = (await owner.one(`select build_status = 'run_only' as ok from meta.app where id = $1`, [p.app_id]))?.ok
      ? { app_id: p.app_id, page_no: 0, locked_by: '', locked_at: '', note: null, run_only: true } : undefined;
    const blocking = runOnly ?? locks.find((l) => l.locked_by !== s.username);
    const mine = locks.find((l) => l.locked_by === s.username);
    // (sprint 210, AX-5) Create → Developer comment: the Lock and comments tab, its comment field focused
    const comment = req.query.comment === '1';
    const commentCount = (await owner.one('select count(*)::int as n from meta.dev_comment where app_id = $1 and page_no = $2', [p.app_id, p.page_no])).n;
    // (sprint 229, AX-8) page 0: what the Global Page is, and the pages it is part of
    const globalNote = p.page_no === 0 ? html`<div class="alert alert-info pd-global" role="note">${icon('layers')} ${tx('gp.designer_note')}</div>` : '';
    const center = html`${blocking ? html`<div class="alert alert-error pd-lock" role="status">${icon('key')} ${lockText(blocking)} ${tx('pd.lock_refused')}</div>` : ''}${globalNote}${await pageIssuesNote(p.app_id, p.page_no)}
      <div class="pd-tabs pd-tabs-center" data-tabs="pd-center" aria-label="${tx('pd.copy.page')}">
      ${tab('pd-c-layout', tx('pd.layout'), layout, !comment)}
      ${tab('pd-c-search', tx('pd.page_search'), pageSearch)}
      ${tab('pd-c-notes', `${tx('pd.lock_comments')}${commentCount ? ` (${commentCount})` : ''}${mine || blocking ? ` · ${tx('pd.locked')}` : ''}`, await lockPanel(s, p.app_id, p.page_no, { focus: comment }), comment ? 'force' : false)}
      ${tab('pd-c-help', tx('rail.help'), help)}
    </div>`;

    // ------------------------------------------------------------ right: property editor
    let heading: Raw;
    let props: Raw;
    let arrange: Raw | '' = '';
    // (sprint 197, NX-U5) the toolbar's Save is the only save button: it submits this form (form=), also without JavaScript
    const formId = 'pd-form';
    let hasForm = true;
    const peTabs = (panels: Raw[]) => html`<div class="pd-tabs" data-tabs="pd-right" data-tabs-remember aria-label="${tx('pd.properties')}">${panels}</div>`;
    const moveForm = (k: string, id: number, fields: Raw, button: Raw, title: string) =>
      html`<form method="post" action="${post}/layout/move" class="pe-arrange-form">${csrf(s)}<input type="hidden" name="kind" value="${k}"><input type="hidden" name="id" value="${id}">${fields}<button class="tb-btn" title="${title}">${button}</button></form>`;
    if (newKind) {
      const spec = COMPONENTS[newKind];
      const lastSeq = Math.max(0, ...rows[newKind].map((r) => r.seq));
      const typeField = newKind === 'button' ? 'action' : 'type';
      // (sprint 231, AX-14) a built-in template component from the gallery: its type, and a sample query to start from
      const presetType = spec.fields.find((f) => f.name === typeField)?.options?.includes(req.query.type ?? '') || (newKind === 'region' && isComponentType(req.query.type))
        ? { [typeField]: req.query.type, ...(newKind === 'region' && isComponentType(req.query.type) ? { source: newComponentRegion(req.query.type!)!.source } : {}) } : {};
      const presetPlace = newKind === 'region' && POSITIONS().includes(req.query.position ?? '') ? { position: req.query.position } : {};
      // (172) a sub region: the region it goes in (the Sub regions slot's link)
      const presetParent = newKind === 'region' && /^\d{1,9}$/.test(req.query.parent ?? '') && rows.region.some((r) => String(r.id) === req.query.parent && r.parent_id == null)
        ? { parent_id: Number(req.query.parent) } : {};
      const defaults = { seq: lastSeq + 10, ...spec.defaults, ...presetType, ...presetPlace, ...presetParent, region_id: /^\d+$/.test(req.query.region ?? '') ? Number(req.query.region) : null };
      heading = html`${icon(spec.icon)}<span>${tx.dyn(`pd.new.${newKind}`, `New ${spec.label.toLowerCase()}`)}</span>`;
      props = peTabs([tab('pd-r-props', kindLabel(newKind), componentForm(spec, newKind, defaults, lk, `${BASE}/pages/${p.id}/c/${newKind}`, s, tx.dyn(`pd.create.${newKind}`, `Create ${spec.label.toLowerCase()}`), { id: formId }), true)]);
    } else if (kind === 'column') {
      // (sprint 205, AX-1) one column or several of a report, grid, cards or calendar region
      const region = rows.region.find((r) => String(r.id) === cid);
      const list = region ? columnLists.get(region.id) : undefined;
      if (region && list && selColumns.length) {
        heading = html`${icon('hash')}<span>${selColumns.length === 1 ? tx('pd.column_title', { name: selColumns[0], region: regionTitle(region) }) : tx('pd.columns_title', { n: selColumns.length, region: regionTitle(region) })}</span>`;
        const cp = await columnProperties({ s, appId: p.app_id, pageId: p.id, pageNo: p.page_no, region, names: selColumns, list, formId });
        props = peTabs([tab('pd-r-props', selColumns.length === 1 ? tx('pd.column') : tx('pd.columns_n', { n: selColumns.length }), cp.body, true)]);
        hasForm = cp.hasForm;
      } else {
        heading = html`<span>${tx('error.label_not_found')}</span>`;
        props = html`<p class="muted">${tx('pd.not_found')}</p>`;
        hasForm = false;
      }
    } else if (kind && kind !== 'page' && PAGE_KINDS.includes(kind)) {
      const spec = COMPONENTS[kind];
      const row = rows[kind].find((r) => String(r.id) === cid);
      if (row) {
        heading = html`${kind === 'region' ? bicon(regionIcon(regionTypeValue(row))) : kind === 'item' ? bicon(itemIcon(row.type)) : kind === 'button' ? bicon('button') : icon(spec.icon)}<span>${kindLabel(kind)}: ${kind === 'region' ? regionTitle(row) : spec.summary(row)}</span>`;
        // (sprint 202, AX-2) the Attributes tab is part of the property editor's form: the toolbar's Save saves both tabs.
        // Utilities → Show as JSON shows the region's settings as JSON instead (every key, also those without a field)
        const asJson = kind === 'region' && req.query.json === '1';
        const settings = kind === 'region' && !asJson ? embedSettings(await regionSettingsForm(p.id, p.app_id, row, s), formId, row.type) : '';
        const jsonView = asJson ? (() => {
          const own = regionConfigHelp(row.type);
          const text = row.config && typeof row.config === 'object' && Object.keys(row.config).length ? JSON.stringify(row.config, null, 2) : '';
          return html`<div class="component-form pd-json"><p><a href="${url(`c=region-${row.id}`)}">${tx('pd.json.back')}</a></p>
            <div class="field" data-wide data-prop="config"><label class="label" for="f_region_config">${tx('pd.json.field')}</label>
              <textarea id="f_region_config" name="config" form="${formId}" class="code" rows="16" spellcheck="false"${codeAttrs('region', { name: 'config', kind: 'json' }, row)}>${text}</textarea>
              <small class="help">${own.text}${own.url ? html` <a href="${own.url}" target="_blank" rel="noopener">Guide ▸</a>` : ''}</small>
              <small class="help">${tx('pd.json.help')}</small></div></div>`;
        })() : '';
        props = html`${peTabs([
          tab('pd-r-props', kindLabel(kind), componentForm(spec, kind, kind === 'region' ? { ...row, type: regionTypeValue(row) } : row, lk, `${BASE}/pages/${p.id}/c/${kind}/${row.id}`, s, '', { id: formId }), !asJson),
          ...(settings ? [tab('pd-r-attrs', tx('pd.attributes'), settings)] : []),
          ...(jsonView ? [tab('pd-r-json', tx('pd.json.tab'), jsonView, 'force')] : []),
          ...(kind === 'process' && row.type === 'chain' && row.config?.background ? [tab('pd-r-jobs', tx('pd.jobs'), await processJobsPanel(row.id))] : []),
        ])}
          ${await usedInPanel(p.app_id, kind, row)}
          <form method="post" action="${BASE}/pages/${p.id}/c/${kind}/${row.id}/delete" class="danger-zone">${csrf(s)}
            <button class="btn btn-sm btn-danger" data-confirm="${tx.dyn(`pd.delete_confirm.${kind}`, `Delete this ${spec.label.toLowerCase()}?`)}">${tx.dyn(`pd.delete.${kind}`, `Delete ${spec.label.toLowerCase()}`)}</button></form>`;
        if (kind === 'region' || kind === 'item' || kind === 'button') {
          const regionOptions = html`<option value="">${tx('pd.arrange.page_level')}</option>${rows.region.map((r) => html`<option value="${r.id}"${row.region_id === r.id ? raw(' selected') : ''}>${regionTitle(r)}</option>`)}`;
          arrange = html`<div class="pe-arrange" role="group" aria-label="${tx('pd.arrange')}">
            <span class="pe-arrange-label">${tx('pd.arrange')}</span>
            ${moveForm(kind, row.id, html`<input type="hidden" name="dir" value="up">`, html`${bicon('arrow-up')}<span class="sr-only">${tx('pd.arrange.up')}</span>`, tx('pd.arrange.up_title'))}
            ${moveForm(kind, row.id, html`<input type="hidden" name="dir" value="down">`, html`${bicon('arrow-down')}<span class="sr-only">${tx('pd.arrange.down')}</span>`, tx('pd.arrange.down_title'))}
            ${kind === 'region'
              ? html`${moveForm(kind, row.id, html`<label class="sr-only" for="pe-move-parent">${tx('pd.arrange.to_parent')}</label><select id="pe-move-parent" name="parent"><option value="">${tx('pd.arrange.page_level')}</option>${rows.region.filter((r) => r.id !== row.id && r.parent_id == null).map((r) => html`<option value="${r.id}"${row.parent_id === r.id ? raw(' selected') : ''}>${regionTitle(r)}</option>`)}</select>`, html`<span>${tx('pd.arrange.move')}</span>`, tx('pd.arrange.move_parent_title'))}
                <form method="post" action="${post}/layout/span" class="pe-arrange-form">${csrf(s)}<input type="hidden" name="id" value="${row.id}"><input type="hidden" name="delta" value="-1"><button class="tb-btn" title="${tx('pd.arrange.narrower_title')}"${row.columns <= 1 ? raw(' disabled') : ''}>${bicon('narrow')}<span class="sr-only">${tx('pd.arrange.narrower')}</span></button></form>
                <span class="pe-span" title="${tx('pd.arrange.span')}">${row.columns}/12</span>
                <form method="post" action="${post}/layout/span" class="pe-arrange-form">${csrf(s)}<input type="hidden" name="id" value="${row.id}"><input type="hidden" name="delta" value="1"><button class="tb-btn" title="${tx('pd.arrange.wider_title')}"${row.columns >= 12 ? raw(' disabled') : ''}>${bicon('wide')}<span class="sr-only">${tx('pd.arrange.wider')}</span></button></form>`
              : moveForm(kind, row.id, html`<label class="sr-only" for="pe-move-region">${tx('pd.arrange.to_region')}</label><select id="pe-move-region" name="region">${regionOptions}</select>`, html`<span>${tx('pd.arrange.move')}</span>`, tx('pd.arrange.move_title'))}
          </div>`;
        }
      } else {
        heading = html`<span>${tx('error.label_not_found')}</span>`;
        props = html`<p class="muted">${tx('pd.not_found')}</p>`;
        hasForm = false;
      }
    } else {
      heading = html`${icon('file')}<span>${tx('pd.page_title', { n: p.page_no, name: p.name })}</span>`;
      props = html`${peTabs([tab('pd-r-props', tx('pd.copy.page'), html`
        <form method="post" action="${BASE}/pages/${p.id}" class="component-form" id="${formId}">${csrf(s)}
          <fieldset class="prop-group"><legend>${tx('pdz.identification')}</legend><div class="form-grid">
            ${input('page_no', tx('pdz.page_number'), p.page_no, { type: 'number', required: true })}
            ${input('name', tx('pdz.name'), p.name, { required: true })}
            ${input('title', tx('pdz.title'), p.title, { help: tx('pdz.title_help') })}
            ${input('page_alias', tx('pdz.alias'), p.page_alias, { help: tx('pdz.alias_help', { url: `/a/${p.alias}/${p.page_alias}` }) })}
          </div></fieldset>
          <fieldset class="prop-group"><legend>${tx('pdz.appearance')}</legend><div class="form-grid">
            ${select('mode', tx('pdz.page_mode'), p.mode, [['normal', tx('pdz.normal')], ['modal', tx('pdz.modal_dialog')]])}
            ${select('page_group', tx('pdz.page_group'), p.page_group ?? '', [['', tx('pdz.none')], ...lk.pageGroups.map((g): [string, string] => [g, g]), ...(p.page_group && !lk.pageGroups.includes(p.page_group) ? [[p.page_group, `${p.page_group} (no such group)`] as [string, string]] : [])], tx('pdz.organises_the_pages_in_the'))}
            ${select('page_template', tx('pdz.page_template'), p.page_template ?? 'standard', [['standard', tx('pdz.standard')], ['left_side_column', tx('pdz.left_side_column')], ['right_side_column', tx('pdz.right_side_column')], ['minimal', tx('pdz.minimal_no_navigation')], ['no_navigation', tx('pdz.no_navigation')]], tx('pdz.side_column_regions_with_position'))}
            ${input('content_width', tx('pdz.content_width'), p.content_width ?? '', { placeholder: tx('pdz.content_width_ph'), help: tx('pdz.content_width_help') })}
            ${select('dialog_position', tx('pdz.dialog_position'), p.dialog_position ?? 'center', [['center', tx('pdz.centred_dialog')], ['right', tx('pdz.drawer_from_the_right')], ['left', tx('pdz.drawer_from_the_left')], ['top', tx('pdz.drawer_from_the_top')], ['bottom', tx('pdz.drawer_from_the_bottom')]], tx('pdz.modal_pages_only_on_phones'))}
            ${select('dialog_size', tx('pdz.dialog_size'), p.dialog_size ?? 'medium', [['small', tx('pdz.small')], ['medium', tx('pdz.medium')], ['large', tx('pdz.large')]], tx('pdz.the_width_the_height_of'))}
            ${input('static_includes', tx('pdz.javascript_and_css_files'), (p.static_includes ?? []).join(', '), { placeholder: tx('pdz.e_g_page_3_js'), help: tx('pdz.static_application_files_js_css') })}
            <div class="field"><span class="label" aria-hidden="true"></span><label class="check"><input type="checkbox" name="warn_unsaved" value="true"${p.warn_unsaved ? raw(' checked') : ''}> ${tx('pdz.warn_on_unsaved_changes')}</label>
              <small class="help">${tx('pdz.ask_before_the_user_leaves')}</small></div>
            ${select('parent_page', tx('pdz.breadcrumb_parent'), p.parent_page ?? '', [['', tx('pdz.none')], ...lk.pages.filter((x) => x.page_no !== p.page_no).map((x): [string, string] => [String(x.page_no), `${x.page_no}. ${x.name}`])])}
          </div></fieldset>
          <fieldset class="prop-group"><legend>${tx('pdz.security')}</legend><div class="form-grid">
            <div class="field"><span class="label" aria-hidden="true"></span><label class="check"><input type="checkbox" name="requires_auth" value="true"${p.requires_auth ? raw(' checked') : ''}> ${tx('pdz.requires_authentication')}</label></div>
            ${select('authz', tx('pdz.authorization_scheme'), p.authz ?? '', [['', tx('pdz.none')], ...['MUST_NOT_BE_PUBLIC_USER', ...lk.authz].flatMap((n): [string, string][] => [[n, n], [`!${n}`, tx('pdz.not_authz', { name: n })]])])}
            ${select('protection', tx('pdz.page_access_protection'), p.protection, [['checksum', tx('pdz.arguments_must_have_checksum')], ['unrestricted', tx('pdz.unrestricted')]],
              'With checksum, item values in the URL (?P3_ID=…) are only accepted from links the runtime generated.')}
            ${select('build_option', tx('pdz.build_option'), p.build_option ?? '', buildOptionChoices(lk, p.build_option),
              'While the option is excluded (or "Not": included) the page does not exist in the running application.')}
          </div></fieldset>
          <fieldset class="prop-group"><legend>${tx('pdz.help')}</legend><div class="form-grid">
            <div class="field" data-wide><label class="label" for="f_help">${tx('pdz.help_text')}</label>
              <textarea id="f_help" name="help" rows="5" maxlength="20000">${p.help ?? ''}</textarea>
              <small class="help">${tx('pdz.markdown_with_amp_item_substitutions')}</small></div>
          </div></fieldset>
        </form>`, true)])}
        ${await usedInPanel(p.app_id, 'page', p)}`;
    }
    // (sprint 59) the help pane: the guide section of the selected component's type
    const guide = (() => {
      const GUIDE = 'https://pgkiln.nickquispel.nl/docs';
      const k = newKind || kind;
      if (k === 'column') return regionConfigHelp(rows.region.find((r: any) => String(r.id) === cid)?.type ?? null).url ?? `${GUIDE}/pages-and-regions#region-types`;
      if (k === 'region') return regionConfigHelp((newKind ? (isComponentType(req.query.type) ? 'template_component' : req.query.type) : rows.region.find((r: any) => String(r.id) === cid)?.type) ?? null).url ?? `${GUIDE}/pages-and-regions#region-types`;
      return ({ item: `${GUIDE}/items`, button: `${GUIDE}/processing#buttons`, dynamic_action: `${GUIDE}/dynamic-actions`, validation: `${GUIDE}/processing#validations`,
        process: `${GUIDE}/processing#processes`, computation: `${GUIDE}/processing#computations`, branch: `${GUIDE}/processing#branches` } as Record<string, string>)[k] ?? `${GUIDE}/pages-and-regions`;
    })();
    const right = html`
      <div class="pe-head"><div class="pe-title">${heading}</div>
        <div class="pe-filter-row" hidden><label class="sr-only" for="pe-filter">${tx('pd.filter_label')}</label>${icon('filter')}<input id="pe-filter" class="pe-filter" type="search" placeholder="${tx('pd.filter')}" autocomplete="off"></div>
      </div>
      ${arrange}
      <div class="pe">${props}</div>
      <details class="pe-help" open${guide ? raw(` data-guide="${guide}"`) : ''}>
        <summary>${icon('help')} ${tx('rail.help')}</summary>
        <div class="pe-help-body" aria-live="polite" data-pe-help><p class="muted">${tx('pd.help_hint')}</p></div>
      </details>`;

    // ------------------------------------------------------------ toolbar
    const idx = pages.findIndex((x) => x.id === p.id);
    const prev = pages[idx - 1];
    const next = pages[idx + 1];
    const h = undoState(s, p.id);
    const tbForm = (op: string, ic: string, label: string, nothing: string, title: string | null) =>
      html`<form method="post" action="${post}/layout/${op}" class="tb-form">${csrf(s)}<button class="tb-btn" title="${title ? `${label}: ${title}` : nothing}"${title ? '' : raw(' disabled')}>${bicon(ic)}<span class="sr-only">${label}</span></button></form>`;
    const createMenu = html`<details class="menu tb-menu">
        <summary class="tb-btn" title="${tx('pd.menu.create')}">${icon('plus')}${bicon('down', 'icon tb-caret')}<span class="sr-only">${tx('pd.menu.create')}</span></summary>
        <div class="menu-panel align-right"><div class="menu-section menu-links">
          ${['region', 'item', 'button', 'dynamic_action', 'computation', 'validation', 'process', 'branch'].map((k) =>
            html`<a href="${url(`new=${k}`)}">${icon(COMPONENTS[k].icon)} ${k === 'item' ? tx('pd.menu.page_item') : kindLabel(k)}</a>`)}
        </div><div class="menu-section menu-links">
          <a href="${BASE}/apps/${p.app_id}/create-page">${icon('file')} ${tx('pd.menu.page')}</a>
        </div>${pageCreateLinks(s, p)}</div></details>`;
    // (sprint 202, AX-2) Show as JSON: the selected region's settings as JSON, in place of its Attributes tab
    const selRegion = kind === 'region' && !newKind ? rows.region.find((r) => String(r.id) === cid) : undefined;
    const utilMenu = html`<details class="menu tb-menu">
        <summary class="tb-btn" title="${tx('pd.menu.utilities')}">${bicon('wrench')}${bicon('down', 'icon tb-caret')}<span class="sr-only">${tx('pd.menu.utilities')}</span></summary>
        <div class="menu-panel align-right">
          ${selRegion ? html`<div class="menu-section menu-links"><a href="${url(`c=region-${selRegion.id}&json=1`)}"${req.query.json === '1' ? raw(' aria-current="true"') : ''}>${icon('code')} ${tx('pd.menu.show_json')}</a></div>` : ''}
          ${pageUtilityLinks(p)}
          <div class="menu-section pd-panes-switch" role="group" aria-label="${tx('pd.menu.layout')}" hidden>
            <strong>${tx('pd.menu.layout')}</strong>
            <button type="button" class="link-button" data-panes="3" aria-pressed="true">${icon('layers')} ${tx('pd.menu.three_panes')}</button>
            <button type="button" class="link-button" data-panes="2" aria-pressed="false">${icon('grid')} ${tx('pd.menu.two_panes')}</button>
          </div>
          <div class="menu-section menu-links">
          <a href="${BASE}/apps/${p.app_id}/advisor">${icon('check')} ${tx('app.tab.advisor')}</a>
          <a href="${BASE}/apps/${p.app_id}/search?q=P${p.page_no}_">${icon('search')} ${tx('pd.menu.search_items')}</a>
          <a href="${BASE}/apps/${p.app_id}/shared">${bicon('shapes')} ${tx('pd.tab.shared')}</a>
          <a href="${BASE}/apps/${p.app_id}">${bicon('pages')} ${tx('pd.menu.all_pages')}</a>
          <a href="${BASE}/apps/${p.app_id}/export">${icon('download')} ${tx('pd.menu.export')}</a>
        </div>
        <!-- (UX-6) away from Save: deleting the page takes its number typed -->
        <div class="menu-section"><form method="post" action="${BASE}/pages/${p.id}/delete" class="danger-form">${csrf(s)}
          <label class="field"><span class="label">${tx('pd.delete_type', { n: p.page_no })}</span><input name="confirm" inputmode="numeric" autocomplete="off" required pattern="${p.page_no}"></label>
          <button class="btn btn-sm btn-danger">${icon('trash')} ${tx('pd.delete_page')}</button></form></div></div></details>`;
    const toolbar = html`
      <div class="tb-group pd-pagenav" role="group" aria-label="${tx('pd.copy.page')}">
        ${prev ? html`<a class="tb-btn" href="${designerUrl(p.app_id, prev.page_no)}" title="${tx('pd.prev_title', { n: prev.page_no, name: prev.name })}">${bicon('left')}<span class="sr-only">${tx('pd.prev')}</span></a>` : html`<span class="tb-btn" aria-disabled="true">${bicon('left')}</span>`}
        <form method="get" action="${BASE}/apps/${p.app_id}/goto" class="tb-form pd-goto-no">
          <label class="sr-only" for="pd-goto-no">${tx('pd.goto_no')}</label>
          <input id="pd-goto-no" name="page" type="number" min="0" max="999999999" step="1" value="${p.page_no}" inputmode="numeric" title="${tx('pd.goto_no_title')}">
        </form>
        <form method="get" action="${BASE}/apps/${p.app_id}/goto" class="tb-form pd-goto">
          <label class="sr-only" for="pd-goto">${tx('pd.goto')}</label>
          <select id="pd-goto" name="page" data-autosubmit>${pages.map((x) => html`<option value="${x.page_no}"${x.id === p.id ? raw(' selected') : ''}>${x.page_no} · ${x.name}</option>`)}</select>
          <button class="tb-btn tb-text pd-goto-go">${tx('common.go')}</button>
        </form>
        ${next ? html`<a class="tb-btn" href="${designerUrl(p.app_id, next.page_no)}" title="${tx('pd.next_title', { n: next.page_no, name: next.name })}">${bicon('right')}<span class="sr-only">${tx('pd.next')}</span></a>` : html`<span class="tb-btn" aria-disabled="true">${bicon('right')}</span>`}
      </div>
      <div class="tb-group tb-undo" role="group" aria-label="${tx('pd.history')}">${tbForm('undo', 'undo', tx('pd.undo'), tx('pd.nothing_undo'), h.undo)}${tbForm('redo', 'redo', tx('pd.redo'), tx('pd.nothing_redo'), h.redo)}</div>
      <div class="tb-group tb-menus">${createMenu}${utilMenu}</div>
      <div class="tb-group tb-main">
        ${hasForm ? html`<button class="btn btn-sm tb-save" form="${formId}" title="${tx('pd.save_title')}">${bicon('save')}<span>${tx('common.save')}</span></button>` : ''}
        ${p.page_no === 0
          // (sprint 229) the Global Page is never opened by itself: Run opens the home page, which shows it
          ? html`<a class="btn btn-sm btn-run" href="/a/${p.alias}/${p.home_page}" target="_blank" rel="noopener" title="${tx('gp.run_title', { n: p.home_page })}">${icon('play')}<span>${tx('common.run')}</span></a>`
          : html`<a class="btn btn-sm btn-run" href="/a/${p.alias}/${p.page_no}" target="_blank" rel="noopener" title="${tx('pd.run_title', { n: p.page_no })}">${icon('play')}<span>${tx('common.run')}</span></a>`}
      </div>`;

    const pane = newKind || sel ? 'pd-p-props' : 'pd-p-layout';
    const main = html`<h1 class="sr-only">${tx('pd.h1', { n: p.page_no, name: p.name })}</h1>
      <div class="pd" data-tabs="pd-panes" data-tabs-media="(max-width: 1023px)" aria-label="${tx('pd.designer')}">
        <section class="pd-pane pd-left tab-panel" id="pd-p-tree" data-tab><h2 class="tab-title pd-pane-title"><span>${tx('pd.pane.tree')}</span></h2>${left}</section>
        <section class="pd-pane pd-center tab-panel" id="pd-p-layout" data-tab${pane === 'pd-p-layout' ? raw(' data-tab-active') : ''}><h2 class="tab-title pd-pane-title"><span>${tx('pd.layout')}</span></h2>${center}</section>
        <section class="pd-pane pd-right tab-panel" id="pd-p-props" data-tab${pane === 'pd-p-props' ? raw(' data-tab-active') : ''}><h2 class="tab-title pd-pane-title"><span>${tx('pd.properties')}</span></h2>${right}</section>
      </div>`;
    return send(reply, s, shell(s, tx('pd.page_n_title', { n: p.page_no }), [[tx('pdz.app_builder'), BASE], [p.app_name, `${BASE}/apps/${p.app_id}`], [tx('pd.page_title', { n: p.page_no, name: p.name })]], main, 'apps', { toolbar, full: true }));
  }

  // (sprint 59) Quick edit from the developer toolbar: an item or button of the page by its name
  app.get(`${BASE}/pages/:pid/quick`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    if (!/^\d{1,9}$/.test(req.params.pid)) return reply.code(404).send('Not found');
    const q = req.query ?? {};
    const [kind, table, name] = q.item ? ['item', 'meta.item', String(q.item).toUpperCase()] : q.button ? ['button', 'meta.button', String(q.button).toUpperCase()] : [null, null, null];
    const row = kind ? await owner.one(`select id from ${table} where page_id = $1 and name = $2 order by id limit 1`, [req.params.pid, name]) : null;
    const page = await owner.one<{ app_id: number; page_no: number }>('select app_id, page_no from meta.page where id = $1', [req.params.pid]);
    if (!page) return reply.code(404).send('Not found');
    // (sprint 229) an item or button of the Global Page, shown on this page: opened on page 0
    const global = !row && kind
      ? await owner.one(`select x.id from ${table} x join meta.page g on g.id = x.page_id where g.app_id = $1 and g.page_no = 0 and x.name = $2 order by x.id limit 1`, [page.app_id, name])
      : null;
    if (global) return reply.redirect(designerUrl(page.app_id, 0, `c=${kind}-${global.id}`));
    return reply.redirect(designerUrl(page.app_id, page.page_no, row ? `c=${kind}-${row.id}` : ''));
  });

  app.post(`${BASE}/pages/:pid`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    const b = req.body ?? {};
    try {
      const before = await owner.one('select app_id, page_no, alias from meta.page where id = $1', [req.params.pid]);
      // (sprint 229) 0 is the Global Page: only a number typed as such, never an empty field; it is never a dialog
      if (!/^\d{1,6}$/.test(String(b.page_no ?? '').trim())) throw new Error(tr(s)('cpg.enter_a_page_number'));
      if (Number(b.page_no) === 0 && b.mode === 'modal') throw new Error(tr(s)('gp.not_modal'));
      // (sprint 193) the page alias: empty takes one from the name (migration 170), else checked here for a readable message
      const alias = typeof b.page_alias === 'string' ? b.page_alias.trim().toLowerCase() : before?.alias ?? '';
      if (alias && before && alias !== before.alias) {
        const problem = pageAliasProblem(alias);
        if (problem) throw new Error(tr(s)(ALIAS_PROBLEM[problem], { alias }));
        if (await owner.one('select 1 as x from meta.page where app_id = $1 and alias = $2 and id <> $3', [before.app_id, alias, req.params.pid]))
          throw new Error(tr(s)('pdz.alias_taken', { alias }));
      }
      // (sprint 254, MG-32) empty: the application's content width
      const width = String(b.content_width ?? '').trim();
      if (width && !contentWidth(width)) throw new Error(tr(s)('pdz.content_width_invalid', { value: width }));
      await owner.query(
        `update meta.page set page_no = $2, name = $3, title = $4, requires_auth = $5, mode = $6, parent_page = $7, authz = $8, protection = $9, build_option = $10,
                dialog_position = $11, dialog_size = $12, static_includes = $13, warn_unsaved = $14, page_template = $15, page_group = $16, help = $17, alias = $18,
                content_width = $19 where id = $1`,
        [req.params.pid, Number(b.page_no), b.name?.trim(), b.title?.trim() || null, b.requires_auth === 'true', b.mode, b.parent_page ? Number(b.parent_page) : null, b.authz || null, b.protection, b.build_option?.trim().toUpperCase() || null,
         ['left', 'right', 'top', 'bottom'].includes(b.dialog_position ?? '') ? b.dialog_position : 'center', ['small', 'large'].includes(b.dialog_size ?? '') ? b.dialog_size : 'medium', parseIncludes(b.static_includes), b.warn_unsaved === 'true', ['minimal', 'left_side_column', 'right_side_column', 'no_navigation'].includes(b.page_template ?? '') ? b.page_template : 'standard', b.page_group?.trim() || null,
         typeof b.help === 'string' && b.help.trim() ? b.help.replace(/\r\n?/g, '\n').trim().slice(0, 20000) : null, alias || null, contentWidth(width)],
      );
      // the page's lock and comments follow a new page number
      // (sprint 229) page_no 0 of a lock or comment is the application's (the Global Page's are too): those stay
      if (before && before.page_no !== Number(b.page_no) && before.page_no !== 0 && Number(b.page_no) !== 0)
        for (const t of ['builder_lock', 'dev_comment'])
          await owner.query(`update meta.${t} set page_no = $3 where app_id = $1 and page_no = $2`, [before.app_id, before.page_no, Number(b.page_no)]);
      flash(s, tr(s)('pd.page_saved'));
    } catch (e) {
      flash(s, (e as Error).message, 'error');
    }
    return back(reply, s, `${BASE}/pages/${req.params.pid}?c=page`);
  });

  app.post(`${BASE}/pages/:pid/delete`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    // (UX-6) only with the page number typed
    const target = await owner.one<{ page_no: number }>('select page_no from meta.page where id = $1', [Number(req.params.pid) || 0]);
    if (!target) return reply.code(404).send('Not found');
    if (String(req.body?.confirm ?? '').trim() !== String(target.page_no)) {
      flash(s, tr(s)('pd.delete_mismatch', { n: target.page_no }), 'error');
      return back(reply, s, `${BASE}/pages/${req.params.pid}`);
    }
    const p = await owner.one('delete from meta.page where id = $1 returning app_id, page_no', [req.params.pid]);
    // (sprint 229) page_no 0 of a lock or comment is the application's: deleting the Global Page keeps them
    if (p && p.page_no !== 0) for (const t of ['builder_lock', 'dev_comment']) await owner.query(`delete from meta.${t} where app_id = $1 and page_no = $2`, [p.app_id, p.page_no]);
    flash(s, tr(s)('pd.page_deleted'));
    return back(reply, s, p ? `${BASE}/apps/${p.app_id}` : BASE);
  });

  app.post(`${BASE}/pages/:pid/c/:kind/:cid?`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    const { pid, kind, cid } = req.params;
    if (!PAGE_KINDS.includes(kind)) return reply.code(404).send('Unknown component type');
    // (sprint 202) the Show as JSON view (a region's config without its Attributes tab) stays open after its Save
    const json = kind === 'region' && cid && typeof req.body?.config === 'string' && !req.body.__settings ? '&json=1' : '';
    try {
      // (sprint 231, AX-14) the Type list's Badge, Metric Card …: a template_component region of that component
      const component = kind === 'region' ? takeComponentType(req.body ?? {}) : null;
      const before = component && cid && /^\d{1,9}$/.test(cid) ? await owner.one('select type, config from meta.region where id = $1 and page_id = $2', [cid, pid]) : null;
      const id = await saveComponent(kind, 'page_id', pid, cid, req.body ?? {});
      flash(s, tr(s).dyn(`pd.saved.${kind}`, `${COMPONENTS[kind].label} saved.`));
      // (sprint 202, AX-2) the toolbar's Save also sends the region's Attributes tab (settings-save.ts)
      const problems = kind === 'region' && cid ? await saveRegionAttributes(pid, cid, req.body ?? {}, s) : [];
      if (component) await applyComponentType(pid, id, component, before ?? null);
      if (problems.length) flash(s, problems.join(' '), 'error');
      return back(reply, s, `${BASE}/pages/${pid}?c=${kind}-${id}${json}`);
    } catch (e) {
      flash(s, (e as Error).message, 'error');
      return back(reply, s, `${BASE}/pages/${pid}?${cid ? `c=${kind}-${cid}${json}` : `new=${kind}`}`);
    }
  });

  app.post(`${BASE}/pages/:pid/c/:kind/:cid/delete`, async (req: Req, reply) => {
    const s = await developer(req, reply);
    if (!s) return;
    const { pid, kind, cid } = req.params;
    if (!PAGE_KINDS.includes(kind)) return reply.code(404).send('Unknown component type');
    // (172) a region's sub regions are kept: they move up to the page, where the region was
    if (kind === 'region') {
      if (/^\d{1,9}$/.test(cid) && /^\d{1,9}$/.test(pid)) await owner.tx((c) => deleteRegion(c, Number(pid), Number(cid)));
    } else await owner.query(`delete from ${COMPONENTS[kind].table} where id = $1 and page_id = $2`, [cid, pid]);
    flash(s, tr(s).dyn(`pd.deleted.${kind}`, `${COMPONENTS[kind].label} deleted.`));
    return back(reply, s, `${BASE}/pages/${pid}`);
  });
}
