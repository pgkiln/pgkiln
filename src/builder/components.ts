// The builder's own metadata: which columns of each meta table are editable
// and how. The page designer and the shared components pages are generated
// from this spec, and SQL column names only ever come from here (never from
// the request).

import { ALL_REGION_CONFIG_HELP, regionConfigHelp } from './region-help.ts';
import { searchConfigProblems } from '../runtime/search.ts';
import { objectStoreProblem } from '../objectstore.ts';
import { formatSettingsProblem } from '../runtime/format.ts';
import { scheduleProblem } from '../automations.ts';
import { ICONS, isIcon } from '../icons.ts';
import { templateProblem } from '../runtime/document.ts';
import { stepProblems } from '../workflow.ts';
import { eventProblems, notificationProblems, outcomeProblems } from '../task-events.ts';
import { workflowBeforeSave } from './workflows.ts';
import { handlerProblems } from '../runtime/rest.ts';
import { TEMPLATE_COMPONENT_SPEC } from './template-spec.ts';
import { REST_SOURCE_SPEC, WEB_CREDENTIAL_SPEC } from './websources.ts';
import { invokeProblems } from '../runtime/rest-sources.ts';
import { aiProblems } from '../runtime/ai.ts';
import { DATA_LOAD_DEF_SPEC } from './dataload.ts';
import { processProblems } from '../runtime/processes.ts';
import { BUTTON_OPTIONS, ITEM_OPTIONS, REGION_OPTIONS } from '../runtime/template-options.ts';
import { checkGroupMembers } from '../subscriptions.ts';
import { CONDITION_TYPES } from '../metadata.ts';
import { styleProblem } from '../runtime/da-styles.ts';
import { REGION_APPEARANCE_FIELDS, REGION_AUDIT_FIELDS, REGION_GRID_CLASS_FIELDS, REGION_LATE_FIELDS, REGION_LAYOUT_FIELDS, REGION_MORE_FIELDS, REGION_READ_ONLY_FIELDS, regionPropsBeforeSave, regionPropsProblem } from './region-props.ts';

export type FieldKind =
  | 'text' | 'int' | 'bool' | 'code' | 'json' | 'select' | 'upper'
  | 'textarea' // plain multi-line text
  | 'color'    // #rrggbb
  | 'list'     // comma-separated values into a text[] column
  | 'region'   // region of the current page
  | 'authz'    // authorization scheme of the app
  | 'page'     // page of the app
  | 'nav'      // navigation entry of the app (parent)
  | 'list_name'   // list of the app (by name)
  | 'list_parent' // entry of the app's lists (parent of a list entry)
  | 'automation_name' // automation of the app (by name)
  | 'build_option' // build option of the app (NAME or !NAME)
  | 'rest_source' // REST data source of the app (by name)
  | 'secret'   // write-only: never shown; empty keeps the stored value
  | 'options'  // checkboxes from `choices` into a text[] column (unknown values dropped)
  | 'icon';

export interface Field {
  name: string;
  label: string;
  kind: FieldKind;
  options?: string[];
  /** kind 'options': value and label of each checkbox */
  choices?: readonly { cls: string; label: string }[];
  help?: string;
  wide?: boolean;
  group?: string;
  /** shown, not editable (the form still posts it) */
  readonly?: boolean;
  /** (sprint 202, AX-2) not in the property editor: kept as it is when a form doesn't send it (a region's settings are
   *  edited on its Attributes tab and in Utilities → Show as JSON) */
  hidden?: boolean;
  /** (sprint 77) shown with the property editor's "Common" toggle on (a spec without any shows every field) */
  common?: boolean;
  /** (sprint 51) help that depends on the component being edited (wins over `help` when it gives some) */
  helpBy?: (row: any) => { text: string; url: string | null } | null;
  /** (sprint 230) shown, never saved: a value the form shows from `valueBy` (Audit Information, Server Cache) */
  virtual?: boolean;
  /** (sprint 230) saved as a key of the row's config (jsonb) instead of a column: a null value removes the key */
  config?: boolean;
  /** (sprint 230) the field's value for the form, when it is not the row's column of the field's name */
  valueBy?: (row: any) => unknown;
  /** (sprint 230) a select's empty option (default "- none -") */
  emptyLabel?: string;
}

export interface ComponentSpec {
  table: string;
  scope: 'page' | 'app';
  label: string;
  plural: string;
  icon: string;
  fields: Field[];
  summary: (row: any) => string;
  defaults?: Record<string, unknown>;
  /** checks the parsed values before saving; returns a message when they're not valid */
  validate?: (values: Record<string, any>) => string | null;
  /** adjusts the parsed values before they are saved (cid: the row being edited; parentId: its page or application); throws when they can't be */
  beforeSave?: (values: Record<string, unknown>, cid: string | undefined, parentId: string) => Promise<void>;
}

const AUTHZ_HELP = 'Authorization scheme; prefix with ! to negate. MUST_NOT_BE_PUBLIC_USER is built in.';
const BUILD_HELP = 'Build option (Shared Components): the component exists only while the option is included; "Not" only while it is excluded.';
const buildOption = (group?: string): Field => ({ name: 'build_option', label: 'Build option', kind: 'build_option', help: BUILD_HELP, ...(group ? { group } : {}) });

// (147) one catalogue of server-side condition types for every component (meta.condition_ok)
const CONDITION_HELP = 'sql: a boolean expression · exists / not_exists: a query that returns a row / no row · function_body: PL/pgSQL returning boolean · '
  + 'item_*: the item\'s name in Expression · request_in / request_not_in: the button(s) pressed · page_in / page_not_in: page numbers · '
  + 'page_is_dialog: the page is a modal dialog · user_signed_in / user_public · language_in / language_not_in: language codes · always / never. '
  + 'Only the SQL types run a query (as the application\'s role); the others are decided by the server.';
const VALUE_HELP = 'item_equals / item_not_equals: the value · item_equals_item: the other item\'s name · item_in_list: values separated by colons (CLERK:ANALYST) · '
  + 'item_contains: one value a multi-value item (checkbox group, multiselect, shuttle) must have · item_contains_any: values separated by colons, it must have one of them · '
  + 'request_in: e.g. SAVE,CREATE · page_in: e.g. 1,3 · language_in: e.g. de,pt-br';
/** The type, expression and value of a server-side condition; `expr` is the expression column, `type` the type column. */
const conditionFields = (group: string, expr = 'condition_expr', type = 'condition_type', value = 'condition_value', common = false): Field[] => [
  { name: type, label: 'Condition type', kind: 'select', options: ['', ...CONDITION_TYPES], group, help: CONDITION_HELP, ...(common ? { common } : {}) },
  { name: expr, label: 'Condition expression / item', kind: 'code', group, help: 'e.g. :P3_STATUS = \'OPEN\' (sql) · select 1 from sales.orders where id = :P3_ID (exists) · return :P3_QTY > 0; (function_body) · P3_ID (item_*)', ...(common ? { common } : {}) },
  { name: value, label: 'Condition value', kind: 'text', group, help: VALUE_HELP, ...(common ? { common } : {}) },
];

// (148, CD-1) APEX's validation types
const VALIDATION_TYPES = ['sql', 'exists', 'not_exists', 'function_body', 'function_error', 'not_null', 'not_null_or_zero', 'not_zero', 'no_spaces',
  'alphanumeric', 'numeric', 'valid_date', 'valid_timestamp', 'equals', 'not_equals', 'in_list', 'not_in_list', 'chars_only', 'chars_any', 'chars_none', 'regex'];
const VALIDATION_HELP = 'APEX: Expression (sql), Rows returned / No rows returned (exists / not_exists), Function Body returning Boolean / Error Text (function_body / function_error), '
  + 'Item is NOT NULL / NOT NULL or zero / NOT zero / contains no spaces / alphanumeric / numeric / a valid date (in the application\'s date format) / a valid timestamp, '
  + 'Item = / != Value, Item is (NOT) contained in Value, contains only / at least one / none of the characters, matches Regular Expression. Format checks pass an empty item: add not_null for a required one.';

/** JSON "menu" field: empty means no menu (null), not {}. */
const menuBeforeSave = async (v: Record<string, unknown>) => {
  if (v.menu === '{}' || v.menu === '[]') v.menu = null;
  if (typeof v.menu === 'string' && !Array.isArray(JSON.parse(v.menu))) throw new Error('Menu entries: a JSON array, e.g. [{"label": "Details", "page": 3, "items": {"P3_ID": "&P2_ID."}}, {"label": "Archive", "request": "ARCHIVE"}]');
  // (124) the database checks every entry too (meta.button_menu_ok); this names the one that's wrong
  if (typeof v.menu === 'string')
    for (const e of JSON.parse(v.menu) as Record<string, unknown>[]) {
      const kinds = ['page', 'request', 'action'].filter((k) => e && typeof e === 'object' && k in e);
      if (kinds.length !== 1) throw new Error(`Menu entry "${String(e?.label ?? '')}": exactly one of "page", "request" or "action".`);
      if ('action' in e && !/^[A-Z][A-Z0-9_]{0,59}$/.test(String(e.action)))
        throw new Error(`Menu entry "${String(e.label ?? '')}": "action" is a name in capitals (A-Z, 0-9, _), e.g. EXPORT.`);
    }
};
const CLASS_LIST = /^[a-z][a-z0-9_-]{0,39}( [a-z][a-z0-9_-]{0,39}){0,4}$/;

export const COMPONENTS: Record<string, ComponentSpec> = {
  // ------------------------------------------------------------ page level
  region: {
    table: 'meta.region',
    scope: 'page',
    label: 'Region',
    plural: 'Regions',
    icon: 'layers',
    summary: (r) => r.title ?? `(${r.type})`,
    defaults: { type: 'report', columns: 12, template: 'standard' },
    validate: (v) => formatSettingsProblem(v.config) ?? (v.type === 'file' ? objectStoreProblem((v.config as Record<string, unknown> | null)?.object_store) : null) ?? regionPropsProblem(v),
    beforeSave: async (v) => regionPropsBeforeSave(v),
    fields: [
      { name: 'title', common: true, label: 'Title', kind: 'text', group: 'Identification' },
      { name: 'static_id', label: 'Static ID', kind: 'text', group: 'Identification',
        help: 'Optional, unique on the page: lower case letters, digits, _ and -, starting with a letter. Names the region in exported files (so renaming it keeps them) and is data-static-id on the page, for CSS and JavaScript.' },
      { name: 'type', common: true, label: 'Type', kind: 'select', options: ['report', 'grid', 'form', 'login', 'chart', 'cards', 'calendar', 'facets', 'smart_filters', 'display_selector', 'tasks', 'workflows', 'map', 'tree', 'template_component', 'list', 'static', 'dynamic', 'data_reporter', 'form_designer', 'ai_assistant', 'plugin', 'url', 'search', 'classic_report', 'breadcrumb', 'help_text', 'workflow_diagram', 'json_form'], group: 'Identification' },
      { name: 'source', common: true, label: 'Source', kind: 'code', wide: true, group: 'Source',
        help: 'report/grid/classic_report: a SELECT (use :ITEM binds) · chart: label column + one numeric column per series · cards: title, subtitle, body, badge, icon · calendar: start_date, end_date, title · map: lat and lng (or location "lat,lng"), title, body, geojson · tree: id, parent_id, label, icon · template_component: any SELECT (its columns are #COLUMN# in the template), or empty for one instance · dynamic: a SELECT returning HTML (escape with meta.html_escape) · static: HTML with &ITEM. substitutions · url: the page to show, https://host/path?q=&P1_ITEM. (the host is written out; items are URL-encoded) or a path on this server (/a/other/1).' },
      { name: 'rest_source', label: 'REST data source', kind: 'rest_source', group: 'Source',
        help: 'Read the rows of a REST data source (Shared Components) instead of a table: the source above is then optional SQL over them, e.g. select * from rest where price > 10. Parameters: {"rest_params": {"city": "&P1_CITY."}} in the attributes.' },
      { name: 'table_name', common: true, label: 'Table (form, grid)', kind: 'text', help: 'e.g. sales.orders', group: 'Source' },
      { name: 'pk_column', label: 'Primary key column (form, grid)', kind: 'text', group: 'Source' },
      { name: 'pk_item', label: 'Primary key item (form)', kind: 'upper', group: 'Source' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Layout' },
      { name: 'parent_id', common: true, label: 'Parent region', kind: 'region', group: 'Layout',
        help: '(APEX: Parent Region) Makes this a sub region of another region of the page, shown inside it as the parent\'s template says (tabs_container, flex_container, collapsible…). One level: a sub region holds no regions. The parent\'s authorization, condition and build option apply to its sub regions; the sub region\'s own position is not used.' },
      { name: 'position', common: true, label: 'Slot (position)', kind: 'select', options: ['', 'banner', 'after_logo', 'before_navigation_bar', 'after_navigation_bar', 'top_navigation', 'breadcrumb', 'full_width', 'left', 'body', 'right', 'footer', 'dialogs'], group: 'Layout',
        help: 'Where the region shows (APEX: Layout → Position). banner: above everything else in the page; after_logo, before_navigation_bar, after_navigation_bar: in the header, one line high, outside the page\'s form (static content, links, lists; not on a minimal or modal page); top_navigation: a bar under the header; breadcrumb: in the bar under the title; full_width: under the breadcrumb bar, over the whole width of the content; left / right: in the side column of a page with template Left or Right side column (on other pages in the body); footer: after the body (a sub region of an inline dialog or drawer: in its footer, next to its buttons, which stays in place while the body scrolls); dialogs: after the footer, for inline dialogs and drawers. Empty is body.' },
      // (sprint 230, AX-9) APEX's Layout: Start New Row, Column, Column Span, Row and Column CSS Classes, Column Attributes
      ...REGION_LAYOUT_FIELDS,
      { name: 'columns', common: true, label: 'Column span (1-12)', kind: 'int', group: 'Layout',
        help: '(APEX: Column Span) How many of the grid\'s 12 columns the region takes. A span that would run past column 12 from its Column is cut to fit. Phones show every region full width, tablets at most two side by side.' },
      ...REGION_GRID_CLASS_FIELDS,
      // (sprint 230, AX-10) Appearance: the Template first, as in APEX
      { name: 'template', common: true, label: 'Template', kind: 'select', options: ['standard', 'plain', 'collapsible', 'hero', 'title_bar', 'buttons_container', 'inline_dialog', 'inline_drawer', 'wizard', 'tabs_container', 'flex_container'], group: 'Appearance', help: 'hero: a large banner (title, text, {"icon":"…"} in the attributes, buttons). title_bar: title and buttons on one line. buttons_container: the buttons only. inline_dialog, inline_drawer: hidden until a dynamic action Open region (or a link to #R<id>) opens it over the page. wizard: a narrow card for one step (a list region with template wizard_progress shows the steps). tabs_container: its sub regions as tabs (the sub region\'s title is the tab; give them the plain template). flex_container: its sub regions side by side, wrapping on narrow screens. Any other template shows its sub regions in a 12-column grid under its own content.' },
      { name: 'template_options', label: 'Template options', kind: 'options', choices: REGION_OPTIONS, group: 'Appearance',
        help: 'CSS classes from a fixed list, added to the region (APEX: Template Options). "Hide the header" applies to the standard template.' },
      ...REGION_APPEARANCE_FIELDS,
      // (sprint 230, AX-11) Accessibility, Advanced, Header and Footer
      ...REGION_MORE_FIELDS,
      ...conditionFields('Server-side condition', 'condition', 'condition_type', 'condition_value', true),
      ...REGION_READ_ONLY_FIELDS,
      { name: 'authz', common: true, label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      ...REGION_LATE_FIELDS,
      buildOption('Configuration'),
      ...REGION_AUDIT_FIELDS,
      // (sprint 202, AX-2) the Attributes tab's fields write it; Utilities → Show as JSON shows every key
      { name: 'config', label: 'Settings', kind: 'json', wide: true, group: 'Attributes', hidden: true,
        help: ALL_REGION_CONFIG_HELP, helpBy: (row: any) => regionConfigHelp(row?.type) },
    ],
  },
  item: {
    table: 'meta.item',
    scope: 'page',
    label: 'Item',
    plural: 'Items',
    icon: 'edit',
    summary: (i) => i.name,
    defaults: { type: 'text' },
    validate: (v) => formatSettingsProblem(v.config),
    fields: [
      { name: 'name', common: true, label: 'Name', kind: 'upper', help: 'Referenced in SQL as :NAME, e.g. P3_NAME', group: 'Identification' },
      { name: 'type', common: true, label: 'Type', kind: 'select', options: ['text', 'textarea', 'number', 'date', 'datetime', 'select', 'popup_lov', 'radio', 'checkbox', 'switch', 'checkbox_group', 'multiselect', 'email', 'tel', 'url', 'color', 'file', 'location', 'richtext', 'markdown', 'rating', 'combobox', 'daterange', 'qrcode', 'image', 'address', 'hidden', 'display', 'password', 'plugin', 'shuttle', 'select_one', 'select_many', 'image_upload', 'autocomplete', 'percent_graph', 'display_map', 'signature'], group: 'Identification',
        help: '(sprint 158) image_upload: a file item for pictures (image/*, cropping {"crop": "free" | "1:1" | "4:3" …}, {"max_px": 1600} before upload; file column settings as a file item) · autocomplete: a text field with suggestions from the list of values, any text allowed · percent_graph: a 0–100 value as a bar · (sprint 239) signature: a pad to sign on with a finger, a pen or the mouse; the value is a PNG as a temporary file, saved like a file item\'s (a bytea source column, or meta.temp_files in a process; {"max_mb": 1} at most) · display_map: a small map of "lat,lng" (the value, or {"coordinates_item": "P3_LOCATION"}; {"zoom": 15}).' },
      { name: 'label', common: true, label: 'Label', kind: 'text', group: 'Identification',
        help: 'Takes &ITEM. substitutions (escaped), e.g. &P5_PHONE_LABEL. from a settings table; empty: from the name.' },
      { name: 'region_id', common: true, label: 'Region', kind: 'region', group: 'Layout' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Layout' },
      { name: 'source_column', common: true, label: 'Source column (form)', kind: 'text', group: 'Source' },
      { name: 'default_value', common: true, label: 'Default value', kind: 'text', group: 'Source' },
      { name: 'lov', common: true, label: 'List of values', kind: 'code', wide: true, group: 'List of values', help: 'select display, return from … · STATIC:Yes;Y,No;N · LOV:NAME (shared) · checkbox_group/multiselect/shuttle/select_many store values colon-separated: string_to_array(:P1_X, \':\')' },
      { name: 'template_options', label: 'Template options', kind: 'options', choices: ITEM_OPTIONS, group: 'Appearance',
        help: 'CSS classes from a fixed list, added to the item (APEX: Template Options).' },
      // (sprint 241, MG-10; migration 197) APEX: Value Placeholder
      { name: 'placeholder', label: 'Value placeholder', kind: 'text', group: 'Appearance',
        help: 'A hint shown in the empty field (text, number, e-mail, telephone, URL, password, textarea, date, combobox, location), e.g. "name@example.com"; for a select list, popup LOV or select one the text of the empty choice ({"null_label"} in the attributes wins). &ITEM. substitutions, escaped. Not a label: screen readers may skip it.' },
      { name: 'required', common: true, label: 'Value required', kind: 'bool', group: 'Validation' },
      { name: 'help', label: 'Help text', kind: 'text', group: 'Validation' },
      ...conditionFields('Server-side condition'),
      { name: 'readonly_condition', label: 'Read-only condition (SQL)', kind: 'code', group: 'Security', help: 'When true the item is shown read-only and ignored on submit.' },
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      buildOption('Security'),
      { name: 'config', label: 'Attributes', kind: 'json', group: 'Attributes', help: '{"submit_on_change":true,"null_label":"- All -","cascade_parents":"P3_DEPTNO","wide":true}. (sprint 258) {"column_span":4,"new_row":true}: the item\'s width in the region\'s 12 columns and whether it starts a row (a region with a spanned item uses 12 columns; items without a span take the row; phones: one per row). {"warn_unsaved":false}: a change of this item doesn\'t count for the page\'s "Warn on unsaved changes". Lists of values read at most {"max_rows":5000} rows. File items: {"filename_column":"photo_name","mime_column":"photo_mime","size_column":"photo_size","updated_column":"photo_updated","accept":"image/*,.pdf","max_mb":2,"capture":"environment","max_px":1600} (capture opens the camera on phones; max_px makes photos smaller before upload). {"crop":"1:1"} lets the user crop a picture before upload (free, 1:1, 4:3, 3:4, 16:9, 3:2, 2:3). Several files: {"multiple":true,"max_files":5,"table":"doc.attachment","parent_column":"ticket_id","key_column":"id"} with the content column as source (one row per file); a child table shared by several record types: {"filter":{"related_type":"folder"}} (written on insert, applied on read and delete; parent_column may be text); {"display":"gallery"} shows pictures as thumbnails. Text items: {"scan":true} adds a barcode/QR scan button where the browser can read codes. Location items hold "lat,lng" with a "Use my location" button. Rich text: sanitised HTML; markdown: Markdown text ({"rows":10}). Rating: {"max":5} stars, stored as 1..max. Combobox: free text with list-of-values suggestions, values colon-separated ({"multiple":false} for one value). Shuttle: two lists (available, chosen) with move and order buttons; the chosen values colon-separated in their order. Select One / Select Many: a search field over the list of values (Select Many: chosen values as chips, colon-separated); {"null_label":"- None -"} or false for Select One. Date range: "from:to" (ISO dates; split_part(:P1_X, \':\', 1)). QR code: shows the value as a QR code ({"ecc":"M","size":200,"show_value":true}). Password: {"reveal":true} adds a show/hide button. Image (display image): the value is an https URL, a path or a data:image URL; or {"sql":"select photo, photo_mime from hr.emp where id = :P3_ID"} shows the first column of the first row (a BLOB); {"alt":"Photo of &P3_NAME.","width":160,"height":160}; a banner or logo in a box of its own height: {"height":150,"fit":"cover","position":"center"} (cover fills the box, contain shows all of it; position: top, bottom, left, right, center or two of them) and {"align":"center"}. Address: {"coordinates_item":"P3_LOCATION","country":"nl"} (a "Check address" button where the installation has a geocoder, GEOCODER_URL; the chosen address\'s position goes into the item as "lat,lng"). Hidden items: {"value_protected":false} renders the item as a hidden input that dynamic actions and JavaScript may set; its posted value is user input, like a text field\'s (protected, the default: the value stays on the server). Any item: {"persist":"user"} keeps its value per user across sessions (a user preference named like the item). Number and display items: {"format_mask":"999G999G990D00"} shows the number in the language\'s notation (FML999G990D00 adds the currency) and reads it back on submit. · plugin: {"plugin":"name","attributes":{"NAME":"value"}} (an item plug-in: a text field its JavaScript enhances)' },
    ],
  },
  button: {
    table: 'meta.button',
    scope: 'page',
    label: 'Button',
    plural: 'Buttons',
    icon: 'play',
    summary: (b) => b.name,
    defaults: { action: 'submit' },
    beforeSave: menuBeforeSave,
    fields: [
      { name: 'name', common: true, label: 'Name (request)', kind: 'upper', group: 'Identification' },
      { name: 'label', common: true, label: 'Label', kind: 'text', group: 'Identification' },
      { name: 'action', common: true, label: 'Action', kind: 'select', options: ['submit', 'redirect', 'da', 'document', 'menu'], group: 'Behaviour', help: 'menu = a menu of links and submit requests (Menu entries) · da = "Defined by dynamic action"; document = download a document template (filled with the page\'s values as last loaded or saved)' },
      { name: 'document', label: 'Document template (action document)', kind: 'upper', group: 'Behaviour', help: 'The name of a document template or a report query (Shared Components → Document templates, Report queries).' },
      { name: 'target_page', common: true, label: 'Target / branch page', kind: 'page', group: 'Behaviour' },
      { name: 'target_items', label: 'Set items', kind: 'json', group: 'Behaviour', help: '{"P3_ID": "&P2_ID."}' },
      { name: 'target_region', label: 'Open inline dialog (static ID)', kind: 'text', group: 'Behaviour',
        help: 'redirect: the static ID of an inline dialog or drawer region it opens (as a link to #static-id would): on this page when Target page is empty or this page, else on the target page after it opens. Lower case letters, digits, _ and -.' },
      { name: 'confirm', label: 'Confirm message', kind: 'text', group: 'Behaviour' },
      { name: 'stay_in_dialog', label: 'Stay in the dialog', kind: 'bool', group: 'Behaviour',
        help: '(sprint 240) On a modal dialog page: after the submit\'s processes the dialog page comes back with their success message, instead of the dialog closing (a step of upload → preview → import). A close_dialog process still closes it; a branch taken decides by its own Stay in the dialog.' },
      { name: 'menu', label: 'Menu entries (action menu)', kind: 'json', wide: true, group: 'Behaviour',
        help: '[{"label": "Details", "page": 3, "items": {"P3_ID": "&P2_ID."}}, {"label": "Archive", "request": "ARCHIVE", "confirm": "Archive it?", "authz": "ADMIN", "icon": "inbox"}, {"label": "Export", "action": "EXPORT"}] — a link to a page, a submit with that request (processes and branches see it as the button pressed), or an action: the dynamic actions of event menu_entry with that name (or the menu button\'s name) as trigger. At most 20.' },
      { name: 'hot', common: true, label: 'Primary (hot) button', kind: 'bool', group: 'Appearance' },
      { name: 'template_options', label: 'Template options', kind: 'options', choices: BUTTON_OPTIONS, group: 'Appearance',
        help: 'CSS classes from a fixed list, added to the button (APEX: Template Options).' },
      { name: 'badge', label: 'Badge', kind: 'text', group: 'Appearance', help: 'A short value shown on the button, e.g. &P2_OPEN_COUNT. (empty value: no badge).' },
      { name: 'badge_query', label: 'Badge (SQL)', kind: 'code', group: 'Appearance', help: 'Instead: a SELECT whose first value is the badge, e.g. select count(*) from sales.orders where status = \'OPEN\'. Runs as the application\'s role.' },
      { name: 'region_id', common: true, label: 'Region', kind: 'region', group: 'Layout' },
      { name: 'css_classes', label: 'CSS classes', kind: 'text', group: 'Appearance', help: '(sprint 259; APEX: CSS Classes) Class names of your own on the button, e.g. for your theme\'s CSS (letters, digits, - and _).' },
      { name: 'slot', common: true, label: 'Button position', kind: 'select', options: ['', 'region', 'create', 'edit', 'change', 'copy', 'help', 'up', 'previous', 'close', 'delete', 'next', 'top_of_region', 'bottom_of_region', 'body'], group: 'Layout',
        help: 'A region button\'s place (APEX: Button Position): create, edit, change, copy, help and up in the region\'s header; previous, close and delete at the left of its bottom bar, next at the right. Empty or region: with its other buttons (the header of reports and charts, the bottom of forms and static content). (sprint 259) top_of_region / bottom_of_region: in the region body, above / under its content (with the template option Full width: a bar over the whole width). (sprint 266) body: among the region\'s items in sequence order, on their row (APEX: Body).' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Layout' },
      ...conditionFields('Server-side condition', 'condition'),
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      buildOption('Security'),
    ],
  },
  dynamic_action: {
    table: 'meta.dynamic_action',
    scope: 'page',
    label: 'Dynamic action',
    plural: 'Dynamic actions',
    icon: 'bolt',
    summary: (d) => d.name,
    defaults: { event: 'change', action: 'show' },
    validate: (v) =>
      v.event === 'timer' && !/^\s*\d{1,4}\s*$/.test(String(v.trigger_element ?? '')) || (v.event === 'timer' && (Number(v.trigger_element) < 5 || Number(v.trigger_element) > 3600))
        ? 'Timer: the trigger is a number of seconds from 5 to 3600 (how often the actions run).'
        : v.css_classes && !CLASS_LIST.test(String(v.css_classes))
        ? 'CSS classes: up to five names of lower case letters, digits, - and _, separated by spaces.'
        : v.action === 'execute_javascript' && !/^[A-Za-z_$][\w$.-]{0,99}$/.test(String(v.code ?? '').trim())
          ? 'Execute JavaScript: Code is the name of a function a static file registers with pgkiln.actions.register(name, fn), e.g. highlightLate.'
          : v.action === 'set_style'
            ? styleProblem((typeof v.config === 'string' ? (() => { try { return JSON.parse(v.config as string); } catch { return null; } })() : (v.config as any))?.styles)
            : null,
    fields: [
      { name: 'name', label: 'Name', kind: 'text', group: 'When' },
      { name: 'event', label: 'Event', kind: 'select', options: ['change', 'click', 'load', 'dialog_closed', 'focus', 'blur', 'key_release', 'after_refresh', 'selection_change', 'before_submit', 'custom', 'menu_entry',
        'double_click', 'key_down', 'key_press', 'mouse_enter', 'mouse_leave', 'select', 'resize', 'scroll', 'page_unload', 'before_refresh', 'facets_change',
        'grid_row_init', 'grid_save', 'calendar_date_select', 'calendar_view_change', 'map_object_click', 'map_change', 'tree_selection_change', 'timer'], group: 'When',
        help: '(sprint 165) timer: every so many seconds while the page is open and visible (the trigger: a number of seconds, 5 to 3600), e.g. refresh_region of a report. (sprint 161) Component events, trigger: the region. grid_row_init: a row was added to an editable grid (Add row, Duplicate). grid_save: the grid\'s changes were saved (runs on the page that comes back). calendar_date_select: an empty day or hour was chosen (the condition sees YYYY-MM-DD or YYYY-MM-DDTHH:MM; cancel_event keeps the Create link closed). calendar_view_change: another view or period (the condition sees month, week, day or list). map_object_click: a marker or shape was clicked (the condition sees its id column, else its title). map_change: the map was moved or zoomed (the condition sees the zoom level). tree_selection_change: a tree node was chosen (the condition sees its id; cancel_event keeps its link closed). (sprint 156) double_click, mouse_enter, mouse_leave: items, buttons or regions. key_down, key_press (a key that types a character), select (text selected): items. resize, scroll: the window (no trigger). page_unload: the page is left (only quick, local actions finish). before_refresh: a region is about to be refreshed by a Refresh action. facets_change: a faceted search or smart filters region\'s facets were applied (trigger: that region). ' + 'dialog_closed: a modal dialog opened from this page was submitted and closed (instead of reloading the page), e.g. refresh a region. focus / blur / key_release: an item gets or loses the focus, a key is released in it. after_refresh: a region was refreshed or loaded. selection_change: rows were selected in a report (row selection) or a grid\'s master row. before_submit: the page is about to be submitted (a declined confirm keeps it). custom: JavaScript raised it with pgkiln.trigger(\'NAME\', value). menu_entry (Menu entry chosen): an entry {"label": …, "action": "NAME"} of a menu button was chosen. The actions of one event and trigger run in sequence order; a declined confirm stops the ones after it.' },
      { name: 'trigger_element', label: 'Item(s) / button / region / page / event', kind: 'upper', group: 'When', help: 'Comma separated: item names (change, focus, blur, key_release), a button name (click), region ids or static ids (after_refresh, selection_change, before_refresh, facets_change and the component events grid_*, calendar_*, map_*, tree_selection_change), dialog page numbers (dialog_closed; empty: any dialog), event names (custom), menu entry action names or menu button names (menu_entry: any of its entries; a client-side condition tests the entry\'s name). Empty for load and before_submit.' },
      { name: 'condition_type', label: 'Client-side condition', kind: 'select', options: ['', 'equals', 'not_equals', 'greater', 'greater_equal', 'less', 'less_equal', 'in_list', 'not_in_list', 'is_null', 'is_not_null', 'contains', 'not_contains', 'contains_any', 'all_not_null'], group: 'When',
        help: 'On the (first) trigger item\'s value. greater / less: numbers as numbers, other values (ISO dates) as text; an empty value fails them. in_list / not_in_list: comma-separated values. (sprint 235) contains / not_contains: a multi-value item (checkbox group, multiselect, shuttle, select many) has / doesn\'t have the value among its values; contains_any: it has one of the comma-separated values. (sprint 264) all_not_null: every trigger item has a value (e.g. enable a button once the fields it needs are filled in).' },
      { name: 'condition_value', label: 'Condition value', kind: 'text', group: 'When' },
      { name: 'action', label: 'Action', kind: 'select', options: ['show', 'hide', 'enable', 'disable', 'set_value', 'execute_sql', 'refresh_region', 'refresh_item', 'alert', 'submit', 'set_focus', 'add_class', 'remove_class', 'show_success', 'show_error', 'clear_errors', 'ai_generate', 'execute_javascript', 'plugin', 'push_subscribe', 'confirm', 'close_dialog', 'cancel_dialog', 'clear', 'open_region', 'close_region', 'download', 'print', 'current_position', 'share', 'wait_popup', 'remove_wait_popup',
        'cancel_event', 'set_style', 'collapse_tree', 'expand_tree', 'show_ai_assistant', 'trigger_geocoding', 'open_report_dialog'], group: 'Action',
        help: '(sprint 156) cancel_event: stops the actions after it and the event\'s own effect (a button\'s submit or link, a typed key). set_style: {"styles": {"color": "#b42318", "font-weight": "bold"}} in the attributes, on the affected items or region. collapse_tree / expand_tree: every node of the affected tree region. show_ai_assistant: opens the affected AI assistant region (or its inline dialog) and puts the cursor in it. trigger_geocoding: the affected geocoded address item looks its text up. open_report_dialog: Code names the dialog of the affected interactive report (filter, columns, sort, highlight, compute, aggregate, chart, group, pivot, break, rows, saved). ' + 'show/hide/enable/disable reverse automatically when the condition is false. set_focus: the first affected item (or the region). show_error: on the affected items, or at the top. clear_errors: of the affected items, or all. ai_generate: runs the "Generate text with AI" process named in Code through AJAX, without submitting the page (on a submit button, the button submits instead when JavaScript is off). execute_javascript: calls the function named in Code, registered by a static application file (Shared Components → Static Application Files). push_subscribe: turns on push notifications on the user\'s device (use it on click: browsers ask only after one; the app needs push notifications on in Settings → Progressive Web App); Message is shown when it worked. confirm: asks Message; No stops the actions after it. close_dialog / cancel_dialog: close the modal page this runs on (close_dialog refreshes the page below and runs its dialog_closed actions). clear: empties the affected items. open_region / close_region: a collapsible region opens or closes (another region shows or hides). download: the file of the download process named in Code (Items to submit are sent first). print: the browser\'s print dialog. current_position: the device\'s position as latitude,longitude into the first affected item. share: the device\'s share sheet for this page (Message as the text), or the link copied. wait_popup: a modal "please wait" overlay (Message as its text) until remove_wait_popup or the next page, e.g. on before_submit around a long process, or wait_popup, execute_sql, remove_wait_popup around an Ajax call.' },
      { name: 'affected_items', label: 'Affected items', kind: 'upper', group: 'Action',
        help: 'Item names, comma separated; (sprint 264) for show, hide, enable and disable also button names.' },
      { name: 'affected_region_id', label: 'Affected region', kind: 'region', group: 'Action' },
      { name: 'code', label: 'SQL', kind: 'code', wide: true, group: 'Action', help: 'set_value: a SELECT whose columns set the affected items (empty on a component event, grid_* / calendar_* / map_* / tree_selection_change: the event\'s value) · execute_sql: any SQL; returned columns named like items set them · ai_generate: the name of an ai_generate process on this page (its output items are updated; items to submit default to the items its prompts use) · execute_javascript: the name of a function registered with pgkiln.actions.register(name, fn) in a static file the page loads.' },
      { name: 'items_to_submit', label: 'Items to submit', kind: 'upper', group: 'Action' },
      { name: 'message', label: 'Message (alert, confirm, show_success, show_error, wait_popup)', kind: 'text', group: 'Action' },
      { name: 'config', label: 'Plug-in attributes', kind: 'json', group: 'Action', help: 'plugin: {"attributes": {"NAME": "value or &ITEM."}} (Shared Components → Plug-ins lists each plug-in\'s attributes).' },
      { name: 'css_classes', label: 'CSS classes (add_class, remove_class)', kind: 'text', group: 'Action', help: 'Up to five class names, e.g. is-highlight is-muted (lower case letters, digits, - and _).' },
      ...conditionFields('Server-side condition', 'server_condition_expr', 'server_condition_type', 'server_condition_value'),
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Security' },
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      buildOption('Security'),
    ],
  },
  validation: {
    table: 'meta.validation',
    scope: 'page',
    label: 'Validation',
    plural: 'Validations',
    icon: 'check',
    summary: (v) => v.name,
    defaults: { type: 'sql' },
    fields: [
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'type', label: 'Type', kind: 'select', options: VALIDATION_TYPES, help: VALIDATION_HELP },
      { name: 'item_name', label: 'Associated item', kind: 'upper', help: 'The item the error shows next to; the item types test its value.' },
      { name: 'expression', label: 'Expression / value', kind: 'code', wide: true,
        help: 'sql: a boolean expression that must be true · exists / not_exists: a query · function_body: PL/pgSQL returning boolean · function_error: PL/pgSQL returning the error text (null: valid) · equals / not_equals: the value · in_list / not_in_list: values separated by colons (CLERK:ANALYST) · chars_*: the characters · regex: a POSIX pattern' },
      { name: 'message', label: 'Error message', kind: 'text' },
      { name: 'display_location', label: 'Display location', kind: 'select', options: ['', 'inline_and_notification', 'inline', 'notification'],
        help: 'Where the error shows: inline with the item and in the notification at the top, inline only (empty: inline, with "correct the errors below" at the top), or in the notification only. Without an associated item it is always in the notification.' },
      { name: 'when_button', label: 'When button pressed', kind: 'upper' },
      { name: 'always_execute', label: 'Always execute', kind: 'bool', help: 'Also for a DELETE request (other validations without When button pressed are skipped for DELETE).' },
      { name: 'authz', label: 'Authorization', kind: 'authz', help: AUTHZ_HELP },
      ...conditionFields('Server-side condition'),
      { name: 'seq', label: 'Sequence', kind: 'int' },
      buildOption(),
    ],
  },
  process: {
    table: 'meta.process',
    scope: 'page',
    label: 'Process',
    plural: 'Processes',
    icon: 'code',
    summary: (p) => p.name,
    defaults: { type: 'sql', point: 'submit' },
    validate: (v) => {
      const conf = typeof v.config === 'string' ? JSON.parse(v.config || '{}') : v.config;
      const problems = v.type === 'invoke_api' ? invokeProblems(conf) : v.type === 'ai_generate' ? aiProblems(conf) : processProblems(String(v.type), conf);
      if (v.type === 'download' && !String(v.code ?? '').trim()) problems.push('A download process needs a query in Code.');
      return problems.length ? problems.join(' ') : null;
    },
    fields: [
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'type', label: 'Type', kind: 'select', options: ['sql', 'form_dml', 'grid_dml', 'data_load', 'invoke_api', 'download', 'chain', 'workflow', 'ai_generate', 'plugin', 'send_push', 'send_email', 'send_notification',
        'close_dialog', 'clear_session_state', 'reset_pagination', 'user_preferences', 'server_geocoding', 'print_report', 'human_task_create', 'human_task_manage', 'form_init'],
        help: '(sprint 157, settings in Attributes) close_dialog: {"items": ["P5_ID"]} closes the modal page, handing these items to the page below · clear_session_state: {"items": [...], "pages": [3], "all": false} · reset_pagination: reports and grids start on their first page · user_preferences: {"action": "set", "preference": "DEFAULT_DEPT", "item": "P1_DEPT"} or {"action": "reset", …} · server_geocoding: {"address_item": "P3_ADDRESS", "coordinates_item": "P3_LOCATION"} · print_report: {"document": "EMPLOYEE_SHEET"} (a document template or report query) · human_task_create: {"definition": "LEAVE_APPROVAL", "detail_pk": "&P7_ID.", "parameters": {"DAYS": "&P7_DAYS."}, "id_item": "P7_TASK_ID"} · human_task_manage: {"action": "approve", "task": "&P8_TASK_ID.", "comment": "&P8_COMMENT."} (approve, reject, complete with "outcome", claim, release, delegate with "to", cancel) · form_init: APEX\'s Form – Initialization (the form region fetches its row by itself) · download: a file from the query in Code · chain: runs the processes that name it as their chain, in sequence (optionally in the background) · workflow: start, terminate or retry a workflow · ai_generate: Generate text with AI (an AI service the application may use) · send_push: a push notification to a user\'s devices (Settings → Progressive Web App → push notifications)' },
      { name: 'point', label: 'Point', kind: 'select', options: ['submit', 'load', 'ajax'], help: 'A chain\'s processes run when the chain does (their own point is not used). ajax: an Ajax callback (APEX: On Demand) that JavaScript calls by name with pgkiln.server.process(\'NAME\', {items: [\'P1_X\'], x01: …}); SQL processes only (sprint 240: or a chain of SQL processes, answering with its last step\'s rows); the last statement\'s rows come back as JSON, and the items it sets are set on the page. Web requests it queues (meta.web_request) are made right after it, as after a page process, so a chain\'s next step reads meta.web_response().' },
      { name: 'parent_process', label: 'Chain (parent process)', kind: 'text', help: 'The name of a chain process on this page: this process then runs only inside that chain, in its sequence.' },
      { name: 'code', label: 'Code (SQL / PL/pgSQL call)', kind: 'code', wide: true,
        help: 'e.g. select sales.ship_order(:P3_ID::int) as p3_status — returned columns named like items set them. RAISE EXCEPTION messages are shown to the user; USING COLUMN = \'sal\' puts it on that field. · download: a query returning the file\'s content (bytea or text), file name and MIME type, e.g. select content, filename, mime_type from docs.file where id = :P5_ID::int — several rows are sent as one zip file.' },
      { name: 'region_id', label: 'Form / grid region (form_dml, grid_dml)', kind: 'region' },
      { name: 'config', label: 'Configuration (data_load, invoke_api, download, chain, workflow, ai_generate, plugin, send_push, send_email, send_notification)', kind: 'json', wide: true,
        help: 'data_load: {"file_item":"P5_FILE","definition":"ORDERS_LOAD"} (a data load definition: table, format, mapping, transformations) or {"file_item":"P5_FILE","table":"sales.orders","mode":"append | merge | replace","skip_errors":false,"headers":true,"format":"auto | csv | xlsx | json | xml","row_tag":"order","columns":{"Heading in file":"column"}} — runs as the app\'s database role; columns match by name unless mapped. · invoke_api: {"source":"WEATHER","params":{"city":"&P5_CITY."},"items":{"P5_TEMP":"current.temp"},"status_item":"P5_STATUS"} or {"url":"https://api.example.com/orders/&P5_ID.","method":"POST","credential":"SHOP_API","body":"{\\"note\\": &P5_NOTE.}","items":{…}} — without "items", the first row\'s columns set the items named like them. · download: {"content_column":"content","filename_column":"filename","mime_column":"mime_type","zip_name":"files-&P5_ID..zip","disposition":"attachment | inline"} (all optional; default: the first three columns). Or {"export":"csv | json | xml | html | xlsx | pdf","file_name":"orders-&P5_ID.","title":"Orders","layout":"A4_LANDSCAPE","separator":";"}: the query\'s rows as one file (APEX_DATA_EXPORT; meta.data_export does csv, json, xml and html from SQL). · chain: {"background": true, "status_item": "P5_JOB_ID"} runs it after the submit, on the server (status in meta.process_jobs). · workflow: {"action":"start","definition":"APPROVAL","version":"2","detail_pk":"&P5_ID.","variables":{"AMOUNT":"&P5_AMOUNT."},"id_item":"P5_WORKFLOW_ID"} or {"action":"terminate | retry","instance":"&P5_WORKFLOW_ID.","comment":"…"} · send_push: {"to":"&P5_OWNER.","title":"Order &P5_ID. needs approval","body":"…","page":5,"items":{"P5_ID":"&P5_ID."},"tag":"order-&P5_ID.","urgency":"normal | high | low | very-low"} — to the user\'s devices that turned notifications on; the link is signed for that user · send_notification: {"to":"&P5_OWNER.","title":"Order &P5_ID. needs approval","body":"…","page":5,"items":{"P5_ID":"&P5_ID."},"icon":"bell","push":false} — an in-app notification (the bell; Settings → User Interface → Notifications); push: also to the user\'s devices · ai_generate: {"service":"CLAUDE","system":"You write short, friendly summaries.","prompt":"Summarise: &P5_NOTES.","output_item":"P5_SUMMARY"} (text), {"service":…,"prompt":"Extract the contact from: &P5_TEXT.","output_items":["P5_NAME","P5_EMAIL"]} (structured: a JSON schema built from the items, their labels describe the fields) or {"service":…,"prompt":…,"schema":{"type":"object","properties":{"name":{"type":"string"}},"required":["name"],"additionalProperties":false},"items":{"P5_NAME":"name"}} (your schema; items map to properties or paths); optional "max_tokens", "error_message". &ITEM. values are sent as delimited data, never as instructions. · plugin: {"plugin":"name","attributes":{"NAME":"value or &ITEM."}} (a process plug-in: its function returns the message) · send_email: {"to":"&P5_EMAIL.","cc":"…","bcc":"…","from":"…","reply_to":"…","subject":"Order &P5_ID.","body":"plain text","body_html":"<p>HTML (item values escaped)</p>"} or {"to":"&P5_EMAIL.","template":"ORDER_SHIPPED","placeholders":{"NAME":"&P5_NAME."}}; "attachments":"select content, filename, mime from sales.invoice where order_id = :P5_ID", or a document template as PDF: "attachments":{"document":"INVOICE","items":{"P5_ID":"&P5_ID."},"filename":"invoice-&P5_ID."} (a list takes both) — queued in the page\'s transaction, sent after the commit through the application\'s mail service' },
      { name: 'when_button', label: 'When button pressed', kind: 'upper' },
      ...conditionFields('Condition'),
      { name: 'success_message', label: 'Success message', kind: 'text' },
      { name: 'open_region', label: 'Then open inline dialog (static ID)', kind: 'text',
        help: 'submit: after a submit in which this process ran, the page that comes back opens the inline dialog or drawer region with this static ID (e.g. "add another"). Not after a submit that closes a modal page.' },
      { name: 'seq', label: 'Sequence', kind: 'int' },
      { name: 'authz', label: 'Authorization', kind: 'authz', help: AUTHZ_HELP },
      buildOption(),
    ],
  },
  computation: {
    table: 'meta.computation',
    scope: 'page',
    label: 'Computation',
    plural: 'Computations',
    icon: 'activity',
    summary: (c) => `${c.item_name} (${c.type})`,
    defaults: { point: 'before_header', type: 'static' },
    fields: [
      { name: 'item_name', label: 'Item', kind: 'upper', group: 'Identification', help: 'A page item or an application item, e.g. P3_TOTAL' },
      { name: 'point', label: 'Point', kind: 'select', options: ['before_header', 'after_submit'], group: 'Identification', help: 'before_header: when the page is shown (after the form fetch) · after_submit: after a submit, before the validations' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Identification' },
      { name: 'type', label: 'Type', kind: 'select', options: ['static', 'item', 'sql_query', 'sql_expression', 'function_body'], group: 'Computation' },
      { name: 'expression', label: 'Expression', kind: 'code', wide: true, group: 'Computation',
        help: 'static: a value, &ITEM. allowed · item: an item name · sql_query: a SELECT (first column of the first row) · sql_expression: e.g. :P3_PRICE::numeric * :P3_QTY::int · function_body: PL/pgSQL, e.g. begin return upper(:P3_NAME); end. Runs as the application\'s role.' },
      ...conditionFields('Condition'),
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      buildOption('Security'),
    ],
  },
  branch: {
    table: 'meta.branch',
    scope: 'page',
    label: 'Branch',
    plural: 'Branches',
    icon: 'chevron',
    summary: (b) => b.name,
    defaults: { point: 'after_processing', target_type: 'page' },
    fields: [
      { name: 'name', label: 'Name', kind: 'text', group: 'Identification' },
      { name: 'point', label: 'Point', kind: 'select', options: ['after_processing', 'before_header'], group: 'Identification', help: 'after_processing: after a submit\'s processes · before_header: before the page is shown (a branch to the page itself is ignored)' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Identification', help: 'The first branch whose button and condition match is taken; without one, the button\'s target page.' },
      { name: 'when_button', label: 'When button pressed', kind: 'upper', group: 'Identification', help: 'after_processing only; empty = any button' },
      { name: 'target_type', label: 'Target', kind: 'select', options: ['page', 'url', 'function', 'app', 'item'], group: 'Target',
        help: 'page: a page of this application · url: a path inside it · function: a PL/pgSQL body returning such a path · app: a page of another application of this installation · item: the page an item holds (number or alias)' },
      { name: 'target_item', label: 'Item holding the page (item)', kind: 'upper', group: 'Target',
        help: '(sprint 249) A page item, an application item or APP_PREVIOUS_PAGE (the page the user came from). Its value must be a page number or alias of this application the user may open, else the branch goes to this page. APP_PREVIOUS_PAGE without Set items goes back to that page as it was opened (its search, report page, items).' },
      { name: 'target_app', label: 'Application (app)', kind: 'text', group: 'Target', help: 'The alias of another application; its own sign-in and authorization apply. The page is the target page there.' },
      { name: 'target_page', label: 'Page', kind: 'int', group: 'Target', help: 'Empty: this page. For app: the page number in that application.' },
      { name: 'target_items', label: 'Set items', kind: 'json', group: 'Target', help: '{"P3_ID": "&P2_ID."} — sent with a checksum.' },
      { name: 'target_url', label: 'URL (inside the application)', kind: 'text', group: 'Target', help: 'A path after /a/<alias>/, e.g. 10?tab=open or account; &ITEM. values are URL-encoded. No other sites.' },
      { name: 'open_region', label: 'Open inline dialog (static ID)', kind: 'text', group: 'Target',
        help: 'The target page (of this application) opens the inline dialog or drawer region with this static ID when it shows.' },
      { name: 'stay_in_dialog', label: 'Stay in the dialog', kind: 'bool', group: 'Target',
        help: '(sprint 240) On a modal dialog page: the target opens inside the dialog. Without it, a branch on a dialog page is not taken: a submit closes the dialog. Not for app targets.' },
      { name: 'in_page_below', label: 'In the page below', kind: 'bool', group: 'Target',
        help: '(sprint 249) On a modal dialog page: the dialog closes and the page below goes to the target (with its items, signed), instead of refreshing. Not with Stay in the dialog.' },
      { name: 'target_function', label: 'Function returning a URL (function)', kind: 'code', wide: true, group: 'Target',
        help: 'PL/pgSQL, run as the application\'s role, e.g. begin if :P3_TOTAL::numeric > 1000 then return \'20?P20_ID=\' || :P3_ID; end if; return \'10\'; end — a path inside the application as for URL (checked the same way); null: the next branch.' },
      ...conditionFields('Condition'),
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      buildOption('Security'),
    ],
  },

  // ------------------------------------------------------------ shared components (app level)
  nav_entry: {
    table: 'meta.nav_entry',
    scope: 'app',
    label: 'Navigation entry',
    plural: 'Navigation menu',
    icon: 'list',
    summary: (n) => n.label,
    fields: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'target_page', label: 'Target page', kind: 'page', help: 'Leave empty for a parent entry with children.' },
      { name: 'parent_id', label: 'Parent entry', kind: 'nav' },
      { name: 'seq', label: 'Sequence', kind: 'int' },
      { name: 'authz', label: 'Authorization', kind: 'authz', help: AUTHZ_HELP },
      buildOption(),
    ],
  },
  list: {
    table: 'meta.list',
    scope: 'app',
    label: 'List',
    plural: 'Lists',
    icon: 'list',
    summary: (l) => l.name,
    defaults: { type: 'static' },
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', help: 'Show it with a list region ({"list": "NAME"}), or as the navigation menu or bar (Settings).' },
      { name: 'type', label: 'Type', kind: 'select', options: ['static', 'sql'], help: 'static: the list entries below · sql: the rows of the query.' },
      { name: 'query', label: 'Query (sql)', kind: 'code', wide: true,
        help: 'select label, page, items, url, icon, badge, description, color, id, parent_id from … (only label is required). color: a #rrggbb tile background (template tiles). page: a page of this app; items: a JSON object of item values (sent with a checksum); url: a path inside the app or an http(s) address; parent_id nests a row under the row with that id. Runs as the application\'s role with :ITEM binds.' },
      { name: 'description', label: 'Description', kind: 'textarea' },
    ],
    validate: (v) => (v.type === 'sql' && !v.query ? 'A sql list needs a query.' : null),
  },
  list_entry: {
    table: 'meta.list_entry',
    scope: 'app',
    label: 'List entry',
    plural: 'List entries',
    icon: 'chevron',
    summary: (e) => `${e.list_name}: ${e.label}`,
    fields: [
      { name: 'list_name', label: 'List', kind: 'list_name', group: 'Entry' },
      { name: 'label', label: 'Label', kind: 'text', group: 'Entry', help: '&ITEM. allowed.' },
      { name: 'icon', label: 'Icon', kind: 'icon', group: 'Entry' },
      { name: 'parent_id', label: 'Parent entry', kind: 'list_parent', group: 'Entry', help: 'An entry of the same list: this entry is shown below it (a sub menu).' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Entry' },
      { name: 'badge', label: 'Badge', kind: 'text', group: 'Entry', help: 'A short text or number, &ITEM. allowed (e.g. &P1_OPEN_COUNT.).' },
      { name: 'badge_query', label: 'Badge (SQL)', kind: 'code', group: 'Entry',
        help: '(sprint 165) A SELECT whose first value is the badge, run as the application\'s role; wins over Badge. No row or an empty value: no badge. E.g. select nullif(count(*), 0) from sales.orders where status = \'NEW\' · select meta.unread_notifications(). Refreshed while the page is open with Settings → User Interface → Live badges.' },
      { name: 'description', label: 'Description', kind: 'textarea', group: 'Entry', help: 'Shown by the cards template.' },
      { name: 'color', label: 'Tile colour', kind: 'text', group: 'Entry', help: '(sprint 254) #rrggbb: the background of the entry\'s tile (list template tiles); the text is black or white, whichever reads better. Empty: the accent colour.' },
      { name: 'target_page', label: 'Page', kind: 'page', group: 'Target', help: 'Empty with no URL: a heading for its child entries.' },
      { name: 'target_items', label: 'Set items (JSON)', kind: 'json', group: 'Target', help: '{"P3_ID": "&P1_ID."} — sent with a checksum.' },
      { name: 'target_url', label: 'Or URL', kind: 'text', group: 'Target', help: 'A path after /a/<alias>/ (e.g. 10?tab=open), or an http(s) address of another site. &ITEM. values are URL-encoded.' },
      { name: 'condition', label: 'Server-side condition (SQL)', kind: 'code', group: 'Security', help: 'Boolean expression; the entry shows only when true.' },
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      buildOption('Security'),
    ],
    validate: (v) => (v.target_page && v.target_url ? 'Choose a page or a URL, not both.' : null),
  },
  supporting_script: {
    table: 'meta.supporting_script',
    scope: 'app',
    label: 'Supporting script',
    plural: 'Supporting objects',
    icon: 'code',
    summary: (s) => s.name,
    defaults: { kind: 'install' },
    fields: [
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'kind', label: 'Kind', kind: 'select', options: ['install', 'upgrade', 'deinstall'], help: 'Scripts of a kind run together, by sequence, when a developer chooses to (Supporting objects page). Never on import.' },
      { name: 'seq', label: 'Sequence', kind: 'int' },
      { name: 'script', label: 'Script', kind: 'code', wide: true, help: 'SQL statements separated by semicolons (DDL, inserts, DO blocks). They run as the application\'s database role, in one transaction: an error undoes the whole run.' },
    ],
  },
  authz_scheme: {
    table: 'meta.authz_scheme',
    scope: 'app',
    label: 'Authorization scheme',
    plural: 'Authorization schemes',
    icon: 'shield',
    summary: (a) => a.name,
    defaults: { type: 'role' },
    fields: [
      { name: 'name', label: 'Name', kind: 'upper' },
      { name: 'type', label: 'Type', kind: 'select', options: ['role', 'sql'] },
      { name: 'value', label: 'Role name / SQL expression', kind: 'code', wide: true, help: "role: e.g. admin · sql: e.g. meta.has_role('manager') or :APP_USER = 'boss'" },
      { name: 'error_message', label: 'Error message', kind: 'text', wide: true },
      { name: 'mfa_minutes', label: 'Second step within (minutes)', kind: 'int', help: 'Step-up: the scheme passes only when the user gave a second factor (code or passkey) at most this many minutes ago; a page that needs it asks again, then opens. Users without one are refused. Empty: no step-up.' },
    ],
  },
  lov: {
    table: 'meta.lov',
    scope: 'app',
    label: 'List of values',
    plural: 'Lists of values',
    icon: 'list',
    summary: (l) => l.name,
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', help: 'Use it in items and grid columns as LOV:NAME' },
      { name: 'query', label: 'Query', kind: 'code', wide: true, help: 'select display_value, return_value from … (STATIC: lists work too). With a REST data source: select name, code from rest' },
      { name: 'rest_source', label: 'REST data source', kind: 'rest_source', help: 'The query reads the source\'s rows from "rest".' },
    ],
  },
  app_item: {
    table: 'meta.app_item',
    scope: 'app',
    label: 'Application item',
    plural: 'Application items',
    icon: 'key',
    summary: (i) => i.name,
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', help: 'e.g. AI_CUSTOMER_ID; only server-side code can set it.' },
      { name: 'description', label: 'Description', kind: 'text', wide: true },
    ],
  },
  app_process: {
    table: 'meta.app_process',
    scope: 'app',
    label: 'Application process',
    plural: 'Application processes',
    icon: 'code',
    summary: (p) => p.name,
    defaults: { point: 'after_login' },
    fields: [
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'point', label: 'Point', kind: 'select', options: ['after_login', 'before_page', 'ajax'], help: 'ajax: an Ajax callback every page can call with pgkiln.server.process(\'NAME\') (a page\'s own ajax process of that name wins).' },
      { name: 'code', label: 'Code (SQL)', kind: 'code', wide: true, help: 'Returned columns named like application items set them, e.g. select id as ai_customer_id from sales.customer where lower(username) = lower(:APP_USER)' },
      { name: 'seq', label: 'Sequence', kind: 'int' },
      { name: 'authz', label: 'Authorization', kind: 'authz', help: AUTHZ_HELP },
      buildOption(),
    ],
  },
  // (102) application computations (APEX: Shared Components → Application Computations)
  app_computation: {
    table: 'meta.app_computation',
    scope: 'app',
    label: 'Application computation',
    plural: 'Application computations',
    icon: 'activity',
    summary: (c) => `${c.item_name} (${c.point}, ${c.type})`,
    defaults: { point: 'before_header', type: 'static' },
    fields: [
      { name: 'item_name', label: 'Item', kind: 'upper', group: 'Identification', help: 'An application item, e.g. AI_REGION (a page item is computed on its own page only)' },
      { name: 'point', label: 'Point', kind: 'select', options: ['after_authentication', 'before_header', 'after_submit'], group: 'Identification',
        help: 'after_authentication: once, when a user signs in · before_header: every page shown, before the page\'s own computations · after_submit: every page submitted, before the page\'s own computations' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Identification' },
      { name: 'type', label: 'Type', kind: 'select', options: ['static', 'item', 'sql_query', 'sql_expression', 'function_body'], group: 'Computation' },
      { name: 'expression', label: 'Expression', kind: 'code', wide: true, group: 'Computation',
        help: 'static: a value, &ITEM. allowed · item: an item name · sql_query: a SELECT (first column of the first row), e.g. select region from sales.rep where lower(username) = lower(:APP_USER) · sql_expression · function_body: PL/pgSQL. Runs as the application\'s role.' },
      ...conditionFields('Condition'),
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      buildOption('Security'),
      { name: 'comments', label: 'Comments', kind: 'textarea', wide: true, group: 'Comments' },
    ],
  },
  // (105) component groups (APEX: Shared Components → Component Groups)
  component_group: {
    table: 'meta.component_group',
    scope: 'app',
    label: 'Component group',
    plural: 'Component groups',
    icon: 'layers',
    summary: (g) => `${g.name} (${(g.members ?? []).length})`,
    defaults: {},
    beforeSave: async (v, _cid, appId) => {
      const { members, problems } = await checkGroupMembers(Number(appId), (v.members as string[] | null) ?? []);
      if (problems.length) throw new Error(problems.join(' '));
      v.members = members;
    },
    fields: [
      { name: 'name', label: 'Name', kind: 'text', help: 'e.g. Sales lookups. Other applications subscribe to all of its components at once (Subscriptions), when this is a library or theme application.' },
      { name: 'description', label: 'Description', kind: 'text', wide: true },
      { name: 'members', label: 'Components', kind: 'list', wide: true,
        help: 'Comma separated kind:name, e.g. lov:JOBS, authz_scheme:MANAGER, build_option:FEATURE_EXPORT, template_component:status_badge, list:SHORTCUTS.' },
    ],
  },
  // (103) shortcuts (APEX: Shared Components → Shortcuts)
  shortcut: {
    table: 'meta.shortcut',
    scope: 'app',
    label: 'Shortcut',
    plural: 'Shortcuts',
    icon: 'link',
    summary: (s) => `"${s.name}" (${s.type})`,
    defaults: { type: 'text' },
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', help: 'e.g. DELETE_CONFIRM_MSG: "DELETE_CONFIRM_MSG" (in double quotes) in a static region\'s content, an item\'s help text or a button\'s confirm message is replaced by the shortcut.' },
      { name: 'type', label: 'Type', kind: 'select', options: ['text', 'html', 'function_body'], help: 'text: the value (escaped in HTML) · html: the value as HTML · function_body: PL/pgSQL that returns the text, e.g. begin return \'Signed in as \' || :APP_USER; end. Runs as the application\'s role, once per request.' },
      { name: 'value', label: 'Value', kind: 'code', wide: true },
      { name: 'comments', label: 'Comments', kind: 'textarea', wide: true },
    ],
  },
  page_group: {
    table: 'meta.page_group',
    scope: 'app',
    label: 'Page group',
    plural: 'Page groups',
    icon: 'layers',
    summary: (o) => o.name,
    defaults: {},
    fields: [
      { name: 'name', label: 'Name', kind: 'text', help: 'e.g. Administration. Pages join it in their Page group property; renaming the group renames it on its pages.' },
      { name: 'description', label: 'Description', kind: 'text', wide: true },
    ],
  },
  build_option: {
    table: 'meta.build_option',
    scope: 'app',
    label: 'Build option',
    plural: 'Build options',
    icon: 'settings',
    summary: (o) => `${o.name} (${o.status})`,
    defaults: { status: 'include', configurable: false },
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', help: 'e.g. FEATURE_EXPORT; components name it in their Build option property.' },
      { name: 'status', label: 'Status', kind: 'select', options: ['include', 'exclude'], help: 'exclude: every component with this option is left out of the running application (and those with "Not" are included).' },
      { name: 'description', label: 'Description', kind: 'text', wide: true },
      // (137) the Configuration Options feature
      { name: 'configurable', label: 'Configurable', kind: 'bool', help: 'The application\'s administrators may switch it on the Configuration page (Create page → Feature → Configuration options).' },
    ],
  },
  rest_module: {
    table: 'meta.rest_module',
    scope: 'app',
    label: 'REST module',
    plural: 'REST modules',
    icon: 'code',
    summary: (d) => d.name,
    defaults: {
      enabled: true,
      handlers: [
        { method: 'GET', path: 'items', type: 'collection', source: 'select 1 as id, current_user as db_role' },
        { method: 'GET', path: 'items/:id', type: 'item', source: 'select :ID as id' },
      ],
    },
    validate: (v) => {
      // parseFields gives the JSON as text
      const problems = handlerProblems(typeof v.handlers === 'string' ? JSON.parse(v.handlers) : v.handlers);
      return problems.length ? problems.join(' ') : null;
    },
    fields: [
      { name: 'name', label: 'Name (in the URL)', kind: 'text', group: 'Identification', help: 'lowercase; served under /a/<alias>/rest/<name>/' },
      { name: 'title', label: 'Title', kind: 'text', group: 'Identification', help: 'The title of the OpenAPI description.' },
      { name: 'description', label: 'Description', kind: 'text', wide: true, group: 'Identification' },
      { name: 'enabled', label: 'Enabled', kind: 'bool', group: 'Identification' },
      { name: 'handlers', label: 'Handlers (JSON)', kind: 'json', wide: true, group: 'Handlers',
        help: '[{"method": "GET", "path": "orders", "type": "collection", "source": "select id, customer, total from sales.orders order by id"}, {"method": "GET", "path": "orders/:id", "type": "item", "source": "select * from sales.orders where id = :ID::int"}, {"method": "POST", "path": "orders", "type": "sql", "source": "select sales.create_order(:CUSTOMER, :TOTAL::numeric) as id", "roles": ["sales"]}] · type: collection (paged: ?limit, ?offset), item (404 when no row), sql (the first row of the last statement), plpgsql (a PL/pgSQL block answering with meta.rest_reply(body, status)), media (a row\'s content_type and content). SQL Workshop › RESTful Services › Modules edits them as templates and handlers. Binds: path parameters, query parameters and JSON body fields, upper case; :BODY is the whole body. "auth": "public" for endpoints without a token. The SQL runs as the application\'s role, with meta.app_user() the caller.' },
    ],
  },
  workflow_definition: {
    table: 'meta.workflow_definition',
    scope: 'app',
    label: 'Workflow',
    plural: 'Workflows',
    icon: 'layers',
    summary: (d) => d.name,
    defaults: {
      title: 'Request &DETAIL_PK.',
      steps: [
        { name: 'APPROVE', type: 'task', task: 'MY_APPROVAL', next: { approved: 'DONE', rejected: 'END' } },
        { name: 'DONE', type: 'sql', code: 'select 1' },
        { name: 'END', type: 'end' },
      ],
    },
    validate: (v) => {
      // parseFields gives the JSON as text
      const problems = stepProblems(typeof v.steps === 'string' ? JSON.parse(v.steps) : v.steps);
      return problems.length ? problems.join(' ') : null;
    },
    beforeSave: workflowBeforeSave,
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', group: 'Identification', help: "Application SQL starts it with meta.start_workflow('NAME', :P1_ID, '{\"AMOUNT\": 100}')." },
      { name: 'title', label: 'Title', kind: 'text', wide: true, group: 'Identification', help: '&VAR. is replaced by a variable given at the start (and &DETAIL_PK.), e.g. Onboarding of &NAME.' },
      { name: 'description', label: 'Description', kind: 'text', wide: true, group: 'Identification' },
      { name: 'admin_role', label: 'Administrator (role)', kind: 'text', group: 'Identification', help: 'Sees every instance, terminates them and retries a failed step.' },
      { name: 'steps', label: 'Steps (JSON)', kind: 'json', wide: true, group: 'Steps',
        help: '[{"name": "CHECK", "type": "switch", "cases": [{"when": ":AMOUNT::numeric > 1000", "next": "DIRECTOR"}], "otherwise": "MANAGER"}, {"name": "MANAGER", "type": "task", "task": "EXPENSE_APPROVAL", "owners": "select manager from staff where id = :DETAIL_PK::int", "next": {"approved": "PAY", "rejected": "END"}}, {"name": "PAY", "type": "sql", "code": "select expenses.pay(:DETAIL_PK::int) as paid_on"}, {"name": "PAUSE", "type": "wait", "for": "2 days"}, {"name": "END", "type": "end"}] · "next" is optional (the following step). Invoke API: {"name": "RATE", "type": "invoke_api", "source": "EXCHANGE", "params": {"currency": "&CURRENCY."}, "variables": {"RATE": "rates.EUR"}, "status_variable": "HTTP_STATUS", "timeout": 20} calls a REST data source (with its web credential), or {"url": "https://api.example.com/orders/&ORDER_ID.", "method": "POST", "credential": "SHOP_API", "body": "{\\"note\\": &NOTE.}", "response_variable": "ORDER"}; &VAR. is a variable; "variables" maps variables to JSON paths in the response (without it, the first row\'s columns of the source); with "status_variable" an error status doesn\'t fail the step. Parallel branches: {"name": "SPLIT", "type": "parallel", "branches": ["BOOK", "NOTIFY"], "join": "BOTH"} runs the branches side by side until each reaches the join {"name": "BOTH", "type": "join", "wait_for": "all"} ("any": the first one, the others are cancelled). Binds: the variables, :DETAIL_PK, :WORKFLOW_ID, :INITIATOR, and after a task :TASK_OUTCOME and :TASK_APPROVER. Columns that sql steps return become variables.' },
    ],
  },
  task_definition: {
    table: 'meta.task_definition',
    scope: 'app',
    label: 'Task definition',
    plural: 'Task definitions',
    icon: 'check',
    summary: (d) => d.name,
    defaults: { type: 'approval', priority: 3, subject: 'Request &DETAIL_PK.' },
    validate: (v) => {
      if (v.due_in && !/^\s*\d+\s*(minute|hour|day|week|month)s?\s*$/i.test(String(v.due_in))) return 'Due in: a number and a unit, e.g. 2 days or 4 hours.';
      if (v.priority !== null && v.priority !== undefined && (Number(v.priority) < 1 || Number(v.priority) > 5)) return 'Priority: 1 (urgent) to 5 (low).';
      if (v.expiration && !v.due_in) return 'When overdue: set "Due in" first (a task without a due date is never overdue).';
      if (v.expiration === 'renew' && v.max_renewals !== null && v.max_renewals !== undefined && v.max_renewals !== '' && (Number(v.max_renewals) < 1 || Number(v.max_renewals) > 100)) return 'Maximum renewals: 1 to 100.';
      if (v.expiration === 'escalate' && !String(v.escalate_role ?? '').trim()) return 'Escalation role: the role that takes the task over.';
      // (123) custom outcomes, events and notifications (parseFields gives the JSON as text)
      const json = (x: unknown) => {
        const parsed = typeof x === 'string' ? (x.trim() ? JSON.parse(x) : null) : x;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) && !Object.keys(parsed).length ? null : parsed;
      };
      const problems = [...outcomeProblems(json(v.outcomes)), ...eventProblems(json(v.events)), ...notificationProblems(json(v.notifications))];
      return problems.length ? problems.join(' ') : null;
    },
    // (123) an empty JSON field is "none" (null), not {}
    beforeSave: async (v) => {
      for (const k of ['outcomes', 'events', 'notifications']) if (v[k] === '{}' || v[k] === '[]' || v[k] === '') v[k] = null;
      if (v.fail_recovery === '') v.fail_recovery = null;
    },
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', group: 'Identification', help: "Application SQL creates tasks with meta.create_task('NAME', :P1_ID, params, owners)." },
      { name: 'type', label: 'Type', kind: 'select', options: ['approval', 'action'], group: 'Identification', help: 'approval: Approve / Reject · action: Complete' },
      { name: 'subject', label: 'Subject', kind: 'text', wide: true, group: 'Identification', help: '&KEY. is replaced by the task parameter KEY (and &DETAIL_PK.), e.g. Expense claim of &NAME.: &AMOUNT.' },
      { name: 'owner_roles', label: 'Potential owners (roles)', kind: 'list', group: 'Participants', help: 'Users with one of these roles may act on the task, as may the users given to create_task.' },
      { name: 'admin_role', label: 'Business administrator (role)', kind: 'text', group: 'Participants', help: 'Sees all these tasks, delegates and cancels them.' },
      { name: 'initiator_can_complete', label: 'The person who requested it may complete it', kind: 'bool', group: 'Participants' },
      { name: 'priority', label: 'Priority (1 urgent – 5 low)', kind: 'int', group: 'Deadline' },
      { name: 'due_in', label: 'Due in', kind: 'text', group: 'Deadline', help: 'e.g. 2 days; overdue tasks are marked in the task list.' },
      { name: 'expiration', label: 'When overdue', kind: 'select', options: ['', 'expire', 'renew', 'escalate'], group: 'Deadline',
        help: 'Empty: the task stays open. expire: it ends as expired. renew: the due date moves on by "Due in" (up to the maximum renewals), then it expires. escalate: once, the escalation role becomes an owner, the priority 1 and the task unassigned with a new due date; overdue again, it expires. A workflow waiting for the task goes on with the outcome "expired".' },
      { name: 'max_renewals', label: 'Maximum renewals', kind: 'int', group: 'Deadline', help: 'For renew: 1 to 100 (default 3).' },
      { name: 'escalate_role', label: 'Escalation role', kind: 'text', group: 'Deadline', help: 'For escalate: the role (e.g. a manager role) whose members may then act on the task.' },
      { name: 'details_page', label: 'Details page', kind: 'page', group: 'Details', help: 'The subject links here, setting the item below to the task\'s record key.' },
      { name: 'details_item', label: 'Details item', kind: 'upper', group: 'Details', help: 'e.g. P7_ID' },
      { name: 'action_code', label: 'On completion (SQL)', kind: 'code', wide: true, group: 'Action',
        help: 'Runs as the application\'s role when the task is approved, rejected or completed, in the same transaction (an error undoes the decision). Binds: :TASK_ID, :DETAIL_PK, :OUTCOME (APPROVED, REJECTED, COMPLETED, or a custom outcome such as YES), :COMMENT, :APPROVER, :INITIATOR and the task parameters, e.g. select expenses.decide(:DETAIL_PK::int, :OUTCOME, :COMMENT)' },
      // (123) custom outcomes, events and notifications
      { name: 'outcomes', label: 'Outcomes (JSON)', kind: 'json', wide: true, group: 'Outcomes',
        help: 'Custom outcomes instead of Approve / Reject (or Complete): [{"name": "YES", "label": "Yes", "colour": "success"}, {"name": "NO", "label": "No", "colour": "danger"}, {"name": "UNDECIDED", "label": "Undecided", "colour": "warning"}] · colours: default, primary, success, danger, warning. The task list shows one button each; :OUTCOME is the name (YES); a workflow\'s task step names them in "next" ({"yes": "PAY", "no": "END"}) and a switch case in "outcome". Empty: the type\'s own outcomes.' },
      { name: 'events', label: 'Events (JSON)', kind: 'json', wide: true, group: 'Events',
        help: '[{"on": "complete", "type": "sql", "code": "select expenses.log(:TASK_ID::bigint, :OUTCOME)"}, {"on": "expire", "type": "mail", "to": "select email from staff where role = \'manager\'", "template": "TASK_EXPIRED"}, {"on": "fail", "type": "workflow", "workflow": "FIX_REQUEST", "vars": {"REASON": "&ERROR."}}] · on: complete, expire, fail (the completion SQL failed) · type: sql (as the application\'s role), mail (meta.send_mail_template with a "template", or "subject" and "body"; "to" is a SELECT returning addresses, or addresses), workflow (meta.start_workflow with the task\'s record key and parameters, plus "vars"). Binds and #NAME# placeholders: the task parameters, :TASK_ID, :DETAIL_PK, :SUBJECT, :OUTCOME, :APPROVER, :INITIATOR, :EVENT; for fail also :ERROR and :COMMENT. Complete and expire run right after the commit, in a transaction of their own; fail runs in the request.' },
      { name: 'fail_recovery', label: 'When the completion SQL fails', kind: 'select', options: ['', 'reopen', 'complete'], group: 'Events',
        help: 'reopen (the default): the decision is undone and the task stays open; the user sees the error. complete: the task is completed with the outcome, without the SQL\'s effect. The "fail" events run either way.' },
      { name: 'notifications', label: 'Notifications (JSON)', kind: 'json', wide: true, group: 'Events',
        help: 'E-mail templates (Shared Components → E-mail templates) sent by pgkiln itself: {"create": "TASK_CREATED", "complete": "TASK_DONE", "expire": "TASK_EXPIRED"} · create: to the potential owners (named users and the application\'s users with an owner role), complete: to the initiator, expire: to both; at the e-mail address of their account. Placeholders: #SUBJECT#, #TASK_ID#, #DETAIL_PK#, #OUTCOME#, #APPROVER#, #INITIATOR#, #EVENT# and the task parameters. The application needs a mail service.' },
    ],
  },
  template_component: TEMPLATE_COMPONENT_SPEC,
  web_credential: WEB_CREDENTIAL_SPEC,
  rest_source: REST_SOURCE_SPEC,
  data_load_def: DATA_LOAD_DEF_SPEC,
  // (104) report queries (APEX: Shared Components → Report Queries)
  report_query: {
    table: 'meta.report_query',
    scope: 'app',
    label: 'Report query',
    plural: 'Report queries',
    icon: 'file',
    summary: (q) => `${q.name} (${q.format})`,
    defaults: { format: 'pdf', query: 'select empno, ename, job from sales.staff order by ename' },
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', group: 'Identification', help: 'Pages download it with ?doc=NAME (a document template of that name wins); buttons with action "document" name it.' },
      { name: 'description', label: 'Description', kind: 'text', wide: true, group: 'Identification' },
      { name: 'query', label: 'Query (SQL)', kind: 'code', wide: true, group: 'Source', help: 'A SELECT with :ITEM binds (the page\'s session state), run as the application\'s role. Its columns\' names are the headings.' },
      { name: 'format', label: 'Output format', kind: 'select', options: ['pdf', 'xlsx', 'csv', 'json', 'xml', 'html'], group: 'Output' },
      { name: 'layout', label: 'Report layout', kind: 'upper', group: 'Output', help: 'PDF: paper, margins, font size, colours, logo and footer (Shared Components → Report layouts). Empty: the default layout.' },
      { name: 'file_name', label: 'File name', kind: 'text', group: 'Output', help: 'Without extension, e.g. staff-&P3_DEPTNO. Empty: the name in lower case.' },
      { name: 'title', label: 'Title', kind: 'text', group: 'Output', help: 'Of a PDF or HTML file (&ITEM. allowed). Empty: the description or the name.' },
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
      { name: 'comments', label: 'Comments', kind: 'textarea', wide: true, group: 'Comments' },
    ],
  },
  document_template: {
    table: 'meta.document_template',
    scope: 'app',
    label: 'Document template',
    plural: 'Document templates',
    icon: 'file',
    summary: (d) => d.name,
    defaults: {
      query: "select current_date as today, 'Example' as title",
      template: '<h1>{{title}}</h1>\n<p>Prepared for {{APP_USER}} on {{today|date}}.</p>\n<table>\n  <tr><th width="40%">Item</th><td align="right">{{@index}}</td></tr>\n</table>',
    },
    validate: (v) => templateProblem(String(v.template ?? '')),
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', group: 'Identification', help: 'Pages download it with ?doc=NAME; buttons with action "document".' },
      { name: 'description', label: 'Title', kind: 'text', wide: true, group: 'Identification', help: 'The PDF title (and &REPORT_TITLE. in the layout footer).' },
      { name: 'query', label: 'Data (SQL)', kind: 'code', wide: true, group: 'Data',
        help: 'A SELECT with :ITEM binds. The first row\'s columns are {{column}}; all rows are {{#rows}}…{{/rows}}; json columns (json_agg(…)) are lists for {{#name}}…{{/name}}. Built in: APP_USER, APP_NAME, TODAY, NOW.' },
      { name: 'template', label: 'Template (HTML)', kind: 'code', wide: true, group: 'Template',
        help: 'h1–h4, p, b, i, u, small, br, ul/ol/li, hr, table/tr/th/td (width="30%", align, colspan, class="plain"), img src="logo", class="page-break", align="right|center", class="muted". Tags: {{name}}, {{amount|number:2}}, {{date|date}}, {{#list}}…{{/list}}, {{^list}}none{{/list}}, {{@index}}. Values are always escaped.' },
      { name: 'layout', label: 'Report layout', kind: 'upper', group: 'Output', help: 'Paper, margins, font size, colours, logo and footer (Shared Components → Report layouts). Empty: the default layout.' },
      { name: 'filename', label: 'File name', kind: 'text', group: 'Output', help: 'e.g. invoice-&P5_ID. (".pdf" is added). Empty: the name.' },
      { name: 'authz', label: 'Authorization', kind: 'authz', group: 'Security', help: AUTHZ_HELP },
    ],
  },
  // (080) search configurations: what a search region searches
  search_config: {
    table: 'meta.search_config',
    scope: 'app',
    label: 'Search configuration',
    plural: 'Search configurations',
    icon: 'search',
    summary: (c) => `${c.name} (${c.source_type})`,
    defaults: { source_type: 'table', search_type: 'standard', seq: 10, max_results: 10, searchable_columns: [], did_you_mean: false, distance: 'cosine' },
    validate: (v) => searchConfigProblems(v as never).join(' ') || null,
    // (135) empty means: built from the searchable columns / the application language's configuration
    beforeSave: async (v) => {
      for (const k of ['fts_vector', 'fts_config'] as const) if (typeof v[k] === 'string' && !(v[k] as string).trim()) v[k] = null;
      if (typeof v.fts_config === 'string') v.fts_config = v.fts_config.trim().toLowerCase();
      // (136) vector and hybrid search
      for (const k of ['vector_column', 'key_column'] as const) if (typeof v[k] === 'string') v[k] = (v[k] as string).trim() || null;
      if (typeof v.vector_provider === 'string') v.vector_provider = v.vector_provider.trim().toUpperCase() || null;
      if (typeof v.min_similarity === 'string') {
        const t = v.min_similarity.trim().replace(',', '.');
        if (t && !Number.isFinite(Number(t))) throw new Error('Minimum similarity must be a number from -1 to 1.');
        v.min_similarity = t ? Number(t) : null;
      }
    },
    fields: [
      { name: 'name', label: 'Name (static ID)', kind: 'upper', group: 'Identification', help: 'e.g. CUSTOMERS; a search region names it in {"configs": ["CUSTOMERS"]}.' },
      { name: 'label', label: 'Label', kind: 'text', group: 'Identification', help: 'The heading of its results, e.g. Customers.' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Identification', help: 'The order of the groups of results.' },
      { name: 'source_type', label: 'Source type', kind: 'select', options: ['table', 'sql', 'list'], group: 'Source',
        help: 'table: a table or view · sql: a SELECT (:ITEM binds allowed) · list: the entries of a list (Shared Components → Lists) the user may see.' },
      { name: 'source', label: 'Source', kind: 'code', wide: true, group: 'Source', help: 'table: sales.customers · sql: select id, name, city from sales.customers where active · list: the list\'s name.' },
      { name: 'searchable_columns', label: 'Searchable columns', kind: 'list', group: 'Source',
        help: 'Comma-separated columns the search text is looked for in (each word must be found in one of them). Empty: the title, subtitle and description columns.' },
      { name: 'search_type', label: 'Search type', kind: 'select', options: ['standard', 'fulltext', 'vector', 'hybrid'], group: 'Search',
        help: 'standard: each word anywhere in one of the searchable columns (case-insensitive) · fulltext: PostgreSQL full-text search: stemmed words ("running" finds "run"), "quoted phrases", or, -word; the best match first, the matched words highlighted (table, sql) · vector: by meaning: the rows whose embedding is nearest to the search text\'s (pgvector) · hybrid: full-text and vector together (reciprocal rank fusion).' },
      { name: 'fts_vector', label: 'tsvector column or expression', kind: 'code', wide: true, group: 'Search',
        help: 'fulltext: a tsvector column of the source (e.g. search_vector, with a GIN index: SQL Workshop › Table Properties › Add full-text search), or an expression, e.g. to_tsvector(\'english\', title || \' \' || body). Empty: to_tsvector over the searchable columns (no index can help).' },
      { name: 'fts_config', label: 'Text search configuration', kind: 'text', group: 'Search',
        help: 'fulltext: english, dutch, german, french, simple … (pg_ts_config); the same one the tsvector was made with. Empty: the application\'s primary language\'s, else simple.' },
      { name: 'did_you_mean', label: 'Did you mean', kind: 'bool', group: 'Search',
        help: 'With the pg_trgm extension installed: when nothing is found, suggest the closest words from the searched columns (reads up to 10,000 rows). Without pg_trgm nothing is suggested.' },
      { name: 'vector_provider', label: 'Vector provider', kind: 'upper', group: 'Vector search',
        help: 'vector, hybrid: the static ID of a vector provider (Shared Components → Vector providers) that embeds the search text, the same one that embedded the rows.' },
      { name: 'vector_column', label: 'Vector column', kind: 'text', group: 'Vector search',
        help: 'vector, hybrid: the source\'s vector(n) column, e.g. embedding (SQL Workshop › Table Properties › Add vector column adds it, with an HNSW index, and keeps it current); n must be the provider\'s dimensions.' },
      { name: 'key_column', label: 'Key column', kind: 'text', group: 'Vector search',
        help: 'hybrid: the primary key (e.g. id) that matches the full-text and the vector results. The full-text side uses the tsvector and text search configuration above.' },
      { name: 'distance', label: 'Distance', kind: 'select', options: ['cosine', 'l2', 'inner_product'], group: 'Vector search',
        help: 'cosine (most embedding models), l2 (Euclidean) or inner_product; the HNSW index must use the same (vector_cosine_ops, vector_l2_ops, vector_ip_ops).' },
      { name: 'min_similarity', label: 'Minimum similarity', kind: 'text', group: 'Vector search',
        help: 'vector, hybrid: leave out rows less similar than this (cosine: 1 − distance, e.g. 0.3; inner product: the product; l2: 1 / (1 + distance)). Empty: the nearest rows, however far.' },
      { name: 'title_column', label: 'Title column', kind: 'text', group: 'Result', help: 'Required (table, sql); results are ordered by it.' },
      { name: 'subtitle_column', label: 'Subtitle column', kind: 'text', group: 'Result' },
      { name: 'description_column', label: 'Description column', kind: 'text', group: 'Result' },
      { name: 'badge_column', label: 'Badge column', kind: 'text', group: 'Result' },
      { name: 'icon', label: 'Icon', kind: 'text', group: 'Result', help: 'An icon name (e.g. user), or #COLUMN# for a column that holds icon names.' },
      { name: 'link', label: 'Link', kind: 'json', wide: true, group: 'Result', help: 'Where a result goes: {"page": 3, "items": {"P3_ID": "#ID#"}} (#COLUMN# is the row\'s value). Empty: no link.' },
      { name: 'max_results', label: 'Maximum results', kind: 'int', group: 'Result', help: '1–100 (default 10).' },
      buildOption('Result'),
    ],
  },
  // (081) e-mail templates: meta.send_mail_template and the send_email process fill them
  email_template: {
    table: 'meta.email_template',
    scope: 'app',
    label: 'E-mail template',
    plural: 'E-mail templates',
    icon: 'send',
    summary: (t) => t.name,
    defaults: { subject: 'Order #ORDER_ID# shipped', html_body: '<p>Dear #NAME#,</p>\n<p>Your order #ORDER_ID# is on its way.</p>', text_body: 'Dear #NAME#,\n\nYour order #ORDER_ID# is on its way.' },
    validate: (v) => (typeof v.subject !== 'string' || !v.subject.trim() || /[\r\n]/.test(v.subject) ? 'The subject is required, on one line.' : !v.html_body && !v.text_body ? 'Write an HTML or a plain text body (or both).' : null),
    fields: [
      { name: 'name', label: 'Name (static ID)', kind: 'upper', help: 'e.g. ORDER_SHIPPED: meta.send_mail_template(\'ORDER_SHIPPED\', …) and the Send e-mail process name it.' },
      { name: 'subject', label: 'Subject', kind: 'text', wide: true, help: 'One line; #PLACEHOLDERS# are filled in.' },
      { name: 'html_body', label: 'HTML body', kind: 'code', wide: true,
        help: '#NAME# is the value, HTML-escaped; #NAME!RAW# the value as it is (trusted HTML only). Mail clients ignore most CSS: keep it simple (tables, inline formatting).' },
      { name: 'text_body', label: 'Plain text body', kind: 'textarea', wide: true, help: 'For mail clients that show no HTML. #NAME# is the value as it is.' },
    ],
  },
  // (086) application settings: meta.get_app_setting / meta.set_app_setting
  app_setting: {
    table: 'meta.app_setting',
    scope: 'app',
    label: 'Application setting',
    plural: 'Application settings',
    icon: 'settings',
    summary: (x) => x.name,
    defaults: { keep_on_upgrade: true },
    // no valid values: any value (null, not an empty list)
    beforeSave: async (v) => {
      if (Array.isArray(v.valid_values) && !v.valid_values.length) v.valid_values = null;
    },
    validate: (v) =>
      v.required && !String(v.value ?? '').trim()
        ? 'A required setting needs a value.'
        : v.value && Array.isArray(v.valid_values) && v.valid_values.length && !v.valid_values.includes(v.value)
          ? `The value is one of the valid values: ${v.valid_values.join(', ')}.`
          : null,
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', help: 'e.g. SUPPORT_EMAIL: meta.get_app_setting(\'SUPPORT_EMAIL\') reads it, meta.set_app_setting(\'SUPPORT_EMAIL\', …) changes it.' },
      { name: 'value', label: 'Value', kind: 'text', wide: true },
      { name: 'description', label: 'Description', kind: 'text', wide: true },
      { name: 'valid_values', label: 'Valid values', kind: 'list', help: 'Comma-separated; empty: any value.' },
      { name: 'required', label: 'Value required', kind: 'bool' },
      { name: 'keep_on_upgrade', label: 'Keep the installed value on upgrade', kind: 'bool', help: 'An import over this application keeps the value set here (on), or takes the value from the file (off).' },
    ],
  },
  // (086) dynamic translations: meta.lang(text)
  dynamic_translation: {
    table: 'meta.dynamic_translation',
    scope: 'app',
    label: 'Dynamic translation',
    plural: 'Dynamic translations',
    icon: 'file',
    summary: (x) => `${x.language}: ${x.source}`,
    validate: (v) => (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(String(v.language ?? '')) ? 'Language: a code such as nl, de or pt-BR.' : null),
    fields: [
      { name: 'language', label: 'Language', kind: 'text', help: 'e.g. nl, de, pt-BR' },
      { name: 'source', label: 'Text (as stored)', kind: 'text', wide: true, help: 'The value as the table holds it, e.g. Sales; select meta.lang(dname) from hr.dept shows the translation.' },
      { name: 'target', label: 'Translation', kind: 'text', wide: true },
    ],
  },
  report_layout: {
    table: 'meta.report_layout',
    scope: 'app',
    label: 'Report layout',
    plural: 'Report layouts',
    icon: 'printer',
    summary: (l) => l.name,
    defaults: { paper: 'A4', orientation: 'auto', font_size: 8.5, margin_mm: 13, show_filters: true, heading_color: '#e8ecf2', stripe_color: '#f6f7f9', text_color: '#111111', logo_width_mm: 30 },
    fields: [
      { name: 'name', label: 'Name', kind: 'upper', group: 'Identification', help: 'Reports use it in their settings: {"pdf": {"layout": "NAME"}}' },
      { name: 'is_default', label: 'Default for reports that name no layout', kind: 'bool', group: 'Identification' },
      { name: 'paper', label: 'Paper size', kind: 'select', options: ['A4', 'A3', 'A5', 'LETTER', 'LEGAL'], group: 'Page' },
      { name: 'orientation', label: 'Orientation', kind: 'select', options: ['auto', 'portrait', 'landscape'], group: 'Page', help: 'auto: landscape when the columns do not fit upright' },
      { name: 'font_size', label: 'Font size (pt)', kind: 'text', group: 'Page', help: '5 to 16, e.g. 8.5' },
      { name: 'margin_mm', label: 'Margins (mm)', kind: 'int', group: 'Page' },
      { name: 'full_width', label: 'Stretch the table to the page width', kind: 'bool', group: 'Page' },
      { name: 'title', label: 'Title', kind: 'text', wide: true, group: 'Texts', help: 'Empty: the report title. Substitutions: &REPORT_TITLE. &APP_NAME. &APP_USER. &DATE. &TIMESTAMP. &P1_ITEM. &APP_TEXT$NAME.' },
      { name: 'header', label: 'Header (under the title)', kind: 'textarea', wide: true, group: 'Texts', help: 'Empty: application, time and user. Several lines are allowed.' },
      { name: 'footer', label: 'Footer (bottom left of every page)', kind: 'text', wide: true, group: 'Texts', help: 'Empty: the title. Page numbers are always at the bottom right.' },
      { name: 'show_filters', label: 'Show the filters and search the user applied', kind: 'bool', group: 'Texts' },
      { name: 'heading_color', label: 'Column heading background', kind: 'color', group: 'Colors' },
      { name: 'stripe_color', label: 'Stripe every other row', kind: 'text', group: 'Colors', help: '#rrggbb; empty = no stripes' },
      { name: 'text_color', label: 'Text', kind: 'color', group: 'Colors' },
      { name: 'logo_width_mm', label: 'Logo width (mm)', kind: 'int', group: 'Logo', help: 'Upload the logo (PNG or JPEG) below, after saving.' },
    ],
  },
  automation: {
    table: 'meta.automation',
    scope: 'app',
    label: 'Automation',
    plural: 'Automations',
    icon: 'clock',
    summary: (a) => a.name,
    defaults: { enabled: true, schedule: '0 7 * * 1-5', time_zone: 'UTC', timeout_s: 300, error_handling: 'stop' },
    validate: (v) => (v.schedule ? scheduleProblem(String(v.schedule), String(v.time_zone ?? 'UTC')) : 'Enter a schedule.'),
    fields: [
      { name: 'name', label: 'Name', kind: 'text', group: 'Identification', help: 'Application code runs it with meta.run_automation(\'<name>\').' },
      { name: 'description', label: 'Description', kind: 'text', wide: true, group: 'Identification' },
      { name: 'enabled', label: 'Enabled (runs on its schedule)', kind: 'bool', group: 'Identification' },
      { name: 'schedule', label: 'Schedule (cron)', kind: 'text', group: 'Schedule',
        help: 'minute hour day-of-month month day-of-week, e.g. 0 7 * * 1-5 (07:00 on weekdays), */15 * * * * (every 15 minutes), 0 2 1 * * (02:00 on the 1st); or @hourly, @daily, @weekly, @monthly' },
      { name: 'time_zone', label: 'Time zone', kind: 'text', group: 'Schedule', help: 'IANA name, e.g. Europe/Amsterdam or UTC' },
      { name: 'query', label: 'For each row of (optional)', kind: 'code', wide: true, group: 'Execution',
        help: 'A SELECT; the actions then run once per row with its columns as binds, e.g. select id, owner from sales.orders where status = \'OPEN\' → :ID, :OWNER. Empty: the actions run once.' },
      { name: 'error_handling', label: 'Error handling', kind: 'select', options: ['stop', 'skip', 'disable'], group: 'Execution',
        help: 'stop: an error rolls the whole run back · skip: a failing row is rolled back and recorded in the run history, the other rows go on (needs a query) · disable: like stop, and the automation is switched off.' },
      { name: 'roles', label: 'Roles', kind: 'list', group: 'Execution', help: 'Comma separated; what meta.has_role() returns true for while it runs.' },
      { name: 'timeout_s', label: 'Timeout (seconds)', kind: 'int', group: 'Execution', help: 'Of a scheduled run or Run now (a run from SQL has the caller\'s statement timeout).' },
    ],
  },
  automation_action: {
    table: 'meta.automation_action',
    scope: 'app',
    label: 'Automation action',
    plural: 'Automation actions',
    icon: 'play',
    summary: (a) => `${a.automation_name}: ${a.name}`,
    defaults: { seq: 10 },
    validate: (v) => (!v.automation_name ? 'Choose the automation.' : !v.name ? 'Enter a name.' : !v.code ? 'Enter the code to run.' : null),
    fields: [
      { name: 'automation_name', label: 'Automation', kind: 'automation_name', group: 'Action' },
      { name: 'name', label: 'Name', kind: 'text', group: 'Action' },
      { name: 'seq', label: 'Sequence', kind: 'int', group: 'Action', help: 'Actions run in this order, all in the run\'s transaction.' },
      { name: 'code', label: 'Code (SQL or PL/pgSQL)', kind: 'code', wide: true, group: 'Action',
        help: 'Runs as the application\'s database role. Binds: :APP_ID, :APP_ALIAS, :APP_USER (automation:<name>), :AUTOMATION_NAME, and the row\'s columns (not inside $$ … $$ blocks: pass them to a function instead).' },
      { name: 'condition', label: 'Server-side condition (SQL)', kind: 'code', wide: true, group: 'Condition',
        help: 'Optional boolean expression; the action runs only when it is true, e.g. :DAYS_OPEN::int > 7 (the row\'s columns are binds).' },
    ],
  },
};

export const ICON_OPTIONS = ['', ...ICONS];

/** Convert a submitted form into typed column values; throws on bad input. */
export function parseFields(spec: ComponentSpec, body: Record<string, string | undefined>) {
  const values: Record<string, unknown> = {};
  // (sprint 230) fields kept in the config: not when the config itself is posted (Utilities → Show as JSON)
  const configPosted = typeof body.config === 'string';
  for (const f of spec.fields) {
    if (f.virtual || (f.config && configPosted)) continue;
    // a repeated field (checkboxes) arrives as an array: only 'options' fields read it as one
    const sent = body[f.name] as unknown;
    // (sprint 202) a field the form doesn't show keeps its stored value (an insert takes the column's default)
    if (f.hidden && sent === undefined) continue;
    const raw = Array.isArray(sent) ? (f.kind === 'options' ? undefined : String(sent[0] ?? '')) : (sent as string | undefined);
    const v = raw === undefined || raw.trim() === '' ? '' : raw;
    switch (f.kind) {
      case 'bool':
        values[f.name] = raw === 'true';
        break;
      case 'int':
      case 'region':
      case 'page':
      case 'nav':
      case 'list_parent':
        values[f.name] = v === '' ? null : Number.parseInt(v, 10);
        if (Number.isNaN(values[f.name])) throw new Error(`${f.label} must be a number`);
        break;
      case 'json':
        try {
          values[f.name] = JSON.stringify(v === '' ? {} : JSON.parse(v));
        } catch {
          throw new Error(`${f.label} is not valid JSON`);
        }
        break;
      case 'list':
        values[f.name] = [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))];
        break;
      case 'options': {
        // a repeated form field arrives as an array; only values of the fixed list are kept
        const sent = ([] as unknown[]).concat((body as Record<string, unknown>)[f.name] ?? []);
        values[f.name] = (f.choices ?? []).map((c) => c.cls).filter((c) => sent.includes(c));
        break;
      }
      case 'upper':
      case 'authz':
      case 'build_option':
      case 'rest_source':
      case 'list_name':
        values[f.name] = v === '' ? null : v.trim().toUpperCase();
        break;
      case 'automation_name':
        values[f.name] = v === '' ? null : v.trim();
        break;
      case 'icon': {
        // (0.31) the picker's "any icon" field (a Lucide name, Font APEX name, modifiers) wins over the grid
        const custom = String(body[`${f.name}__custom`] ?? '').trim().replace(/\s+/g, ' ');
        if (custom && !isIcon(custom)) throw new Error(`${f.label}: there is no icon "${custom.split(' ')[0]}" (see the icon picker)`);
        values[f.name] = custom ? custom.slice(0, 100) : v === '' ? null : v;
        break;
      }
      case 'secret':
        // not trimmed: a secret is what was typed
        values[f.name] = raw ? raw : null;
        break;
      default:
        values[f.name] = v === '' ? null : v;
    }
    // (sprint 230) a config key: collected under __config (saveComponent merges it into the config)
    if (f.config) {
      ((values.__config ??= {}) as Record<string, unknown>)[f.name] = values[f.name];
      delete values[f.name];
    }
  }
  return values;
}
