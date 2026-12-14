import { tileAttribution, tileUrl } from '../maptiles.ts';
import { applyBinds } from '../binds.ts';
import { icon } from '../icons.ts';
import { ZXING_SCRIPT, ZXING_WASM } from '../zxing.ts';
import { pluginAttributes, pluginData, pluginOf } from './plugins.ts';
import { templateClasses } from './template-options.ts';
import { savepoint } from '../db.ts';
import { html, raw, type Raw } from '../html.ts';
import type { Item } from '../metadata.ts';
import { bindValues, publicError, stripSemicolon, toState, type PageContext } from './context.ts';
import { canPreview, fileInfo, fileList, fileUrl, formatSize, isGallery, isMultiple, isSignature, maxFiles, removals } from './files.ts';
import { restSql } from './rest-sources.ts';
import { expandShortcuts } from './shortcuts.ts';
import { componentSetting, type ComponentSettings } from './component-settings.ts';
import { markdownHtml, sanitizeHtml } from '../richtext.ts';
import { qrSvg, type Ecc } from '../qrcode.ts';
import { formatNumber, isPlainNumber, maskError } from '../numformat.ts';
import { addressControl, imageControl } from './data-items.ts';
import { applyMask, DATE_OID, formatMaskError, monthNames, parseDateMask } from './format.ts';
/** timestamp without time zone */
const TIMESTAMP_OID = 1114;
import { heading, itemLabel, itemPlaceholder, NULL_CHOICE_TYPES, PLACEHOLDER_TYPES } from './item-texts.ts';

const TRUTHY = new Set(['true', 't', 'on', '1', 'yes', 'y']);
export const isTruthy = (v: string | null | undefined) => !!v && TRUTHY.has(v.toLowerCase());

export { heading } from './item-texts.ts';

export interface LovOption {
  display: string;
  value: string;
}

/**
 * List of values: a SELECT returning (display, return), the static form
 * 'STATIC:Display;Return,Other;OTHER' (a lone entry is used for both), or a
 * shared list of values 'LOV:NAME'.
 */
export async function lovOptions(ctx: PageContext, lov: string | null, max = LOV_MAX_ROWS): Promise<LovOption[]> {
  const src = await lovSource(ctx, lov);
  if (!src) return [];
  if (Array.isArray(src)) return src;
  const c = ctx.client!;
  // at most `max` rows (an item's config.max_rows), so a big table can't flood the page
  const sql = `select * from (\n${src}\n) "__l" limit ${max}`;
  const res = await savepoint(c, () => c.query({ text: sql, rowMode: 'array' }));
  return res.rows.map((r: unknown[]) => ({ display: toState(r[0]) ?? '', value: toState(r.length > 1 ? r[1] : r[0]) ?? '' }));
}

/** A list of values as static options, or as SQL with the binds applied (null: none). */
async function lovSource(ctx: PageContext, lov: string | null): Promise<LovOption[] | string | null> {
  if (!lov?.trim()) return null;
  const shared = /^LOV:([A-Z0-9_]+)$/i.exec(lov.trim());
  if (shared) {
    const def = ctx.app.lovs.find((l) => l.name === shared[1].toUpperCase());
    if (!def) throw new Error(`Shared list of values ${shared[1]} does not exist.`);
    // a REST data source: the query reads its rows from the CTE "rest"
    lov = def.rest_source ? await restSql(ctx, def.rest_source, undefined, def.query) : def.query;
  }
  if (/^STATIC:/i.test(lov))
    return lov
      .slice(7)
      .split(',')
      .filter((s) => s.trim())
      .map((entry) => {
        const [display, value = display] = entry.split(';');
        return { display: display.trim(), value: value.trim() };
      });
  return stripSemicolon(applyBinds(lov, bindValues(ctx)));
}

/**
 * The LOV query with its columns renamed "c0", "c1", … (so a filter never
 * depends on the developer's column names) and the original headings.
 */
async function lovColumns(ctx: PageContext, sql: string) {
  const c = ctx.client!;
  const probe = await savepoint(c, () => c.query({ text: `select * from (\n${sql}\n) "__l" limit 0`, rowMode: 'array' }));
  const names = probe.fields.map((f: { name: string }) => f.name);
  const from = `(\n${sql}\n) "__l"(${names.map((_: string, i: number) => `"c${i}"`).join(', ')})`;
  return { names, from };
}

/** Rows of a popup LOV's dialog: at most 100 per page. */
export const POPUP_PAGE_MAX = 100;
export const popupPageSize = (item: Item, asked?: unknown, settings?: ComponentSettings) => {
  const def = componentSetting(settings, 'popup_lov_rows');
  const n = Math.floor(Number(asked ?? item.config?.page_size ?? def));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, POPUP_PAGE_MAX) : def;
};

export interface LovPage {
  headings: string[];
  rows: { value: string; display: string; columns: string[] }[];
  more: boolean;
}

/**
 * Search a popup LOV: the term (a parameter, never SQL text) matched with
 * ILIKE against the display column and any extra columns (the return column
 * is the second one), one page of `size` rows.
 */
export async function searchLov(ctx: PageContext, item: Item, term: string, page: number, size: number): Promise<LovPage> {
  const src = await lovSource(ctx, item.lov);
  const q = term.trim().toLowerCase();
  const offset = Math.max(0, page) * size;
  if (!src) return { headings: [], rows: [], more: false };
  if (Array.isArray(src)) {
    const hits = src.filter((o) => !q || o.display.toLowerCase().includes(q));
    return {
      headings: [itemLabel(ctx, item)],
      rows: hits.slice(offset, offset + size).map((o) => ({ ...o, columns: [o.display] })),
      more: hits.length > offset + size,
    };
  }
  const c = ctx.client!;
  const { names, from } = await lovColumns(ctx, src);
  const shown = names.map((_: string, i: number) => i).filter((i: number) => i !== 1 || names.length === 1);
  const where = q ? `where ${shown.map((i: number) => `"c${i}"::text ilike $1`).join(' or ')}` : '';
  const pattern = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const res = await savepoint(c, () =>
    c.query({ text: `select * from ${from} ${where} offset ${offset} limit ${size + 1}`, values: q ? [pattern] : [], rowMode: 'array' }),
  );
  const rows = res.rows.slice(0, size).map((r: unknown[]) => ({
    display: toState(r[0]) ?? '',
    value: toState(r.length > 1 ? r[1] : r[0]) ?? '',
    columns: shown.map((i: number) => toState(r[i]) ?? ''),
  }));
  return { headings: shown.map((i: number) => (i === 0 ? itemLabel(ctx, item) : ctx.locale.tr(heading(names[i])))), rows, more: res.rows.length > size };
}

/** The LOV entry with this return value (a bind parameter), or null when the LOV doesn't return it. */
export async function lovLookup(ctx: PageContext, item: Item, value: string): Promise<LovOption | null> {
  const src = await lovSource(ctx, item.lov);
  if (!src) return null;
  if (Array.isArray(src)) return src.find((o) => o.value === value) ?? null;
  const c = ctx.client!;
  const { names, from } = await lovColumns(ctx, src);
  const ret = names.length > 1 ? 'c1' : 'c0';
  const res = await savepoint(c, () => c.query({ text: `select "c0", "${ret}" from ${from} where "${ret}"::text = $1 limit 1`, values: [value], rowMode: 'array' }));
  const r = res.rows[0] as unknown[] | undefined;
  return r ? { display: toState(r[0]) ?? '', value: toState(r[1]) ?? '' } : null;
}

/**
 * Whether a list of values returns every one of these return values (one query for all). A posted
 * select list, radio group, checkbox group or shuttle value must be one its list offers: the list may
 * leave out what the user must not choose (other departments, closed projects).
 */
export async function lovContains(ctx: PageContext, lov: string | null, values: string[]): Promise<boolean> {
  const wanted = [...new Set(values)];
  if (!wanted.length) return true;
  const src = await lovSource(ctx, lov);
  if (!src) return false;
  if (Array.isArray(src)) return wanted.every((v) => src.some((o) => o.value === v));
  const c = ctx.client!;
  const { names, from } = await lovColumns(ctx, src);
  const ret = names.length > 1 ? 'c1' : 'c0';
  const res = await savepoint(c, () =>
    c.query<{ n: number }>({ text: `select count(distinct "${ret}"::text)::int as n from ${from} where "${ret}"::text = any($1::text[])`, values: [wanted] }),
  );
  return res.rows[0]?.n === wanted.length;
}

/** Item types whose posted value must come from their list of values (a combobox takes free text by design). */
export const LOV_CHECKED = new Set(['select', 'radio', 'checkbox_group', 'multiselect', 'popup_lov', 'shuttle', 'select_one', 'select_many']);

/** Rows a list of values reads when its item sets no config.max_rows (1 to 50,000). */
export const LOV_MAX_ROWS = 5000;
export const lovMax = (item: Item, settings?: ComponentSettings) => {
  const n = Math.floor(Number(item.config?.max_rows));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 50_000) : settings ? componentSetting(settings, 'lov_max_rows') : LOV_MAX_ROWS;
};

/** Item types that show a list of values (the Page Designer's "List of values"). */
export const LOV_TYPES = new Set(['select', 'radio', 'checkbox_group', 'multiselect', 'popup_lov', 'combobox', 'shuttle', 'select_one', 'select_many']);
const hasLov = (item: Item) => LOV_TYPES.has(item.type) || (item.type === 'display' && !!item.lov);
export const MULTI_VALUE = new Set(['checkbox_group', 'multiselect', 'shuttle', 'select_many']);
/** Multi-value items store their values colon-separated, as in APEX. */
export const splitValues = (v: string) => (v ? v.split(':') : []);

/** A combobox holds several values (colon-separated) unless {"multiple": false}. */
export const comboMultiple = (item: Item) => item.config?.multiple !== false;
/** The highest star of a rating item ({"max": 5}, 3 to 10). */
export const ratingMax = (item: Item, settings?: ComponentSettings) => Math.min(Math.max(Math.round(Number(item.config?.max)) || componentSetting(settings, 'rating_max'), 3), 10);
/** A date range item's value "from:to" (ISO dates, either may be empty). */
export const splitRange = (v: string | null | undefined): [string, string] => {
  const [from = '', to = ''] = (v ?? '').split(':');
  return [from, to];
};

/** (sprint 84) The application's date format, else ISO: every date field is text in it, with pgkiln's date picker. */
export const appDateMask = (ctx: PageContext) => ctx.locale.dateMask?.trim() || 'YYYY-MM-DD';
/** (sprint 84) A date typed in the application's date format (or YYYY-MM-DD) as YYYY-MM-DD; null when it isn't one. */
export const appDateReader = (ctx: PageContext) => (text: string) => parseDateMask(text, appDateMask(ctx), ctx.locale.lang);

/**
 * (sprint 76) The date mask a date or date range item shows its value in: its own format mask (a date mask),
 * else the application's date format, else YYYY-MM-DD; null for other items.
 */
export function itemDateMask(ctx: PageContext, item: Item): string | null {
  if (item.type !== 'date' && item.type !== 'daterange' && item.type !== 'datetime') return null;
  // (sprint 261) a date-time item's date part: its own mask up to the time (DD-MM-YYYY HH24:MI → DD-MM-YYYY)
  const own = (typeof item.config?.format_mask === 'string' ? item.config.format_mask.trim() : '').replace(/\s*("[^"]*"\s*)?(HH|HH12|HH24|MI|SS|AM|PM)\b.*$/i, '').trim();
  if (own && /(YYYY|YY|MM|DD|MON)/i.test(own) && !formatMaskError(own)) return own;
  return appDateMask(ctx);
}

/**
 * (sprint 84; APEX: the date picker) A date as text in a date mask, with a calendar button that opens pgkiln's
 * date picker (app.js). Without JavaScript the text is typed (in the mask, or as YYYY-MM-DD) and read back on
 * submit. `attrs`: extra attributes of the text field (name, form, min/max, aria).
 */
export function dateField(ctx: PageContext, o: { id: string; iso: string; mask: string; attrs?: Raw | string; editable?: boolean; typed?: string; placeholder?: string | null }) {
  const iso = /^\d{4}-\d{2}-\d{2}/.test(o.iso) ? o.iso.slice(0, 10) : '';
  const shown = iso ? applyMask(iso, o.mask, ctx.locale.lang) : (o.typed ?? o.iso);
  const editable = o.editable !== false;
  const t = ctx.locale.t;
  // a number pad on phones, unless the mask has month or day names
  const numeric = /MON|DAY|DY/i.test(o.mask.replace(/"[^"]*"/g, '')) ? '' : raw(' inputmode="numeric"');
  return html`<span class="input-with-button date-field"><input type="text" id="${o.id}"${o.attrs ?? ''} value="${shown}" placeholder="${o.placeholder ?? o.mask}" autocomplete="off"${numeric} data-date-mask="${o.mask}" data-months="${JSON.stringify(monthNames(ctx.locale.lang))}"${editable ? '' : raw(' readonly')}>${
    editable ? html`<button type="button" class="btn" data-date-pick="${o.id}" aria-label="${t('item.choose_date')}" title="${t('item.choose_date')}" aria-haspopup="dialog">${icon('calendar')}</button>` : ''}</span>`;
}

/** (sprint 261) config.required_when: the requests (button names) a required item is checked for; null: every submit. */
export function requiredWhen(i: Item): string[] | null {
  const w = i.config?.required_when;
  const list = (Array.isArray(w) ? w : typeof w === 'string' ? w.split(',') : []).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
  return list.length ? list : null;
}

/**
 * (sprint 262) A date-time value → [date, time]: "YYYY-MM-DDTHH:MI[:SS…]", "date time" or a date alone. Only a time at the
 * end (H:MM or H.MM) is split off, so a date format with a T or a space (DD-MON-YYYY, DD MM YYYY) stays whole.
 */
export function splitDateTime(v: string): [string, string] {
  const m = /^(.*?)(?:[T ]+(\d{1,2}[:.]\d{2}(?::\d{2})?\S*))?$/.exec(v.trim())!;
  return [m[1].trim(), m[2] ?? ''];
}

/** (sprint 263) {"help_icon": true}: the item's help text as a tooltip of a ? after its label instead of under the field. */
export const helpIcon = (item: Item) => item.config?.help_icon === true;

/** A number or display item's number format mask ({"format_mask": "999G990D00"}), when it is a valid one. */
export function itemMask(item: Item): string | null {
  if (item.type !== 'number' && item.type !== 'display') return null;
  const m = typeof item.config?.format_mask === 'string' ? item.config.format_mask.trim() : '';
  return m && !maskError(m) ? m : null;
}

/** The value as the item shows it: a number with the item's mask; anything else (e.g. text typed in error) as it is. */
function maskedValue(ctx: PageContext, item: Item, value: string) {
  // (sprint 257) a read-only date or date-time: in the item's date mask, else the application's date / timestamp format
  if ((item.type === 'date' || item.type === 'datetime') && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const own = typeof item.config?.format_mask === 'string' && !formatMaskError(item.config.format_mask.trim()) ? item.config.format_mask.trim() : null;
    return ctx.locale.masked(own)(value.replace(' ', 'T'), item.type === 'date' ? DATE_OID : TIMESTAMP_OID) ?? value;
  }
  const m = itemMask(item);
  if (!m || !value || !isPlainNumber(value)) return value;
  return formatNumber(value, m, ctx.locale.numbers) ?? value;
}

/** "lat,lng" with decimals */
const LOCATION = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

/** Render one item (field wrapper included). Hidden items are never rendered. */
/**
 * (151) A Display Map item: one map tile around "lat,lng" (the value, or config.coordinates_item's) with a pin, from the
 * map regions' tile server; its position is a class of the page's stylesheet (the CSP allows no inline styles).
 */
function displayMap(ctx: PageContext, item: Item, value: string): Raw {
  const source = typeof item.config?.coordinates_item === 'string' ? (ctx.session.state[item.config.coordinates_item.toUpperCase()] ?? '') : value;
  const at = LOCATION.exec(source);
  const lat = at ? Number(at[1]) : NaN;
  const lng = at ? Number(at[2]) : NaN;
  if (!at || Math.abs(lat) > 85 || Math.abs(lng) > 180) return html`<div class="display-value" id="${item.name}"> </div>`;
  const z = Number.isInteger(item.config?.zoom) && item.config.zoom >= 1 && item.config.zoom <= 19 ? item.config.zoom : 15;
  const n = 2 ** z;
  const fx = ((lng + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const [x, y] = [Math.floor(fx), Math.floor(fy)];
  const src = tileUrl().replace('{s}', 'a').replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const pin = ctx.css.cls(`left:${((fx - x) * 100).toFixed(2)}%;top:${((fy - y) * 100).toFixed(2)}%`);
  return html`<figure class="display-map" id="${item.name}">
    <div class="display-map-tile"><img src="${src}" alt="${ctx.locale.t('item.map_of', { position: source.trim() })}" width="256" height="256" loading="lazy"><span class="display-map-pin ${pin}" aria-hidden="true"></span></div>
    <figcaption><small>${tileAttribution()}</small> · <a href="https://www.openstreetmap.org/?mlat=${String(lat)}&amp;mlon=${String(lng)}#map=${String(z)}/${String(lat)}/${String(lng)}" target="_blank" rel="noopener noreferrer">${ctx.locale.t('item.show_map')}</a></figcaption>
  </figure>`;
}

/** (167) A hidden item the browser may set ({"value_protected": false}): a hidden input, its posted value taken like a field's. */
export const unprotectedHidden = (i: { type: string; config?: Record<string, any> | null }) => i.type === 'hidden' && i.config?.value_protected === false;

/** An item without a value shows its default: (sprint 259) {"default_sql": "select current_date"} in the attributes (the
 * first column of the first row, with :BINDS, as the application's role; APEX: Default Type SQL Query), else default_value. */
export async function itemDefault(ctx: PageContext, item: Item): Promise<string> {
  const sql = item.config?.default_sql;
  if (typeof sql === 'string' && sql.trim() && ctx.client) {
    const client = ctx.client;
    const res = await savepoint(client, () => client.query({ text: stripSemicolon(applyBinds(sql, bindValues(ctx))), rowMode: 'array' }));
    return toState(res.rows[0]?.[0]) ?? '';
  }
  return item.default_value ?? '';
}

export async function renderItem(ctx: PageContext, item: Item, hiddenByDa = false): Promise<Raw | ''> {
  if (!ctx.vis!.items.has(item.name)) return '';
  if (item.type === 'hidden') {
    // (167) protected (the default): the value stays on the server; {"value_protected": false}: a hidden input
    if (!unprotectedHidden(item)) return '';
    return html`<input type="hidden" id="${item.name}" name="${item.name}" value="${ctx.session.state[item.name] ?? await itemDefault(ctx, item)}" data-item="${item.name}">`;
  }
  const value = ctx.session.state[item.name] ?? await itemDefault(ctx, item);
  const id = item.name;
  const error = ctx.errors.items[item.name];
  const editable = ctx.vis!.editable.has(item.name);
  // (sprint 241, MG-11) &ITEM. substitutions in the label; (MG-10) the placeholder, escaped by html``
  const label = itemLabel(ctx, item);
  const hint = itemPlaceholder(ctx, item);
  const ph = hint !== null && PLACEHOLDER_TYPES.has(item.type) ? html` placeholder="${hint}"` : '';
  const nullText = (t: string) => item.config?.null_label ?? (hint !== null && NULL_CHOICE_TYPES.has(item.type) ? hint : t);
  const described = [item.help ? `${id}_help` : '', error ? `${id}_error` : ''].filter(Boolean).join(' ') || null;
  const aria = raw(
    `${described ? ` aria-describedby="${described}"` : ''}${error ? ' aria-invalid="true"' : ''}${item.required && editable ? ' aria-required="true"' : ''}`,
  );

  let options: LovOption[] = [];
  let lovError: Raw | '' = '';
  if (hasLov(item)) {
    try {
      options = await lovOptions(ctx, item.lov, lovMax(item, ctx.app.component_settings));
    } catch (e) {
      lovError = html`<small class="error">${await publicError(ctx, e, `list of values of ${item.name}`)}</small>`;
    }
    // a popup LOV's value may be beyond the rows the page reads: look it up
    if (item.type === 'popup_lov' && value && !lovError && !options.some((o) => o.value === value)) {
      const current = await lovLookup(ctx, item, value).catch(() => null);
      if (current) options = [current, ...options];
    }
  }

  let control: Raw;
  let useLegend = false;
  if (item.type === 'file') {
    control = await fileControl(ctx, item, editable, aria);
  } else if (item.type === 'qrcode') {
    control = qrControl(ctx, item, value);
  } else if (item.type === 'image') {
    control = imageControl(ctx, item, value);
  } else if (item.type === 'percent_graph') {
    // (151) a 0–100 value as a bar; the number is its accessible text
    const n = /^\s*-?\d+(\.\d+)?\s*$/.test(value) ? Math.max(0, Math.min(100, Number(value))) : null;
    control = n === null
      ? html`<div class="display-value" id="${id}"> </div>`
      : html`<div class="percent-graph" id="${id}"><progress max="100" value="${String(n)}" aria-label="${label}">${String(n)}%</progress><span class="percent-graph-value">${String(Math.round(n))}%</span></div>`;
  } else if (item.type === 'display_map') {
    control = displayMap(ctx, item, value);
  } else if (!editable && (item.type === 'richtext' || item.type === 'markdown')) {
    // rebuilt from the allow-list every time: the value may come from the table, not from this form
    control = html`<div class="display-value rich-text" id="${id}">${raw((item.type === 'markdown' ? markdownHtml(value) : sanitizeHtml(value, { css: ctx.css })) || ' ')}</div>`;
  } else if (!editable && item.type === 'rating') {
    const n = /^\d+$/.test(value) ? Math.min(Number(value), ratingMax(item, ctx.app.component_settings)) : 0;
    control = n
      ? html`<div class="display-value rating-value" id="${id}"><span aria-hidden="true">${'★'.repeat(n)}<span class="rating-off">${'★'.repeat(ratingMax(item, ctx.app.component_settings) - n)}</span></span><span class="sr-only">${ctx.locale.t('item.rating_of', { n, max: ratingMax(item, ctx.app.component_settings) })}</span></div>`
      : html`<div class="display-value" id="${id}"> </div>`;
  } else if (!editable && item.type === 'combobox') {
    const values = comboMultiple(item) ? splitValues(value) : value ? [value] : [];
    control = html`<div class="display-value" id="${id}" data-value="${value}">${values.length ? values.map((v) => html`<span class="tag">${options.find((o) => o.value === v)?.display ?? v}</span> `) : ' '}</div>`;
  } else if (!editable && item.type === 'daterange') {
    const [from, to] = splitRange(value);
    control = html`<div class="display-value" id="${id}" data-value="${value}">${value ? `${from} – ${to}` : ' '}</div>`;
  } else if (!editable) {
    let shown = maskedValue(ctx, item, value);
    if (hasLov(item))
      shown = MULTI_VALUE.has(item.type)
        ? splitValues(value).map((v) => options.find((o) => o.value === v)?.display ?? v).join(', ')
        : (options.find((o) => o.value === value)?.display ?? value);
    if (item.type === 'checkbox' || item.type === 'switch') shown = isTruthy(value) ? ctx.locale.t('item.yes') : ctx.locale.t('item.no');
    if (item.type === 'password') shown = value ? '••••••••' : '';
    const at = item.type === 'location' ? LOCATION.exec(value) : null;
    // (sprint 261) template option to-readonly-field: the field's box stays, greyed, and an empty one shows its placeholder
    // or a select list's empty choice (as a disabled field; Appsmith's disabled widgets)
    const boxed = Array.isArray(item.template_options) && item.template_options.includes('to-readonly-field');
    const filler = boxed && !shown
      ? (NULL_CHOICE_TYPES.has(item.type) && item.config?.null_label !== false ? nullText(ctx.locale.t('lov.none')) : hint)
      : null;
    // its value for pgkiln.getValue and client-side conditions (a read-only item has no field); never a password's
    const data = item.type === 'password' ? '' : value;
    control = at
      ? html`<div class="display-value" id="${id}" data-value="${data}">${value} <a href="https://www.openstreetmap.org/?mlat=${at[1]}&amp;mlon=${at[2]}#map=17/${at[1]}/${at[2]}" target="_blank" rel="noopener noreferrer">${ctx.locale.t('item.show_map')}</a></div>`
      : html`<div class="display-value" id="${id}" data-value="${data}">${filler ? html`<span class="display-placeholder">${filler}</span>` : shown || ' '}</div>`;
  } else {
    switch (item.type) {
      case 'textarea':
        control = html`<textarea id="${id}" name="${id}" rows="${item.config?.rows ?? 4}"${ph}${aria}>${value}</textarea>`;
        break;
      case 'checkbox':
      case 'switch':
        control = html`<label class="check${item.type === 'switch' ? ' switch' : ''}"><input type="checkbox" id="${id}" name="${id}" value="true"${
          item.type === 'switch' ? raw(' role="switch"') : ''
        }${isTruthy(value) ? raw(' checked') : ''}${aria}><span>${label}</span></label>`;
        break;
      case 'checkbox_group': {
        useLegend = true;
        const selected = new Set(splitValues(value));
        // (137) {"switches": true}: each value as a switch (the Configuration page's build options)
        const switches = item.config?.switches === true;
        control = html`<div class="radio-group${switches ? ' switch-group' : ''}">${options.map(
          (o, i) =>
            html`<label class="check${switches ? ' switch' : ''}"><input type="checkbox" id="${i === 0 ? id : `${id}_${i}`}" name="${id}" value="${o.value}"${switches ? raw(' role="switch"') : ''}${selected.has(o.value) ? raw(' checked') : ''}${aria}> ${o.display}</label>`,
        )}</div>`;
        break;
      }
      case 'multiselect': {
        const selected = new Set(splitValues(value));
        control = html`<select id="${id}" name="${id}" multiple size="${Math.min(Math.max(options.length, 3), 8)}"${aria}>
          ${options.map((o) => html`<option value="${o.value}"${selected.has(o.value) ? raw(' selected') : ''}>${o.display}</option>`)}
        </select>`;
        break;
      }
      case 'shuttle': {
        // (140; APEX: Shuttle) a <select multiple> that works without JavaScript; app.js turns it into two lists
        // (available, chosen) with move and order buttons. The chosen values keep their order: they come first.
        const chosen = splitValues(value);
        const set = new Set(chosen);
        const indexed = options.map((o, i) => ({ ...o, i }));
        const ordered = [...chosen.flatMap((v) => indexed.filter((o) => o.value === v).slice(0, 1)), ...indexed.filter((o) => !set.has(o.value))];
        const t = ctx.locale.t;
        control = html`<div class="shuttle" data-shuttle="${id}" data-filter-label="${t('shuttle.filter')}" data-available-label="${t('shuttle.available')}" data-chosen-label="${t('shuttle.chosen')}" data-move-label="${t('shuttle.move')}" data-move-all-label="${t('shuttle.move_all')}" data-remove-label="${t('shuttle.remove')}" data-remove-all-label="${t('shuttle.remove_all')}" data-up-label="${t('shuttle.up')}" data-down-label="${t('shuttle.down')}" data-top-label="${t('shuttle.top')}" data-bottom-label="${t('shuttle.bottom')}">
          <select id="${id}" name="${id}" multiple size="${Math.min(Math.max(options.length, 4), 10)}"${aria}>
          ${ordered.map((o) => html`<option value="${o.value}" data-i="${o.i}"${set.has(o.value) ? raw(' selected') : ''}>${o.display}</option>`)}
          </select></div>`;
        break;
      }
      case 'select_one':
      case 'select_many': {
        // (140; APEX 24.2: Select One, Select Many) a <select> (or <select multiple>) that works without JavaScript;
        // app.js adds a search field with a list box that filters the options as one types, and chips for the chosen values
        const many = item.type === 'select_many';
        const chosen = new Set(many ? splitValues(value) : value ? [value] : []);
        const t = ctx.locale.t;
        control = html`<div class="select-pick" data-select-pick="${many ? 'many' : 'one'}" data-search-label="${t('lov.search')}" data-none-label="${t('lov.no_rows')}" data-remove-label="${t('item.tag_remove')}">
          <select id="${id}" name="${id}"${many ? html` multiple size="${Math.min(Math.max(options.length, 3), 8)}"` : ''}${aria}>
          ${many || item.config?.null_label === false ? '' : html`<option value="">${nullText(t('lov.none'))}</option>`}
          ${options.map((o) => html`<option value="${o.value}"${chosen.has(o.value) ? raw(' selected') : ''}>${o.display}</option>`)}
          </select></div>`;
        break;
      }
      case 'popup_lov': {
        // a select list (the LOV's first max_rows rows) that works without JavaScript; app.js
        // turns it into a field with a button that searches the whole LOV on the server
        const t = ctx.locale.t;
        control = html`<select id="${id}" name="${id}" data-popup-lov="${ctx.base}/${ctx.page.page_no}/lov/${id}/search" data-search-label="${t('lov.search')}" data-choose-label="${t('lov.choose')}" data-close-label="${t('lov.close')}" data-more-label="${t('lov.more')}" data-loading-label="${t('lov.loading')}" data-none-label="${t('lov.no_rows')}"${aria}>
          <option value="">${nullText(t('lov.none'))}</option>
          ${options.map((o) => html`<option value="${o.value}"${o.value === value ? raw(' selected') : ''}>${o.display}</option>`)}
        </select>`;
        break;
      }
      case 'color':
        control = html`<input type="color" id="${id}" name="${id}" value="${/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}"${aria}>`;
        break;
      case 'select':
        control = html`<select id="${id}" name="${id}"${aria}>
          ${item.config?.null_label === false ? '' : html`<option value="">${nullText(ctx.locale.t('lov.none'))}</option>`}
          ${options.map((o) => html`<option value="${o.value}"${o.value === value ? raw(' selected') : ''}>${o.display}</option>`)}
        </select>`;
        break;
      case 'radio':
        useLegend = true;
        control = html`<div class="radio-group">${options.map(
          (o, i) =>
            html`<label class="check"><input type="radio" id="${i === 0 ? id : `${id}_${i}`}" name="${id}" value="${o.value}"${o.value === value ? raw(' checked') : ''}${aria}> ${o.display}</label>`,
        )}</div>`;
        break;
      case 'datetime': {
        // (sprint 261) the date in the app's (or the item's) date format with pgkiln's date picker, and the time as HH:MI
        // in a text field of its own (was the browser's datetime-local: mm/dd/yyyy and a 12-hour clock in en-US
        // browsers); both are posted under the item's name and read back as YYYY-MM-DDTHH:MI
        const [d, tm] = splitDateTime(value);
        const time = /^\d{2}:\d{2}/.test(tm) ? tm.slice(0, 5) : tm;
        control = html`<span class="datetime-field" data-datetime>${dateField(ctx, { id, iso: d, typed: d, mask: itemDateMask(ctx, item)!, attrs: html` name="${id}"${aria}`, editable, placeholder: hint })}<input type="text" class="time-field" id="${id}_time" name="${id}" value="${time}" placeholder="--:--" inputmode="numeric" autocomplete="off" maxlength="5"${aria} aria-label="${label} (${ctx.locale.t('item.time')})"></span>`;
        break;
      }
      case 'richtext':
      case 'markdown': {
        // a plain textarea (HTML or Markdown) that works without JavaScript; app.js adds the
        // toolbar (and, for rich text, an editable area in place of the textarea)
        const rich = item.type === 'richtext';
        const t = ctx.locale.t;
        const tool = (cmd: string, key: string, glyph: string) =>
          html`<button type="button" class="btn rte-btn" data-cmd="${cmd}" title="${t(key)}"><span aria-hidden="true">${glyph}</span><span class="sr-only">${t(key)}</span></button>`;
        control = html`<div class="rte" data-${rich ? 'richtext' : 'markdown'}="${id}">
          <div class="rte-toolbar" role="toolbar" aria-label="${t('editor.toolbar')}" aria-controls="${id}" hidden>
            ${tool('bold', 'editor.bold', 'B')}${tool('italic', 'editor.italic', 'I')}${rich ? tool('underline', 'editor.underline', 'U') : ''}${tool('strike', 'editor.strike', 'S')}
            ${tool('heading', 'editor.heading', 'H')}${rich ? tool('paragraph', 'editor.paragraph', '¶') : ''}${tool('bullets', 'editor.bullets', '•')}${tool('numbers', 'editor.numbers', '1.')}
            ${tool('quote', 'editor.quote', '❝')}${tool('code', 'editor.code', '</>')}
            <button type="button" class="btn rte-btn" data-cmd="link" data-prompt="${t('editor.link_prompt')}" title="${t('editor.link')}"><span aria-hidden="true">↗</span><span class="sr-only">${t('editor.link')}</span></button>
            ${rich ? html`${tool('unlink', 'editor.unlink', '⊘')}${tool('clear', 'editor.clear', 'Tx')}` : ''}
          </div>
          <textarea id="${id}" name="${id}" rows="${item.config?.rows ?? 8}"${aria}>${rich ? sanitizeHtml(value, { keepStyle: true }) : value}</textarea>
          <small class="help rte-hint">${t(rich ? 'item.richtext_hint' : 'item.markdown_hint')}</small>
        </div>`;
        break;
      }
      case 'rating': {
        // radio buttons (keyboard and screen readers as usual); CSS draws them as stars
        useLegend = true;
        const max = ratingMax(item, ctx.app.component_settings);
        const stars = [];
        for (let n = 1; n <= max; n++)
          stars.push(
            html`<input type="radio" id="${n === 1 ? id : `${id}_${n}`}" name="${id}" value="${n}"${value === String(n) ? raw(' checked') : ''}${aria}><label class="star" for="${n === 1 ? id : `${id}_${n}`}"><span aria-hidden="true">★</span><span class="sr-only">${ctx.locale.t('item.rating_of', { n, max })}</span></label>`,
          );
        // the "no rating" choice comes first, so CSS can dim the stars after the checked one (it is shown last)
        control = html`<div class="rating">${
          item.required && !requiredWhen(item)
            ? ''
            : html`<input type="radio" id="${id}_0" name="${id}" value=""${value === '' ? raw(' checked') : ''}${aria}><label class="rating-clear" for="${id}_0">${ctx.locale.t('item.rating_none')}</label>`
        }${stars}</div>`;
        break;
      }
      case 'combobox': {
        // free text with suggestions (a datalist); app.js turns a multiple combobox into tags
        const multiple = comboMultiple(item);
        control = html`<div class="combobox"${multiple ? html` data-tags="${id}" data-remove-label="${ctx.locale.t('item.tag_remove')}"` : ''}>
          <input type="text" id="${id}" name="${id}" value="${value}" list="${id}_list" autocomplete="off"${ph}${aria}>
          <datalist id="${id}_list">${options.map((o) => html`<option value="${o.value}">${o.display === o.value ? '' : o.display}</option>`)}</datalist>
          ${multiple ? html`<small class="help tags-hint">${ctx.locale.t('item.tags_hint')}</small>` : ''}
        </div>`;
        break;
      }
      case 'daterange': {
        // two date inputs with the same name: posted in order, stored as "from:to"
        useLegend = true;
        const [from, to] = splitRange(value);
        const t = ctx.locale.t;
        // (sprint 84) each part in the date format with the date picker; the picker keeps the from on or before the to
        const mask = itemDateMask(ctx, item)!;
        control = html`<div class="date-range" data-range="${id}">
          <span class="range-part"><label class="sub" for="${id}">${t('item.range_from')}</label>${dateField(ctx, { id, iso: from, mask, attrs: html` name="${id}"${aria}` })}</span>
          <span class="range-part"><label class="sub" for="${id}_TO">${t('item.range_to')}</label>${dateField(ctx, { id: `${id}_TO`, iso: to, mask, attrs: html` name="${id}"${aria}` })}</span>
        </div>`;
        break;
      }
      case 'address':
        control = addressControl(ctx, item, value, aria);
        break;
      case 'location':
        // "lat,lng"; app.js fills it from the device (geolocation) with the button
        control = html`<div class="input-with-button"><input type="text" id="${id}" name="${id}" value="${value}" inputmode="decimal" placeholder="${hint ?? '52.01160,4.35710'}"${aria}>
          <button type="button" class="btn" data-locate="${id}">${icon('map')} ${ctx.locale.t('item.locate')}</button></div>`;
        break;
      case 'date':
        // (sprint 76, 84) in the date format: a text field and pgkiln's date picker (app.js), read back on submit
        control = dateField(ctx, { id, iso: value, mask: itemDateMask(ctx, item)!, attrs: html` name="${id}"${aria}`, editable, placeholder: hint });
        break;
      default: {
        const typed: Record<string, string> = { number: 'number', date: 'date', password: 'password', email: 'email', tel: 'tel', url: 'url' };
        // a number with a format mask is text in the language's notation (1.234,50), read back on submit
        const masked = !!itemMask(item);
        const type = masked ? 'text' : (typed[item.type] ?? 'text');
        const shown = item.type === 'password' ? '' : masked ? maskedValue(ctx, item, value) : value;
        // inputmode/autocomplete give phones the right keyboard
        const extra =
          masked ? ' inputmode="decimal" autocomplete="off"'
          : type === 'number' ? ' step="any" inputmode="decimal"'
          : type === 'password' ? ' autocomplete="new-password"'
          : type === 'email' ? ' autocomplete="email" inputmode="email"'
          : type === 'tel' ? ' autocomplete="tel" inputmode="tel"'
          : type === 'url' ? ' inputmode="url"'
          : '';
        control = html`<input type="${type}" id="${id}" name="${id}" value="${shown}"${raw(extra)}${ph}${aria}>`;
        // {"scan": true}: a button that reads a barcode or QR code with the camera (where the browser can: app.js)
        // {"reveal": true}: a button that shows the password while typing (app.js shows the button)
        if (item.type === 'password' && item.config?.reveal)
          control = html`<div class="input-with-button">${control}<button type="button" class="btn" data-reveal="${id}" aria-controls="${id}" aria-pressed="false" data-hide="${ctx.locale.t('item.password_hide')}" hidden>${ctx.locale.t('item.password_show')}</button></div>`;
        if (item.config?.scan && type === 'text') {
          // (sprint 239) where the browser has no BarcodeDetector, app.js decodes with the bundled zxing-wasm: this page may compile it
          if (ctx.wasmEval) ctx.wasmEval.on = true;
          control = html`<div class="input-with-button">${control}<button type="button" class="btn" data-scan="${id}" data-decoder="${ZXING_SCRIPT}" data-decoder-wasm="${ZXING_WASM}" hidden>${icon('scan')} ${ctx.locale.t('item.scan')}</button></div>`;
        }
      }
    }
  }

  const isCheck = editable && (item.type === 'checkbox' || item.type === 'switch');
  // (sprint 263) {"help_icon": true}: the help text as a tooltip of a ? after the label (Appsmith: label tooltip); it shows
  // while the pointer is on the label or the field has focus, Escape hides it (app.js); screen readers read it as before
  const tip = item.help && helpIcon(item) && !isCheck ? html`<span class="help-tip" aria-hidden="true">${icon('help')}</span>` : '';
  const labelHtml = isCheck
    ? html`<span class="label" aria-hidden="true"></span>`
    : useLegend
      ? html`<legend class="label">${label}${item.required ? html`<span class="req" aria-hidden="true">*</span>` : ''}${tip}</legend>`
      : html`<label class="label" for="${id}">${label}${item.required && editable ? html`<span class="req" aria-hidden="true">*</span>` : ''}${tip}</label>`;
  const attrs = raw(
    [
      item.config?.submit_on_change ? 'data-submit-on-change' : '',
      // (077) left out of "warn on unsaved changes"
      item.config?.warn_unsaved === false ? 'data-no-warn' : '',
      item.config?.cascade_parents ? `data-cascade="${String(item.config.cascade_parents).replace(/[^A-Z0-9_,]/gi, '')}"` : '',
      hiddenByDa ? 'hidden' : '',
      item.config?.wide || item.type === 'textarea' || item.type === 'richtext' || item.type === 'markdown' || templateClasses('item', item.template_options).includes(' to-stretch') ? 'data-wide' : '',
      gridPlacement(item.config),
    ]
      .filter(Boolean)
      .map((a) => ` ${a}`)
      .join(''),
  );
  // (069) an item plug-in: its JavaScript gets the field (the text input works without it)
  const plugin = item.type === 'plugin' ? pluginOf(ctx, item.config?.plugin, 'item') : undefined;
  const pluginAttrs = plugin && editable ? pluginData(plugin.name, pluginAttributes(ctx, plugin, item.config)) : '';
  const tag = useLegend ? 'fieldset' : 'div';
  return html`${raw(`<${tag}`)} class="field field-${item.type}${error ? ' has-error' : ''}${editable ? '' : ' readonly'}${templateClasses('item', item.template_options)}" data-item="${item.name}"${attrs}${pluginAttrs}>
    ${labelHtml}${control}${lovError}
    ${item.help ? html`<small class="help${tip ? ' help-tip-text' : ''}" id="${id}_help"${tip ? raw(' role="tooltip"') : ''}>${await expandShortcuts(ctx, item.help, 'text')}</small>` : ''}
    ${error ? html`<small class="error" id="${id}_error">${error}</small>` : ''}
  ${raw(`</${tag}>`)}`;
}

/** (sprint 258, PGKIL-7) {"column_span": 1–12, "new_row": true}: the field's place in the region's 12-column grid
 * (APEX: Column Span, Start New Row); app.css switches a form grid with such a field to 12 columns. */
export function gridPlacement(config: Record<string, any> | null | undefined): string {
  const span = Number(config?.column_span);
  const out = Number.isInteger(span) && span >= 1 && span <= 12 ? [`data-span="${span}"`] : [];
  if (config?.new_row === true) out.push('data-new-row');
  return out.join(' ');
}

/** A QR code of the item's value ({"ecc": "L|M|Q|H", "size": 200}), drawn on the server as SVG. */
function qrControl(ctx: PageContext, item: Item, value: string) {
  if (!value) return html`<div class="display-value" id="${item.name}"> </div>`;
  const ecc: Ecc = ['L', 'M', 'Q', 'H'].includes(item.config?.ecc) ? item.config.ecc : 'M';
  const size = Number(item.config?.size) || undefined;
  const svg = value.length <= 2000 ? qrSvg(value, { ecc, px: size, label: ctx.locale.t('item.qr_label', { value: value.slice(0, 200) }) }) : null;
  if (!svg) return html`<div class="display-value" id="${item.name}"><small class="error">${ctx.locale.t('item.qr_too_long')}</small></div>`;
  return html`<div class="qr" id="${item.name}">${raw(svg)}${item.config?.show_value ? html`<small class="help">${value}</small>` : ''}</div>`;
}

/**
 * A file item: the stored (or just uploaded) file with a preview for images,
 * a remove option, and the file input.
 */
/** Aspect ratios a file item may crop pictures to (config "crop"). */
export const CROP_RATIOS = ['free', '1:1', '4:3', '3:4', '16:9', '3:2', '2:3'];

/** The <input type="file"> of a file item, with its accept, capture, max_px and crop attributes. */
function fileInput(ctx: PageContext, item: Item, aria: Raw, stored = false) {
  const conf = (item.config ?? {}) as { accept?: string; capture?: string; max_px?: number; crop?: string };
  // capture: open the camera on phones ("environment" = the back camera); max_px: photos are made smaller before upload (app.js)
  const capture = conf.capture === 'user' || conf.capture === 'environment' ? raw(` capture="${conf.capture}"`) : '';
  const maxPx = Number(conf.max_px) >= 200 && Number(conf.max_px) <= 8000 ? raw(` data-max-px="${Math.round(Number(conf.max_px))}"`) : '';
  const multiple = isMultiple(item) ? raw(' multiple') : '';
  // (0.30) crop: a picture is cropped in the browser before upload (app.js), to an aspect ratio from a fixed list
  const crop = !isMultiple(item) && typeof conf.crop === 'string' && CROP_RATIOS.includes(conf.crop) ? raw(` data-crop="${conf.crop}"`) : '';
  // data-drop: app.js turns the field into a drop zone that also takes pasted files, with this hint
  const drop = ctx.locale.t(isMultiple(item) ? 'file.drop_many' : 'file.drop');
  const input = html`<input type="file" id="${item.name}" name="${item.name}"${conf.accept ? raw(` accept="${String(conf.accept).replace(/[^\w/*.,+ -]/g, '')}"`) : ''}${multiple}${capture}${maxPx}${crop} data-drop="${drop}"${aria}>`;
  // (sprint 261) {"button": true} or {"button": "Select files"}: a button in the app's style instead of the browser's own
  // "Choose file / No file chosen" (its words follow the browser's language); the input stays, visually hidden but
  // focusable, and app.js writes the chosen files' names next to the button
  const button = (item.config as { button?: unknown } | undefined)?.button;
  if (button !== true && !(typeof button === 'string' && button.trim())) return input;
  const t = ctx.locale.t;
  const text = typeof button === 'string' ? ctx.locale.tr(button.trim().slice(0, 100)) : t(isMultiple(item) ? 'file.choose_many' : 'file.choose');
  return html`<span class="file-button">${input}<label for="${item.name}" class="btn">${icon('upload')} ${text}</label><span class="file-button-names" aria-live="polite">${stored ? '' : t('file.none')}</span></span>`;
}

/** A multiple file item: its files (stored and new), each with a remove box, and the file input. */
async function fileListControl(ctx: PageContext, item: Item, editable: boolean, aria: Raw) {
  const t = ctx.locale.t;
  let files;
  try {
    files = await fileList(ctx, item);
  } catch (e) {
    return html`<small class="error">${await publicError(ctx, e, `files of ${item.name}`)}</small>`;
  }
  const ticked = new Set(removals(ctx, item));
  const removeBox = (f: (typeof files)[number]) =>
    editable ? html`<label class="check"><input type="checkbox" name="${item.name}__REMOVE" value="${f.key}"${ticked.has(f.key) ? raw(' checked') : ''}> ${t('file.remove')}</label>` : '';
  // (sprint 247, MG-20) display "gallery": pictures as thumbnails that link to the full-size picture, other files as links
  const list = files.length && isGallery(item)
    ? html`<ul class="file-gallery">${files.map(
        (f) => html`<li class="file-gallery-item">
          ${canPreview(f)
            ? html`<a class="file-gallery-link" href="${fileUrl(ctx, item, f, true)}" target="_blank" rel="noopener"><img class="file-gallery-thumb" src="${fileUrl(ctx, item, f, true)}" alt="${f.filename}" loading="lazy"></a>`
            : html`<span class="file-gallery-link file-gallery-other">${icon('file')}</span>`}
          <span class="file-gallery-name"><a href="${fileUrl(ctx, item, f)}" download>${f.filename}</a> <small class="help">${formatSize(f.size)}${f.pending ? ` · ${t('file.new')}` : ''}</small></span>
          ${removeBox(f)}
        </li>`,
      )}</ul>`
    : files.length
    ? html`<ul class="file-list">${files.map(
        (f) => html`<li>
          ${canPreview(f) ? html`<img class="file-thumb" src="${fileUrl(ctx, item, f, true)}" alt="">` : ''}
          <span><a href="${fileUrl(ctx, item, f)}" download>${f.filename}</a> <small class="help">${formatSize(f.size)}${f.pending ? ` · ${t('file.new')}` : ''}</small></span>
          ${removeBox(f)}
        </li>`,
      )}</ul>`
    : '';
  if (!editable) return html`<div class="display-value" id="${item.name}">${list || t('file.none')}</div>`;
  return html`${list}${fileInput(ctx, item, aria)}<small class="help">${t('file.max_files', { max: String(maxFiles(item)) })}</small>`;
}

async function fileControl(ctx: PageContext, item: Item, editable: boolean, aria: Raw) {
  if (isMultiple(item)) return fileListControl(ctx, item, editable, aria);
  const t = ctx.locale.t;
  const id = item.name;
  let f;
  try {
    f = await fileInfo(ctx, item);
  } catch (e) {
    return html`<small class="error">${await publicError(ctx, e, `file of ${item.name}`)}</small>`;
  }
  const signature = isSignature(item);
  const current = f
    ? html`<div class="file-current">
        ${canPreview(f) ? html`<img class="file-preview${signature ? ' signature-preview' : ''}" src="${fileUrl(ctx, item, f, true)}" alt="${signature ? item.label ?? '' : ''}">` : ''}
        <span><a href="${fileUrl(ctx, item, f)}" download>${f.filename}</a> <small class="help">${formatSize(f.size)}${f.pending ? ` · ${t('file.new')}` : ''}</small></span>
        ${editable && !f.pending ? html`<label class="check"><input type="checkbox" name="${id}__REMOVE" value="true"> ${t('file.remove')}</label>` : ''}
      </div>`
    : '';
  if (!editable) return html`<div class="display-value" id="${id}">${current || t('file.none')}</div>`;
  if (signature) return html`${current}${signaturePad(ctx, item, aria)}`;
  // (sprint 262) a stored file shows above the button, so no "No file" next to it
  return html`${current}${fileInput(ctx, item, aria, !!f)}`;
}

/**
 * (sprint 239, MG-12) A signature item: a pad (a <canvas>) app.js shows and draws on with a finger, a pen or the
 * mouse; each stroke puts the drawing into the file input as signature.png, so the form posts it as a file item's
 * upload. Without JavaScript (or for someone who can't draw) the file input takes a PNG picture of a signature.
 */
function signaturePad(ctx: PageContext, item: Item, aria: Raw) {
  const t = ctx.locale.t;
  const id = item.name;
  return html`<div class="signature" data-signature="${id}">
    <div class="signature-pad" hidden>
      <canvas class="signature-canvas" id="${id}_PAD" role="img" aria-label="${t('item.signature_pad', { label: item.label ?? id })}"></canvas>
      <button type="button" class="btn btn-sm signature-clear" data-signature-clear="${id}" aria-controls="${id}_PAD">${icon('close')} ${t('item.signature_clear')}</button>
    </div>
    <details class="signature-upload" open><summary>${t('item.signature_upload')}</summary>
      <input type="file" id="${id}" name="${id}" accept="image/png"${aria}>
    </details>
  </div>`;
}

export async function renderItems(ctx: PageContext, items: Item[], hidden: Set<string> = new Set()) {
  const out: Raw[] = [];
  for (const i of items) {
    const r = await renderItem(ctx, i, hidden.has(i.name));
    if (r) out.push(r);
  }
  return out;
}
