import { renderPdfRegion } from './pdf-region.ts';
import { renderWorkflowDiagram } from './workflow-diagram.ts';
import type { QueryResult } from 'pg';
import { ganttEditable } from './gantt-move.ts';
import { applyBinds } from '../binds.ts';
import { savepoint } from '../db.ts';
import { esc, html, raw, type Raw } from '../html.ts';
import { icon } from '../icons.ts';
import type { Button, Item, Region } from '../metadata.ts';
import { isAuthorized, pageAllowed } from './authz.ts';
import { bindValues, dbg, publicError, stripSemicolon, substitute, timed, type PageContext } from './context.ts';
import { renderItem, renderItems } from './items.ts';
import { buttonLabel } from './item-texts.ts';
import { expandShortcuts } from './shortcuts.ts';
import { fillItems, linkAttrs, linkColumns, pageHref } from './links.ts';
import { isInlineOverlay, overlayHash, STATIC_ID } from './open-region.ts';
import { renderCalendar } from './calendar.ts';
import { CHART_KINDS, GAUGE_SHAPES, renderChartBody, wallClockIn, type GaugeConfig } from './charts.ts';
import { databaseTimeZone } from './locale.ts';
import { renderFacets } from './facets.ts';
import { renderSmartFilters } from './smart-filters.ts';
import { queryBadge, renderListRegion } from './lists.ts';
import { renderDisplaySelector } from './display-selector.ts';
import { renderGrid } from './grid.ts';
import { masterItemOf, mastersOf } from './master-detail.ts';
import { renderTasks } from './tasks.ts';
import { renderDataReporter } from './data-reporter.ts';
import { renderFormDesigner } from './form-designer.ts';
import { renderJsonForm } from './json-form.ts';
import { renderAssistant } from './assistant.ts';
import { renderAiFilter } from './ai-filter.ts';
import { renderWorkflows } from './workflows.ts';
import { renderMap } from './maps.ts';
import { renderTree } from './tree.ts';
import { renderTemplateRegion } from './template-region.ts';
import { formatNumber, maskError } from '../numformat.ts';
import { cell, columnFormats, maxRows, regionUrl, renderReport } from './report.ts';
import { cacheKey, cacheOf, lazyOf, renderCaching, useCached } from './region-cache.ts';
import { resolveRestRegion } from './rest-sources.ts';
import { templateClasses } from './template-options.ts';
import { renderPluginRegion } from './plugins.ts';
import { renderUrlRegion } from './url-region.ts';
import { renderSearch } from './search.ts';
import { renderLoginRegion } from './signin.ts';
import { renderBreadcrumbRegion, renderHelpTextRegion } from './page-regions.ts';
import { arrangeRows, frameContent, landmarkAttrs, regionIcon, shellExtras } from './region-props.ts';

// ---------------------------------------------------------------- buttons

/** A button's badge: the badge query's first value, or the badge text with &ITEM. substitutions. */
async function badgeOf(ctx: PageContext, b: Button): Promise<Raw | ''> {
  const value = b.badge_query?.trim()
    ? await queryBadge(ctx, b.badge_query, `badge of button ${b.name}`)
    : b.badge ? substitute(b.badge, ctx, (x) => x).trim().slice(0, 100) || null : null;
  // (154) with live badges, a badge from a query keeps a place the refresh can fill
  const live = ctx.app.live_badges_s && b.badge_query?.trim() ? html` data-badge="${buttonBadgeKey(b)}"` : '';
  if (!value) return live ? html` <span class="btn-badge"${live} hidden></span>` : '';
  return html` <span class="btn-badge"${live}>${value}</span>`;
}

/** (154) The data-badge key of a button's badge (live badges). */
export const buttonBadgeKey = (b: { id: number }) => `btn:${b.id}`;

/**
 * A menu button: a <details> dropdown (works without JavaScript) with links
 * to pages (signed item values, only pages the user may open), submit
 * requests (only those computeVisibility allowed) and (124) entries that run
 * dynamic actions of event menu_entry.
 */
async function renderMenu(ctx: PageContext, b: Button, cls: string, badge: Raw | '') {
  const label = buttonLabel(ctx, b.label);
  const entries = [];
  for (const e of b.menu ?? []) {
    if (!(await isAuthorized(ctx, e.authz))) continue;
    const ic = e.icon ? html`${icon(e.icon)} ` : '';
    const confirm = e.confirm ? raw(` data-confirm="${esc(await expandShortcuts(ctx, e.confirm, 'text'))}"`) : '';
    if (e.page) {
      if (!(await pageAllowed(ctx, e.page))) continue;
      entries.push(html`<a ${linkAttrs(ctx, e.page, e.items ?? {})}${confirm}>${ic}${buttonLabel(ctx, e.label)}</a>`);
    } else if (e.request && ctx.vis!.buttons.get(e.request)?.action === 'submit')
      entries.push(html`<button type="submit" name="__request" value="${e.request}" data-button="${e.request}"${confirm}>${ic}${buttonLabel(ctx, e.label)}</button>`);
    // (124) runs the dynamic actions of event menu_entry (app.js); nothing without JavaScript, like a "da" button
    else if (e.action && /^[A-Z][A-Z0-9_]{0,59}$/.test(e.action))
      entries.push(html`<button type="button" data-menu-entry="${e.action}"${confirm}>${ic}${buttonLabel(ctx, e.label)}</button>`);
  }
  if (!entries.length) return '';
  return html`<details class="menu btn-menu" data-button="${b.name}">
    <summary class="${cls}">${label}${badge}${icon('chevron', 'icon btn-caret')}</summary>
    <div class="menu-panel"><div class="menu-section menu-links">${entries}</div></div>
  </details>`;
}

export async function renderButton(ctx: PageContext, b: Button) {
  // (sprint 259; APEX: Appearance → CSS Classes) the button's own classes (checked by the database)
  const cls = `btn${b.hot ? ' btn-hot' : ''}${b.name === 'DELETE' ? ' btn-danger' : ''}${templateClasses('button', b.template_options)}${b.css_classes ? ` ${b.css_classes.trim()}` : ''}`;
  const confirm = b.confirm ? raw(` data-confirm="${esc(await expandShortcuts(ctx, b.confirm, 'text'))}"`) : '';
  const badge = b.badge || b.badge_query ? await badgeOf(ctx, b) : '';
  // (sprint 249, MG-27) &ITEM. substitutions, escaped by html``
  const label = buttonLabel(ctx, b.label);
  if (b.action === 'menu') return renderMenu(ctx, b, cls, badge);
  if (b.action === 'redirect') {
    // (sprint 238, MG-14) opens an inline dialog region: on this page, or on the target page after the link
    if (b.target_region && (b.target_page == null || b.target_page === ctx.page.page_no))
      return html`<a class="${cls}" data-button="${b.name}" href="${overlayHash(ctx, b.target_region)}"${confirm}>${label}${badge}</a>`;
    const target = b.target_page ?? ctx.page.page_no;
    // Cancel/close in a dialog returning to the page that opened it just closes the dialog.
    if (!(await pageAllowed(ctx, target))) return '';
    if (ctx.dialog && !(ctx.app.pages.find((p) => p.page_no === target)?.mode === 'modal'))
      return html`<a class="${cls}" data-button="${b.name}" href="${ctx.base}/${target}" data-dialog-cancel>${label}${badge}</a>`;
    if (b.target_region && STATIC_ID.test(b.target_region))
      return html`<a class="${cls}" data-button="${b.name}" href="${pageHref(ctx, target, b.target_items ?? {}, true)}#${b.target_region}"${confirm}>${label}${badge}</a>`;
    return html`<a class="${cls}" data-button="${b.name}" ${linkAttrs(ctx, target, b.target_items ?? {}, true)}${confirm}>${label}${badge}</a>`;
  }
  if (b.action === 'da') return html`<button type="button" class="${cls}" data-button="${b.name}"${confirm}>${label}${badge}</button>`;
  // a document template filled with this page's session state (documents.ts)
  if (b.action === 'document' && b.document)
    return html`<a class="${cls}" data-button="${b.name}" href="${ctx.base}/${ctx.page.page_no}?${new URLSearchParams({ doc: b.document })}${ctx.dialog ? '&dialog=1' : ''}" download${confirm}>${label}${badge}</a>`;
  return html`<button type="submit" class="${cls}" name="__request" value="${b.name}" data-button="${b.name}"${confirm}>${label}${badge}</button>`;
}

export async function buttonsFor(ctx: PageContext, regionId: number | null, only: (b: Button) => boolean = () => true, rank: (b: Button) => number = () => 0) {
  const out = [];
  // in sequence, within their rank (a stable sort: the buttons come in sequence order)
  const shown = [...ctx.vis!.buttons.values()].filter((b) => b.region_id === regionId && b.id > 0 && only(b)).sort((a, b) => rank(a) - rank(b));
  for (const b of shown) out.push(await renderButton(ctx, b));
  return out.some(Boolean) ? html`<div class="buttons">${out}</div>` : '';
}

// ---------------------------------------------------------------- region types

/** Row limits when a region sets no config.max_rows (reports and grids page instead). */
export const DEFAULT_MAX_ROWS = { cards: 500, chart: 1000, dynamic: 1000 } as const;

/**
 * The region's SELECT with at most its row limit (config.max_rows, or the
 * default for its type): one row more is read, so `more` says it was cut off.
 */
async function query(ctx: PageContext, r: Region & { type: keyof typeof DEFAULT_MAX_ROWS }, rowMode?: 'array') {
  const max = maxRows(r, DEFAULT_MAX_ROWS[r.type])!;
  const sql = `select * from (\n${stripSemicolon(applyBinds(r.source ?? '', bindValues(ctx)))}\n) "__r" limit ${max + 1}`;
  const c = ctx.client!;
  const res: QueryResult<any> = rowMode
    ? await savepoint(c, () => c.query({ text: sql, rowMode: 'array' }))
    : await savepoint(c, () => c.query(sql));
  const more = res.rows.length > max;
  if (more) res.rows.length = max;
  return Object.assign(res, { more, max });
}

/** "Showing the first N rows." under a region that was cut off at its row limit. */
const firstRows = (ctx: PageContext, res: { more: boolean; max: number }) =>
  res.more ? html`<p class="region-limit">${ctx.locale.t('region.first_rows', { n: res.max })}</p>` : '';

async function renderChart(ctx: PageContext, r: Region) {
  let res;
  try {
    res = await query(ctx, r as Region & { type: 'chart' }, 'array');
  } catch (e) {
    return html`<div class="alert alert-error" role="alert">${await publicError(ctx, e, `chart "${r.title ?? r.id}"`)}</div>`;
  }
  if (!res.rows.length) return html`<p class="empty">${r.config.empty ?? ctx.locale.t('report.no_data')}</p>`;
  const kind = CHART_KINDS.includes(r.config.kind) ? r.config.kind : 'bar';
  const rows = topRows(r, kind, res.rows, ctx.locale.t('chart.other'));
  const drill: { hidden?: string[]; link?: (i: number, si: number | null) => Raw | null } = await chartLink(ctx, r, rows, res.fields);
  // the "Other" row of a top-N chart has no drill-down
  if (drill.link && rows !== res.rows) {
    const inner = drill.link;
    drill.link = (i, si) => (i === rows.length - 1 ? null : inner(i, si));
  }
  return html`${renderChartBody(kind, r.title ?? '', rows, res.fields, ctx.css, ctx.locale.lang, ctx.locale.t, {
    ...drill,
    gauge: gaugeConfig(r.config.gauge),
    ...chartFormat(ctx, r),
    // the query's timestamps are in the session's time zone: so is "today"
    ...(kind === 'gantt' ? { now: wallClockIn(ctx.locale.timeZone ?? (await databaseTimeZone())) } : {}),
    // (sprint 69) tasks this user may drag
    ...(kind === 'gantt' && (await ganttEditable(ctx, r)) ? { edit: { region: r.id, snap: r.config.gantt_snap === 'hour' || r.config.gantt_snap === 'day' ? r.config.gantt_snap : undefined } } : {}),
  })}${firstRows(ctx, res)}`;
}

/** Charts that may show the top rows and an "Other" row (bar, pie, donut, funnel, column). */
const TOP_KINDS = new Set(['bar', 'column', 'donut', 'pie', 'funnel']);

/**
 * (097) {"top": 10}: the first top-1 rows and one "Other" row with the sums of
 * the rest (the query orders the rows, largest first). Other charts, and
 * charts with no more rows than that, keep their rows.
 */
export function topRows(r: Region, kind: string, rows: unknown[][], other: string): unknown[][] {
  const top = Number(r.config.top);
  if (!Number.isInteger(top) || top < 2 || top > 100 || !TOP_KINDS.has(kind) || rows.length <= top) return rows;
  const rest = rows.slice(top - 1);
  const sums = (rows[0] ?? []).map((_, ci) => (ci === 0 ? other : rest.reduce((n: number, row) => n + (Number(row[ci]) || 0), 0)));
  return [...rows.slice(0, top - 1), sums];
}

/** {"format_mask": "FML999G990"}: the chart's values (labels, tips, data table) with a number format mask. */
function chartFormat(ctx: PageContext, r: Region): { format?: (v: number) => string } {
  const mask = typeof r.config.format_mask === 'string' ? r.config.format_mask.trim() : '';
  if (!mask || maskError(mask)) return {};
  return { format: (v) => formatNumber(v, mask, ctx.locale.numbers) ?? ctx.locale.number.format(v) };
}

/** A gauge's numbers from the region settings (anything else is left out). */
function gaugeConfig(g: unknown): GaugeConfig {
  const out: GaugeConfig = {};
  if (g && typeof g === 'object')
    for (const k of ['min', 'max', 'warning', 'critical'] as const) {
      const v = (g as Record<string, unknown>)[k];
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
  // (sprint 226) the shape: one of the known ones, else the dial
  const shape = g && typeof g === 'object' ? (g as Record<string, unknown>).shape : undefined;
  if (typeof shape === 'string' && (GAUGE_SHAPES as readonly string[]).includes(shape)) out.shape = shape as GaugeConfig['shape'];
  return out;
}

/**
 * Drill-down (config.link = {page, items}): each data point links to a page with
 * item values from its row (#column#) and its series (#series#), as checksummed
 * URLs. Columns only the link refers to are not drawn as series.
 */
async function chartLink(ctx: PageContext, r: Region, rows: unknown[][], fields: { name: string }[]) {
  const link = r.config.link as { page: number; items?: Record<string, string> } | undefined;
  if (!link || !Number.isInteger(link.page) || !(await pageAllowed(ctx, link.page))) return {};
  const index = new Map(fields.map((f, i) => [f.name.toLowerCase(), i]));
  const hidden = linkColumns(link.items).filter((c) => index.has(c) && index.get(c)! > 0);
  const shown = fields.map((f, i) => ({ f, i })).slice(1).filter(({ f }) => !hidden.includes(f.name.toLowerCase()));
  const links = new Map<string, Raw>();
  return {
    hidden: hidden.map((c) => fields[index.get(c)!].name),
    link: (i: number, si: number | null) => {
      const key = `${i}:${si}`;
      if (!links.has(key)) {
        const row = rows[i];
        const items = fillItems(link.items, (col) => {
          const at = index.get(col.toLowerCase());
          if (at !== undefined) return cell(row[at]);
          if (col.toLowerCase() === 'series') return si === null ? '' : (shown[si]?.f.name ?? '');
          return undefined;
        });
        links.set(key, linkAttrs(ctx, link.page, items));
      }
      return links.get(key)!;
    },
  };
}

/**
 * Cards: the SELECT provides columns named title, subtitle, body, badge and
 * icon (all optional). config.link works like a report link; config.style
 * "metric" renders KPI tiles.
 */
async function renderCards(ctx: PageContext, r: Region) {
  let rows: Record<string, unknown>[];
  let res;
  try {
    res = await query(ctx, r as Region & { type: 'cards' });
    rows = res.rows;
  } catch (e) {
    return html`<div class="alert alert-error" role="alert">${await publicError(ctx, e, `cards "${r.title ?? r.id}"`)}</div>`;
  }
  if (!rows.length) return html`<p class="empty">${r.config.empty ?? ctx.locale.t('report.no_data')}</p>`;
  const link = r.config.link as { page: number; items?: Record<string, string> } | undefined;
  const linkOk = link ? await pageAllowed(ctx, link.page) : false;
  const metric = r.config.style === 'metric';
  const s = (v: unknown) => (v === null || v === undefined ? '' : cell(v));
  // title, subtitle, body and badge with their format masks ({"formats": {"badge": "FML999G990"}})
  const fmtOf = columnFormats(ctx, r);
  const types = new Map(res.fields.map((f) => [f.name, f.dataTypeID]));
  const shown = (row: Record<string, unknown>, col: string) => {
    const v = row[col];
    return v === null || v === undefined ? '' : cell(v, types.get(col), fmtOf(col));
  };

  const cards = rows.map((row) => {
    const inner = metric
      ? html`<span class="metric-icon">${icon(s(row.icon))}</span>
          <span class="metric-value">${shown(row, 'badge')}</span>
          <span class="metric-label">${shown(row, 'title')}</span>`
      : html`<div class="card-head">
            ${row.icon ? html`<span class="card-icon">${icon(s(row.icon))}</span>` : ''}
            <div class="card-titles"><h3>${shown(row, 'title')}</h3>${row.subtitle ? html`<p class="card-subtitle">${shown(row, 'subtitle')}</p>` : ''}</div>
            ${row.badge !== undefined && row.badge !== null ? html`<span class="badge-pill">${shown(row, 'badge')}</span>` : ''}
          </div>
          ${row.body ? html`<p class="card-body">${shown(row, 'body')}</p>` : ''}`;
    if (linkOk && link) {
      const items = fillItems(link.items, (col) => {
        const key = Object.keys(row).find((x) => x.toLowerCase() === col.toLowerCase());
        return key === undefined ? undefined : s(row[key]);
      });
      return html`<a class="card${metric ? ' metric' : ''}" ${linkAttrs(ctx, link.page, items)}>${inner}</a>`;
    }
    return html`<div class="card${metric ? ' metric' : ''}">${inner}</div>`;
  });
  return html`<div class="cards${metric ? ' cards-metric' : ''}">${cards}</div>${firstRows(ctx, res)}`;
}

/**
 * A lazy region's placeholder: app.js fetches the region once the page shows;
 * without JavaScript the link renders the page with the region (r<id>_load=1).
 */
function lazyPlaceholder(ctx: PageContext, r: Region) {
  const q = new URLSearchParams(ctx.params);
  q.delete('cs');
  if (ctx.dialog) q.set('dialog', '1');
  const fetchUrl = `${ctx.base}/${ctx.page.page_no}/region/${r.id}${q.size ? `?${q}` : ''}`;
  const show = `${regionUrl(ctx, r, (p) => p.set(`r${r.id}_load`, '1'))}#R${r.id}`;
  return html`<div class="region-lazy" data-lazy="${fetchUrl}">
    <a class="region-lazy-link" href="${show}">${ctx.locale.t('region.show', { title: r.title ?? '' }).trim()}</a>
    <span class="region-loading" hidden>${ctx.locale.t('region.loading')}</span>
  </div>`;
}

export async function renderRegion(ctx: PageContext, r: Region, hidden: Set<string> = new Set()) {
  if (!ctx.vis!.regions.has(r.id)) {
    dbg(ctx, 9, 'region', () => `region "${r.title ?? r.id}" (${r.type}) not rendered (authorization or condition)`);
    return '';
  }
  if (ctx.debug?.on(6)) return timed(ctx, 6, 'region', `region "${r.title ?? r.id}" (${r.type})`, () => renderRegionNow(ctx, r, hidden));
  return renderRegionNow(ctx, r, hidden);
}

async function renderRegionNow(ctx: PageContext, r: Region, hidden: Set<string>) {
  let body: Raw | null = null;
  const setting = cacheOf(r);
  const cacheKeyOf = setting ? cacheKey(ctx, r, setting) : null;
  if (cacheKeyOf && !ctx.cacheRefresh) body = useCached(ctx, cacheKeyOf);
  if (body) dbg(ctx, 6, 'region', 'from the region cache');
  let placeholder = false;
  if (!body && lazyOf(r) && ctx.loadNow !== r.id && !ctx.params.has(`r${r.id}_load`)) {
    body = lazyPlaceholder(ctx, r);
    placeholder = true;
  }
  if (!body)
    body = setting ? await renderCaching(ctx, r, setting, cacheKeyOf!, () => renderBody(ctx, r, hidden)) : await renderBody(ctx, r, hidden);
  // (172) the sub regions, each with its own cache and lazy settings, after the region's own content (a lazy
  // container loads them with itself)
  // (sprint 219, APEX 26.1) an inline dialog's or drawer's sub regions with position footer go into its footer, which
  // stays in place while the body scrolls (a total, a summary next to the buttons)
  let footer: Raw | '' = '';
  if (!placeholder) {
    const inFooter = isInlineOverlay(r) ? (c: Region) => c.position === 'footer' : () => false;
    const children = await renderChildren(ctx, r, hidden, (c) => !inFooter(c));
    if (children) body = html`${body}${children}`;
    if (isInlineOverlay(r)) footer = await renderChildren(ctx, r, hidden, inFooter);
  }
  // (sprint 230, AX-11) Header Text and Footer Text around the content, the HTML DOM ID on it
  if (!placeholder) body = await frameContent(ctx, r, body);
  return regionShell(ctx, r, hidden, body, footer);
}

/** (sprint 219) The region templates that open over the page and have a footer slot for sub regions. */

/** (172) The sub regions of a region, in sequence (one level: a sub region has none). */
export const childrenOf = (ctx: PageContext, r: Region) => (r.parent_id == null ? ctx.page.regions.filter((x) => x.parent_id === r.id) : []);

/**
 * (172, APEX: sub regions) A container's sub regions as its template shows them: tabs_container one tab per sub region
 * (a list of links to them without JavaScript, app.js makes them ARIA tabs), flex_container side by side, any other
 * template a 12-column grid. Sub regions that are not shown (authorization, condition) leave no tab behind. Without
 * JavaScript every panel shows, under a heading when the sub region's own template (plain) has none.
 */
async function renderChildren(ctx: PageContext, r: Region, hidden: Set<string>, which: (c: Region) => boolean = () => true): Promise<Raw | ''> {
  const shown: [Region, Raw][] = [];
  for (const c of childrenOf(ctx, r).filter(which)) {
    const out = await renderRegion(ctx, c, hidden);
    if (out) shown.push([c, out as Raw]);
  }
  if (!shown.length) return '';
  if (r.template === 'flex_container') return html`<div class="region-children region-flex">${shown.map(([, out]) => out)}</div>`;
  // (sprint 230, AX-9) Row CSS Classes: the rows that have them in a <div class="t-row"> of their own
  if (r.template !== 'tabs_container') return html`<div class="t-regions region-children">${arrangeRows(shown)}</div>`;
  const label = (c: Region) => c.title || `${ctx.locale.t('rds.region')} ${c.id}`;
  return html`<div class="region-tabs" data-region-tabs="${r.id}">
    <ul class="region-tablist" aria-label="${r.title || ctx.locale.t('rds.label')}">
      ${shown.map(([c]) => html`<li><a class="region-tab" id="R${r.id}_tab${c.id}" href="#R${c.id}" data-tab-panel="R${r.id}_panel${c.id}">${label(c)}</a></li>`)}
    </ul>
    ${shown.map(([c, out]) => html`<div class="region-tabpanel" id="R${r.id}_panel${c.id}">${c.template === 'plain' ? html`<h3 class="region-tabpanel-title">${label(c)}</h3>` : ''}${out}</div>`)}
  </div>`;
}

/** Region types that place their items themselves (and login, whose fields post to a form of their own; sprint 240: a grid, in its toolbar). */
const ITEMS_IN_BODY = new Set(['report', 'classic_report', 'form', 'static', 'login', 'grid']);

/** (sprint 266; APEX: Button Position Body) whether the region places its `body` buttons among its items: a slotted
 * template (else they go where its buttons always go) and not a login or grid region (their items are a form or toolbar
 * of their own; there they go with the region's other buttons). */
const bodyButtonsPlaced = (r: Region) => SLOTTED_TEMPLATES.has(r.template) && r.type !== 'login' && r.type !== 'grid';

/** The region's items, with its `body` buttons among them in sequence order, each in a cell of its own
 * (`.field-button`) on the items' row: a filter field with its button, a date with Opslaan. */
async function itemCells(ctx: PageContext, r: Region, items: Item[], hidden: Set<string>) {
  const buttons = bodyButtonsPlaced(r) ? [...ctx.vis!.buttons.values()].filter((b) => b.region_id === r.id && b.id > 0 && b.slot === 'body') : [];
  if (!buttons.length) return renderItems(ctx, items, hidden);
  const all: (Item | Button)[] = [...items, ...buttons].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const out: Raw[] = [];
  for (const c of all) {
    const cell = 'action' in c ? await renderButton(ctx, c) : await renderItem(ctx, c, hidden.has(c.name));
    if (cell) out.push('action' in c ? html`<div class="field field-button">${cell}</div>` : cell);
  }
  return out;
}

/** The region's content (what the region's type renders), without its frame and buttons. */
async function renderBody(ctx: PageContext, r: Region, hidden: Set<string>): Promise<Raw> {
  const items = ctx.page.items.filter((i) => i.region_id === r.id);
  let body: Raw;
  // a REST data source becomes SQL over its rows (rest-sources.ts)
  let restFailed: Raw | null = null;
  if (r.rest_source && r.type !== 'static' && r.type !== 'form')
    await resolveRestRegion(ctx, r).catch(async (e) => {
      restFailed = html`<div class="alert alert-error" role="alert">${await publicError(ctx, e, `REST data source of region "${r.title ?? r.id}"`)}</div>`;
    });
  // a detail region (master-detail.ts) waits until a row of its master grid is selected
  const masterItem = masterItemOf(r);
  if (!restFailed && masterItem && !ctx.session.state[masterItem] && mastersOf(ctx.page, r).length)
    restFailed = html`<p class="muted grid-detail-hint">${ctx.locale.t('grid.select_master_hint')}</p>`;
  if (restFailed) body = restFailed;
  else switch (r.type) {
    case 'report':
      body = html`${await renderAiFilter(ctx, r)}${await renderReport(ctx, r, await itemCells(ctx, r, items, hidden))}`;
      break;
    case 'classic_report':
      // (140) the report renderer without the interactive features (report.ts: classic)
      body = await renderReport(ctx, r, await itemCells(ctx, r, items, hidden));
      break;
    case 'breadcrumb':
      body = await renderBreadcrumbRegion(ctx, r);
      break;
    case 'help_text':
      body = await renderHelpTextRegion(ctx, r);
      break;
    case 'form':
      body = html`<div class="form-grid">${await itemCells(ctx, r, items, hidden)}</div>`;
      break;
    case 'chart':
      body = await renderChart(ctx, r);
      break;
    case 'cards':
      body = await renderCards(ctx, r);
      break;
    case 'grid':
      body = await renderGrid(ctx, r, await renderItems(ctx, items, hidden));
      break;
    case 'calendar':
      body = await renderCalendar(ctx, r);
      break;
    case 'facets':
      body = await renderFacets(ctx, r);
      break;
    case 'smart_filters':
      body = await renderSmartFilters(ctx, r);
      break;
    case 'display_selector':
      body = renderDisplaySelector(ctx, r);
      break;
    case 'list':
      body = await renderListRegion(ctx, r);
      break;
    case 'tasks':
      body = await renderTasks(ctx, r);
      break;
    case 'workflows':
      body = await renderWorkflows(ctx, r);
      break;
    case 'workflow_diagram':
      body = await renderWorkflowDiagram(ctx, r);
      break;
    case 'map':
      body = await renderMap(ctx, r);
      break;
    case 'tree':
      body = await renderTree(ctx, r);
      break;
    case 'template_component':
      body = await renderTemplateRegion(ctx, r);
      break;
    case 'plugin':
      body = await renderPluginRegion(ctx, r, renderTemplateRegion);
      break;
    case 'data_reporter':
      body = await renderDataReporter(ctx, r);
      break;
    case 'form_designer':
      body = await renderFormDesigner(ctx, r);
      break;
    case 'json_form':
      body = await renderJsonForm(ctx, r);
      break;
    case 'ai_assistant':
      body = await renderAssistant(ctx, r);
      break;
    case 'url':
      body = renderUrlRegion(ctx, r);
      break;
    case 'pdf':
      body = await renderPdfRegion(ctx, r);
      break;
    case 'search':
      body = await renderSearch(ctx, r);
      break;
    case 'login':
      body = await renderLoginRegion(ctx, r.config ?? {});
      break;
    case 'dynamic':
      // A SELECT returning HTML (like APEX "PL/SQL Dynamic Content"). The
      // developer's SQL produces trusted markup; escape data with meta.html_escape().
      try {
        const res = await query(ctx, r as Region & { type: 'dynamic' });
        body = raw(res.rows.map((row) => String(Object.values(row)[0] ?? '')).join(''));
      } catch (e) {
        body = html`<div class="alert alert-error" role="alert">${await publicError(ctx, e, `region "${r.title ?? r.id}"`)}</div>`;
      }
      break;
    case 'static': {
      const itemsHtml = await itemCells(ctx, r, items, hidden);
      const grid = itemsHtml.length ? html`<div class="form-grid">${itemsHtml}</div>` : '';
      const text = raw(substitute(await expandShortcuts(ctx, r.source ?? '', 'html'), ctx, esc));
      // (sprint 230, AX-10) Render Components: Above Content puts the items before the text
      body = r.render_components === 'above' ? html`${grid}${text}` : html`${text}${grid}`;
      break;
    }
  }
  // (167) items placed in any other region (a tree, chart, map, cards …) are shown under its content, as in APEX;
  // a login region's fields belong to a form of their own, so its items stay out
  if (!ITEMS_IN_BODY.has(r.type) && !restFailed) {
    const itemsHtml = await itemCells(ctx, r, items, hidden);
    const grid = html`<div class="form-grid region-items">${itemsHtml}</div>`;
    if (itemsHtml.length) body = r.render_components === 'above' ? html`${grid}${body!}` : html`${body!}${grid}`;
  }
  return body!;
}

/** (099) Button positions in a region: its top bar, the bottom bar's left end, the bottom bar's right end. */
const TOP_SLOTS = new Set(['create', 'edit', 'change', 'copy', 'help', 'up']);
const LEFT_SLOTS = new Set(['previous', 'close', 'delete']);
/**
 * (099) The region templates that place buttons by their position (slottedShell); the others (hero, title bar,
 * buttons container, inline dialog and drawer, wizard) put every button where their own buttons go. (sprint 207,
 * AX-4) The Page Designer offers the button positions as drop targets in these templates only.
 */
export const SLOTTED_TEMPLATES: ReadonlySet<string> = new Set(['standard', 'collapsible', 'plain', 'tabs_container', 'flex_container']);

async function regionShell(ctx: PageContext, r: Region, hidden: Set<string>, body: Raw, footerRegions: Raw | '' = '') {
  const slotted = [...ctx.vis!.buttons.values()].some((b) => b.region_id === r.id && b.slot && b.slot !== 'region');
  if (slotted && SLOTTED_TEMPLATES.has(r.template)) return slottedShell(ctx, r, hidden, body);
  const buttons = await buttonsFor(ctx, r.id);
  const buttonsOnTop = r.type !== 'form' && r.type !== 'static';
  // (a grid renders its own Save button in its toolbar)
  // (sprint 230, AX-9, AX-10) the grid's column and span, CSS Classes, Column CSS Classes; Custom and Column Attributes
  const extra = shellExtras(ctx, r);
  const cls = `region region-${r.type} region-${r.template} ${extra.cls}${templateClasses('region', r.template_options)}`;
  const hiddenAttr = hidden.has(`R${r.id}`) ? raw(' hidden') : '';
  const titleId = `R${r.id}_title`;
  // (0.31) the region's static id, for CSS and JavaScript (the element id stays R<id>)
  const staticAttr = r.static_id ? html` data-static-id="${r.static_id}"${extra.attrs}` : extra.attrs;
  // (sprint 230, AX-11) the landmark (Accessibility), the icon (Appearance)
  const named = (id: string | null, dialog = false) => landmarkAttrs(ctx, r, id, dialog);
  const ic = regionIcon(r);

  // (172) a flexbox container is a frame-less layout: its sub regions side by side
  if (r.template === 'plain' || r.template === 'flex_container')
    return html`<section class="${cls}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(null)}>
      ${buttonsOnTop && buttons ? html`<div class="region-toolbar">${buttons}</div>` : ''}
      ${body}
      ${!buttonsOnTop && buttons ? html`<footer class="region-footer">${buttons}</footer>` : ''}
    </section>`;

  // (088) a large banner: an icon, the title, the text and the buttons
  if (r.template === 'hero') {
    const heroIcon = r.icon ? icon(r.icon) : typeof r.config?.icon === 'string' ? icon(r.config.icon) : '';
    return html`<section class="${cls}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(titleId)}>
      ${heroIcon ? html`<span class="region-hero-icon">${heroIcon}</span>` : ''}
      <div class="region-hero-text"><h2 id="${titleId}">${r.title}</h2>${body}</div>
      ${buttons ? html`<div class="region-hero-buttons">${buttons}</div>` : ''}
    </section>`;
  }
  // (088) the title and buttons on one line, without a card
  if (r.template === 'title_bar')
    return html`<section class="${cls}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(titleId)}>
      <div class="region-title-bar"><h2 id="${titleId}">${ic}${r.title}</h2>${buttons ? html`<div class="region-title-buttons">${buttons}</div>` : ''}</div>
      ${body}
    </section>`;
  // (088) the buttons (and any text) only
  if (r.template === 'buttons_container')
    return html`<section class="${cls}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(null)}>
      ${body}${buttons ? html`<div class="region-buttons">${buttons}</div>` : ''}
    </section>`;
  // (088) hidden until opened: a dynamic action "Open region", or a link to #R<id> (CSS :target without JavaScript)
  if (r.template === 'inline_dialog' || r.template === 'inline_drawer')
    return html`<dialog class="${cls}" id="R${r.id}"${staticAttr}${named(titleId, true)} data-inline-region${ctx.openRegions?.has(r.id) ? raw(' open data-open-region') : ''}>
      <header class="region-header"><h2 id="${titleId}">${ic}${r.title}</h2>
        <a class="region-dialog-close icon-button" href="#" role="button" data-region-close aria-label="${ctx.locale.t('common.dismiss')}">${icon('close')}</a></header>
      <div class="region-body"${scrollable(r)}>${body}</div>
      ${buttons || footerRegions ? html`<footer class="region-footer">${footerRegions ? html`<div class="region-footer-regions">${footerRegions}</div>` : ''}${buttons ? html`<div class="region-footer-buttons">${buttons}</div>` : ''}</footer>` : ''}
    </dialog>`;

  const header = html`<h2 id="${titleId}">${ic}${r.title}</h2>${buttonsOnTop ? buttons : ''}`;
  // (166) the header buttons sit beside the summary, not in it: a summary is the toggle, and a button inside it is
  // nested interactive content (axe); they come first so they are reached before the region's body
  if (r.template === 'collapsible')
    return html`<section class="${cls}${buttonsOnTop && buttons ? ' has-header-buttons' : ''}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(titleId)}>
      ${buttonsOnTop && buttons ? html`<div class="region-header-buttons">${buttons}</div>` : ''}
      <details open><summary class="region-header"><h2 id="${titleId}">${ic}${r.title}</h2></summary>
        <div class="region-body"${scrollable(r)}>${body}</div>
        ${!buttonsOnTop && buttons ? html`<footer class="region-footer">${buttons}</footer>` : ''}
      </details></section>`;

  return html`<section class="${cls}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(r.title ? titleId : null)}>
    ${r.title || (buttonsOnTop && buttons) ? html`<header class="region-header">${header}</header>` : ''}
    <div class="region-body"${scrollable(r)}>${body}</div>
    ${!buttonsOnTop && buttons ? html`<footer class="region-footer">${buttons}</footer>` : ''}
  </section>`;
}

/** (sprint 120) A body that scrolls (template option to-scroll) can be reached and scrolled from the keyboard. */
const scrollable = (r: Region) => (r.template_options?.includes('to-scroll') ? raw(' tabindex="0"') : '');

/**
 * (099) A region whose buttons have positions (APEX: Button Position): create, edit, change, copy, help and up in
 * the header; previous, close and delete at the left end of the bottom bar, next at its right end; the others
 * where they always go (the header for reports and charts, the bottom bar for forms and static content).
 */
async function slottedShell(ctx: PageContext, r: Region, hidden: Set<string>, body: Raw) {
  const onTop = r.type !== 'form' && r.type !== 'static';
  const plain = (b: Button) => !b.slot || b.slot === 'region' || (b.slot === 'body' && !bodyButtonsPlaced(r));
  const top = await buttonsFor(ctx, r.id, (b) => TOP_SLOTS.has(b.slot ?? '') || (onTop && plain(b)));
  const left = await buttonsFor(ctx, r.id, (b) => LEFT_SLOTS.has(b.slot ?? ''));
  // (167) Next is the last button of the bar, as in APEX: the region's own buttons come before it
  const right = await buttonsFor(ctx, r.id, (b) => b.slot === 'next' || (!onTop && plain(b)), (b) => (b.slot === 'next' ? 1 : 0));
  // (sprint 259; APEX: Top of Region, Bottom of Region) in the body, above and under its content
  const bodyTop = await buttonsFor(ctx, r.id, (b) => b.slot === 'top_of_region');
  const bodyBottom = await buttonsFor(ctx, r.id, (b) => b.slot === 'bottom_of_region');
  if (bodyTop || bodyBottom)
    body = html`${bodyTop ? html`<div class="region-body-buttons region-body-top">${bodyTop}</div>` : ''}${body}${bodyBottom ? html`<div class="region-body-buttons region-body-bottom">${bodyBottom}</div>` : ''}`;
  const extra = shellExtras(ctx, r);
  const cls = `region region-${r.type} region-${r.template} ${extra.cls}${templateClasses('region', r.template_options)}`;
  const hiddenAttr = hidden.has(`R${r.id}`) ? raw(' hidden') : '';
  const staticAttr = r.static_id ? html` data-static-id="${r.static_id}"${extra.attrs}` : extra.attrs;
  const titleId = `R${r.id}_title`;
  const named = (id: string | null) => landmarkAttrs(ctx, r, id);
  const ic = regionIcon(r);
  const footer = left || right ? html`<footer class="region-footer region-footer-split"><div class="region-footer-start">${left}</div><div class="region-footer-end">${right}</div></footer>` : '';
  if (r.template === 'plain' || r.template === 'flex_container')
    return html`<section class="${cls}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(null)}>
      ${top ? html`<div class="region-toolbar">${top}</div>` : ''}${body}${footer}</section>`;
  const header = html`<h2 id="${titleId}">${ic}${r.title}</h2>${top}`;
  // (166) as above: the header buttons beside the summary, not in it
  if (r.template === 'collapsible')
    return html`<section class="${cls}${top ? ' has-header-buttons' : ''}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(titleId)}>
      ${top ? html`<div class="region-header-buttons">${top}</div>` : ''}
      <details open><summary class="region-header"><h2 id="${titleId}">${ic}${r.title}</h2></summary><div class="region-body"${scrollable(r)}>${body}</div>${footer}</details></section>`;
  return html`<section class="${cls}" id="R${r.id}"${staticAttr}${hiddenAttr}${named(r.title ? titleId : null)}>
    ${r.title || top ? html`<header class="region-header">${header}</header>` : ''}
    <div class="region-body"${scrollable(r)}>${body}</div>${footer}
  </section>`;
}
