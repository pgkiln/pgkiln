# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed
- The website and user guide moved to [pgkiln.nickquispel.nl](https://pgkiln.nickquispel.nl); the builder's help links,
  the README and the default geocoding user agent point there.

## [0.137.0] - 2026-12-14

### Fixed
- A read-only item has no field, so `pgkiln.getValue` returned an empty value for it and a dynamic action's client-side
  condition on it never held: a field shown "when Type is Project" stayed hidden on a read-only form. The display
  carries the item's value now (`data-value`; a password's never), `getValue` reads it and `setValue` updates it.

## [0.136.0] - 2026-12-12

### Added
- **Document templates from REST handlers** (sprint 274, migration 215): an `sql` or `plpgsql` handler's
  `meta.document_pdf` mail attachments are drawn when the handler ends, as after a page's process. New
  `meta.document_call(template, items, function, key)` draws the PDF and hands it to the application's own
  `function(key text, content bytea, filename text)` in the same transaction, as the application's role: attach it
  to a mail and keep a copy in one go, where a handler has no session for `meta.document_temp_file` (pages too).
  Only the application's own functions with exactly those arguments; the server checks the registration again when
  it calls. The HR example's `POST /a/hr/rest/v1/employees/:empno/record`
  ([chapter 13](docs/guide/13-rest-api.md#documents-and-mail-from-a-handler)).

### Fixed
- A file item with several files listed them by their key as text, so a key with a digit more (100000) came before
  99999; they are in key order again.

## [0.135.0] - 2026-12-12

### Added
- **Native clients: sign-in for phone and single-page apps** (sprint 273, migration 214): OAuth 2.1 authorization
  code with PKCE (RFC 7636, RFC 8252). `/a/<alias>/oauth/authorize` signs the user in through the application (every
  sign-in method and the second step), asks *Allow …?* and sends a one-time code to a registered redirect URI;
  `/oauth/token` exchanges it (`grant_type=authorization_code`) for an access token and a refresh token that rotates
  (`grant_type=refresh_token`, a replaced one used again ends the sign-in); `/oauth/revoke` signs out (RFC 7009).
  REST modules and AutoREST check the sign-in at every request, so **REST API → App sign-in → Sign out all devices**,
  `meta.oauth_revoke_grants()` and revoking the client apply at once. Clients in the builder or with
  `meta.oauth_create_native_client()`; the HR example's `hr-mobile`
  ([chapter 13](docs/guide/13-rest-api.md#native-clients-authorization-code-with-pkce)).

### Changed
- **The REST API page has tabs**: *Which one do I need?* explains who each way in is for, and **Data API**,
  **Developer tokens**, **Server clients** and **App sign-in** each get a tab (reopened when you come back; a
  link to `#<tab id>` opens one; builder tabs generally now follow such links).

## [0.134.0] - 2026-12-04

### Added
- **An application's database scripts** (sprint 271, migration 213): `pgkiln scripts <alias> <dir>` lists the
  application's own scripts (`db/NNN_*.sql` in its repository) as ran, pending or changed on this database
  (`meta.app_script`); `--run` runs the pending ones in order, each in a transaction with its record, stopping at
  the first that fails; `--baseline` records them as run without running them. `pgkiln import <repo>/app` warns
  about scripts in `<repo>/db` that did not run here. A changed script that ran is reported, never run again.
- **`pgkiln deploy <repo>`** (sprint 272): a repository's application in one step: the pending scripts of
  `<repo>/db`, then `import <repo>/app --replace --check`; a failing script stops it before the import, and the
  backup of the replaced version notes the git commit (`deploy of 1a2b3c4`). `--dry-run` lists the scripts and
  checks the import, changing nothing.

## [0.133.0] - 2026-12-04

### Added
- **PDF viewer region** (sprint 270, migration 212): region type `pdf` shows a PDF of the application in the page,
  its pages drawn by pdf.js (bundled in `public/vendor/pdfjs/`, Apache-2.0; no CDN) onto canvases fitted to the
  width, with zoom and a link to open the file. It works on phones, whose browsers show no PDF inside a page (an
  `<iframe>` of a PDF stays empty or is blocked on Android). Source: a path on this server with `&ITEM.`
  substitutions, or a `SELECT` returning one (`meta.page_url(…)`); `{"height": 600}`. Only addresses on this server;
  pdf.js runs no scripts of the PDF; the page may compile WebAssembly for pdf.js's image decoders. HR part 129: page 3
  shows the employee's newest PDF.

## [0.132.0] - 2026-12-04

### Added
- **Downloads of files kept in object storage** (sprint 269, no migration): a `download` process with
  `{"stored_item": "P5_FILE", "key_column": "stored_key"}` fetches each row whose content is null by its key from that
  file item's store (S3, OneDrive / SharePoint) when the file is downloaded, so such files need not be copied into the
  database. Rows from the database and from the store can be mixed; the key must lie in the store, as for the item's
  own downloads.
- **Document templates that draw on an existing PDF** (sprint 268, no migration): a top-level
  `<pdf src="data:application/pdf;base64,{{pdf}}">` (or `src="stored:ITEM:key"`) keeps that PDF's pages and draws each
  `<stamp page="2" x="70mm" y="250mm" width="60mm">` inside it on its page (`page="last"`: the last page, `page="all"`: every page; `bottom` instead of `y` counts from the page's bottom edge), x and y from the
  page's top left. A stamp holds anything a template draws (text with `style`, images such as a signature's PNG,
  tables), so a signed form, a filled-in official PDF or a COPY mark works with `?doc=`, document buttons,
  `meta.document_pdf` and `meta.document_temp_file`. At most 10 MB; an unreadable or encrypted PDF, or a page it
  doesn't have, is a template error. HR part 128: *Stamped copy* on the employee form (page 3). New dependency:
  **pdf-lib** (MIT) on the server.

### Fixed
- Document templates: text smaller than the layout's size (`style="font-size: 8pt"` on a row, cell or `div`) was
  measured at the layout's size, so a table row grew as if its text wrapped at that size (sprint 268).

## [0.131.0] - 2026-12-02

### Security
- Dependency updates for six advisories reported by `npm audit` (one low, five moderate): **nodemailer** 10.6.2
  (address parser could add recipients a header does not name; slow SMTP AUTH regex), **yaml** 2.9.1 (stack overflow
  on deeply nested collections), **fastify** 5.12.8 (header validation bypass), and transitive **fast-uri**, **glob**
  and **minimatch**. The package's minimum versions of nodemailer, yaml and fastify are raised to the fixed releases.
  Other dependencies take their latest compatible minor and patch releases.

### Changed
- Node.js 22 or later is required (`engines`); Node.js 20 is past end of life.
- **@anthropic-ai/sdk 1.x** (from 0.131): Claude requests use API version `2026-10-21`. pgkiln sends no
  sampling parameters, so requests are unchanged; the key still goes in the `X-Api-Key` header (SDK 1.x would
  send `Authorization: Bearer`), so a gateway behind a Claude service's base URL keeps working.
- **@fastify/static 11**: files under `public/` whose name starts with a dot are no longer served (there are none).
- **pdfkit 0.21** (bug fixes in text wrapping, gradients and standard-font spaces) and **zxing-wasm 3.1.8**.

## [0.130.0] - 2026-12-01

### Added
- **Document templates laid out like a hand-placed form** (sprint 267): a `<header>` and `<footer>` drawn on every
  page with `&PAGE.` and `&PAGES.` (the footer replaces the layout's footer and page label); `style="…"` with
  `font-size`, `color`, `background-color`, `border` / `border-top` / `border-bottom`, `margin-top` /
  `margin-bottom`, and `height` / `padding` on table rows and cells; `<colgroup><col width>`; `border="1"` for a
  line around every cell; `class="keep"` to keep a table on one page; an `<img>` with both `width` and `height` at
  exactly that size. Found redrawing the jsPDF forms of a migrated Appsmith application. HR part 127: the
  `EMPLOYEE_FORM` template.

## [0.129.0] - 2026-11-30

### Added
- **Three new tutorials** in the user guide and on the website: hiding, greying out and locking with conditions
  (chapter 21), buttons and pages per role (chapter 22) and PDF layouts and documents (chapter 23), each built on the
  Tasks app of chapter 10. The website's sidebar has a *Tutorials* group.

### Changed
- **Page Designer: a property's help is a tooltip.** Pointing at a property no longer unfolds its help under the field;
  a **?** next to the label shows it (hover, focus, or click to keep it open; Esc closes it). Long help reads better
  there and in the Help pane: a JSON example is pretty printed, a catalogue such as the condition types is a list.
- Property help and the CLI's usage text no longer mention internal sprint numbers.

### Fixed
- **Page Designer:** a second click on a list's label closes the list it opened, instead of opening it again.

## [0.128.0] - 2026-11-30

### Added
- **A button among the region's items** (sprint 266, migration 211; APEX: Button Position *Body*): button position
  `body` shows the button among the region's items in sequence order, level with the fields on its row (a date with
  *Save*, a filter field with *Clear filters* in a report's toolbar). Found comparing the migrated Appsmith
  applications. HR part 126: page 37 *Request leave* after Reason.

## [0.127.0] - 2026-11-30

### Fixed
- **Link buttons as affected items** (sprint 265): a `redirect` or `document` button rendered as a link had no
  `data-button`, so `enable` / `disable` / `show` / `hide` with the button in `affected_items` didn't find it and a
  `click` dynamic action didn't fire on it. Link buttons now carry it like submit buttons. HR part 125: page 3 greys
  Print while the employee's name is empty.

## [0.126.0] - 2026-11-28

### Added
- **A button grey until the fields it needs are filled in** (sprint 264, migration 210): the dynamic action condition
  `all_not_null` holds when every trigger item has a value, and `show` / `hide` / `enable` / `disable` act on buttons
  named in `affected_items` (Appsmith's `isDisabled` on a button; found comparing the migrated Appsmith applications).
  HR part 124: page 37 *Request leave* once both days are filled in.

## [0.125.0] - 2026-11-28

### Added
- **Help as a tooltip of a `?` after the label** (sprint 263): item attribute `help_icon: true` shows the item's help text
  while the pointer is on the label or the field has focus, instead of under the field (Appsmith's label tooltip; found
  comparing the migrated Appsmith applications a fifth time). Escape hides it. HR part 123: page 3.

## [0.124.0] - 2026-11-28

### Fixed
- **Date-time items** (sprint 262, review of sprint 261): one value from a dynamic action or an Ajax call in a date
  format with a `T` or a space (`DD-MON-YYYY`) is read again (only a time at the end is split off); what can't be read
  is an error on the item instead of a database error; `pgkiln.getValue` returns `YYYY-MM-DDTHH:MI` and `setValue`
  shows the date in the format; a format mask with a quoted `"T"` gives the date field its date part only; the time
  field has the item's `aria-*` attributes.
- **Link columns with `else: "text"`** (sprint 262): users who may not open the link's page see the label as text
  instead of no column. HR part 122: page 66 (and its row menu as a primary button "Options").
- **A rating required for some buttons only** (`required_when`) can be cleared again; **a file button** no longer
  says "No file" next to a stored file.

## [0.123.0] - 2026-11-27

### Added
- **Date-time items in the application's date format** (sprint 261): the date with pgkiln's date picker and the time
  (`HH:MI`) in a field of its own, instead of the browser's date-time field (`mm/dd/yyyy` and a 12-hour clock in US
  English browsers). Found comparing two migrated Appsmith applications (Jira PGKIL-12).
- **A file item as a button** (sprint 261): attribute `button` (`true` or a label) shows a button in the application's
  style with the chosen files' names, instead of the browser's own file field; the drop zone stays.
- **Read-only items as greyed fields** (sprint 261): item template option `to-readonly-field` keeps the field's box and
  shows its placeholder or empty choice when there is no value (as Appsmith's and APEX's disabled items).
- **Required for some buttons only** (sprint 261): attribute `required_when` (`["SEND"]`): a draft is saved half filled
  in and checked when it is sent; the `*` shows always.
- **Link columns with text where the link doesn't show** (sprint 261): link column attribute `else: "text"`; a report's
  row menu with a label of its own (`row_actions.label`, `style: "hot"`). HR part 121: pages 3, 24 and 37.

## [0.122.0] - 2026-11-27

### Added
- **A link column between the report's own columns** (sprint 260): link column attribute `after` names the column it
  follows, e.g. a quantity button between an order line's name and its unit (found comparing a migrated Appsmith
  application, Jira PGKIL-11). HR part 120: page 66.

## [0.121.0] - 2026-11-27

### Added
- **Items in rows and columns** (sprint 258): item attributes `column_span` (1–12) and `new_row` place items in the
  region's 12 columns, e.g. a checklist with a choice and a remark on each row (APEX: Column Span, Start New Row; found
  comparing a migrated Appsmith application). Phones keep one item per row; the APEX importer maps both. HR part 118:
  page 24.
- **Button positions Top of Region and Bottom of Region** (sprint 259; APEX: the same): a region button in its body, above
  or under the content; with the template option Full width a bar over the whole width (migration 209).
- **A report row that opens its record** (sprint 259): attribute `row_link` makes a click anywhere on a row follow its link.
- **Highlight colours of the developer's own** (sprint 259): a developer highlight's `color` may be `#rrggbb`.
- **CSS classes on buttons** (sprint 259; APEX: Appearance → CSS Classes): class names of the developer's own (migration 209).
- **Rich text keeps colours and alignment** (sprint 259): text and background colours and text alignment from the editor
  (shown as page CSS classes; the Content-Security-Policy allows no style attributes).
- **Item defaults from SQL** (sprint 259; APEX: Default Type SQL Query): attribute `default_sql`, run as the application's
  role. Found comparing two migrated Appsmith applications page by page; HR part 119: pages 6 and 37.

## [0.120.0] - 2026-11-25

### Added
- **Highlights the developer sets** (sprint 257): an interactive report's `highlights` attribute colours rows, or with
  `"scope": "cell"` one column's cell, that match a condition, always on (APEX: the primary report's highlights;
  Appsmith's cell colours). Operators and colours from the users' highlight lists; the column must be one of the
  query's; the value is a literal. HR part 117: page 6.

### Fixed
- A read-only date or date-time item showed its raw value (`2026-09-29T07:50`): it now uses the item's date mask, else
  the application's date / timestamp format; a timestamp without a format shows `2026-09-29 07:50` (sprint 257).

## [0.119.0] - 2026-11-25

### Fixed
- A region header with long button labels made the page wider than a phone's screen (the header didn't wrap, a
  button never broke its label): the buttons now go under the title when they don't fit, and on phones a long label
  wraps (sprint 256; found comparing a migrated Appsmith application page by page).

## [0.118.0] - 2026-11-25

### Added
- **Labels beside the fields** (sprint 255): region template option `to-labels-left` (one field per row, the label in
  the left third, also on phones; APEX's left-aligned labels, Appsmith's label position *Left*) and item option
  `to-label-left` for a single field. Found comparing two migrated Appsmith applications page by page.

## [0.117.0] - 2026-11-25

### Added
- **Content width** (sprint 254, MG-32): per application (Settings → User Interface, `theme.content_width`) and per
  page (`meta.page.content_width`, migration 208): `full` (the whole window, with the usual gutter) or a maximum in px
  (320–3840), centred; the page's value wins, empty keeps 1500 px. The footer follows it.
- **Image box** (sprint 254, MG-33): a Display Image item's `{"height": 150, "fit": "cover" | "contain", "position":
  "left top", "align": "center"}` shows a banner or logo at a fixed height across the region (Appsmith's image widget);
  a value starting with `#APP_FILES#` / `#WORKSPACE_FILES#` is a static file of the application or workspace.
- **Tiles** (sprint 254, MG-34): list template `tiles`, a coloured link per entry with its icon (an icon name or a
  picture file) and its label as text; `meta.list_entry.color` (migration 208) or a query's `color` column; the text is
  black or white by contrast; the region sets row height, gap, columns, icon size and alignment; one per row on phones.
- **Region template options** (sprint 254, MG-34/MG-35): right-aligned, bold and large text (also on plain regions),
  `to-tone-info` / `success` / `warning` / `danger` backgrounds, and small or large inline dialogs: with *Hide the
  header* an inline dialog becomes a notification.
- HR example part 115: page 78 *Launchpad* (full width, a banner, tiles, a notification dialog).

### Fixed
- An inline dialog opened in the top-left corner when the application's CSS gave regions a margin
  (`.t-regions > .region { margin: … }`): a modal inline dialog is now always centred.

## [0.116.0] - 2026-11-24

### Added
- **Stored files in PDFs and mails** (sprint 253, MG-30): a file that a file item keeps in object storage (S3,
  OneDrive, SharePoint) can go into a document template as `<img src="stored:ITEM:key">` (fetched by the server while
  drawing; PNG/JPEG up to `MAX_UPLOAD_MB`; a missing or refused file is left out and logged) and into a mail with
  `meta.add_mail_attachment_stored(mail, item, key, filename, mime)` (migration 207: the attachment keeps the item and
  key, the mail sender fetches the file when it sends, failed fetches are retried). Only a file item of the same
  application with an object store; the key must lie in its store, as for a download.
- **A folder per record** (sprint 253, MG-31): `object_store.folder` (OneDrive / SharePoint) and `prefix` (S3) take
  `&ITEM.` substitutions from the session state at upload time (`Sales/Orders/&P3_ORDER_NO./Photos`). Each value is
  one safe path segment; downloads, deletes and stored files are accepted anywhere below the static part.
  `"drive": "me"` addresses a delegated credential's own OneDrive.
- HR example part 114: page 77 stores each policy in a folder of its own, prints it (`POLICY_SHEET`) and mails it.

### Changed
- An S3 object store refuses a key outside its prefix, or with a `.` / `..` segment, for every download and delete
  (before, only the item's own uploads were below the prefix; a key written into the table some other way was
  fetched as it was).

### Fixed

- **Authorize** on a web credential (authorization code grant) did nothing in Chrome: the builder's CSP
  (`form-action 'self'`) also applies to a form's redirects, so the 303 to the service was dropped. Authorize now
  answers with a page of its own that moves on to the service.
- A **Microsoft 365 (Graph)** or SMTP OAuth2 mail service failed with "No access token" once the Entra application
  had the Mail.Send role: the token endpoint's answer was cut at 2,000 characters before it was read.

## [0.115.0] - 2026-11-21

### Added
- **Multiple file items outside a form region** (sprint 252): `"parent_item": "P8_ID"` names the protected hidden
  item holding the record's key, for a page that saves with its own processes (a static region, fields in `jsonb`).
  The item lists, removes and serves that record's files and saves new ones after the submit processes, so a process
  that inserts the record gets the files with it; with `filter` and `"display": "gallery"` as in a form. A request
  can't set the item, so a forged post never reaches another record's files. App Gallery *Sample Files* page 8
  (*Site visits*).

## [0.114.0] - 2026-11-21

### Added
- **Files in web requests** (sprint 243, MG-17, migration 200): `meta.web_request(..., p_body_blob => ...)` sends a file (bytea) with POST, PUT or PATCH, with its Content-Type from `p_headers`. It has its own size limit `PGKILN_REST_MAX_UPLOAD_BYTES` (default 25 MB) and the same allow-list, address and web credential checks as a text body; retries send the same bytes. `p_chunk_bytes` PUTs the file in ranges, for upload sessions of Microsoft Graph (OneDrive, SharePoint). `meta.web_request_source(..., p_body_blob, p_content_type)` sends a file to a REST data source's URL with its credential.
- **Files into REST modules** (sprint 243, MG-17): a handler with `"body": "blob"` receives the request body as `:BODY_BLOB` and `:CONTENT_TYPE` (at most `MAX_UPLOAD_MB`). HR part 107 (page 71, *Send a file*) sends a file item's upload to the sample CRM module, whole and in ranges.
- **Password hashes of other systems** (sprint 248, MG-21, migration 204): custom authentication takes a *password hash query* that returns the stored hash for `p_username`, and the server checks the password in constant time: Django `pbkdf2_sha256$` / `pbkdf2_sha1$` (in Node, ~0.15 s for 1,000,000 rounds instead of ~1.5 s in PL/pgSQL), bcrypt `$2a$` / `$2b$` / `$2y$` (PHP `password_hash`) and Django's bcrypt hashers. Unknown users, unreadable hashes and query errors get the same answer, take as long and count for sign-in throttling. Argon2 hashes are refused (not supported yet).
- **`meta.make_password_hash(password, format, cost)`** (sprint 248, MG-21) writes bcrypt or Django PBKDF2 hashes, e.g. on a password-change page. App Gallery sample *Sample Sign-in* signs in against a Django-style user table with Django and PHP hashes.
- **Multiple file items on a shared child table** (sprint 247, MG-20): the attribute `"filter": {"related_type": "Workorder"}` writes those columns on insert and limits what the item lists, counts, removes, deletes with the record and downloads. A value may name `&APP_USER.` (and the other built-ins) or a protected hidden item, never anything a request can set. The parent column may be text for an integer key.
- **Picture gallery** (sprint 247, MG-20): `"display": "gallery"` shows a multiple file item's pictures as square thumbnails that open the full-size picture, each with its Remove box, and other files as links. App Gallery *Sample Files* 1.1 shows both on its folder and person forms.
- **A document's PDF as a file** (sprint 245, MG-18, migration 202): `meta.document_temp_file(template, items, filename)` returns the id of a temporary file that the server draws as the document template's PDF when the process ends; the next process of the same submit reads it from `meta.temp_files`, to store it in a table, attach it or send it with `meta.web_request(..., p_body_blob)`. A transaction never commits an undrawn one. HR part 109 (page 3, *Keep a copy*) stores an employee record PDF.
- **Images inside document table cells and paragraphs** (sprint 245, MG-26): width in mm, % or px, side by side while they fit (a logo beside the title, two signatures next to each other); headings in cells are drawn at their size. The Advisor warns when a document template's query has a column named like a built-in (`rows`, `APP_USER`, `APP_NAME`, `TODAY`, `NOW`).
- **Import errors that name the file and key** (sprint 251, MG-28): a refused import of application files lists every problem at once with its file, component, key and value: a value of the wrong type (`target_page: "&P11_BACK."`), two components with one unique key (both files), or a value a check refuses (the allowed values, "did you mean", and what to use for a process point only computations have). Nothing changes. Applies to `pgkiln import`, MCP `import_app`, the builder's Import and `pgkiln advise`; `pgkiln advise --offline` reports the same without a database.
- **`condition` or `condition_expr`** (sprint 251, MG-28): either key is accepted on any component (before, the other one was silently dropped); the import gives the table's own key and export keeps writing it. Developers: re-run `npx tsx scripts/import-schema.ts` after a migration that changes an allowed-value check, a unique key or `meta.condition_ok`.
- **Redirect all mail** (sprint 250, MG-24, migration 206): an application's *Redirect all mail to* (Activity → Mail, exported with the app) and the server variable `MAIL_REDIRECT_TO` (wins over it) send every mail only to one address, with `[TEST]` before the subject and the original To/Cc/Bcc in `X-Original-*` headers and at the top of the body. It covers every mail service, `send_mail`, processes, workflows, automations, scheduled reports and sign-in codes; Activity → Mail shows the redirect. App Gallery *Sample Processes* redirects its mail.
- **Absolute links in SQL** (sprint 250, MG-25): `meta.page_url(…, p_absolute => true)` and `meta.app_url()` build links for mail from `PUBLIC_URL` (recorded by the server at start, never taken from the `Host` header), with the same checksum as relative links; `meta.public_url()`. A link with protected items works only for the user who built it.
- **OneDrive and SharePoint storage for file items** (sprint 244, MG-29): object store provider `graph` (Microsoft Graph) next to S3: a drive or site plus folder and an OAuth2 web credential (app-only client credentials or delegated authorization code). Files over 4 MB go through an upload session; downloads go through pgkiln (never a sharing link); files are deleted when removed. Every Graph call passes the allow-list, private-address and network checks of web requests. HR part 108 (page 77, *Policy documents*); allow `graph.microsoft.com`, `login.microsoftonline.com` and `*.sharepoint.com` in `PGKILN_REST_ALLOWED_HOSTS`.
- **Branch to the page in an item, back to the calling page** (sprint 249, MG-22, migration 205): branch target type *Item* (the item's value is a page number or alias of this application, checked for authorization); built-ins `&APP_PREVIOUS_PAGE.` / `APP_PREVIOUS_URL` for back links that return to the calling page with its search, report page and items. HR part 113 (page 51's *Back* button).
- **Branches from a dialog to another page** (sprint 249, MG-23): *In the page below* on a modal page's branch closes the dialog and sends the page below to the target, with its items and checksum. HR part 113 (page 76, *Find an employee*).
- **`&ITEM.` in button labels** (sprint 249, MG-27) and menu entries, HTML-escaped as in item labels.
- **JSON form region** (sprint 246, MG-19, migration 203): region type `json_form`. A SQL source returns a JSON schema and the current answers; the region shows fields (text, textarea, number, date, time, date and time, e-mail, URL, select list, radio group, checkbox group, yes/no, repeating rows, groups) in `x-order`. The answers post as one JSON value into a page item and are checked on the server against the schema (required, enum, types, ranges, lengths, formats): values outside an enum or of the wrong type are refused. Read-only mode; works without JavaScript (repeating rows fall back to empty rows). HR part 110 (page 74, an inspection form).

### Fixed
- `<br>` in a document template's paragraph or table cell starts a new line (the lines ran together) (sprint 245, MG-26). Application files write a report layout's logo in 76-character base64 lines, as `export_app` does.

## [0.113.0] - 2026-11-20

### Added
- **Conditions on one value of a multi-value item** (sprint 235, MG-9, migration 193): dynamic actions get the
  client-side conditions `contains`, `not_contains` and `contains_any`, and every component gets the server-side
  condition types `item_contains` and `item_contains_any`, for checkbox groups, multiselects, shuttles and Select Many.
  Values are compared as text, never run as SQL. HR part 98 (page 50) uses all five.
- **Pictures from other https sites** (sprint 235, MG-2): template components, report column templates and cached
  regions add the origins of their https image URLs to the page's Content-Security-Policy `img-src` (normalised
  origins only, at most 50), as image items already did.
- **Several mail services per application** (sprint 236, MG-1, migration 191): an administrator links more than one
  mail service to an application under Mail services → Applications and picks its default. `meta.send_mail`,
  `meta.send_mail_template` and the Send E-Mail process send through the linked service whose allowed senders match the
  From address, otherwise through the default; the daily limit counts per service. Applications with one service behave
  as before. HR part 99 adds a second service, `SAFETY_LOG`.
- **Document templates as mail attachments** (sprint 237, MG-3, migration 192): `meta.document_pdf(template, items)`
  gives a template's PDF for `meta.add_mail_attachment`. The server draws it when the process ends, in the same
  transaction and as the application's role, so a migrated application no longer builds PDFs in the browser. A Send
  E-Mail process's `attachments` also take `{"document": "INVOICE", "items": {…}, "filename": "…"}`. The value is a
  reference that becomes the PDF in mail attachments only; mail queued outside a page process (automations, pg_cron)
  can't draw it and fails with a clear message. HR: *Mail sheet* on the employee form.
- **Report link columns and row actions** (sprint 238, MG-6): reports and classic reports take `link_columns`, up to
  10 columns of links of their own (label with `#column#`, target page and items with a checksum, style `link`,
  `button`, `hot`, `danger` or `icon`, `position`, and `when` to show a link only in some rows), and `row_actions`, the
  grid's ⋮ menu (*Edit* and further links). A link is left out when the user may not open its page, and opens as a
  dialog when the page is modal. On a phone each is a labelled line of the row's card. HR page 66 (*Row links*).
- **Inline dialogs opened by their static ID** (sprint 238, MG-14, migration 194): a link to `#<static id>`, a redirect
  button's **Open inline dialog** (`target_region`, on this page or on the target page), a process's **Then open inline
  dialog** ("Save and add another") and a branch's **Open inline dialog** (`open_region`) open an inline dialog or
  drawer region. A submit that fails from inside an inline dialog shows the page again with that dialog open and the
  error in it. The Advisor warns when no region of the page has that static ID.
- **The Standard page template's other positions** (sprint 234, AX-12, migration 199; APEX: the page template's Slot
  list): a region's Position can also be *After logo*, *Before navigation bar*, *After navigation bar* (in the header),
  *Top navigation* (a bar under the header), *Full width content* (under the breadcrumb bar, over the content's whole
  width) and *Dialogs, drawers and popups* (after the footer, for inline dialogs and drawers). The Page Designer draws
  every position as a drop zone in APEX's order and lists the rendering tree the same way. A minimal or modal page
  leaves the header positions out, and the Advisor warns about regions there and about items or submit buttons in the
  header (outside the page's form). The APEX importer maps the named display points. HR page 70 shows them all.
- **Signature items** (sprint 239, MG-12, migration 195): item type `signature`, a pad to sign on with a finger, a
  pen or the mouse, with *Clear signature* and a PNG upload for those who can't draw. The drawing is posted as a PNG
  (at most 1 MB and 4096 px each way, checked by its bytes on the server) and becomes a temporary file, like a file
  upload's; a form region saves it into a `bytea` column, and a read-only item shows it. HR: a leave request (page 7)
  is signed when it is submitted.
- **Barcode scanning without `BarcodeDetector`** (sprint 239, MG-4): where the browser has none (Safari on iPhone and
  iPad, Firefox, desktop browsers), a text item's *Scan* button uses the bundled
  [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) decoder, served by pgkiln (never a CDN) and loaded the first
  time it is pressed. Pages with a scan item add `'wasm-unsafe-eval'` to the Content-Security-Policy's `script-src`
  (WebAssembly only, not `eval()`); no other page gets it. New dependency: `zxing-wasm` (MIT; ZXing-C++, Apache-2.0; see `NOTICE`).
- **Value placeholders** (sprint 241, MG-10, migration 197): items get a **Value placeholder**, a hint in empty text,
  number, e-mail, date, textarea and similar fields, and the text of a select list's empty choice. It takes `&ITEM.`
  substitutions and is translated; the APEX importer carries `p_placeholder` over.
- **`&ITEM.` in item labels** (sprint 241, MG-11): labels take substitutions, escaped, on the page and in the messages
  that name the item.
- **Page template Standard without navigation** (sprint 241, MG-13): `no_navigation` has no header, menu or title bar,
  but unlike Minimal keeps the PWA, push notifications, live badges and the footer.
- **`meta.set_auth_user(name)`** (sprint 241, MG-15; APEX `apex_custom_auth.set_user`): a custom authentication
  scheme's post-authentication code can name the session's user, so `Jan@X.nl` and `jan@x.nl` are one user. It works
  only during sign-in: the server reads the name right after the post-authentication code, in the same transaction,
  and checks it again (1–100 characters, no control or invisible characters, not `nobody`). The App Gallery's Sample
  Processes uses it; HR part 104 (page 68, *Visitor sign-in*).
- **Staying in the dialog** (sprint 240, MG-7, migration 196): a button or branch with **Stay in the dialog**
  (`stay_in_dialog`) shows the modal dialog page again after its processes (or goes to the branch's target inside the
  dialog) instead of closing it, so one dialog can hold several steps (*upload → preview → import*). A `close_dialog`
  process still closes it, and an editable grid's own Save stays in the dialog. HR page 67 (*Import contacts*).
- **Items in a grid's toolbar** (sprint 240, MG-7): items placed in an interactive grid region stand in its toolbar,
  before the search, and are submitted with the page.
- **Web requests from Ajax callbacks and `execute_sql`** (sprint 240, MG-8): a `meta.web_request()` queued by an Ajax
  callback or an `execute_sql` dynamic action is made right after it, in the same transaction (within 30 seconds per
  call), so the next step reads `meta.web_response()` without polling. An Ajax callback may also be a chain of SQL
  processes, run in sequence, each with its own button, authorization and condition.
- **Application files may leave keys out** (sprint 242, MG-16): `pgkiln import`, the MCP server's `import_app`, the
  builder API and the builder's Import give a key a hand-written file leaves out the column's default, read from the
  catalog for every component kind. A key written as `null` stays null. The import lists the filled keys per file,
  `pgkiln advise` notes them, and `diff` / `diff_app` compare a left-out key as its default. A required key without a
  default names the file, component and key instead of a raw not-null error. Keys whose default would widen access
  (a REST module's `roles` and `enabled`, a web credential's `valid_for`, the application's `mfa`, `mfa_roles` and
  `local_login`) are never filled: a file must give them, except an older pgkiln's export written before the column
  existed, which imports as before.

### Changed
- **Rich text keeps named character references and simple tables** (sprint 235, MG-5): `&ouml;`, `&rsquo;` and the
  like survive, and `table`, `thead`, `tbody`, `tr`, `th` and `td` (no attributes, structure enforced) are kept by the
  allow-list on the server and in the editor.
- A custom sign-in whose final user name is `nobody` is refused (sprint 241).
- Item labels containing `&NAME.` are now substituted; names that aren't items or built-ins stay as typed (sprint 241).
- `pgkiln import --replace` (and `import_app` with `replace`) sets a key left out of a file to its column default
  instead of keeping the value it had; JSON exports without a key get the default instead of NULL (sprint 242).
- A checkbox group's value in JavaScript (`$v`, client-side conditions) is now its ticked values joined with colons, as
  for multiselects and shuttles; a single checkbox still gives `true` / `false`.

## [0.112.0] - 2026-11-20

### Security
- **The Docker setup no longer runs pgkiln as a superuser** (sprint 232): `deploy/compose.yaml`'s database has a
  superuser of its own (`postgres`, `POSTGRES_PASSWORD`) that only the start signs in as
  (`SUPERUSER_DATABASE_URL`); pgkiln runs as `pgkiln_owner` (`OWNER_PASSWORD`, a new required secret), which owns
  the database with `LOGIN CREATEROLE` and **without `SUPERUSER`**. The start makes it and keeps it so, is a superuser
  only while it installs pgkiln (migrations 166–167 need one), creates pg_cron and the extensions of the new
  `PGKILN_EXTENSIONS`, and starts the server without the superuser's URL and password in its environment
  (`scripts/docker-entrypoint.sh`, the image's new CMD). Instance settings → Lockout checks no longer warns
  "DATABASE_URL is a superuser" for a Docker install.
- **Upgrading a Docker install of 0.111.0 or older:** take the current `compose.yaml`, add `OWNER_PASSWORD` to
  `.env` and `docker compose up -d`: the start finds the old superuser `pgkiln`, moves pgkiln's schemas, tables,
  functions, default privileges, role memberships and pg_cron jobs to `pgkiln_owner` in one transaction, and from
  then on pgkiln runs as that (docs/guide/01-installation.md, "Docker"). With the old `compose.yaml` nothing changes.

### Added
- **`pgkiln admin demote-owner [--dry-run]`** (sprint 232): makes `DATABASE_URL`'s role pgkiln's owner without
  `SUPERUSER`, on a superuser connection (`SUPERUSER_DATABASE_URL`), automating the guide's former manual SQL: the
  role and the database, the old owner's objects one by one (also when it is the bootstrap superuser, which
  `REASSIGN OWNED` can't move), its default privileges, `ADMIN OPTION` on pgkiln's roles (PostgreSQL 16+) with
  `createrole_self_grant = 'set, inherit'`, memberships granted again by the new owner, pg_cron, Top SQL's and
  Sessions' statistics roles, and `NOSUPERUSER NOLOGIN` for the old owner. One transaction that checks the result
  and refuses (changing nothing) when pgkiln would be locked out; idempotent; `--dry-run` prints the statements.

### Fixed
- Installing pgkiln as an owner that isn't a superuser failed halfway, at migration 166 ("Only roles with the
  SUPERUSER attribute may change the SUPERUSER attribute"), although the guide said `CREATEROLE` was enough: the
  migrations now say before applying anything that installing needs a superuser (upgrades don't), and the guide says
  so (sprint 232).
- **Removing a developer releases their page and application locks** (sprint 233). Before, the locks stayed, held by
  a name nobody could sign in as: only an administrator could break them one by one, and adding the same username
  again gave them back. Developers → Remove now names the locks in its confirmation, releases them in the same
  transaction, writes each to its application's activity log (`lock_released`) and says how many it released; a
  trigger on `meta.developer` (migration 190) does the same for any other delete. Locks of names that are no
  developer (removed before this release, or taken by the command line or the MCP server under such a name) are
  listed for an administrator with a **Release** button; they are not released automatically, since a command-line
  user's name need not be a developer account.
- Developers page layout: the Developer accounts region spans the page (another developer's e-mail input was
  squashed to a few pixels in a column of three), its introduction says what administrators do and what removing a
  developer does, and the Add developer form's Administrator checkbox sits in the form grid with its own help text.

## [0.111.0] - 2026-11-19

### Added
- **Remember username on the sign-in card** (sprint 231, AX-13; migration 189; APEX: P9999_REMEMBER): after a
  successful sign-in with the box checked, the name is kept in a cookie of the application's path (180 days,
  HttpOnly, SameSite=Lax) and filled in next time; unchecked, the cookie is removed. On by default per application
  (Settings → Sign-in → Staying signed in), next to *Keep me signed in* (persistent auth, per application as before);
  the Login region's attributes `remember_username` and `persistent_auth` hide either box.
- **Template components as region types of their own** (sprint 231, AX-14): the Page Designer's gallery and region
  Type list offer Avatar, Badge, Comments, Content Row, Media List, Metric Card and Timeline, as APEX; a region of one
  shows the component as its type. Stored as before (`template_component` with `config.component`).
- **The Global Page** (sprint 229, AX-8; migration 187; APEX: page 0): an application can have a page 0 whose
  regions, items, buttons, dynamic actions, computations, validations and processes are part of every other page
  (branches stay each page's own). **Create page → Global Page** makes it; the Page Designer opens it at
  `/builder/apps/<id>/pages/0` and the Pages report shows it as *Global Page*, *On every page*. Page 0 is never
  opened by itself; its Authorization and *Page requires sign-in* decide who gets its components. The Advisor
  reports links, buttons and menu entries to page 0, branches on it and items not named `P0_…`. Copies, exports,
  text files (`pages/0000-global-page/`), working copies and the MCP tool `get_page` carry it, and the APEX importer
  now imports APEX's Global Page (page 0 of app 77536 is no longer skipped). HR: a managers' notice of pending
  leave requests on every page (`hr_95_global_page.sql`).
- **A region's other property groups** (sprint 230, AX-9…AX-11; migration 188; APEX: the region's property groups):
  the property editor shows a region's properties in APEX's groups and order, each with help. New: **Layout** (Start
  new row, Column, Row and Column CSS classes, Column attributes), **Appearance** (CSS classes, Icon, Render
  components above or below), **Accessibility** (landmark, landmark type and label), **Advanced** (HTML DOM ID,
  Custom attributes through an allowlist, Exclude title from translation), **Header and footer** text, **Read only**
  (a server-side condition makes the region's items read-only), **Customization** (a *Customize* link lets a signed-in
  user show or hide regions, kept as a user preference), **Comments** and **Audit information** (read-only, kept in
  `meta.region_audit`). The APEX importer maps `create_page_plug`'s matching arguments. HR page 57 *Region layout*
  (`hr_96_region_properties.sql`).

### Changed
- The App Builder's applications report shows **Updated by**, **Working copies** and a **Lock** column at every
  desktop and laptop width, as APEX (sprint 231, AX-13); Sign-in and Views give way first on narrow screens.
- A region's Template and Template options are in the *Appearance* group of the property editor (were *Layout*), as
  in APEX (sprint 230).

## [0.110.0] - 2026-11-18

### Added
- **Liquibase contexts, labels and preconditions in the Change Log** (sprint 221; migration 183): a change set has a
  context expression (`dev and !prod`), labels and an sql-check precondition with its expected result and what to do
  when it fails (halt, continue, mark ran, warn). pgkiln proposes a precondition for a plain create or added column
  (the objects don't exist yet: 0, else mark it ran). The Liquibase changelog writes them (`context:`, `labels:`,
  `--preconditions`, `--precondition-sql-check` on one line); Flyway and plain SQL as comments. *Download migration*
  picks the change sets of given contexts. pgkiln never runs a precondition.
- **The OAuth2 authorization code flow for web credentials** (sprint 222; migration 184; APEX: consent in the
  browser): the grant `authorization_code` with an authorization URL. **Authorize** sends the developer to the
  service with a one-time state and PKCE (S256); after consent the service sends the browser back to
  `/builder/oauth/callback`, pgkiln exchanges the code (confidential or public client), keeps the refresh token
  encrypted and calls the service with it from then on. For an application's credentials (its developers) and a
  workspace's (its administrators); the state is hashed, one-time, ten minutes, bound to the builder session.
- **Account login controls per workspace** (sprint 223; migration 185; APEX: Account Login Control in the workspace
  preferences): a workspace's administrators set fewer failed sign-ins per user, a shorter password lifetime and a
  longer minimum password for the workspace's applications, never looser than the installation's rules. Sign-in,
  My account, the expired-password form, password reset, remembered and shared sign-ins and passkeys follow them;
  `meta.password_days_left(username, app_id)`; workspace exports carry them.
- **REST data sources of XML and SOAP services** (sprint 224; APEX: XML and SOAP data profiles): an XML response (by
  its content type, or sniffed when it has none) is read with the same row selector and column paths as JSON
  (`catalog.book`, `@id`, `price.#text`), through pgkiln's own safe XML reader (no DTDs or entities). A body template
  that starts with `<` is a SOAP envelope: values are XML-escaped and the content type is `text/xml`; a SOAP fault's
  code is named in the error. HR's page 23 reads its departments as XML (part 93).
- **Developers created by a workspace administrator** (sprint 225; APEX: Manage Developers and Users): a workspace's
  administrators create builder accounts of their workspace on its page (never installation administrators;
  optionally workspace administrators) and remove those who belong to their workspace alone.
- **Gauge shapes** (sprint 226; Oracle JET status meter, circular status meter and LED gauges): a gauge chart's
  `"shape"` is `dial` (default), `bar` (a horizontal status meter per row with threshold ticks), `circle` (a full
  ring) or `led` (a status light); each keeps its status in words with an icon. Region settings → Gauge → Shape;
  HR page 24 shows them (part 94).
- **The APEX importer maps PL/SQL Error validations** (sprint 227): the block becomes a `function_error` validation
  whose exception handler returns the validation's message (`#SQLERRM#` as the error's text); the report marks it
  for porting like other PL/SQL.
- **A recycle bin in the SQL Workshop** (sprint 228; migration 186; Oracle's recycle bin): *Drop to the recycle bin*
  on a table renames it to a hidden `BIN$…` name with its rows, indexes, constraints, triggers and grants; SQL
  Workshop → Recycle Bin restores it (under its name or another) or purges it. Run on the SQL Workshop's connection,
  recorded in the Change Log.

## [0.109.0] - 2026-11-17

### Added
- **Sankey, NBox and picto charts** (sprint 220; Oracle JET's Sankey, NBox and Picto Chart): `sankey` draws flows from
  rows of source, target and value, nodes in the column of their longest path, ribbons as wide as their value (a cycle
  is explained, not drawn); `nbox` places labels in a grid by a column and a row from 1 (3 by 3, up to 5 by 5), cells
  shaded from low to high; `picto` shows one series as rows of icons, each a round number of units. Drawn on the
  server like the other charts, without inline styles, with a data table, keyboard focus and tips; Sample Charts has a
  page *Flows and grids* with all three.
- **An inline drawer's footer** (sprint 219; APEX 26.1): a sub region of an inline dialog or drawer with position
  *footer* shows in its footer, before its buttons; the header and footer stay in place while the body scrolls.
  HR's page 44 has one in its Help drawer.
- **REST Source Catalogs read YAML** (sprint 219): an OpenAPI or Swagger document in YAML (`openapi.yaml`) imports
  like its JSON twin, with YAML's core schema (custom tags ignored, at most 100 aliases, the result plain data).


## [0.108.0] - 2026-11-17

### Added
- **Debug messages for background work and REST requests** (sprint 218; APEX debugs jobs too): with an application's
  debug level on, an automation's run (`AUTOMATION`), a background process chain (`JOB`, with its page and the user
  who started it) and a REST module request are recorded with the page views, each with its `meta.debug()` messages,
  timings and outcome; a REST request records the module, the handler and its parameters' names, never their values or
  the body. Activity → Debug messages filters by kind (page views, REST requests, background work) and tags each row.

### Fixed
- **Shared Components: the tree keeps its place** (sprint 218): clicking an entry (an automation action, a list
  entry …) opened it with the tree scrolled back to the top; the list now stays where it was (per tab), and a page
  opened fresh scrolls the selected entry into view. The same for every builder page with a side list.

## [0.107.0] - 2026-11-17

### Added
- **APEX views** (sprint 217, migration 182, NX-F5): schema `apex` has the APEX 26.2 dictionary views an application's
  administration pages read (`apex_activity_log`, `apex_appl_acl_users`, `apex_appl_acl_roles`,
  `apex_appl_acl_user_roles`, `apex_application_pages`, `apex_applications`, `apex_application_build_options`,
  `apex_application_lov_entries`, `apex_application_themes`, `apex_application_theme_styles`, `apex_team_feedback`,
  `apex_appl_automations`, `apex_automation_log`, `apex_automation_msg_log`), read-only over pgkiln's own tables. At
  run time a view shows the running application's rows only; a workspace's developer login its own workspace's; any
  other login none. The APEX importer qualifies them (`apex.apex_activity_log`) and `import-apex --check` no longer
  reports them missing. In the sample export f77536, 12 of the 23 administration pages show their data (5 before).
- **More Oracle SQL rewritten by the APEX importer** (sprint 217): `median(x)` → `percentile_cont(0.5) within group
  (order by x)`; `listagg(x, sep) within group (order by y)` → `string_agg`; `sysdate` plus or minus a number of days
  (`sysdate - 1/24`, `sysdate - (1/24/60/60 * :P1_SECONDS)`) → plus or minus an interval, with Oracle's decimal
  division; `instr(a, b[, 1])` → `strpos`; `apex_lang.message` → `meta.message`, `apex_app_setting.get_value` → `meta.get_app_setting`.

### Changed
- **Faster CI** (sprints 212 and 216): the test shards are balanced by each file's duration (`scripts/test-shard.ts`,
  `test/durations.json`) instead of Node's `--test-shard`, which gave one shard twice the work of the next; the
  releases between the oldest and the newest upgrade in at most five batch jobs, three at a time, each release on a
  database in memory with its own stdin closed and at most six minutes (a hang shows its processes at that moment
  instead of holding the job). A full run (main, release branches, nightly) went from about 14 to about 12 minutes.

### Fixed
- **APEX import: `decode(x, null, …)`** (sprint 217): the rewritten `… is not distinct from null` was read as a FROM
  list and qualified as `schema.null`, so the query failed.
- **Workspace role sync at the same time** (sprint 212, migration 181): `meta.workspace_sync_roles()` runs at the commit
  of every change to a workspace or an application's role; two transactions running it at once both granted the same
  missing privilege, and the second failed with "tuple concurrently updated". It now takes an advisory lock first (as
  creating an application role does), and switches a no-longer-isolated workspace's runtime login off only while it
  can still sign in.
- **Flaky tests** (sprint 212): `security.test.ts` and `apex-import.test.ts` run on their own and with
  `--test-name-pattern` (no async `describe`, the top-level await before the first test); the mail network tests wait
  for the refusal row, which is written without waiting; a security test no longer finds the salary 5000 in a region
  id such as `R155000`; the push notification browser test delivers the message again when the service worker lost
  the first one.

## [0.106.0] - 2026-11-17

### Added
- **pg_cron out of the box** (sprint 213): the Docker setup's bundled PostgreSQL (`deploy/compose.yaml`) is PostgreSQL
  17 with pg_cron, built from the official image on the first `docker compose up` (no other file to download), loaded
  for pgkiln's database; `PGKILN_CRON_TIMEZONE` sets its `cron.timezone` (UTC by default). pgkiln creates the extension
  when it starts, on any server that loads pg_cron for its database when the owner connection may (a superuser), so
  SQL Workshop → Scheduling works on a fresh install. The development database (`docker-compose.yml`) has pg_cron and
  pgvector, and CI's test database pg_cron; CI's Docker job checks that pg_cron is created and runs a job.

### Changed
- **Scheduling or Automations** (sprint 213): SQL Workshop → Scheduling says in one line what it is for (database jobs
  PostgreSQL runs, even when pgkiln is down) and what an application's Automations are for instead (its own logic, run
  by pgkiln as the application, exported with it), and Shared Components → Automations says the reverse, with a link.
  Without pg_cron, Scheduling lists the automations and process jobs first and folds the set-up steps away under the
  reason; with pg_cron, the automations are listed under the jobs. Upgrading the Docker setup: take the current
  `compose.yaml` to get pg_cron (the data volume stays).

## [0.105.0] - 2026-11-16

### Added
- **A column's condition and authorization** (sprint 210, AX-1; APEX: a report or grid column's Server-side Condition
  and Security → Authorization Scheme): report, classic report, interactive grid and cards columns have a *Server-side
  condition* and a *Security* group in the Page Designer's property editor (`config.column_access.<column>`). A column
  that fails either is not in the region for that request: not shown, not in the CSV, Excel or PDF download, a
  filter's list of values, a partial refresh or a cached copy, and a grid's save can't write it. The tree shows the
  same badges as for regions.
- **Page Designer: Caching** (sprint 210, AX-5; APEX: Server Cache): classic report, chart, cards, dynamic content,
  tree and template component regions have a *Caching* group on the Attributes tab (lazy loading, server cache and
  its duration), as reports had. Utilities → *Caching* lists a page's cacheable regions with their setting and what
  this server holds now, with *Purge* for a region or the page (allowed on a locked or Run only page).
- **Page Designer: two panes or three** (sprint 210, AX-5): Utilities → Layout switches to two panes (the tree and the
  layout share the left column as tabs, the properties stay on the right), remembered in the browser.
- **Page Designer: Create → Developer comment** (sprint 210, AX-5): opens the page's Lock and comments tab with the
  comment field focused.
- **APEX import brings over more** (sprint 211, NX-F5): saved interactive reports other than the default become pgkiln
  saved reports (public ones belong to the developer who imports, private ones to their APEX user): shown columns,
  sort, control break and aggregates, rows per page, filters and highlights, the search and computed columns. A report
  column with a list of values (shared, `STATIC:` or a query) shows its display value, looked up in the region's
  query. Interactive grid column validations become the grid columns' validations. Breadcrumb entries set the pages'
  breadcrumb parents. Chart axes give the chart's format mask and a gauge's range. ACL roles become the roles the
  authorization schemes check (`ADMINISTRATOR` → `administrator`), and `ACCESS_CONTROL_SCOPE` = `ALL_USERS` access
  control *any user*. Dynamic content regions whose PL/SQL is one `return` or only `htp.p` calls become `dynamic`
  regions. `pgkiln import-apex` and Import → From Oracle APEX say how many saved reports were carried over.

## [0.104.0] - 2026-11-16

### Added
- **Page Designer: a region's slots** (sprint 207, AX-4; APEX: Region Body, Sub Regions and the button positions as
  drop targets): every region on the Layout draws a *Sub regions* slot (any region at page level, not only containers)
  and the button positions its template places (Create, Edit, Change, Copy, Help, Up; Previous, Close, Delete, Next).
  Empty slots show while dragging, and always when the layout is maximized. Dragging a report onto a Tabs Container's
  Sub regions slot nests it; dragging a button to Next changes its position. The Rendering tree groups a region's
  buttons under one *Buttons* node with a folder per position. The layout bar's keyboard hint, which was cut off, is in
  the Help tab; the bar has a ? that opens it.
- **From Oracle to pgkiln, end to end** (sprint 209, NX-F5): the Oracle Database Free + ora2pg + `import-apex` workflow
  (`oracle-e2e.yml`, weekly and by hand) ran for the first time and is green: every OEHR page of *Demonstration - HR*
  shows the rows that were in Oracle.
- **APEX import reads more** (sprint 209): build options (and each component's build option), application items,
  application processes, computations and settings; interactive report columns (headings, format masks, hidden
  columns, the detail link, the default report's sort), classic report columns and interactive grid columns (headings,
  formats, hidden, read-only, required, list of values, defaults, the default layout, edit operations). A PL/SQL
  process that is only SQL (DML, `:ITEM := …`, `SELECT/RETURNING … INTO :ITEM`) becomes a runnable SQL process. APEX
  26.2's login page (Invoke API `APEX_AUTHENTICATION.LOGIN`) is left out, with its components under one report entry.

### Changed
- **Load processes run in a savepoint** (sprint 209): a failing load process shows its error and the rest of the
  page still renders (was: "current transaction is aborted" for everything after it).
- **Faster CI** (sprint 208): the unit tests, the browser tests and the full-suite upgrade tests run in parallel shards
  (`node --test-shard`, a database per shard; the required checks `test`, `e2e` and `upgrade (v0.31.0)` collect them).
  Pull requests test upgrades from the oldest, the newest and the three releases before the newest; pushes to main,
  release pull requests, a new nightly run and a manual run test every release. The releases to upgrade from are one
  line, `UPGRADE_FROM`, in ci.yml. A pull-request run takes about 8 minutes instead of 26 (a full run 14).
  `test/e2e/responsive.test.ts` is now one file per width; the e2e screenshots are `screenshots-1` … `screenshots-4`.

## [0.103.0] - 2026-11-16

### Added
- **Page Designer: report and grid columns in the tree** (sprint 205, AX-1; APEX: the Columns node): report, classic
  report, interactive grid, cards and calendar regions have a *Columns* node in the Rendering tree, one entry per column
  of the query in its order (columns the settings still name but the query no longer returns are marked *not in the
  query*). Choosing a column opens its properties in the property editor, saved by the toolbar's Save: heading, shown,
  format mask, display (bold … right-aligned, centred), link and PDF for reports; read-only, required, edit as and
  validation for grids; format for cards; what a calendar reads it as. Ctrl+click, Shift+click (Ctrl/Shift+Space, or
  *Select several columns* without JavaScript) edits several columns at once: fields show what they share, *Mixed*
  keeps each column's value; only changed fields are saved. The settings stay in the region's attributes (exports and
  application files unchanged); the Attributes tab's *Columns* group links each column to its node.
- **Page Designer: menus for the open page** (sprint 206, AX-5; as APEX's Page Designer Create and Utilities menus):
  *Create → Copy this page* opens Create page as copy with the page already chosen; *Create → Issue for this page*
  opens a new Team Development issue with the application and page filled in. *Utilities → History of this page*
  opens the change history filtered to the page; *Utilities → View as text* shows the page's part of the export in the
  text layout, read-only, with its *Page checksum*; *Utilities → Export this page* downloads the page's folder of the
  text export as a zip (to bring it back, replace the page's folder in an application exported with `--format text`
  and import that application). All entries are links: keyboard and no-JavaScript friendly; access is the
  application's.

### Fixed
- **The Docker image builds without www.postgresql.org**: the PostgreSQL apt repository's signing key (for `pg_dump`
  and `pg_restore` 17) is part of the repository (`keys/apt.postgresql.org.asc`) instead of a download at build time, which
  failed the image build when that site cut the connection.

## [0.102.0] - 2026-11-15

### Added
- **Recently edited pages and Copy application on the application home** (sprint 203, AX-6; as APEX): the side column
  lists, under Tasks, the five pages changed last (yours first), each with how long ago (and who, for another
  developer's change), linking into the Page Designer. Application Utilities → *Recently updated pages* names each page
  (number and name; a page the application no longer has shows as *Deleted page N (its last recorded name)*, linked to
  its change history) with relative times, as the Pages report. A new task **Copy application**
  (`/builder/apps/:id/copy`) makes a new application under a new name and alias from the export, imported again, with
  no link back: same workspace, database role and access; web credentials keep their secrets; automations and REST
  data source syncs start off; sessions, saved reports and preferences are not copied.
- **Shared Components → Templates and Session State Protection** (sprint 203, AX-7): **User Interface → Templates**
  lists the page, region, button, label, report and list templates read-only, each with a description and **Used by**
  links into the Page Designer, and links to Template Components and Theme Roller. **Security → Session State
  Protection** opens Settings → Errors and Sessions at Expire bookmarks. Builder search (Ctrl+K, `/builder/palette`)
  finds the current application's Shared Components entries by name, in the builder's language or English.

### Changed
- **One Save for a region in the Page Designer** (sprint 202, AX-2; APEX: one Save for the whole page): the toolbar's
  **Save** (and Ctrl+S, also without JavaScript) saves both tabs of a region's property editor at once: the Region tab
  and the Attributes tab (report, grid, chart, cards, calendar, faceted search, map, tree, template component, AI
  assistant, Data Reporter, Form Designer settings …), which no longer has a save button of its own (*Save report
  settings* is gone, as is the sentence about the settings JSON). A setting the Attributes tab refuses is named in an
  error message beside it. The region's *Attributes (JSON)* field left the Region tab for **Utilities → Show as JSON**:
  every key of the region's settings, also those with no field yet, editable there and saved by the same Save. No
  property label in the Page Designer says JSON any more (item Attributes, Set items, Menu entries, Plug-in attributes,
  AI assistant context queries and tools). The settings routes stay for the API.
- **Type names instead of codes in the Page Designer** (sprint 202, AX-3): the tree, the layout, the property editor's
  heading and the Type lists of regions, items, buttons, dynamic actions (event, action), processes, validations and
  computations, a region's template and position and a button's position show the gallery's names in the builder's
  language (*Interactive Report*, *Select List*, *Popup LOV*, *Submit Page*, *Set Value* …); stored values and exported
  files keep the codes.

### Security
- **Builder tokens are tied to their developer's sign-in** (sprint 204, NX-F4): a token keeps whether it was made after a
  single sign-on (and through which provider or directory) and with a second factor, and is refused (403) once its
  developer must use single sign-on or a second factor that sign-in did not have, or the identity it was made through is
  unlinked; the token lists mark such tokens *Not usable*. Tokens made before 0.102 count as made the way the developer
  signs in now. Migration 178.
- **Every builder token call is logged** (sprint 204, NX-F4): the activity log keeps each call with the token's number
  and name, the developer, the endpoint or tool, the application, the outcome and the HTTP status (refusals as
  `forbidden`); Security → Builder tokens → **Calls** shows them per token, administrators see every developer's.
- **Breached-password check** (sprint 204, SEC-3): Users → Account settings → *Refuse passwords known from data
  breaches* (off by default) checks passwords developers and application users set or change against Have I Been
  Pwned's k-anonymity range API: only 5 hex characters of the SHA-1 leave the server, with `Add-Padding`, through the
  outbound guard, with a 3-second limit. It fails open with a logged warning and is never applied at sign-in.

## [0.101.0] - 2026-11-15

### Added
- **Sign in to an application with a passkey alone** (sprint 199, NX-U6; beyond APEX, whose sign-in page has no
  passkeys): **Settings → Sign-in → Users may sign in with a passkey alone** (off by default) puts **Sign in with a
  passkey** above the username and password, on the built-in sign-in page and in the Login region of an application's
  own login page. One tap, no username: the browser offers the passkeys it holds for the site (discoverable
  credentials) and the authenticator must verify the user, so the sign-in counts as both factors and no second step
  follows. Only for the user directory's own accounts; the account must be active and allowed, the lockout after failed
  sign-ins, availability and an expired password apply as for a password, and every failure is logged as
  `login_failed`. With the setting on, *My account* offers passkeys (made discoverable) also without a second step.
  Without JavaScript, or on an IP address, the button stays hidden and the password form works unchanged. The setting
  travels with exports and the application files (an older export imports with it off). The sign-in card also takes
  the application's look: its icon (the PWA icon, else its initial on the accent colour) and the theme's colours.
  HR part 91 turns it on. Migration 173.

### Fixed
- **A page the server sent itself could arrive empty** (sprint 200): a handler that sent its page and returned nothing
  (a refusal from the session checks, the 404 of an unknown application, the 503 of an application without a database
  role) made Fastify send the reply a second time while an async `onSend` hook still ran; now and then the empty one
  won, with the right status and no body. `src/reply-guard.ts` turns such a handler's result into `return reply`.
- **The service worker's prefetch no longer writes the session's state** (sprint 200): a background prefetch of
  Feedback, Notifications or My account saved the state it had read at its start, so overlapping a Save it could undo
  the values just saved, or take a message meant for the next page. A prefetch's session is now read-only.
- Tests made deterministic (sprint 200): the streamed REST mid-stream failure now always comes after the client has
  the first batch, and the HR page 50 e2e test (enhanced controls) no longer loses its values to the prefetch above.

### Security
- **The SQL Workshop's developer login can't read pgkiln's own tables** (sprint 201, SEC-1, defence in depth): a
  fresh installation already gave it none, but nothing kept a later grant from widening it. A role with rights on a
  table in `meta` now counts as powerful (no application runs as it, no developer login is a member of it); rights a
  workspace login holds in `meta` are taken back at every role sync and before its connections open; the tables with
  secrets, credentials, sessions or every workspace's rows (developers, builder tokens, workspaces, mail and AI
  services, account factors, persistent logins, SQL history, the Owner connection's audit, …) get row level security
  for meta's owner only; no PUBLIC rights remain on `meta` base tables. A test keeps what a developer login may read
  in `meta` to an allow-list of ten application views. New lockout check *Developer logins can read pgkiln's tables*.
  Migration 175.
- **A shared workspace's developer login could act as another workspace's application** (sprint 201): setting
  `pgkiln.app_id` let it read that application's rows through the `meta.*` views for application code and call the
  application functions as it. `meta.app_id()` and `meta.app_visible` now refuse another workspace's application.
- **Owner connection** (sprint 201, SEC-2): tests confirm the server refuses it to developers who aren't
  administrators (forged form, URL, session state, builder token). The guide's *A non-superuser owner* now covers
  `ADMIN OPTION` on PostgreSQL 16+, the old owner's default privileges and `DATABASE_URL`.
- **Developer passwords need at least 12 characters** (sprint 201, SEC-3; or the users' minimum when higher) when set
  or changed, in the builder and with `pgkiln users --developer`. Existing passwords keep working; application users
  keep their policy.

## [0.100.0] - 2026-11-15

### Added
- **Sub regions** (sprint 195, NX-F2; APEX: Parent Region): a region can sit inside another region of its page, one
  level deep, and the parent's template decides how they show: **Tabs Container** (new; one tab per sub region, the
  ARIA tabs pattern with arrow keys, Home and End, the chosen tab kept for the session, `#R<id>` opens its tab, links
  with every panel shown without JavaScript), **Flexbox Container** (new; side by side, wrapping on phones),
  **Collapsible**, or any other template on a 12-column grid. A parent's authorization, condition and build option
  apply to its sub regions and their items and buttons; *Refresh region* on a sub region replaces only that region.
  In the Page Designer: a Containers group in the gallery, a Sub regions slot in the layout (drag in and out, or
  *+ Sub region*), a branch in the tree with *Create sub region*, a Parent region property and Arrange → Move into;
  Duplicate, Copy to other page and undo/redo keep the tree. Deleting a container moves its sub regions up to the
  page, in its position and place. Export/import, `copy_page`, the application files (`parent: <static id>`) and
  `diff_app` keep the tree; the APEX importer maps `p_parent_plug_id` instead of flattening (`t-TabsRegion` becomes a
  tabs container, `is-collapsed` / `is-expanded` collapsible; deeper nesting goes under the top-most ancestor, with a
  note). The Advisor flags a missing or nested parent, an empty container and a tab without a title. HR page 53
  *Department overview* shows it all. Migration 172.
- **Create application in one field** (sprint 196, NX-U1): **Create** (`/builder/create`) opens a short screen like
  APEX 26.2's *Create an Application*: a Name, an optional Alias and **Create application**; a name and Enter creates
  the application and opens it. It gives what the full form gives for the same choices: a new schema and role
  `app_<alias>` (owned by the workspace in an isolated workspace), App users sign-in with you as the first user
  (admin role), English, the Home and About pages. An empty Alias is made from the name (*Café Orders* →
  `cafe-orders`, then `-2`, `-3` … until the alias, schema and role are free). Your account in Users is reused; the
  first time, the screen also asks for that account's password. Errors come back on the short screen with the name
  kept. Under it: *Use the full form*, *From a file*, *From pasted data*, *From a blueprint*, *From the App Gallery*.
  The full form moved to `/builder/create/full` (old `?schema=` and `?boilerplate=` links still open it). Without
  JavaScript, keyboard only and at 360 px.

### Changed
- **An application's home is the Pages report, and the Page Designer has one Save** (sprint 197, NX-U4, NX-U5; as
  APEX): nothing comes below the Pages report any more. *Application lock and comments* move to the side column
  under Tasks, and the quick forms *Create pages from a table* and *Create blank page* move to **Create page**, tab
  Component, above the grid of page types (their endpoints are unchanged). The Page Designer's toolbar **Save** is
  its only save button: the property editor's *Save page* and *Save* at its foot are gone. It submits the form
  without JavaScript too, Enter in a field saves, it stays in view as its icon on a phone, and its title names
  Ctrl+S in the 11 builder languages.
- **Settings use the window's width** (sprint 198, NX-U3): from 1280 px an application's Settings have a right rail
  beside the form, like the jump links of APEX's Security Attributes: the tab's sections as links (plain anchors that
  work without JavaScript; the section in view is marked), the security checklist on the Security and Sign-in tabs,
  and *See also* links to related sections on other tabs (`?tab=…#anchor`). The Sign-in tab puts its sections in two
  columns and the sign-in methods side by side, so at 1456 × 836 it fits in two screens with the checklist in view;
  the full Create application form also uses two columns. Below 1280 px nothing changes.

### Fixed
- The responsive e2e test no longer leaves its subscription test applications behind (on a second run they made
  `data-security.test.ts` and `e2e/autorest.test.ts` fail) (sprint 198).


## [0.99.0] - 2026-11-14

### Added
- **The Pages report and page aliases** (sprint 193, NX-F3): the application home's Pages report gets the columns
  **Alias**, **Type** (worked out from the page's regions: Interactive Report, Form, Faceted Search, Dashboard, Login,
  Blank, …), **Updated** and **Updated by**; facet-like filters above it (Group, Mode, Type, Authorization, Lock,
  Updated by) with a count per value, applied at once, kept in the URL (bookmarkable) and cleared with *Clear filters*;
  sortable columns (kept for the session); and a **Columns** chooser per developer (the region / item / DA / process
  counts are now hidden by default). Every page has an **alias**: `/a/<app>/<alias>` opens it exactly like
  `/a/<app>/<number>` (same sign-in, authorization, protection and checksums). It is set in the Page Designer under
  Identification → Alias, taken from the page name when left empty, unique in the application and never one of the
  runtime's own paths; *Run ▸* uses it. Aliases travel in exports (older exports and copied pages get one), and the
  APEX importer keeps APEX page aliases. Updated / Updated by come from the change history (`meta.page_change`, kept
  per installation, not exported, kept by `import --replace`). Migration 170.
- **Builder tokens for the command line and the MCP server** (sprint 194, NX-F4, SEC-1; beyond APEX): Security →
  **Builder tokens** makes a personal token with a name, one workspace, scopes (`read`, `write`, `sql`) and an expiry
  (30 days by default, at most 365; a token always expires). It is shown once and only its SHA-256 hash is kept;
  making one needs a sign-in in the last 10 minutes with the developer's factors. The new API `/builder/api/v1` takes
  it as `Authorization: Bearer pgkb_…` only (cookies don't count), checks the developer's rights at every request,
  throttles failures like failed sign-ins and logs every call. `pgkiln mcp --url https://… [--token-env VAR]` runs the
  MCP tools as the developer through that API, without `DATABASE_URL`; `sql` runs read-only queries as the
  workspace's developer login, never the owner connection. Tokens are revoked by their developer, by an administrator
  (Developers → *Builder tokens of all developers*) and automatically when the developer is removed, changes or
  is given a new password, or has their two-factor sign-in reset. Migration 171. See [chapter 3](docs/guide/03-builder.md#builder-tokens) and
  [chapter 20](docs/guide/20-ai-agents.md#remote-with-a-builder-token).
- **From Oracle to pgkiln** (sprint 192, NX-F5): `pgkiln import-apex --check` and the builder's import report
  (*Database objects*) list the tables, views, columns, sequences and PL/SQL routines an APEX application uses that
  the target PostgreSQL schema doesn't have (read from `pg_catalog` only), and point routines to port at what
  [ora2pg](https://ora2pg.darold.net/) converted (`pkg.proc` or `pkg_proc`). Missing objects also go into the Team
  Development issues of the import. Quoted upper-case Oracle names become lower case and unqualified tables get the
  application's schema; APEX 26.2 form items without `p_source_type` are now read as form columns. Chapter 11 has a
  tested ora2pg recipe ([From Oracle to pgkiln](docs/guide/11-from-apex.md#from-oracle-to-pgkiln)), and
  `scripts/oracle-e2e.sh` (workflow *oracle-e2e*, weekly and on demand) runs Oracle Database Free, ora2pg and the
  import of the sample application end to end.

## [0.98.0] - 2026-11-14

### Added
- **The APEX importer reads real APEX 26.2 exports** (sprint 190, NX-F1 follow-up), tested in CI on the export of the
  sample application *Demonstration - HR* (app 77536, 46 pages; the owner's e-mail and workspace replaced):
  `p_attributes=>wwv_flow_t_plugin_attributes(…).to_clob` (26.2's settings by name instead of `p_attribute_01` …),
  list entries and region columns without `p_list_id` / `p_region_id`, and classic reports written as
  `create_report_region`. Charts (kind and a SELECT from the series), cards, calendars, faceted search (checkbox,
  range and star facets, linked to the report they filter) and list regions (with their shared lists) are now
  mapped instead of becoming a note; *is in group* authorization schemes, Clear Session State, Invoke API and the
  other settings read by position work again on 26.2 exports, and APEX's own `APEX_AUTHENTICATION` login processes
  are left out. On app 77536: not mapped 39 → 9, every imported page opens.
- **Production readiness** (sprint 191, NX-S6; beyond APEX): when `PUBLIC_URL` is an https address of a public host,
  Instance settings → Lockout checks starts with *Production readiness: n of 8 ready*: a public https address, secure
  cookies and HSTS (`COOKIE_SECURE`), outbound hosts listed (`PGKILN_REST_ALLOWED_HOSTS`), the instance key set and
  backed up, two-factor sign-in required for administrators, no default passwords, every application with a role of
  its own, and debug off in every application. Each line is ready or an error. `pgkiln admin check --production`
  prints the group anywhere and exits with code 1 until every line is ready, for deploy pipelines.

### Security
- **Browser security per application** (sprint 188, NX-S4; migration 168): like APEX's *Security Attributes → Browser
  Security*, **Settings → Security → Browser security** chooses, for the responses of `/a/<alias>/`: who may show the
  application in a frame (pages of this server, the default; never; or up to 10 listed https origins, as CSP
  `frame-ancestors`, with `X-Frame-Options` where it applies), the referrer policy (`same-origin`, the default,
  `strict-origin-when-cross-origin`, `strict-origin` or `no-referrer`), whether search engines may index the pages
  (*Automatic*: `X-Robots-Tag: noindex, nofollow` when the application needs a sign-in) and up to 20 extra response
  headers. Headers pgkiln sets for security or the protocol needs (CSP, `Set-Cookie`, `Cache-Control`, CORS …) and
  values with line breaks are refused; a stored value that is not allowed (an import, a hand edit) is never sent,
  and the Advisor warns about it. Pages keep `Cache-Control: no-store`, the builder keeps its own headers, and the
  Security checklist lists the headers an application's pages send. HR example part 88. **Upgrading**: every
  application keeps today's headers, except that an application needing a sign-in now also sends
  `X-Robots-Tag: noindex, nofollow`.
- **Session limits, deep linking and Expire bookmarks per application** (sprint 189, NX-S5; migration 169): like
  APEX's Session Management, Settings → *Errors and sessions* sets an application's own maximum idle time and
  session length (never longer than the instance's: the shorter applies, also to the timeout warning), a page
  without sign-in that opens when a user comes back after the session ended (APEX: Session Timeout URL), and
  *Deep linking* (off: every sign-in goes to the home page, `next=` is ignored). **Expire bookmarks** (APEX: Session
  State Protection) raises the application's `url_epoch`, part of every URL checksum in the server and in
  `meta.url_checksum`: links made before fail with *This link has expired* (new runtime text in the 22 languages),
  tampered links still get the checksum error. HR example part 89 (page 52 *Session ended*). **Upgrading**: nothing
  changes until an application sets them; existing links keep working.

### Fixed
- A sign-in right after signing out could be refused with *Your session expired* in an application that keeps its
  pages offline: the service worker's background prefetch, sent without a cookie, started a new session whose
  cookie replaced the sign-in page's. A prefetch now never starts a session (sprint 188).
- The APEX importer put every list entry of the export in the navigation menu (42 instead of 8 on app 77536), and
  missed an interactive grid's key column on 26.2 exports.

## [0.97.0] - 2026-11-14

### Added
- **The APEX importer rewrites common Oracle SQL** (sprint 187, NX-F1): `nvl`, `nvl2`, `decode` (two nulls equal, as
  in Oracle), `sysdate`, `systimestamp`, `from dual`, `seq.nextval` / `currval`, `v('P1_X')` and `minus` become their
  PostgreSQL forms in queries, validations, conditions, computations, authorization schemes and Set Value actions,
  never inside string literals, `q'[…]'` quotes, quoted names or comments. The report says what was rewritten; what
  changes a query's meaning (`rownum`, `(+)`, `connect by`, package calls …) is still marked *needs porting*.
- **Team Development issues from an APEX import** (sprint 187, NX-F1): one open issue per component that was not
  mapped or needs porting, labelled *APEX import* and linked to the application and its page. On by default in the
  builder's import form; `pgkiln import-apex --no-issues` leaves them out.

### Security
- **Every application runs as a database role of its own** (sprint 186, NX-S2; migration 167): like an APEX
  application's parsing schema, `db_role` is required. An empty role, or a powerful one (a superuser; `BYPASSRLS`,
  `CREATEROLE`, `CREATEDB` or `REPLICATION`; pgkiln's or PostgreSQL's own roles; the owner of pgkiln's schemas; or a
  member of any of these, `meta.role_is_powerful`, which the developer logins of sprint 185 now use too) is refused by
  Settings → Security, by every import and by `meta.app` itself, and again whenever the application runs (pages,
  REST modules, AutoREST, automations, workflows, webhooks, background jobs, MCP queries). An import of a file
  without a role keeps the replaced application's role or gets `app_<alias>` (rights on the parsing schema when the
  import names one, else none yet), with a note in the import's result; it never falls back to the owner or the
  runtime login. **Upgrading**: nothing is granted and no application changes. An application without a role
  (or with a powerful one) gets an Advisor error and a red line in the security checklist, and runs only in
  development mode: for a developer of the application signed in to the builder in the same browser (the developer
  toolbar), and only when the runtime login doesn't bypass row level security; everyone else gets a clear 503 page.
  Settings → Security offers *Create app_<alias>* with the Create Application wizard's rights on a schema you choose.
- **No default password on a public installation** (NX-S3): when `PUBLIC_URL` names another computer, the server
  refuses to start while a developer still signs in with a default password (`admin`, or the user name), and names
  them (`pgkiln users password <name> --developer` sets a new one). A developer who signs in with one anyway sees only
  the password form until it is changed. The lockout checks report it, and report *Two-factor sign-in for
  administrators* until the policy requires it of them. The default-password warning can no longer be dismissed.

### Changed
- **A clearer message when row level security refuses the SQL Workshop** (sprint 186): since sprint 185 the SQL
  Workshop runs as the workspace's developer login, which doesn't own the tables pgkiln's owner made. When row level
  security or a missing grant refuses it (`new row violates row-level security policy …`, `permission denied for
  table …`), SQL Commands, SQL Scripts, Sample Data and Load Data keep PostgreSQL's message and add a translated hint
  after it: why, and what to do (a policy or grant for the developer login, or the Owner connection). Administrators
  can switch to the Owner connection from the hint, with a reason, and come back to the same tool.
- (NX-U2) Settings → Sign-in: the *Login page* list offers only pages that can be one (public, with a Login region),
  says how many were left out, and keeps a current choice that no longer qualifies with the reason.

## [0.96.0] - 2026-11-13

### Security
- **The SQL Workshop no longer runs as the owner** (sprint 185, NX-S1; migration 166): every workspace has a
  developer login (`pgkiln_ws<id>_dev_<suffix>`; existing workspaces get theirs from the migration, new ones when
  they are created), and every SQL Workshop tool runs as it: the SQL Worksheet, SQL Scripts, Quick SQL, the Query
  Builder, Load and Unload Data, Sample Data, the Data Modeler, the Object Browser, DDL tools, AI tools, and the
  application tools that check a developer's SQL (Advisor, code check, region settings, document previews,
  dependencies), which used the owner behind an escapable `SET ROLE` in shared workspaces. In a shared workspace the
  login is a member of the applications' database roles and may use and create in their schemas and `public`; it
  has no rights in `meta` and can't create roles or schemas. Administrators run as it too by default; the
  worksheet's *Run as* offers them (only them) the **Owner connection**, shown in red, with a reason to type: the
  choice lasts for the session (a red chip on every SQL Workshop page, with *Back to the developer login*), and it and
  every statement run on it go to `meta.owner_sql_audit`. A developer who belongs to no workspace gets no SQL
  Workshop. **Upgrading**: tables the owner created keep their owner, so a developer can change their data but not
  their structure (an administrator uses the Owner connection, or `alter table … owner to` the workspace's developer
  login). Without `PGKILN_SECRET_KEY` a single server process uses a password of its own for the developer logins.
- **A lockout check for a superuser `DATABASE_URL`** (sprint 185, NX-S1): Instance settings and `pgkiln admin check`
  warn when the owner connection is a superuser; chapter 1 shows how to use a non-superuser owner. Splitting the owner
  into a migration role and a builder role is not done yet.

### Fixed
- **Code review of 0.94.0** (sprint 184; migration 165 `meta.api_client_module`). OAuth clients limited to REST
  modules (sprint 178, DA-11):
  - CR-1: a client's limit was a list of module names with no link to the modules: renaming a module refused the
    client silently, and deleting a module and creating another with its name granted it to the client. The limit
    now links to the modules (`meta.api_client.module_limit` and `meta.api_client_module`, by id; 162's names are
    carried over and `rest_modules` is dropped): a renamed module keeps its clients, a deleted one leaves their limit
    and a client with no module left stays limited, refused everywhere. Importing over an application keeps a
    client's modules by name. In SQL: `meta.oauth_limit_client(client_id, modules)`.
  - CR-2: a limited client's token had no role claim, so the data API ran it as anonymous instead of answering 403.
    Its tokens carry the API role again and `meta.api_check()` refuses them, also a 0.94.0 token without the role;
    once the limit is cleared, a client's tokens work on the data API (0.94.0 tokens of a limited client stay
    anonymous there until they expire).
  - CR-3: a limited client got 403 from public handlers, public AutoREST objects and the AutoREST OpenAPI document;
    it is anonymous there now, as without a token.
  - CR-4, CR-9: the builder cut the module list at 50 names without saying so. It reads the list like roles and
    refuses it as a whole when a name is not a module of the application, naming the unknown ones.
  - CR-5: the activity log entry `modules <client>` now has the new list, or `none (the whole application)`.

  The map legend (sprint 178, CD-6):
  - CR-6: the swatch came from the layer's style only. It now shows the colour the layer is drawn in: rows with their
    own `fill_color` / `stroke_color` give a split swatch, an area layer its fill, a lines layer its line colour.
    On the way: on a map with several layers the layer colours overrode every style and row colour, so shapes were
    never drawn in them; they are now.
  - CR-7: a map whose legend would list one layer (say the region's layer and an overlay left out) showed a Layers
    legend with a single check box; it shows none now. A heat layer left out of the legend has no heat legend.
  - CR-8: "a layer left out of the legend is never off at first" was applied in two places and the Page Designer
    dropped a ticked *Off at first* silently. The map applies the rule (also when only one layer is listed); the
    Page Designer keeps the setting and says when it isn't used.

## [0.95.0] - 2026-11-13

### Added
- **Conditions in words in the Pages report** (sprint 183, CD-2): the application's Pages report has a *Conditions*
  column listing each page's conditional regions, items, buttons, validations, processes and dynamic actions, with
  their server-side condition in words.
- **A database role linked to an isolated workspace from Database users** (sprint 183, DA-13): a role's page shows
  the isolated workspace it belongs to and links it to one, or takes it out, with the checks of the workspace page.
- **Remote catalogues for the App Gallery** (sprint 181, WS-8 leftover; migration 164): an administrator adds the URL
  of a catalogue in the format of `examples/gallery/gallery.json` (Starter Apps or Utility Apps tab → *Remote
  catalogues*). Its starter and utility apps are listed next to the shipped ones, with the catalogue's name, and
  *Install* fetches the blueprint and opens it in the review. Catalogues and blueprints are fetched under the same rules
  as REST data sources (the server's allow-list, no private addresses, 1 MB, 10 seconds). A remote catalogue can't
  list sample apps.
- **The Change Log records DDL from other tools** (sprint 180, DA-17 leftover; migration 163): DDL run with psql, a
  migration tool or another IDE can be recorded as change sets too, with the source *Another tool*. It needs two
  event triggers that only a superuser can create, so it is off until turned on: SQL Workshop → Change Log → *DDL
  from other tools* shows the statements, or a button for administrators when pgkiln connects as a superuser.
  pgkiln's own sessions, rolled-back statements, system schemas and sessions that `set pgkiln.change_log = 'off'`
  are not recorded.
- **A tour of the SQL Workshop** (sprint 179, DA-9 and DA-15 leftover; no migration): *Take the tour* on the SQL
  Workshop home walks through the tools a developer uses most, a step per tool: what it is for, something to try
  and a button that opens it. Plain pages, in the builder's eleven languages.
- **UX Pattern Catalog 1.1, the theme reference** (sprint 179, WS-8 leftover): two more pages. *Icons* shows
  pgkiln's own icons by use, Lucide and Font APEX names, and the modifiers (size, colour, spin, rotate, flip).
  *Colours* shows the fifteen colour classes, the status colours and the theme's variables, which follow the
  application's style and dark mode.
- **An APEX application importer** (sprint 182, CD-1/CD-4 leftover; no migration): `pgkiln import-apex f100.sql`
  and App Builder → Import → **From Oracle APEX** read an APEX application export in the SQL format (a single file,
  or a split export as a directory or `.zip`) as text, never running it, and translate it into a pgkiln application
  that `meta.import_app()` imports like any export: pages, regions (static, classic and interactive reports, forms,
  interactive grids, breadcrumb, help text), page items, buttons, validations and processes by the mapping in guide
  chapter 11 (every validation type APEX has as a declarative type; form init / DML, grid DML, PL/SQL, clear
  session state, close dialog, reset pagination, send e-mail, invoke API, execution chains), computations, branches,
  simple dynamic actions, server-side conditions, lists of values, authorization schemes and the navigation menu.
  PL/SQL is carried over as it is and marked *needs porting*; Oracle-only SQL (`nvl`, `sysdate`, `dual`, `rownum`,
  `(+)` …) is named. The **import report** lists every component as mapped, mapped with notes or not mapped, with its
  APEX type. `--dry-run` only reports, `--out` writes the application files to edit first, `--schema` names the
  schema of unqualified tables.

### Changed
- (sprint 180) Webhooks: events of a disabled REST module wait and are processed once the module is enabled again
  (they were processed anyway); the Webhook events list says why they wait. Refused webhook requests are written to
  the activity log at most once per handler a minute, and the row says how many more were refused since the last
  one. A pass of the webhook runner or the web request outbox that reaches its limit is followed by the next pass at
  once instead of at the next poll.

## [0.94.0] - 2026-11-13

### Added
- **OAuth clients limited to REST modules** (sprint 178, DA-11 leftover; migration 162
  `meta.api_client.rest_modules`): an OAuth client of an application can be limited to some of its REST modules
  (App → REST API → OAuth clients → *REST modules*). Its tokens then work for the handlers of those modules only:
  other modules, AutoREST and the data API answer 403, and new tokens carry no database role. The limit is read at
  every request, so it applies to tokens already issued. Blank is the whole application, as before.
- **Map layers and the legend** (sprint 178, CD-6 leftover; no migration): a map layer can be left out of the
  legend (`"no_legend": true`; *Leave out of the legend* in the map's settings; APEX: *Display in Legend*). It is
  then always drawn. The legend shows a lines, polygons or extruded layer in the colour of its style.
- **Sample Maps 1.1**: a page *Lines and areas* with a layer of each shape kind: polygons with one style, buildings
  shaded by their height (extruded) and routes with a colour per row, left out of the legend.

## [0.93.0] - 2026-11-13

### Added
- **`meta.web_request` is an outbox** (sprint 177; migration 160): a request queued from SQL in the transaction
  that changes your data is now delivered reliably. The server sends it as soon as the transaction commits
  (queueing notifies it; the scheduler pass is the fallback) and **tries again** after a network error, a 5xx or
  a 429 answer: up to `p_max_attempts` times (default 5), with exponential backoff (30 seconds doubling to at most
  an hour, `Retry-After` honoured), ending in the new status `gave_up`. `p_callback => 'sales.order_sent'` names
  a function `(bigint)` the server calls with the request's id when the request is final, as the application's
  database role in a transaction of its own. `p_ordering_key` delivers the requests of one key strictly one at a
  time in the order queued, and every attempt carries the same `Idempotency-Key` header (your own key, or a
  generated one). Several servers share the queue; one that stops loses its lease on a request in flight. The
  builder lists the queue under SQL Workshop → RESTful Services → **Web requests**, with *Re-queue*, *Cancel*
  and *Call back again*. Existing calls work as before; a request made inside a page process keeps its single
  attempt unless you give `p_max_attempts`. `meta.web_request_cancel(id)` is new. HR Demo: page 35, *Fetch in
  the background*.
- **Inbound webhooks** (sprint 177; migration 161): a REST module handler of the new source type **Webhook**
  receives another system's events. The request's signature is checked on the raw body with a shared secret (a
  web credential's, stored encrypted and never exported): HMAC-SHA256 in a header of your choice, hex or base64,
  with an optional prefix (GitHub's `X-Hub-Signature-256: sha256=…`), or Stripe's `Stripe-Signature` with a
  tolerance for its timestamp. A wrong or missing signature answers 401 and stores nothing. An event id (a field
  of the body or a header) is handled once: a repeat answers 200. The event is stored and answered 202 at once;
  the handler's PL/pgSQL block runs afterwards as the application's role, with retries and backoff, and ends as
  done or failed. SQL Workshop → RESTful Services → **Webhook events** lists the events per handler with their
  state and error, shows an event's body and has *Re-process*; events are removed after the handler's retention
  (default 30 days). HR Demo: `POST events/crm` in the module `hr`.

### Changed
- (sprint 177) A request queued with `meta.web_request` outside a page process that gets a 5xx or 429 answer, or
  no answer because the service was unreachable or slow, is no longer final after one attempt: it waits in status
  `retry` and is tried again (5 attempts by default; `p_max_attempts => 1` keeps one attempt). After the last
  attempt its status is `gave_up`, where it was `ok` (with a 5xx status code) or `error` before. `POST`, `PUT`,
  `PATCH` and `DELETE` requests now carry an `Idempotency-Key` header (`p_idempotency_header => null` leaves
  it out). New server settings: `QUEUE_RETRY_S`, `QUEUE_RETRY_MAX_S`, `WEBHOOKS`.

## [0.92.0] - 2026-11-13

### Added
- **Response headers from a PL/pgSQL REST handler** (sprint 176, DA-11 leftover; migration 159
  `meta.rest_header`): `perform meta.rest_header('Location', …)` sets a header of the response, next to
  `meta.rest_reply` for its body and status (ORDS: an OUT parameter bound to a header). Headers the server sets
  itself (content type and length, cookies, `ETag`, security and CORS headers) are refused. HR: `POST leave` answers
  with the `Location` of the new request, and `GET leave/:id` reads it (`examples/hr/hr_85_rest_response_header.sql`).
- **Share links for query results** (sprint 176, DA-3 leftover; migration 158 `meta.sql_share`): the SQL Worksheet's
  Query Result has *Share*. It makes a link (`/builder/sql/shared/<token>`, seven days) that shows the query's
  result to the other developers of the workspace. The link keeps the SELECT, not its rows: it runs again,
  read-only, with the connection of the developer who opens it. Its maker or an administrator names it, moves its
  end or stops sharing; *Shared queries* in the worksheet's ⋯ menu lists the workspace's links.
- **Column validations in an interactive grid** (sprint 174, CD-1 leftover; no migration): a grid column takes an
  SQL expression that must be true for a row that is added or changed (`validation`, `validation_message`; the
  region's settings have *Column validations*). The row's columns are bind variables by name (`:SAL`). A row that
  fails is not saved, and its message shows in the notification and under the cell, which keeps what was typed; a
  required column that was emptied is marked in its cell too. HR Demo: the Staff grid of page 27.
- **Rollback blocks in the Change Log** (sprint 175, DA-17 leftover; migration 157 `meta.change_set.rollback_sql`): a
  change set can carry the SQL that undoes it. pgkiln proposes it when every statement has a plain inverse (what
  was created is dropped, an added column or named constraint is dropped) and you write or change it in the change
  set's *Rollback* box. Downloads carry it: `--rollback` lines in the Liquibase changelog, a Flyway undo migration
  (`U0001__add_bonus.sql`) and a comment in the plain script. pgkiln never runs a rollback.
- **ETags in RESTful Services** (sprint 175, DA-11 leftover; no migration): a REST module's GET answer (single row,
  SQL, PL/pgSQL, media) carries an `ETag` of its content, and a request with that tag in `If-None-Match` answers
  `304 Not Modified` without the content. The handler still runs first, so the token, roles and row level security
  are checked as before. Collections are streamed and carry no tag.
- **Header parameters in RESTful Services** (sprint 175, DA-11 leftover): a handler parameter can be `in` `header`:
  `x_request_id header` binds `:X_REQUEST_ID` to the request's `X-Request-Id` header (from the header only, never
  from a query or body field of that name). `Authorization`, `Proxy-Authorization` and `Cookie` are refused as
  parameters. The OpenAPI document lists header parameters and *Try it* has a field for each. HR: `GET whoami` in
  the module `hr` (`examples/hr/hr_84_rest_header_parameter.sql`).
- **An application page from a saved chart** (sprint 173, DA-6 leftover; no migration): a saved chart's page in SQL
  Workshop → Charts has *Create an application page*: choose an application of the workspace, a page number and a
  name, and the page is made with a Chart region (the chart's SELECT, its label and value columns, its type) and,
  if you want, a navigation menu entry. The query then runs as the application's database role.
- **The SQL Worksheet loads the next rows as you scroll** (sprint 173, DA-3 leftover): when a SELECT has more than
  the 500 rows shown, the next 500 load when the end of the Query Result comes into view, up to 10,000. *All rows*
  stays for browsers without JavaScript, for a tab's open transaction and when running as an application's role.

## [0.91.0] - 2026-11-12

### Added
- **Keep notices in the SQL Worksheet** (sprint 172, DA-5 leftover; no migration): *Keep notices of earlier runs* in
  the Notices tab keeps the `RAISE NOTICE`, `INFO` and `WARNING` messages of earlier runs under the last run's (the
  last 200, for the builder session), until *Clear notices* or the box is unticked.
- **plv8 function bodies highlighted as JavaScript** (sprint 172, DA-18 leftover): in the code editor and in
  read-only code, the `$$` body of a function or `DO` block with `language plv8`.
- **A version per App Gallery app** (sprint 172, WS-8 leftover): the cards of samples, starters and utilities show
  the version from `gallery.json`; an installed sample gets it as its application Version.

### Changed
- **The Workflow Console draws instances with the Workflow Diagram** (sprint 172, CD-7 leftover): the steps an
  instance went through, where it is and a failed step, with each step's history as a tooltip, for finished
  instances too (before: only the current step of running instances).

### Fixed
- **Workspace files list the applications that use a file in alphabetical order** (sprint 172): the order was
  whatever the database returned, which also made a test fail now and then.

## [0.90.0] - 2026-11-12

### Changed
- **Deleting an application or a page asks for its name** (sprint 171, UX-6): *Delete the application* moved from
  the Tasks to a **Danger zone** at the bottom of Settings → Definition, where the alias must be typed; *Delete page*
  moved from beside *Save page* into the Page Designer's page menu, where the page number must be typed. The server
  refuses either without it.
- **Create application, name first** (sprint 171, UX-7): Name, alias, icon and description come first, then the data
  and its pages, features, appearance and sign-in; *Create application* and Cancel stay in a footer at the bottom
  of the window with a one-line summary (pages, sign-in, language). `/builder/apps/new` and `/builder/apps/create`
  lead to it.
- **Reports at laptop width** (sprint 171, UX-8, UX-9): Users opens *Create account* in a side panel from the header,
  so the accounts list has the page's width; Data Reporter's lists use the full width; in App Builder, Users and Data
  Reporter less important columns (views, updated by, working copies, schema, updated) give way on narrow screens and
  the Actions column stays visible. Reports use the property editor's words: a page's mode is *Normal* or *Modal
  dialog*, an empty page group stays empty, sign-in and two-factor values are capitalised.
- **Page not found inside the builder** (sprint 171, UX-10): for a signed-in developer the page keeps the rail, the
  header search and the status bar, with a search field filled from the address and the recent applications.

## [0.89.0] - 2026-11-12

### Changed
- **SQL Worksheet on a laptop screen** (sprint 169, UX-1): the editor had one line left at 1118 × 679; it now gets
  about half of the window (12 lines and the result rows at 1280 × 720). The toolbar is one row (the run buttons,
  Suggest and Check, commit mode, fullscreen and a ⋯ menu with the other tools and the keyboard shortcuts), *Run
  as* moved to the status bar with its explanation as a tooltip, the code editor's hint bar shows only Check's
  messages, and the output pane is only its tabs until the first run.
- **The builder's rail and Administration** (sprint 170, UX-3, UX-4): the rail marks the page's section by its address
  (Workspace utilities and users no longer light up App Builder); **Administration** is a rail entry instead of the
  settings menu at the bottom, and its page groups the workspace utilities into sections (people and sign-in,
  connections, data and AI, operations, the workspace, the instance, cross-application reports) with a filter and
  compact tiles, without the cards for tools the rail already has. *Show labels* at the bottom of the rail puts the
  names next to the icons (kept for the session). The rail's application search is gone: the header's search is on
  every page and an application's search is its Search tab.
- **One heading and one primary action per page** (sprint 170, UX-5, UX-13, UX-14): App Builder has a header with
  Create, Import and a ⋯ menu instead of four cards and three Create links; an application's Pages tab has Create page
  as its one primary action in the header (Run is the primary on the other tabs) and its Tasks no longer repeat the
  header or list *Delete the application*; SQL Workshop and the App Gallery have a visible heading (Install buttons
  are no longer accent-coloured); the Workspace home shows administrators **Needs attention** (lockout checks, a newer
  version) above the tools; the SQL Workshop's recent pages list each page once, without the Launchpad or a pinned page.
- **Page Designer on a laptop screen** (sprint 169, UX-2, UX-12): the page no longer scrolls as a whole (a
  screen-reader heading placed outside the panes made it 200 pixels too tall), so Save and the toolbar stay in view;
  the property editor's save button stays at the bottom of its pane; Ctrl+S saves, unsaved changes show a dot on
  Save and leaving asks first; the gallery is only its tabs on windows under 800 pixels high; item names in the tree
  are no longer cut short by their type text.

## [0.88.0] - 2026-11-07

### Added
- **Every page offline from the first visit** (sprint 168; migration 156 `meta.app.pwa_prefetch_hours`): Settings →
  Progressive Web App → *Make every page of the navigation available offline*. With *Keep visited pages* on, the
  service worker fetches the navigation menu's and navigation bar's pages the user may open, one at a time, after
  signing in, and again after a number of hours (default 12). The server renders such a fetch read-only (no data
  or session changes; pages with on-load processes, dialogs, documents and downloads are refused) and logs it as
  `page_prefetch`. HR example part 82 turns it on.

## [0.87.0] - 2026-11-06

### Added
- **Hidden items the browser may set** (sprint 167; no migration): `{"value_protected": false}` on a `hidden` item
  (APEX: *Value Protected* = No) renders it as a hidden input that browser-side dynamic actions, `execute_javascript`
  functions and client-side conditions read and set, and whose value a submit or a dynamic action's *items to
  submit* sends back as user input. Protected hidden items (the default) are unchanged; a server-side `set_value`
  sets their session value, which the documentation now says.
- **Default values for an interactive grid's new rows** (sprint 167): `columns.<col>.default` (text with `&ITEM.`)
  or `default_sql` (a SELECT) fills *Add row* and the single row view's new row, without JavaScript. A new row left
  at its defaults counts as blank and isn't inserted.
- **Login region `{"autofocus": false}`** (sprint 167): the cursor is no longer always put in the user name field.

### Changed
- **Items in any region type** (sprint 167): items placed in a tree, chart, map, cards, calendar or other region are
  shown under its content instead of not at all (reports, forms and static content place them as before; a login
  region still leaves them out).
- **Button positions** (sprint 167): a `region` (or empty) position button in a form or static region's bottom bar
  now comes before the `next` button, which is always the last.
- **Sample apps**: Sample Dynamic Actions' tree page sets a hidden item in the browser and shows an item in the tree
  region; Sample Interactive Grids' new rows get their defaults from the columns instead of JavaScript; the UX
  Pattern Catalog's sign-in region leaves the focus alone.

## [0.86.0] - 2026-11-06

### Added
- **Every feature in a sample app** (sprint 166; no migration): `test/sample-coverage.test.ts` checks that each value
  of the application components' catalogues (region, item, process, validation and computation types, dynamic action
  events, actions and conditions, server-side condition types, button positions, page templates and more) is used by
  HR or an App Gallery sample app, which `test/gallery.test.ts` installs and renders page by page; the few that need
  an outside service are listed with the reason. `scripts/check-sample.ts` checks one sample while you write it.
- **`meta.mail_available()`** (migration 155): whether the application may send e-mail now (an enabled mail service
  with a From address). A Send E-Mail process or `meta.send_mail` without one raises an error and rolls back the
  submit; this function, as the process's condition, makes the mail optional (found by Sample Processes).
- **App Gallery: Sample Validations and Sample Processes**, and the other samples extended to cover the rest: Sample
  Dynamic Actions (every event and action), Sample Interactive Grids, Calendar and Maps (their component events, the
  Display Map item, geocoding), Sample Approvals (the workflow diagram, human task processes, the notification bell,
  a navigation menu with badges from SQL, live badges, a `timer` dynamic action) and the UX Pattern Catalog (item and
  region types, positions, page templates, button positions).
- **HR example, part 80**: HR's notifications on the notification bell (opening a leave request), badges from SQL on
  the navigation bar, a shortcut and a button, live badges every 30 seconds and a `timer` dynamic action; **part 81**:
  the search type `vector` next to the hybrid search (with pgvector).

### Fixed
- **`&ITEM.` in validation messages and process success messages** is filled in, as in APEX (found by the new Sample
  Validations): `The name &P3_NAME. is taken.`, `Order &P3_ID. created.` (the values after the process). The values
  are escaped like the rest of the message.
- **A Before Submit dynamic action no longer stops the submit** a user starts with a button or Enter: after the
  actions (a confirm accepted, say) nothing happened; only a submit from JavaScript went ahead (found by Sample
  Dynamic Actions; an e2e test now clicks a real button).
- **Set Style on an item** styles its field, as in APEX: a colour set on the item's wrapper didn't show.
- **Trigger Geocoding on the address item's own change** no longer looks the chosen address up again and reopens the
  list (found by Sample Maps).
- **Push notifications without `PGKILN_SECRET_KEY`**: the missing key is logged once, not on every page.
- **Header buttons of a collapsible region** are no longer inside its toggle (`<summary>`), where screen readers heard
  nested controls (axe: nested-interactive); they sit beside it and stay visible while the region is collapsed (found
  by Sample UX Patterns).
- **Navigation bar entries with an icon and a badge** keep the badge in their accessible name: on small screens the
  label is hidden visually instead of being replaced by an `aria-label` (axe: label-content-name-mismatch).
- **Docs: Reset Pagination** acts on interactive grids; a report starts on its first page after any submit anyway.

## [0.85.0] - 2026-11-06

### Added
- **Every App Builder screen in the eleven builder languages** (sprint 164; no migration): Team Development, mail
  services, Data Reporter datasets, REST data sources and catalogs, workspace files, remote servers, web credentials,
  template components, vector providers, AI services, the AI assistant and AI agents, blueprints, JSON sources, the
  REST API page, globalization, remote databases, debug messages and the installation log, sign-in settings, the
  Create Application and create page wizards, Theme Roller, features, OpenTelemetry, the Form Designer, utilities,
  subscriptions, working copies, application groups, *Find my workspace* (its mail in the language of the page it was
  asked from), static application files, locks and developer comments, automations, workflow versions and
  migration, plug-ins, the App Gallery, PWA settings, search, backups, availability, feedback, cross-application
  reports, workspace export / import, upgrade application, page layouts, dependencies, UI defaults and supporting
  objects. Property names and help, and the Advisor's checks (shared with `pgkiln advise`), stay English by design.

## [0.84.0] - 2026-11-06

### Added
- **In-app notifications** (migration 154; APEX: a notification bell in the header): Settings → User Interface →
  *Notification bell* gives signed-in users a bell with their unread count and newest notifications; opening one marks
  it read and goes to its page (a link signed for the recipient), *Mark all read*, and the page
  `/a/<alias>/notifications`. Application code adds them with `meta.notify(user, title, body, page, items, icon, push)`
  or the new process type `send_notification`; `meta.unread_notifications()`, `meta.mark_notifications_read()` and
  the view `meta.my_notifications`. `push => true` also sends a push notification. A user keeps the newest 500.
- **Badge queries on list entries**: a static list entry's badge can come from a SELECT (`badge_query`), as a
  button's can, in list regions, the navigation menu and the navigation bar.
- **Live badges** (Settings → User Interface → *Live badges*, 10 to 3600 seconds): an open page refreshes the badges of
  its navigation menu and bar, its buttons' badge queries and the bell in place, not while the tab is hidden, at once
  when a push notification arrives. These requests don't keep an idle session alive.
- **Dynamic action event `timer`**: actions every so many seconds (the trigger, 5 to 3600) while the page is visible,
  e.g. `refresh_region`.

### Fixed
- A sign-in or *Mark all read* `next` address with dot segments (`/a/<alias>/../…`, also `%2e%2e`) goes to the
  application's home page instead.

## [0.83.0] - 2026-11-06

### Added
- **Component events for dynamic actions** (CD-3, part 2; migration 153): `grid_row_init` (Add row, Duplicate) and
  `grid_save` (on the page that comes back) for grids, `calendar_date_select` and `calendar_view_change` for
  calendars, `map_object_click` and `map_change` for maps, `tree_selection_change` for trees; the trigger is the
  region. The condition sees the event's value (a date, the view, a map row's new `id` column, the zoom level, a node
  id); a `cancel_event` keeps a calendar's Create link or a tree node's link closed. A `set_value` without SQL on a
  component event puts that value into its affected items; an Execute JavaScript function gets the component's
  element as `element`.
- **The SQL Workshop tools and the region and report settings in the eleven builder languages** (CD-8; no
  migration): SQL Monitor, Top SQL, Quick SQL (its syntax help too), SQL Scripts, Generate DDL, Schema Comparison,
  Change Log, Charts, Unload Data, Load Data, Sample Data (the 29 generators and their options), Query Builder, the
  object menu, Data Modeler, Utilities, Object Reports, About Database, the SQL Workshop's AI, Schema Export /
  Import, Scheduling (a schedule in words too: "Every Monday at 08:00" in the developer's language), RESTful
  Services (modules, templates, handlers, Try it, AutoREST), the Object Browser's data security and document view,
  and every region's and report's settings form in the Page Designer. About 2,000 texts per language.
### Changed
- **Builder spacing**: regions and two-column rows stacked on a page always have a gap between them (13 pages had a
  region touching the one above, e.g. an application's REST API page, a workspace, the mail queue, network access,
  globalization, AI services, team templates, database users).
- **An application's REST API page, reorganised**: one introduction with the status (PostgREST reachable, a dedicated
  role, pgkiln_authenticator's grant) as pills at the top; Setup and Issue a token side by side as compact forms;
  Endpoints with the curl examples under them; OAuth clients with their actions in one row and the New client form
  behind a button once a client exists.

## [0.82.0] - 2026-11-05

### Added
- **Workflow Diagram region** (CD-7; migration 152): one workflow instance (its id in an item) drawn in a page with the
  steps it went through, where it is now and a failed step, each step's history as a tooltip; only instances the user
  started or administers. Server-rendered SVG.
- **Map layers Lines, Polygons and Extruded Polygons** (CD-6; no migration): a layer draws its rows' shapes with fill
  and line colours, width and opacity, fixed or per row; extruded polygons are shaded by a height column (drawn flat).
  The Page Designer's map settings offer the kinds and the style per layer.
- **Item types Image Upload, Text Field with autocomplete, Percent Graph and Display Map** (CD-5; migration 151).
  Image Upload is a file item for pictures (image/* only, cropping, a maximum size before upload); autocomplete a text
  field with suggestions from the list of values; Percent Graph a 0–100 bar; Display Map a small map of "lat,lng" with a
  pin from the map regions' tile server.
- **Process types APEX applications rely on** (CD-4; migration 150): Close Dialog (with items handed to the page
  below), Clear Session State, Reset Pagination, User Preferences, Server Side Geocoding, Print Report (a document
  template or report query), Human Task – Create and – Manage (approve, reject, complete, claim, release, delegate,
  cancel) and Form – Initialization. Settings in the attributes, checked when saved and when the process runs.
- **More dynamic action events, conditions and actions** (CD-3, part 1; migration 149). Events double click, key down,
  key press, mouse enter / leave, select, resize, scroll, page unload, before refresh and facets change; client-side
  conditions greater / greater or equal / less / less or equal and not in list; actions Cancel Event (also stops a
  button's submit, a typed key or a refresh), Set Style (listed CSS properties, checked values), Collapse / Expand
  Tree, Show AI Assistant, Trigger Geocoding and Open report dialog.
- **Validation types like APEX's** (CD-1; migration 148): rows returned / no rows, function body returning a Boolean
  or the error text, item not null / not null or zero / not zero / no spaces / alphanumeric / numeric / a valid date
  (in the application's date format) / a valid timestamp, item = / != value, item in / not in a colon list, contains
  only / at least one / none of the characters, besides SQL expression and regular expression. Validations also get an
  authorization scheme, *Always execute* (they run for DELETE too) and a display location (inline and in the
  notification, inline, or the notification only). The database refuses a type without its item or expression; the
  Advisor names SQL validations a type says exactly.
- **Server-side condition types for every component** (CD-2; migration 147). Regions, items, buttons, dynamic
  actions, validations, processes, computations, branches and application computations share one catalogue, like
  APEX's: SQL expression, rows returned / no rows, PL/pgSQL function body, request in / not in, item null / not null /
  zero / not zero / null or zero / = / != value / = / != another item / in / not in a colon list, current page in /
  not in, page is / isn't a modal dialog, user signed in / public, language in / not in, always / never. The simple
  types are decided without a query; the database refuses malformed ones (`meta.condition_ok`). Items, validations
  and dynamic actions get a server-side condition for the first time (an item or dynamic action whose condition
  fails isn't on the page and takes no value). Regions and buttons keep `condition` as the expression, SQL without
  a type, so older exports import unchanged. The Page Designer's tree shows each condition in words in the builder's
  eleven languages, and the Advisor names SQL conditions a declarative type says exactly.

## [0.81.0] - 2026-11-05

### Added
- **Vector providers with a model in the database** (AP-1 leftover, APEX's ONNX models; migration 146): type
  `database_model` with engine `pgml` (PostgresML's `pgml.embed(model, text)`, Hugging Face models incl. ONNX) runs
  the embedding inside PostgreSQL as the query's role, with no AI service: vector columns kept at once by their
  trigger, searches embedding the text in the query, Retrieve tools, `meta.embed`. The builder's form says when
  PostgresML is missing; the model name is checked and passed as a value.
- **More of the builder in its eleven languages** (WS-7 leftover; no migration): Workspace utilities, the workspace
  Dashboard, Mail queue, Network access, Instance settings and LDAP directories (285 texts each in Deutsch,
  Español, Français, Italiano, Nederlands, Português, 中文 (简体), 中文 (繁體), 日本語 and 한국어). English is unchanged.
- **Database users in the eleven builder languages** (WS-7 leftover; no migration): the list, filters, the role form, the
  SQL review and the drop page (140 texts). English is unchanged.

## [0.80.0] - 2026-11-05

### Added
- **Streamed AI answers** (WS-4 leftover; no migration): with JavaScript, the AI assistant region writes the answer
  into the conversation as the model produces it and names the tool it is using; then the page loads with the
  formatted answer, links and actions. Server-sent events on the same Send URL (`Accept: text/event-stream`), the same
  checks as the form; without JavaScript nothing changes. Claude streams as before; OpenAI, Gemini and
  OpenAI-compatible services are asked to stream with usage, and an endpoint that refuses it gets the plain request.
- **Migrating running workflows inside parallel branches** (WS-6 leftover; migration 144). An instance whose branches
  are still running moves to a newer version as a whole: its main path at the join and each open branch at its own
  step are mapped and checked with the same rules (a join stays a join, a branch not onto its own join), and the
  branches' join and split are renamed so the join counts them. `meta.migrate_workflows` returns a row per path (new
  column `branch`); the builder's page lists the branches' steps and previews each path.
- **Remote databases** (AP-7 leftover, APEX's REST Enabled SQL; migration 145). Workspace utilities → Remote databases
  (administrators): another PostgreSQL database's tables as `postgres_fdw` foreign tables in a local schema of their
  own, granted (read only or also writing) to chosen application roles, so regions, reports, forms, grids and lists of
  values query them like the application's own tables. The password lives only in PostgreSQL's user mapping; *Test the
  connection* is rolled back; *Import again* picks up remote changes; *Delete* drops the schema and the server.
## [0.79.0] - 2026-11-05

### Added
- **The Advisor checks JSON sources' views against their data profile** (AP-8 leftover; no migration). A view that
  doesn't exist is an error; a view the source didn't make, a column added to or removed from the profile without
  making the views again, a column of another type, or a path, read-only flag or key the view's trigger writes back
  differently is a warning that points to *Create views*. Also in `pgkiln advise`.
- **`pgkiln advise --offline`** (AP-10 leftover; no migration): an export's files are checked without a database —
  references between components, the login page and page groups, the pages' security defaults, workflow steps,
  process settings and JSON source profiles — with the same findings and files as the full check for what it covers;
  SQL is not planned. The MCP tool `advise_app` takes `offline: true` with a `path`. The Advisor's checks that need no
  database now run on rows from either source (`entriesOf`, `rowsOfDoc`, `adviseDoc`).

## [0.78.0] - 2026-11-05

### Changed
- **AI provider texts name all four providers** (AP-11; migration 143, HR part 78). The builder's *AI services* card,
  the AI assistant region's help, the guide (chapters 4, 6 and 11), the parity page, the website and the HR example's
  pages 37 and 38 said "Claude or OpenAI"; since 0.52.0 an AI service can also be Gemini or any OpenAI-compatible
  endpoint (Ollama, vLLM, Azure OpenAI, a gateway), and they now say so. The comment on `meta.ai_service` too; a test
  keeps "Claude or OpenAI" from coming back outside the release history.

## [0.77.0] - 2026-11-04

### Added
- **`pgkiln advise`: the Advisor for CI** (AP-10; APEX 26.2: APEXlang static analysis with SQLcl CodeScan; no
  migration). `pgkiln advise <path | alias> [--format text|json|sarif] [--fail-on error|warning|info|never]`: an export
  (directory, `.zip` or JSON) is imported under a temporary alias in a transaction that is always rolled back and
  checked there (SQL planned as the application's role, references, security); an alias checks the application in the
  database. **SARIF 2.1.0** gives each finding a stable rule id and the file of its page or component in the export,
  so GitHub code scanning annotates pull requests (a workflow is in chapter 18). Exit code 1 from `--fail-on`.
- **Security checks in the Advisor**: a page without sign-in that writes data (warning); a signed-in page that writes
  data with no authorization scheme on the page or the process, in an application with schemes (note); unrestricted
  page protection with items (note; warning when the page writes data); session idle time over 120 minutes or length
  over 24 hours (warning).
- **Working copies and locks from the command line and MCP**: `pgkiln working-copy list|create|compare|merge|refresh|delete`
  (conflicts resolved with `--prefer copy|main` or `--take <component>`; a merge refused while another developer holds
  a lock), `pgkiln lock` / `unlock` (another developer's lock only with `--force`, logged), changes logged under
  `--as` / `PGKILN_DEVELOPER`; the MCP tools `advise_app`, `working_copy` and `lock_app`.

### Fixed
- The Advisor runs its queries one at a time on a single connection (an import's `--check`), so pg no longer warns
  about concurrent queries on one client.

## [0.76.0] - 2026-11-04

### Added
- **The interactive report's 26.2 dialogs** (AP-9; APEX 26.2: multi-select filters, date-range filtering and
  drag-and-drop column ordering; no migration). *Actions → Filter* has the operators **is one of** and **is not one
  of** (values ticked in a list of the column's values with counts and a search, or typed with commas; stored as a
  JSON array, at most 100), **is between** (two values, both included, either may stay empty; on a date column the
  date picker in the application's date format, and the last day as a whole) and **is in** a period on a date column
  (today, yesterday, the last 7 or 30 days, the next 7 days, this or last month, this or last year, computed when the
  report runs). The dialog shows the fields the operator needs; every field stays without JavaScript. Filters are
  chips in words (*Job is one of CLERK, ANALYST*), also in the PDF and in *Ask in your own words*, whose AI answers
  and editable chips take the new operators; highlights keep the one-value operators. *Actions → Columns* lists the
  columns in their order: drag one to another place or move it with its arrow buttons (announced; without JavaScript
  they submit the dialog); the order (`r<id>_o`) is a chip that puts it back and is kept in saved reports.

### Changed
- A report's CSV, Excel and PDF downloads follow the columns as shown: in the user's order and without the columns
  the user hid (*Actions → Columns* or a heading's menu).

## [0.75.0] - 2026-11-04

### Added
- **JSON sources and document views** (AP-8; APEX: JSON Sources, JSON Relational Duality Views; migration 142).
  Shared Components → Data Sources → **JSON Sources**: a `jsonb` column of an application's table (or a table of
  documents) described by a data profile, proposed from up to 200 documents (*Propose from the data*: a typed column
  per path, nested objects flattened, a view per array of objects or of values). **Create views** makes
  `security_invoker` views with the table's grants (one transaction, recorded in the Change Log): a typed column per
  path (a value of another type reads as NULL) and, per array, a row per element with a stable `row_key` and its
  `position`. Their INSTEAD OF triggers (`meta.json_source_write`, `meta.json_array_write`, SECURITY INVOKER) write
  only the changed paths in one `UPDATE` of the row (`meta.jsonb_patch`), so keys the profile doesn't know stay; an
  element changed meanwhile is not overwritten. Forms, reports, interactive grids, master-detail, AutoREST and MCP use
  the views like tables; **Create page** makes a form with a detail grid per array. SQL Workshop › Table Properties →
  **Document view…**: a row with its child tables (by foreign key) as one `jsonb` document; writing it updates the row,
  upserts the children it lists and deletes the ones it leaves out (`meta.json_document_write`). Reports get **JSON
  path columns** (`json_columns`: `title=profile:title; first=profile:skills.0.name`), columns like the others. The
  JSON sources travel with the application's export (`json_sources`). HR example part 77: `hr.emp.profile`, source
  EMP_PROFILE and page 51 *Employee profiles* (a report with JSON path columns, the form and skills and languages as
  detail grids).

## [0.74.0] - 2026-11-04

### Added
- **Static workspace files, remote servers and workspace web credentials** (AP-7; APEX: Static Workspace Files, Remote
  Servers, workspace-level Web Credentials; migration 141). Three Workspace utilities pages for the current workspace
  (its developers see them, its administrators change them). **Static workspace files** (`/builder/workspace-files`):
  CSS, JavaScript, JSON, images and fonts with the static application files' names, types (no HTML), 5 MB limit and
  headers, served to each application of the workspace at `/a/<alias>/workspace-files/<name>` and loaded with
  `#WORKSPACE_FILES#name` in *Every page loads* or a page's file list; `#WORKSPACE_FILES#` and `#APP_FILES#` in HTML,
  templates, list entries and links become those addresses. **Remote servers** (`/builder/remote-servers`): a static
  id, this installation's base URL and/or an environment variable `PGKILN_SERVER_<NAME>` that wins when set, and a
  default web credential; REST data sources (`server` + a path), REST source catalogs and AI services (a server and a
  path) name a server instead of a full URL, so changing the server moves every source on it; the resolved URL passes
  the allow-list, the workspace's network access list and the address checks; the network access page shows each
  server's host; renaming a server moves the workspace's sources and catalogs; the Advisor and the import message name
  a server the workspace lacks. **Workspace web credentials** (`/builder/workspace-credentials`): used by name by every
  application of the workspace (an application's own credential of the same name wins), secrets encrypted with
  `PGKILN_SECRET_KEY`, write-only, never exported, unreadable by the runtime role, rotated by `pgkiln admin
  rotate-key`. The workspace export carries the three (servers keep their local base URL on import; credentials
  without secrets). HR example part 76: remote server CRM for the HR API sources, and `brand.css` as a workspace file.

## [0.73.0] - 2026-11-04

### Added
- **Shuttle, Select One and Select Many items; Classic Report, Breadcrumb and Help Text regions** (AP-4; APEX: the
  Shuttle item, 24.2's Select One and Select Many, and the Classic Report, Breadcrumb and Help Text regions;
  migration 140). Item type `shuttle`: two lists (available, selected) with a filter, *Move*, *Move all*, *Remove*,
  *Remove all* and ordering buttons, double-click and keyboard (Enter, Delete, Alt+↑/↓); the chosen values are stored
  colon-separated **in their order**. `select_one` and `select_many`: a search field over the list of values with a
  list box (arrow keys, Enter, Escape), chips with a remove button for Select Many. All three are plain select lists
  without JavaScript, are checked against their list of values on submit, cascade, and show their display values
  when read-only. Region type `classic_report`: the report renderer without the Actions menu, column menus, saved
  reports, downloads or the interactive settings in the URL, with `report_template` (`standard`, `value_pairs`,
  `badges`, `media_list`) and `pagination` (`total`, `range`, `none`). `breadcrumb`: the page's trail for the
  Breadcrumb bar (the title bar then leaves its own out). `help_text`: the page's new **Help text** (page properties;
  Markdown with `&ITEM.` substitutions). All six in the Page Designer's gallery (11 builder languages), the property
  editor and the region type help; the Advisor warns about a list item without a list of values. HR page 50
  (*Project team*) uses them.

## [0.72.0] - 2026-11-04

### Added
- **OpenTelemetry** (AP-6; APEX: Workspace Utilities → OpenTelemetry, migration 139): Workspace utilities →
  **OpenTelemetry** sends traces, logs and metrics to an OpenTelemetry Collector over OTLP/HTTP (JSON), or set it with
  the standard `OTEL_*` variables. A trace per application request with a span per SQL statement, outgoing web call
  (REST data sources, `invoke_api`, `meta.web_request`; the W3C `traceparent` goes along), AI request (tokens) and AI
  tool call; mail sending and workflow steps as traces of their own. A sample ratio that still sends every trace with
  an error. Values (SQL literals, bind values, query strings, tool arguments) only when *Include values* is on; the
  user hashed, by name or not at all. Logs of errors, refused access and failed sign-ins; metrics of request
  durations, errors, sign-in failures, AI tokens, mail, the job, mail, workflow and embedding queues and the
  connection pools. Optional **browser spans** of the page load and Ajax calls, relayed by pgkiln with a signed token
  (the browser never sees the collector). **`GET /metrics`** in the Prometheus format for administrators and a
  metrics token (`PGKILN_METRICS`, `PGKILN_METRICS_TOKEN`). Each workspace can switch its applications off or also
  send them to a collector of its own (through its network access list); headers are stored encrypted and rotated by
  `pgkiln admin rotate-key`.

### Changed
- `pgkiln admin rotate-key` and the lockout checks also cover instance settings that hold a secret
  (`meta.instance_setting` rows named `*_enc`, which only the owner role reads).

## [0.71.0] - 2026-11-03

### Added
- **Create page like APEX's Create a Page** (AP-3): *Create page* opens a grid of page types with small previews
  (tabs Component, Feature and Copy). A type on a table asks for the table first; the others go to their options at
  once; *Create pages with AI* and the App home's quick form stay.
- **New page types** (`meta.generate_page`, migration 137): Interactive report (alone), Smart filters, Search page
  (over chosen search configurations, or a new one on a table), Data loading (a data load definition and its
  upload page), Tree (id, parent from a self-referencing foreign key, label), Timeline, Media list, Content row and
  Comments (built-in template components), Dashboard (charts chosen from the data), Wizard (a page per step with a
  wizard progress list; Finish inserts the row), Unified task list and Workflow console.
- Built-in template component **Content row** (`ut_content_row`); a checkbox group can show its values as switches
  (`{"switches": true}`).
- **Add feature** (Create page → Feature, App home → Tasks → Add feature page): Access control, Activity reporting,
  Configuration options, E-mail reporting, Feedback, About page, Login page, Theme style selection and Push
  notifications. Each lists what it adds before it creates it, installs once and is greyed out afterwards.
- **Configurable build options**: `meta.build_option.configurable` (exported; older exports get false); the
  Configuration page switches them for the application's administrators through `meta.configurable_options()` and
  `meta.set_configurable_options()` (only as the application's role, only admins, only configurable options).
- **Activity report by mail**: `meta.send_activity_report(to, days)` for the application's automations and
  administrators; the E-mail reporting feature sends it weekly to the application setting `EMAIL_REPORT_TO`.
- **Create page as copy**: a page of this or another application of the workspace under a new number and name
  (`P<n>_` items renamed, also in the page's code; links to itself follow), with the shared components it refers to
  (lists of values, authorization schemes, build options, lists, template components, search configurations, data
  load definitions) mapped to the target's or copied; `meta.copy_page` and `meta.page_shared_refs`.
- **Application Utilities** (AP-5; APEX: Application Utilities, migration 138): a *Utilities* tab per application with
  the Advisor, Search, Debug, Activity, Backups, Working copies and Export, an application dashboard and recently
  updated pages. **Database object dependencies**: the tables, views, sequences and functions the application's SQL
  uses (parsed as its role, nothing runs), with the components that use them; missing objects and grants the role
  lacks in red. **Change history**: every added, changed or deleted component with who, when and a diff, for builder
  changes and imports with `--replace` (kept `CHANGE_HISTORY_DAYS`, default 365). **Upgrade application**: components
  that can use a newer default (date pickers on date columns, popup lists of values on large tables, a navigation
  appearance) with a preview. **UI defaults** (APEX's Attribute Dictionary): a label, format mask, help, alignment and
  list of values per column, used by the page and application wizards and seeded from column comments. An
  **application checksum** (SHA-256) with one per page, also sent by Export as `X-Pgkiln-Checksum`; an icon browser.

## [0.70.0] - 2026-11-03

### Added
- **Vector providers** (AP-1; APEX: Vector Providers, `APEX_AI.GET_VECTOR_EMBEDDINGS`): Shared Components ›
  Generative AI › **Vector providers** turn text into an embedding: an AI service with an embedding model (OpenAI
  `text-embedding-3-*`, Gemini, any OpenAI-compatible endpoint such as Ollama; through the official `openai` SDK's
  embeddings API, the key stays with the AI service, the application's daily limits apply, every call is logged
  under AI usage as *embedding*) or a SQL / PL/pgSQL function returning `vector`. The dimensions are checked on every
  embedding and against vector columns; **Test** embeds a sample text. Providers are exported with the application
  (`meta.app.vector_providers`, migration 136; older exports get none). `meta.embed(text, provider)` returns a
  function provider's embedding in SQL as `real[]`, running the function as the caller; an AI service is called by
  the server only.
- **pgvector detected**: Workspace utilities › **Vector providers** says whether the extension is installed, offers
  administrators *Create extension vector* when the server has the package, explains what is missing otherwise, and
  lists the workspace's providers and vector columns. pgkiln still installs without pgvector: nothing in `meta` uses
  the `vector` type.
- SQL Workshop › Table Properties › **Add vector column…** (also in a table's ⋯ menu): `vector(n)` from a provider,
  an HNSW index for the distance (cosine, L2, inner product) and a trigger that re-embeds a row when its source
  columns change: at once in the trigger (function providers) or through a queue (`meta.embedding_queue`) that the
  server works in batches within the provider's requests per minute (`EMBEDDING_INTERVAL_S`, default 5 s;
  `EMBEDDINGS=off` on servers that should not embed), retrying failed batches with backoff. The rows already there
  are queued at Apply; **Backfill** (with progress: rows embedded, queued, failing) queues the rows without an
  embedding, or all. Previewed, applied in one transaction, recorded in the Change Log.
- **Vector and hybrid search configurations** (APEX: search type *Oracle Vector Search*): search type `vector` finds
  the rows nearest to the search text's embedding (provider, vector column, distance, minimum similarity), `hybrid`
  ranks full-text and vector results together by reciprocal rank fusion (key column). The searches run as the
  application's role, so row level security decides what is found; the vector is a query parameter and pgvector's
  operators are schema-qualified. The Advisor checks the provider, the column's dimensions and the HNSW index.
- **Retrieve (RAG) tools for AI agents**: an AI tool of type *retrieve* names a search configuration; the model
  gives a text and gets the best rows' title, text and score, as the application's role in a read-only
  transaction, logged under AI usage › Tool calls like the other tools.
- HR example part 72: `hr.policy` gets *Relocation leave*, a managers-only *Salary bands* and row level security;
  with pgvector, the function provider `POLICY_EMBEDDINGS` (a stand-in model of eight topics), an `embedding`
  column with an HNSW index and a trigger, the hybrid configuration `POLICIES_MEANING` on page 42 (*time off for a
  family move* finds *Relocation leave*) and page 49 *Policy questions* with the agent `POLICY_AGENT` and its
  Retrieve tool.
- CI's main test job runs on the `pgvector/pgvector:pg17` image; the upgrade jobs stay on `postgres:17`, without
  pgvector.

## [0.69.0] - 2026-11-03

### Added
- **Full-text search configurations** (AP-2; APEX: a search configuration's search type *Oracle Text*): Shared
  Components › Search configurations has a **search type**, `standard` (each word anywhere in a column, as before) or
  `fulltext`: PostgreSQL full-text search on a `tsvector` column, an expression, or one built from the searchable
  columns, in a text search configuration (`english`, `dutch`, `german`…; by default the application language's,
  else `simple`; checked against `pg_ts_config` and passed as a query parameter). The user's text is read with
  `websearch_to_tsquery` (`"phrases"`, `or`, `-word`), so *running shoes* finds *run* and *shoe*; the best match comes
  first (`ts_rank_cd`) and the matched words are highlighted by `ts_headline` (escaped; only its own marks become
  `<mark>`). With `pg_trgm` installed a configuration can suggest **Did you mean** when nothing is found; without it
  nothing is suggested. Migration 135 (no change to the export format: the new fields travel with the configuration,
  older exports get the defaults).
- SQL Workshop › Table Properties › **Add full-text search…** (also in a table's ⋯ menu): text columns with weights
  A–D and a text search configuration become a stored generated `tsvector` column and a GIN index; the DDL is
  previewed first, applied in one transaction and recorded in the Change Log.
- A report's search box also uses full-text search on a `tsvector` column of its source (the `fulltext` attribute,
  or the only tsvector column the user may see; `fulltext_config` for its configuration): rows whose text contains
  the search text or whose tsvector matches it.
- The Advisor warns when a full-text configuration's tsvector column has no GIN index (or the tsvector is built on
  every search), and reports a text search configuration that doesn't exist or a column that isn't a tsvector.
- HR example part 71: `hr.policy` gets a generated `search_vector` with a GIN index, and page 42 *Search* searches
  the policies with the full-text configuration `POLICIES`.

## [0.68.0] - 2026-10-27

### Added
- **Five more builder languages** (SEC-5; APEX: the builder's ten languages): Italiano, 中文 (简体), 中文 (繁體),
  日本語 and 한국어, on the sign-in page's links and in the status bar's language menu, next to Deutsch, English,
  Español, Français, Nederlands and Português. They cover the same screens as the other languages, Developer ›
  Security included. In Chinese, Japanese and Korean the builder uses the system's fonts for that language, and
  Korean wraps between words. No migration: `meta.developer.language` already takes `zh-CN` and `zh-TW`.

## [0.67.0] - 2026-10-23

### Added
- **Lockout checks** (SEC-6, the rest): Instance settings starts with what could keep people out later, and the
  Workspace home tells administrators how many need attention: stored secrets that `PGKILN_SECRET_KEY` can't decrypt
  (or no key at all), whether an administrator confirmed a backup of the current key (*I have a copy of this key*,
  kept per key fingerprint), the server's clock against the database's and GitHub's (authenticator codes fail from
  about 30 seconds), passkeys made for another domain than `PUBLIC_URL` gives with who has no other factor, and a
  workspace that requires single sign-on without a break-glass administrator (or one without a second factor). The
  server logs the same problems when it starts.
- `pgkiln admin rotate-key [--dry-run]` re-encrypts every stored secret from `PGKILN_OLD_SECRET_KEY` to
  `PGKILN_SECRET_KEY` in one transaction (nothing changes when a secret fits neither key; a second run is harmless);
  `pgkiln admin key-backed-up` confirms a copy of the key; `pgkiln admin check [--url <address>]` prints the checks
  and, before a move to another address, which passkeys would stop working.

## [0.66.0] - 2026-10-23

### Added
- **Checking that an identity provider really did multi-factor sign-in** (SEC-4; APEX trusts the provider's policy):
  Users → Identity providers → *Multi-factor sign-in*. *Require multi-factor sign-in at this provider* refuses
  sign-ins, to applications and to the builder, unless the ID token's `amr` or `acr` (OpenID Connect) or the
  assertion's `AuthnContextClassRef` (SAML) is one of *Values that mean multi-factor* (default `mfa`, Entra ID's
  `multipleauthn` and SAML's two-factor classes); *Ask the provider for* sends `acr_values` or a
  `RequestedAuthnContext`. **Step-up through the provider**: a single sign-on session that opens a page behind a
  scheme with *Second step within (minutes)* goes back to its provider (`prompt=login`, `max_age=0`; SAML
  `ForceAuthn`), which must answer with a fresh multi-factor sign-in of the same identity. A provider's multi-factor
  sign-in counts as a recent second step. *Ask pgkiln's own second step after this provider* applies the
  application's two-factor rule (and a developer's factor in the builder) after the provider, for providers that
  cannot enforce MFA. Migration 134.

### Changed
- Application settings → **Sign-in** is regrouped: *Sign-in methods* (password, LDAP directories and identity
  providers together), *Sign-in page*, *Staying signed in* (Keep me signed in, session sharing) and *Two-factor
  sign-in*, with shorter help texts.

## [0.65.0] - 2026-10-23

### Added
- **Two-factor sign-in for application users, part 2** (SEC-3; beyond APEX): **passkeys** (WebAuthn: fingerprint,
  face, screen lock, security key) on *My account* and at the second step, also as the first factor a user adds while
  signing in; **Offer a code by e-mail** (Sign-in methods) for users who have an app or a passkey, never as their only
  factor (three per sign-in, five per hour); **step-up**: an authorization scheme's *Second step within (minutes)*
  makes its pages ask for the second factor again (*Confirm it's you*) and then open; **REST API tokens**: the
  builder's *Issue a token* refuses accounts the application requires two-factor sign-in of, and *REST API → Users
  create their own tokens* lets users create one on *My account*, after a recent second step when required. Shared
  Components → Access control shows who has a second factor. Migration 133.

## [0.64.0] - 2026-10-22

### Added
- **Two-factor sign-in for application users** (SEC-3, part 1; APEX has none for its accounts): Application
  settings → Sign-in methods → *Two-factor sign-in*: off, optional, required, or required for some roles. After the
  user directory's password or an LDAP directory, users give a code from an authenticator app or a recovery code;
  without an app, a user the application requires it of adds one while signing in (QR code, first code, ten recovery
  codes shown once). *My account* adds and removes apps and makes new recovery codes; Users shows who has an app and
  resets it with a reason. Wrong codes count as failed sign-ins. A *Keep me signed in* or shared sign-in skips the
  step only when it was made with one. The Advisor warns when users with the role `admin` sign in with only a
  password. Migration 132.

### Changed
- A sign-in through an identity provider is remembered (*Keep me signed in*, session sharing) with its own method
  (`sso:<provider>`) instead of `password`.

## [0.63.0] - 2026-10-22

### Added
- **Single sign-on for developers** (SEC-1): the OpenID Connect and SAML providers and LDAP directories that
  applications use can sign developers in to the builder too (*Builder sign-in* on the provider's or directory's
  page). The sign-in page shows *Sign in with …* for each provider and a *Sign in with* choice for directories.
  Developers are found by the provider's stable subject; a developer links an identity on Security, or an existing
  one is linked by user name when the administrator allows it (never a break-glass administrator). New developers
  can be created from a developers group, and an administrators group decides who is an administrator at every
  sign-in. A provider's sign-in skips pgkiln's own second step (the provider decides). Migration 131.
- **A workspace can require single sign-on** of its developers (the workspace's page, *Single sign-on*): the pgkiln
  password and a passkey alone are refused, except for **break-glass administrators** (Developers → *Make
  break-glass*), who must exist before the rule can be turned on. `pgkiln admin builder-sign-in password` turns the
  rule off on the server.

## [0.62.0] - 2026-10-22

### Added
- **Sign in with a passkey alone** (SEC-2, part 3): the builder sign-in page has *Sign in with a passkey*; the browser
  offers the developer's passkeys for the site (no user name, no password). The device must verify the developer
  (fingerprint, face, PIN), so the passkey counts as both factors. Instance settings → Two-factor sign-in can turn it
  off (on by default). Failures count with wrong passwords.
- **A workspace can require two-factor sign-in** of its developers (the workspace's page, *Preferences*), on top of
  the instance's policy, with the instance's grace period; the page lists who has no factor yet.
  `pgkiln admin set-2fa-policy off` clears the workspaces' rules too. Migration 130.

### Changed
- A developer who signs in with the default password while two-factor sign-in is required of them must change it
  (on Developers) before anything else.

## [0.61.0] - 2026-10-22

### Added
- **Passkeys for developers** (SEC-2, part 2): besides authenticator apps, a developer adds passkeys or security
  keys (WebAuthn: fingerprint, face, screen lock, a USB or NFC key) on the Security page and signs in with
  **Use a passkey** at the second step. pgkiln checks them without a library: the challenge, the address, the relying
  party, user presence, the signature (ES256, EdDSA, RS256) and the signature counter. A passkey belongs to the host
  of `PUBLIC_URL` (or the browser's); `PGKILN_RP_ID` may name a parent domain; passkeys made for another domain are
  marked. Adding one needs JavaScript; codes keep working without it.
- **Trusted browsers**: Instance settings → Two-factor sign-in → *Trust a browser (days)* (0 by default) offers
  *Trust this browser* at the second step; a trusted browser skips it for that many days. Only a hash of the token is
  stored; a new password, removing a factor, a reset or *Forget trusted browsers* ends the trust. Migration 129.

## [0.60.0] - 2026-10-21

### Added
- **Two-factor sign-in for developers** (SEC-2, part 1, and SEC-6): an authenticator app (TOTP, RFC 6238) per
  developer on the new **Security** page (account menu → Two-factor sign-in), with a QR code, ten one-time recovery
  codes shown once, and a second step at the builder sign-in. The secret is encrypted with the instance key;
  recovery codes are stored hashed; every code works once. Administrators require it for administrators or all
  developers (Instance settings) with a grace period, reset another developer's factors with a reason (Developers),
  and on the server `pgkiln admin reset-2fa` and `pgkiln admin set-2fa-policy off` recover from a lockout. The
  policy needs two administrators with an app and keeps them. Logged and mailed to the administrators. Migration 128.
  In all six builder languages.

## [0.59.0] - 2026-10-21

### Added
- **The administration screens in the builder languages** (WS-7, part 4): the user directory (accounts, an account's
  password and application access, account settings), identity providers, Developers and Workspaces (a workspace's
  developers, isolation, database roles, message and banner, preferences, extension links, utilization) follow the
  developer's builder language, with their messages. Role hints under a roles field too (also on Shared Components →
  Access control).

## [0.58.0] - 2026-10-21

### Added
- **Shared Components and the application settings in the builder languages** (WS-7, part 3): the Shared Components
  overview (its groups and links), every component type's list, its editor frame and messages, access control,
  breadcrumbs and component settings, and an application's Settings (all tabs, the security checklist and the
  messages) follow the developer's builder language. Run-time keys `comp.<kind>` now cover every shared component
  type. Still English: the field names and help of a component's form (like the property editor's), the sign-in,
  time zone and PWA parts of Settings that other screens share, and three sign-in lines of the security checklist.

## [0.57.0] - 2026-10-21

### Added
- **More of the builder in other languages** (WS-7, part 2): the SQL Worksheet (toolbar, navigator, output tabs, the
  status bar, the transaction badge and its messages, the file menu, find and replace), the Object Browser (object
  types, tabs, column actions and their messages) and Table Properties now follow the developer's builder language
  (Deutsch, Español, Français, Nederlands, Português). The builder's JavaScript gets its texts from the page
  (`#builder-texts`, keys `js.*`, no inline script); the coverage check covers `public/*.js` too
  ([chapter 12](docs/guide/12-development.md#builder-texts-in-more-languages)). Still English: Table Properties'
  validation messages, and the other SQL Workshop tools.

### Fixed
- The Object Browser's title row (the object, Edit table, Security) wraps on narrow phones instead of widening the
  page.

## [0.56.0] - 2026-10-21

### Added
- **Four more sample apps in the App Gallery** (WS-8 leftover; APEX: Sample Maps, Sample Approvals, Sample Data
  Loading, Sample File Upload and Download): **Sample Maps** (markers and clusters, layers with GeoJSON and a heat
  map, a map filtering a list by distance, a location item, without PostGIS), **Sample Approvals** (a workflow
  started by a form, an approval task for the role approver, the task list and the workflow console), **Sample Data
  Loading** (by column name, through a data load definition, skipping bad rows; example files included) and **Sample
  Files** (a file in the record's columns, several files in a child table, a cropped photo). Sample Reporting's smart
  filters read a phrase. The Sample Apps tab now has thirteen apps ([chapter 3](docs/guide/03-builder.md#app-gallery)).
- **Ask in your own words on faceted search and smart filters** (WS-5 leftover; APEX 26.2). A condition that a
  facet on the page can hold sets that facet instead of a report filter: values (*only clerks*), excluded values
  (*not clerks*, with `exclude`), custom ranges (*salary between 1000 and 3000*) and stars (*rating at least 4*); the
  facets' selections are chips of the Ask box with Remove, and Undo and *start over* include them. A smart filters
  region with `"ask": true` reads its search text as a phrase and offers what its facets can hold as one
  *Understood as* suggestion ([chapter 4](docs/guide/04-pages-and-regions.md#smart_filters)).

## [0.55.0] - 2026-10-21

### Added
- **The builder in more languages** (WS-7; APEX 26.2: the builder's language links). The builder now speaks Deutsch,
  English (the default), Español, Français, Nederlands and Português: the sign-in page offers them as links, the
  status bar has a language menu, and the choice is stored per developer (migration 127,
  `meta.developer.language`). Translated: the builder's frame (rail, top bar, account menu, status bar, standard
  messages, error pages), the sign-in page, the Workspace home, the App Builder home, an application's home and tabs,
  the Page Designer's toolbar, menus, component tree and gallery, and the SQL Workshop's home and tabs; other screens
  stay English until they move over. Builder texts are keyed message files (`src/builder/i18n/`) with a coverage
  check in the test suite ([chapter 3](docs/guide/03-builder.md#choosing-the-builder-language),
  [chapter 12](docs/guide/12-development.md#builder-texts-in-more-languages)).

## [0.54.0] - 2026-10-20

### Added
- **App Gallery: more sample apps, Utility Apps and a UX Pattern Catalog** (WS-8; APEX 26.2: App Gallery). Six
  single-topic **sample apps**, each with its own schema, data, a demo account (demo / demo) and a text on every page
  that says how it is made: *Sample Charts* (all 22 chart types and a drill-down), *Sample Cards*, *Sample Calendar*,
  *Sample Interactive Grids*, *Sample Dynamic Actions* and *Sample Reporting*; the **UX Pattern Catalog** with the
  region templates and template options, button styles, item types and form layouts, alerts, badges, colour classes,
  lists, template components, empty states, a dialog, a drawer and a side column. Administrators install them from
  the gallery (one SQL file each in `examples/gallery/samples/`, run in one transaction) or with `psql -1 -f`. A fourth
  tab, **Utility Apps**, has *Lookup Lists*, *Release Notes* and *Announcements* as blueprints any developer installs
  into the workspace after the review. The tabs show their counts and the search also works without JavaScript
  (`?q=`); an installed sample offers Edit only in its own workspace ([chapter 3](docs/guide/03-builder.md#app-gallery)).

### Changed
- A sample app installed from a single SQL file (also *Tasks*) runs in one transaction with its placement in the
  workspace: a failing script leaves nothing behind and no connection in an aborted transaction.

### Fixed
- Accessibility: a body with the template option *Scroll the body* (`to-scroll`) can be focused and scrolled from the
  keyboard; the value on a column of a single-series column chart with drill-down links no longer differs from the
  link's accessible name (axe `label-content-name-mismatch`).
- **Spacing between stacked regions in the builder**: regions placed one under another (Team Development milestones,
  workspace and DB user pages, working copies, blueprints, the Session Monitor, Data Reporter and ~90 more pages)
  touched each other; they now keep 1rem between them, as in applications. Grids that already space their regions
  (Shared Components, Quick SQL) are unchanged. Also: buttons side by side in a table cell (SQL Scripts), the role
  chips on a user's page and the regions of an application's Feedback page.
- **Side column on wide screens**: on screens wider than about 1760 px the About / Learn more column of the workspace
  home, App Builder, SQL Workshop and Workspace utilities stopped short of the right edge; it now runs along it, and the
  tool tiles and summary tiles of the workspace home fill their row.

## [0.53.0] - 2026-10-20

### Added
- **Data security per table** (WS-13; APEX 26.2: Deep Data Security): SQL Workshop → Object Browser → a table →
  **Security** (also *Security…* in its ⋯ menu) shows the table's row level security policies, a matrix of
  **database roles × columns** with *read* and *update* (written as `GRANT` / `REVOKE` on columns), and **masked values
  per application role** (`meta.has_role()`): empty, `***` or `***` plus the last four characters, in a masking view
  next to the table owned by a role per schema (`<schema>_masking`), so the table's row level security still applies
  inside it. Preview SQL, Apply in one transaction (recorded in the Change Log) or Open in the worksheet. The
  configuration lives in the view's comment: no migration. The mask holds where a role reads the view instead of the
  raw column; the preview warns while a role can still read it. HR example page 48 *Salaries (masked)* (`hr_70`).
- **MCP `run_query` as an application's user**: with `alias` (and `user`) the query runs as that application's database
  role with `meta.app_user()` and `meta.has_role()` set, so grants, column privileges, row level security and masking
  views apply as on the user's pages ([chapter 20](docs/guide/20-ai-agents.md#safety)).
- **App Builder list details** (WS-12; APEX: the Applications report; migration 125): the report shows **Updated by**
  (the developer who changed the application last in the builder, or created, imported or copied it), the number of
  **working copies** (a link to them) and a **lock icon** with its owner when the application is locked; the cards show
  them as small badges. *Updated* is now the later of that change and the application's settings, so a change to a
  page moves it too. Recorded in the new table `meta.app_change` (builder state of the installation: not exported,
  kept by `pgkiln import --replace`, closed to the runtime). Works without JavaScript and on phones.
- **File-level import** (APEX 26.2: APEXlang file-level import): `pgkiln import <dir> --replace --only pages/12`
  (or `--only shared/lovs/jobs.yaml`, repeatable) imports one page or shared component from a directory export (or
  .zip) and leaves the rest of the application as it is ([chapter 18](docs/guide/18-cli.md#importing-one-page-or-component)).
- **Pillar navigation appearances** (WS-10; APEX 26.2 Universal Theme): Theme Roller → *Navigation appearance*
  **Pillar Light** (header and menu on the page's own surfaces) or **Pillar Dark** (header and menu as one dark column),
  for the application or per style, with a **header pillar strip** colour for light and dark mode (per style also from an
  item) and the current page as a filled pill; the Theme Roller's preview has a sample menu. Stored in `meta.app.theme`
  (`appearance`, `strip`, `strip_dark`), so it travels with export and import. No migration.
- **Subtle colour utilities** `u-color-1-subtle` … `u-color-15-subtle` and `u-color-{success,danger,warning,info,neutral}-subtle`:
  tinted backgrounds with AA-contrast text in light and dark mode.
- **Mail queue, a workspace's own mail service and network access** (WS-9; APEX 26.1 / 26.2 Administration;
  migration 126): Administration → **Mail queue** shows queued, sent, failed and retrying mail per hour and per
  workspace / application, the slowest provider calls and the failures with the provider's answer (e.g. the SMTP
  reply), with **Retry** and **Purge** (administrators: every workspace; a workspace's administrators: their own).
  A workspace's administrators can set up the workspace's **own mail service** (any provider, the secret encrypted
  and write-only; its applications without a service of their own send through it). Administration → **Network
  access**: a workspace's list of hosts (`api.example.com`, `*.example.com`, `host:port`) narrows
  `PGKILN_REST_ALLOWED_HOSTS` for every outgoing web call of its applications (`meta.web_request`, REST data
  sources, invoke API, token endpoints, object storage, REST source catalogs), on every redirect hop; refused calls
  go to the debug log and a *Refused calls* list. `meta.mail_queue` records each attempt's provider and duration.

### Changed
- `docs/apex-feature-parity.md` compares with **APEX 26.2**: a new section for the 26.2 workspace items WS-1 … WS-13
  (eight done, five open) and OCI managed identities (not planned); stale rows on facet menus, Comment Out and
  blueprints fixed. 163 features compared, 94% available.
- The navigation menu tells the current page (filled, accent bar) from its parent entries (bold, not filled, an accent
  guide line along the open sub-menu) at a glance; keyboard focus is a ring inside the menu.
- Right to left (Arabic, Hebrew, …): the menu and drawer, guide lines, chevrons, menus and reflowed report cards are
  mirrored (logical CSS properties).
- A lighter processing indicator: busy regions dim slightly after 150 ms and show a thin moving bar; a lighter wait
  popup spinner.

### Fixed
- A theme or style with both an accent and a header colour wrote them as one malformed CSS declaration, so the header
  colour (and the soft accent) were ignored.
- The top navigation's sub-menus used the page surface behind the menu's text colour (unreadable with Iris's dark menu).

### Security
- *REST source catalogs → read from a URL* fetched the URL before the developer's session and CSRF token were
  checked; it now reads it only afterwards, within the current workspace's network access list.
- A workspace's mail service has no API base URL or token URL, and its SMTP host must pass the installation's
  allow-list and the workspace's list and resolve to a public address (connected to by the checked address).

## [0.52.0] - 2026-10-19

### Added
- **Component details** (WS-11; APEX 26.1; migration 124): the **popup LOV** dialog loads the next page as the list
  scrolls, so long lists scroll to their end without a More button (browsers without IntersectionObserver still page
  with ‹ / More; without JavaScript it is still a select list). New dynamic actions **Wait Popup** / **Remove Wait
  Popup** (`wait_popup`, `remove_wait_popup`): a modal, accessible "please wait" dialog around long processes and Ajax
  calls, also `pgkiln.waitPopup()` in JavaScript. Menu buttons: entries `{"label", "action": "NAME"}` run dynamic
  actions of the new event **Menu entry chosen** (`menu_entry`); the Page Designer shows the event, plus an "Other"
  folder for the remaining events. HR example `hr_68` (page 47 "Component details").
- **Workflow 26.2** (WS-6; APEX 26.1 / 26.2; migration 123): task definitions may list **custom outcomes** (for
  example Yes / No / Undecided, each with a label and a colour from a fixed list) instead of Approve / Reject; workflows
  branch on them in a task step's `next` or a switch case `{"outcome": …}`. **Task events** run when a task is
  completed, expires or its completion SQL fails: SQL as the application's role, an e-mail, or start a workflow; *When
  the completion SQL fails* reopens the task (default) or keeps it completed. **Notifications** send e-mail templates
  when a task is created, completed or expires. New steps: **Send E-Mail** (`send_mail`) and **draft** placeholders,
  which only a development version may hold (Activate is refused). **Migrate running instances** to a newer version of
  the workflow with a step mapping, a preview, one transaction and a log (instances inside open parallel branches
  can't be migrated yet). The workflow diagram downloads as **SVG** or **PNG**. HR example `hr_67`.
- **Team Development** (WS-3; APEX: Team Development; migration 122): Builder → Team Development tracks a workspace's
  issues with labels (in groups, colours from a fixed list), milestones, assignees, links to applications and pages,
  Markdown comments with @mentions shown in the builder, and a history of changes. A filtered list with saved views
  and a board by label group or milestone work without JavaScript. A set-up wizard installs sample labels (Bug,
  Feature, Task; High, Medium, Low), issue templates, canned responses and milestones. *Make an issue* turns users'
  feedback and developer comments into issues. The Page Designer, App Home and the Workspace home show open issues.
  Issues, labels, milestones and templates travel in the workspace export (part *team*). HR example `hr_66`.
- **AI interactive reports** (WS-5; APEX 26.1 / 26.2): "Ask in your own words" on an interactive report now sets all
  of the report's settings: filters, highlights, search, sort, control break, totals, group by, pivot, chart and
  computed columns ("bonus is 10% of salary", checked like Actions → Compute). Each setting shows as a chip with Edit
  and Remove, and Undo goes back a step (five steps, kept in the session); it all works without JavaScript. Without
  an AI service (`"ai_filter": {}`, or when the service isn't available) a built-in parser understands common
  English, Dutch and German phrases such as "sum of salary by department where job is clerk". Answers are checked
  against the report's shown columns and fixed lists; values are bound or escaped. HR example: the employee
  report on page 2 (`hr_65`). The box now shows even when no AI service is set.
- **AI Agents** (WS-4; APEX 26.1 / 26.2; migration 121): Shared Components → AI Agents. An agent combines an AI
  service, a system prompt, a reasoning effort (low / medium / high, mapped to each provider), approved tools, step
  and token limits and an authorization scheme; an AI assistant region can name one (`{"agent": "NAME"}`). Tools:
  SQL queries (a read-only transaction as the application's role through row level security, with a time limit),
  PL/pgSQL functions, REST data sources, JavaScript actions in the browser, and **Navigate** links to pages the user
  may open, whose URL and checksum pgkiln builds. Agents and tools export with the application.
- Every AI tool call is logged with its arguments, status and duration (debug level 4 and Activity → AI usage →
  Tool calls; kept 30 days, developers only).
- AI services: **Gemini** and any **OpenAI-compatible** endpoint (Ollama, vLLM, Azure OpenAI); optional instance
  defaults `GEMINI_API_KEY` and `OPENAI_COMPATIBLE_API_KEY`. HR example: page 46 "HR agent" (`hr_64`).

### Fixed
- Workspace home: the System message no longer touches the Activity regions above it.
- **Docker upgrades:** `docker compose pull` in `deploy/` skipped the pgkiln image once one was present, because
  `pull_policy: missing` stood next to `build:`; upgrading with `docker compose pull && docker compose up -d` kept
  the old `:latest`. The line is gone. In a `compose.yaml` copied from 0.51.0 or older, delete it yourself. CI now
  upgrades a running 0.50.0 container this way.

## [0.51.0] - 2026-10-19

Sprint 109: the Workspace home (parity handoff WS-1). Sprint 110: Data Reporter as a workspace tool (WS-2).

### Added
- **Workspace home** (WS-1; APEX: the workspace home page; migration 119): after signing in the builder opens
  `/builder/home`: cards for App Builder, SQL Workshop, Data Reporter and the App Gallery; the workspace message,
  edited in place by the workspace's administrators; a Summary of applications, tables, developers and reporting
  applications that link to their tool; top applications, users and developers over 1 hour, 1 day or 1 week
  (remembered per developer); a System message with the server's version; Learn more and Resources. Works without
  JavaScript.
- **Release check** (off by default): with `PGKILN_RELEASE_CHECK=on`, or *Instance settings → New versions* in the
  builder, the server asks GitHub's releases API at most once a day (5-second timeout, 1 MB, nothing sent about the
  installation) and the Workspace home shows *pgkiln X is available* with the release notes and how to upgrade.
- **Data Reporter as a workspace tool** (WS-2; APEX 26.1; migration 120): App Builder → **Data Reporter**
  (`/builder/reporter`) keeps **datasets** (`meta.dataset`): tables and views of one schema with joins proposed from
  foreign keys, the offered columns with labels, format masks and descriptions, and a row filter, checked against
  the database when saved, with a query preview. Datasets download and import as `*.dataset.json` files and travel
  in the workspace export. **Create reporting application** makes an application of type *Reporting* on one or more
  datasets in two clicks: its role may only SELECT the datasets' tables and views, so every report runs through
  those grants and RLS; viewers open published reports, editors build and publish them, administrators moderate.
- Data Reporter region: a dataset as a source; `edit_authz`, `admin_authz` and `publishing` (published reports with
  a stable URL `/a/<alias>/reports/<id>`, Publish / Unpublish, pins per user). HR example `hr_63_datasets.sql`.

### Changed
- The App Builder's home moved to `/builder/apps`. `/builder` still shows it unless the workspace's preferences
  (*Builder links open*) send it to the Workspace home; the logo and the rail's Home lead to the Workspace home.

## [0.50.0] - 2026-10-18

Sprint 107: a transaction mode in the SQL Worksheet (parity handoff DA-2, the rest).
Sprint 108: the builder look, part 2.
DA-18: JavaScript (MLE) stays not planned; plv8 where installed (docs only).

### Added
- **Transaction mode in the SQL Worksheet** (DA-2; beyond Database Actions, which commits every statement): switch a
  worksheet tab from *Autocommit* to *Transaction* to keep its statements in one transaction until **Commit** or
  **Rollback**. A badge shows the open transaction, its statements and its age, or why the server rolled it back.
  Ctrl+Enter and Run Script use a database connection pinned to the tab (never pooled, bound to the builder session and
  workspace). The transaction is rolled back after `WORKSHEET_TXN_IDLE_SECONDS` without a run (default 300), on
  sign-out, when its session expires, on a workspace switch, when its tab is closed or switched back to Autocommit,
  and when the server stops; `idle_in_transaction_session_timeout` is set as a backstop. Typed `COMMIT` / `ROLLBACK`
  end it; statements that cannot run in a transaction (VACUUM, `CREATE INDEX CONCURRENTLY`, …) are refused; an error
  leaves it aborted until Rollback. Explain Plan and Autotrace run inside it behind a savepoint; its DDL reaches the
  Change Log at COMMIT. *Run as* stays fixed while the transaction is open. Limits: `WORKSHEET_TXN_MAX_PER_DEVELOPER`
  (3) and `WORKSHEET_TXN_MAX` (20). The transactions live in the server's memory: several servers need sticky
  sessions. Without JavaScript the worksheet runs in Autocommit.
- **Highlighted read-only SQL**: Object Browser DDL and source, the Data Modeler's DDL, the SQL that Quick SQL, the
  Query Builder, Scheduling, Database Users and the table editor generate, SQL Monitor statements, chart queries and
  the Change Log use the code editor's colours. The code editor marks the current line.

### Changed
- **Builder look, part 2** (sprint 108): the code editor's syntax colours are tokens of the builder's theme (ember
  keywords; every token kind at least 4.5:1 in light and dark). The Data Modeler's boxes, lines and mini-map follow
  the dark theme (exports stay light); polish for the Object Browser tree, the wizards' icon picker and colour field
  and the SQL Monitor's refresh controls.
- In Autocommit, a `BEGIN` left open at the end of a worksheet run is rolled back with a warning under Notices
  (it was rolled back silently).

### Fixed
- The worksheet's success and error colours were hard to read in dark mode; its splitters and worksheet tabs have
  correct ARIA. The Data Modeler's mini-map showed white boxes in dark mode.

## [0.49.0] - 2026-10-16

**Upgrade note:** REST module handlers now refuse (403) to run as a superuser, a role that bypasses row level security
or a member of pgkiln's owner. An application without its own database role on an installation where
`RUNTIME_DATABASE_URL` is not set is affected. Run the Advisor after upgrading; give the application its own database
role or set `RUNTIME_DATABASE_URL` (details under *Changed*).

Sprint 101: Scheduling with pg_cron (parity handoff DA-12).
Sprint 102: the SQL Monitor (parity handoff DA-14).
Sprint 103: Schema Export / Import (migration 116; parity handoff DA-16).
Sprint 104: RESTful Services modules, templates and handlers (migration 117; parity handoff DA-11, part 2).
Sprint 105: a refreshed builder look.
Sprint 106: the change log of DDL change sets (migration 118; parity handoff DA-17).

### Added
- **Scheduling** (DA-12; Database Actions: Scheduling; administrators only): SQL Workshop → *Scheduling* lists
  pg_cron's jobs with the schedule in words, the next run (in `cron.timezone`), the last run and recent failures.
  Create and edit a job with a schedule builder that previews the next five runs (also without JavaScript); the SQL
  (`cron.schedule_in_database`, `cron.alter_job`) is reviewed, then applied in one transaction. Disable / Enable,
  Unschedule, and *Run now*: pg_cron has none, so pgkiln runs the job's stored command once in its database as its
  role (recorded in the activity log, not in pg_cron's history). The run history has filters and a reviewed purge.
  Without pg_cron the page says what is missing and how to install it, and lists pgkiln's own automations and
  process jobs read-only.
- **SQL Monitor** (DA-14; Database Actions: Real Time SQL Monitor; administrators only): SQL Workshop → *SQL Monitor*
  shows the live sessions with state, wait event, running time and who blocks whom, a summary of wait events and the
  progress of VACUUM, ANALYZE, CREATE INDEX, CLUSTER and COPY, refreshed in place every 5, 15 or 60 seconds with
  *Pause* (a Refresh link without JavaScript). *Cancel* and *Terminate* a session with confirmation. *Top SQL* covers
  the whole database from `pg_stat_statements` with total and mean time as bars, sort by any column, search and
  *Reset statistics*. A statement's page shows its totals per role, its Explain Plan as a tree (`EXPLAIN` only, in a
  read-only transaction; a generic plan for `$1` parameters on PostgreSQL 16+) and *Open in worksheet*.
- **Schema Export / Import** (DA-16; Database Actions: Data Pump; administrators only): SQL Workshop › *Schema
  Export / Import* runs `pg_dump` of one schema (custom or plain format, definitions and / or data, grants, tables
  included or excluded) as a background job with its log, size, duration, Download, Cancel and Delete, and imports a
  one-schema custom or tar archive (uploaded, or a kept export) into a new or existing schema. The import is
  previewed from `pg_restore --list` and run by pgkiln on one connection in one transaction; every statement must
  stay inside the dump's schema (roles, `SET ROLE`, `OWNER TO`, `DO`, extensions, COPY to files or programs are
  refused). Importing under another name renames the original aside and back before commit; names inside
  PL/pgSQL bodies keep the old schema. Jobs are kept in `meta.dump_job` (migration 116), files in
  `PGKILN_DUMP_DIR` for `PGKILN_DUMP_KEEP_DAYS` days (default 7), uploads up to `PGKILN_DUMP_MAX_MB` (2048);
  `PGKILN_PG_BIN` points at the client programs, which must be at least as new as the server. A dump's functions
  and triggers run as pgkiln's owner role: import only dumps you trust.
- The Docker image includes PostgreSQL 17's client programs (`pg_dump`, `pg_restore`) and a `dumps` volume.
- **RESTful Services modules** (DA-11 part 2; Database Actions / ORDS: REST › Modules): SQL Workshop › RESTful
  Services › *Modules* edits an application's REST modules as a tree of module (base path) › templates (URIs with
  `:parameters`) › handlers (method and source type). New source types: **PL/pgSQL** (a block run as a `DO`
  statement; binds are read through `meta.rest_param()`, set as transaction-local settings with query parameters,
  and `meta.rest_reply(body, status)` answers) and **media** (a row's `content_type` and `content`, served
  sandboxed). A module's **privilege** (roles every handler needs), template descriptions and documented handler
  parameters (query or body, type, required: a missing one answers 400) go into the module's OpenAPI document. Each
  handler has a **Try it** panel that calls the real endpoint without a token or with a short-lived token of an
  account of the application. Modules travel with the application's export (migration 117 adds
  `meta.rest_module.roles` and `.templates`). The HR example has a module `hr` (`examples/hr/hr_62_rest_module.sql`).
- **Change Log** (DA-17; Liquibase / Flyway): DDL that succeeds in the SQL Worksheet, *Apply* in Table Properties and
  the new *Apply and record* of Schema Comparison (the change script in one transaction) are recorded as change sets
  per workspace and schema: author, time, SQL, where from, the object and a number that is never reused
  (`meta.change_set`, `meta.change_set_counter`, migration 118). SQL Workshop › *Change Log* lists them per schema,
  renames and deletes them, marks those made after the latest builder export of an application of the workspace, and
  downloads them as Flyway versioned files (`V0001__add_bonus.sql`, several in a zip), a Liquibase formatted SQL
  changelog or a plain script (all, not yet written, or after the latest export). Only schema DDL is kept: no data
  changes and no role, database or server statements (no passwords). The builder's Export is logged as `app_export`.

### Changed
- The Utilities' *Database Monitor* is replaced by the SQL Monitor; its address redirects.
- **Builder: refreshed look** (sprint 105): a design token layer in `public/builder.css` (colour, surface elevation,
  radius, shadows, type scale and motion as CSS custom properties, a full light and dark set) with a warm "stone"
  palette and the kiln's ember as the brand and primary colour. A flame brand mark replaces "pg" in the rail and on the
  sign-in pages; the rail has rounded items with an ember marker for the current section and smoother tooltips; the
  toolbar has a dark search field with its icon. Regions, tiles and cards have rounder corners, subtle shadows and a
  lift on hover; buttons, fields (a focus ring), selects (one chevron in both themes), segmented controls, tabs,
  menus and reports (quiet uppercase headers that stick inside a scrolling table, row hover, neutral links) are
  restyled; the page designer's canvas has a dot grid and softer selections. Transitions are off under
  `prefers-reduced-motion`. No markup contracts change; system fonts (Inter when installed), no new dependencies.
- **Upgrade note:** REST module handlers refuse to run (403) when the role they would run as is a superuser, bypasses
  row level security or is a member of pgkiln's owner. This affects an application without its own database role on an
  installation where `RUNTIME_DATABASE_URL` is not set (or points at a privileged role): such handlers ran with full
  rights and ignored row level security. Fix: give the application its own database role, or set
  `RUNTIME_DATABASE_URL` to the least-privilege runtime role. AutoREST (sprint 100) already refused this. The Advisor
  reports an affected application as an error (run it after upgrading) and compiles PL/pgSQL handlers.

## [0.48.0] - 2026-10-16

Sprint 96: the SQL Workshop's Launchpad and the builder's search (migration 109; parity handoff DA-15).
Sprint 97: charts of a query (migration 110; parity handoff DA-6).
Sprint 98: the Data Modeler (migration 111; parity handoff DA-10).
Sprint 99: Administration → Database Users (parity handoff DA-13).
Sprint 100: RESTful Services, tables and views as REST endpoints (migration 113; parity handoff DA-11, part 1).

### Added
- **The Launchpad** (DA-15; Database Actions: the Launchpad): the SQL Workshop home starts with *Pinned & recently
  visited* (pins per developer and workspace in `meta.builder_pin`, migration 109: tools, Object Browser objects,
  saved worksheets; recent pages kept in the browser), then the tools in tabs *Development*, *Administration* and
  *Monitoring* with a description and a pin each. The *More* menu uses the same headings.
- **Charts** (DA-6; Database Actions: Create Chart and Charts): the worksheet's *Chart* tab (Ctrl+F11) draws the last
  query (type, label and value columns to choose); *Save chart* keeps it (`meta.sql_chart`, migration 110) and SQL
  Workshop → *Charts* lists the saved charts with a dashboard; a saved chart's query runs read-only.
- **Data Modeler** (DA-10; Database Actions: Data Modeler): SQL Workshop → *Data Modeler* keeps named relational
  diagrams of a schema's tables and views (`meta.sql_diagram`, migration 111; positions only, the columns and keys
  come from the catalog). Boxes show columns, types, primary, foreign and unique keys and not null; foreign keys are
  lines with crow's feet (dashed when optional). Add objects by search (`*` for all), drag and save positions,
  undo / redo, zoom, fit, auto layout, a mini-map; export SVG or PNG, print; Generate DDL of the shown objects and a
  data dictionary (HTML); a box opens Table Properties. Without JavaScript the diagram is a server-drawn SVG.
- **Database Users** (DA-13; Database Actions: Database Users; administrators only): Administration → *Database
  users* lists the PostgreSQL roles with sign-in, attributes, connection limit, expiry, memberships and what they
  own, with filters for passwords expiring within 30 days, BYPASSRLS roles and group roles that own objects. Create
  and change roles (login, password, valid until, connection limit, member of, search path, schema usage and create,
  default and existing-table privileges): the SQL is reviewed with the password masked, then applied in one
  transaction. Passwords become SCRAM-SHA-256 verifiers in pgkiln and are never shown or logged. Drop a role after
  reassigning or dropping what it owns. pgkiln's own roles are read-only; roles used by applications or workspaces
  can't be dropped.
- **RESTful Services** (DA-11, part 1; Database Actions: REST › Enable, AutoREST): SQL Workshop → *RESTful
  Services* publishes a table or view through an application at `/a/<alias>/autorest/<object>/`: GET returns rows
  paged with `limit` / `offset`, with `?column=` filters, `?q=` search and `?order=`; GET, PUT and DELETE by primary
  key; POST inserts. Requests run as the application's database role (never the owner or a role that bypasses row
  level security) with the application's tokens, OAuth clients and roles; public access is an explicit choice. An
  OpenAPI description per application; the object's page shows grant and RLS checks with cURL and fetch examples.
  Tables and views have *REST › Enable / Disable* in their ⋯ menu (`meta.rest_object`, migration 113, installation
  data, not exported).
- **Search** (**Ctrl/Cmd + K**, or the header's field on every builder page): tools, applications, pages and
  database objects by name; a page of results without JavaScript.

## [0.47.0] - 2026-10-16

Sprint 91: the SQL Worksheet like Database Actions' SQL (parity handoff DA-1, DA-2).
Sprint 92: the worksheet's Query Result, plans and history (migration 108; parity handoff DA-3, DA-4, DA-5).
Sprint 93: worksheets as files and tabs, editing tools and bind variables (parity handoff DA-7, DA-9).
Sprint 94: an object's menu in the worksheet and the Object Browser (parity handoff DA-8, part 1).
Sprint 95: Table Properties (parity handoff DA-8, part 2).

### Added
- **The SQL Worksheet** (DA-1; Database Actions: SQL): SQL Commands becomes one screen with a **navigator** (schema,
  object type, search; tables and views open to their columns, drag one into the editor for a SELECT, or insert its
  SELECT / INSERT / UPDATE / DELETE), the editor with a toolbar, **output tabs** (Query Result, Script Output,
  Notices, Explain Plan, Autotrace, SQL History) and a **status bar** with error and warning counts. The panes fill
  the window and resize (mouse or arrow keys, remembered), the navigator hides, and Fullscreen shows only the editor.
  `/builder/sql/worksheet`; `/builder/sql/commands` is the same page, and the SQL Workshop's tabs start with it.
- **Run Statement and Run Script** (DA-2): Ctrl+Enter runs the statement at the cursor (or the selection) and
  selects it again; F5 runs every statement with a log per statement (psql's command tags such as `CREATE TABLE`
  and `INSERT 0 2`, the rows as text, notices, an error's line and column), stopping at an error unless *Continue on
  error* is on. `COPY … FROM STDIN` and psql commands are skipped. F10 shows the statement's plan, F6 runs it with
  `EXPLAIN ANALYZE` and rolls it back.
- **Run as** an application of the workspace: the worksheet's statements run as its database role with
  `pgkiln.app_id` set, so its row level security applies.
- **Query Result** (DA-3): numbers right-aligned, sort by a column, a cell's whole value in a dialog (JSON indented),
  Copy as tab-separated text, *All rows* (up to 10,000), and **Download** as CSV, JSON, XML, Excel or SQL inserts.
- **Plans as a tree** (DA-4): Explain Plan and Autotrace show the steps with cost, rows and conditions; Autotrace
  adds actual time, rows, loops, buffers and each step's own time, marks the slowest step and estimates that are
  10× off; the text plan is one click away.
- **SQL History** (DA-5, migration 108 `meta.sql_history`): per developer and workspace, each statement with how
  it ended, its rows and time; a repeat counts on its row; search, filter by status, run again, copy. Notices show
  their time.
- **SQL inserts** as an Unload Data format.
- **Worksheets as files** (DA-7): Save (Ctrl+S), Save as new, Rename and Download a worksheet as a script of SQL
  Scripts; New and Open; a **Files** tab in the navigator; several worksheets as **tabs** whose unsaved text survives
  a reload (kept in the browser); SQL Scripts opens a script in the worksheet.
- **Editing tools** (DA-9): Format (Ctrl+F7, keywords in lower or UPPER case), Convert case (Ctrl+B), find and
  replace with regular expressions (Ctrl+F, Ctrl+H), Go to line (Ctrl+G), comment lines (Ctrl+/), a list of the keys,
  Help (F1), and Load Data for the navigator's schema.
- **An object's menu** (DA-8; Database Actions: the navigator's context menu): ⋯ (or right-click) on an object in
  the worksheet's navigator or the Object Browser's tree: Open in a side panel, Quick DDL into a new worksheet tab or
  as a file, Load data, Add index / trigger / policy, and Drop… with what depends on the object. Every statement goes
  into the worksheet to review; nothing runs.
- **Table Properties** (DA-8; Database Actions: Edit table): create a table, edit one or use one as a template in
  a form (columns with type, key, not null, default, identity and comment; unique keys, foreign keys, checks,
  indexes, comment, row level security, partitioning for a new table). Preview DDL shows the CREATE or ALTER
  statements made against the catalog; Apply runs them in one transaction; or open them in the worksheet.
- **Bind variables** (`:NAME`, bound as quoted literals) and **substitution variables** (`&NAME.`) are asked for in a
  dialog before a run, and remembered for the session.

### Changed
- Unload Data puts the session's schema first in the search path, like the worksheet.
- The SQL Workshop's "SQL Commands" is called the **SQL Worksheet** everywhere (tiles, tabs, *Run in the SQL
  Worksheet* in the Query Builder and AI). Each statement now commits on its own; before, several statements ran
  in one implicit transaction.

## [0.46.0] - 2026-10-15

Sprint 84: facet menus and the date picker (parity handoff GEN-9, IR-4).
Sprint 85: the Form Designer (migration 106).
Sprint 86: builder addresses and error pages (parity handoff BLD-6).
Sprint 87: the Create Application wizard (parity handoff WIZ-4).
Sprint 88: the generated home page and the page footer (migration 107; parity handoff GEN-4).
Sprint 89: the Object Browser (parity handoff SQL-4).
Sprint 90: the page designer's Comment Out and gallery labels (parity handoff PD-4).

### Added
- **A checkbox facet's ⋮ menu** (GEN-9; APEX: the facet's menu): *Clear*, and the values *Sort by count* (the
  default) or *Sort by name* (`r<report id>_fo_<column>=name`, kept by Apply and Reset).
- **The date picker** (IR-4; APEX: the date picker): pgkiln's own month of days under a date field, with keys
  (arrows, Page Up/Down, Home/End, Enter, Escape), the language's first day of the week, *Today* and *Clear*.
- **The Form Designer region** (`form_designer`; beyond APEX): the application's administrators build data entry
  forms in the running application. The developer offers tables and views in the region's settings (columns with
  labels and lists of values, the key column, whether forms may add, change or delete rows) and names the
  authorization scheme designers pass; designers pick fields (order, label, help, required, display, default for new
  rows) and the columns of the row list, and publish the form. Rows are read and written as the application's
  database role (grants and row level security apply), with lost update detection; definitions are checked against
  the region's settings before they run. Forms are kept in `meta.user_form` (the view `meta.user_forms`,
  `meta.save_user_form`, `meta.delete_user_form`): installation data, not exported, kept when an application is
  replaced. HR example page 45 (*Forms*).
- **The page designer by the page's number** (BLD-6): `/builder/apps/<app id>/pages/<page number>` (with
  `?c=…` for the selected component); the builder's links, the developer toolbar's *Edit page* and *Quick edit*
  use it, and a browser that opens the internal `/builder/pages/<id>` is redirected there.
- **HTML error pages in the builder** (BLD-6): *Page not found* and *Something went wrong* for a browser under
  `/builder`, in the builder's theme, instead of JSON or plain text (scripts keep the plain answers).
- **An application's version** (GEN-4; APEX: Version, migration 107): Settings → Definition; new applications start at
  *Release 1.0*. It travels with the export.
- **A page footer** (GEN-4): the version (translated like other application texts) and *Back to top*, under the
  content of every page.
- **Modify column** (SQL-4; APEX: the Columns toolbar): a new type, nulls allowed or not, a default or none, written as
  one ALTER TABLE into SQL Commands to review; the column actions are a toolbar above the columns (Add, Modify,
  Rename, Drop).
- **Comment out / Uncomment** in the page designer tree's menu (PD-4; APEX: Comment Out): the component gets the build
  option `COMMENTED_OUT` (status *Exclude*, made when first needed) and is struck through in the tree.

### Changed
- **Dates in the date format everywhere** (IR-4): date range items, interactive grid date cells, a faceted search's
  custom date range and the task list's vacation rule are text in the application's date format with the date picker, like date items; without a date
  format, `YYYY-MM-DD`. No browser date fields are left for dates (timestamps keep the browser's date and time field).
  The calendar button no longer opens the browser's picker.
- Values a browser kept under pgkiln's old name (`pgapex.*` in localStorage and sessionStorage, `pgapex-push:*`)
  move to `pgkiln.*` once, and the service worker deletes its old `pgapex-*` caches (BLD-6).
- **Choosing a schema reloads the Pages list in place** (WIZ-4): the tables of the schema, with the name and alias
  proposed for it while you haven't typed them; *Show its tables* stays for pages without JavaScript.
- **Row level security before Create** (WIZ-4): a table with RLS shows *RLS · n* (its policies), or *RLS, no
  policies* in red (the application's role would see no rows).
- **The alias follows the name until you change it** (WIZ-4), and **First user / Password hide for authentication
  None** (WIZ-4).
- **Home page cards** (GEN-4): a list's *cards* template gives each card a colour band and its icon in a round badge,
  in the chart palette's order; the **hero** region sits on the page background instead of a tinted panel.
- **The Object Browser's schema** (SQL-4): the one chosen last (per session), else the session's schema, else the
  parsing schema of the application changed last in the workspace.
- **A table's tabs on one row** (SQL-4): Columns, Data, Indexes, Constraints, DDL and the current tab; the rest under
  *More*. **NULL is a blank cell** in the Object Browser, not an italic *null*.
- **The gallery's labels in title case** (PD-4; APEX's): *Interactive Report*, *Faceted Search*, *Login*, *Text Field*, …; long
  labels wrap instead of being cut off, and the full name is the tooltip.

## [0.45.0] - 2026-10-15

Sprint 80: master-detail and grid cells like APEX's (parity handoff GEN-8).
Sprint 81: Application Computations and Shortcuts in Shared Components (migrations 102–103; parity handoff BLD-2).
Sprint 82: Report Queries in Shared Components (migration 104; parity handoff BLD-2).
Sprint 83: Component Settings and Component Groups in Shared Components (migration 105; parity handoff BLD-2).

### Added
- **Component Settings** (Shared Components → User Interface; APEX: Component Settings): an application's defaults
  for reports' and interactive grids' rows per page, popup lists of values' rows per page, the rows a list of values
  reads and a star rating's stars, used where a component sets nothing itself (`meta.app.component_settings`).
- **Component Groups** (Shared Components → Other Components; APEX: Component Groups): a library or theme
  application's set of components (`kind:name`); another application subscribes to all of them at once on its
  Subscriptions page (`meta.component_group`, exported, `shared/component-groups/`).
- **Report Queries** (Shared Components → Files and Reports; APEX: Report Queries): a named query printed as PDF
  (with a report layout), Excel, CSV, JSON, XML or HTML; any page downloads it with `?doc=NAME` (a document template
  of that name wins), a *document* button names it; its own authorization (`meta.report_query`, migration 104).
  Exported with the application, as files in `shared/report-queries/`.
- **Application Computations** (Shared Components → Application Logic; APEX: Application Computations):
  computations of items for every page, at sign-in (`after_authentication`), before every page (`before_header`)
  or after every submit (`after_submit`), before the page's own computations; the types, conditions,
  authorization and build option of a page computation (`meta.app_computation`, migration 102).
- **Shortcuts** (Shared Components → Other Components; APEX: Shortcuts): named texts (text, HTML, or a PL/pgSQL
  function body); `"NAME"` in a static region's content, an item's help and a button's or menu entry's confirm
  message is replaced by the shortcut, before `&ITEM.` substitutions (`meta.shortcut`, migration 103).
- Both are exported with the application, as files in `shared/app-computations/` and `shared/shortcuts/`.

### Changed
- **Master-detail** (GEN-8): the page opens with the master grid's first row selected, so the details show its
  rows (they said *Select a row above*); a search or filter that leaves the selected row out selects the first
  row it shows.
- **Interactive grid cells** (GEN-8): with JavaScript an editable cell reads as text, with its column's format
  mask (*2,850.00*, was the raw *2850*) or the list's display value, until it is clicked, or Enter, F2 or typing
  edits it; the arrow keys move between cells, Escape leaves the cell's editor and Enter moves to the cell below.

### Fixed
- An HTML file a download process or report query sends keeps its own `Content-Security-Policy` (`default-src
  'none'; sandbox`); the page's policy replaced it.
- `meta.data_export` refused a query with a column named `q` or `x` (the names of its own aliases).

## [0.44.0] - 2026-10-15

Sprint 78: generated reports and grids read the same (migration 100; parity handoff GEN-2, GEN-1, GEN-7, GEN-9).
Sprint 79: the runtime chrome, the report toolbar and the dashboard like APEX's (migration 101; parity handoff UI-2, UI-3, UI-4, IR-3, GEN-6).

### Changed
- **Faceted search pages** made by the wizards show one column per foreign key: the parent's name under
  the key's label (*Manager*: KING). The key is hidden (still in the query for filters and links); before,
  both showed and the report had two *Manager* and two *Department* columns. Its number columns get
  format masks (*2,850.00*), like the report and form pages.
- **Interactive grids** made by the wizards (the grid page, both grids of a master-detail page) get friendly
  headings (*Department Number*, *Hire Date*, not *Deptno*, *Hiredate*) and number format masks;
  a map page's list report gets the masks too. `meta.wizard_grid_labels(table)` returns both.
- The **Create Application** wizard's page list names each table's pages (*Employees*), with the table's
  name as secondary text.
- **Faceted search** (GEN-9): the panel starts with the *Total row count* the filters leave; a checkbox facet
  shows seven values and the rest under *Show all (n)*; a boolean's values read *Yes* and *No*, not
  *true* and *false*; with the panel's search field the report shows no search field of its own (its
  Actions menu stays), so the page has one.
- **Light or dark** (UI-2): until a user chooses, an application opens in its own mode (a new Iris
  application light, also when the device is dark). Accounts started with *Automatic* as their choice, so
  at sign-in every Iris application followed the device; `meta.account.theme_pref` is now null until the
  user chooses (migration 101 clears the old default; a user who chose *Automatic* chooses it again). A
  signed-out user's choice is a cookie of that application only (`pgkiln_mode`, path `/a/<alias>`), no
  longer one cookie for every application on the host.
- **User menu** (UI-3): signed out on a public page of an application with sign-in, the header has a user
  menu with *Appearance* and *Sign in* (was a *Sign in* link only); the Appearance menu of an application
  without sign-in has a tooltip.
- **Developer toolbar** (UI-4): each tool shows a short text next to its icon: *App 12*, *Page 3*,
  *Debug off*/*on*… (icons only on narrow screens, docked at a side, or with the new *Icons only* setting).
- **Report search** (IR-3): the column scope is the magnifier at the start of the search field (the
  column's name once one is chosen); Enter searches and the *Go* button shows only without JavaScript.
  A generated faceted search report's rows start with a pencil that opens the form; the key is plain text.
- **Generated dashboards** (GEN-6): a chart sums a table's amount column when it has one (*Salary by
  Department*), else counts rows; six groups or fewer make a donut, a date a line, else a sorted bar; a
  grouping that says nothing (one group, or every group the same) is left out (the next foreign key or
  repeating column is tried).

### Fixed
- The pager's *Rows per page* label stays on one line (IR-3).
- **Rows per page** in an interactive report's pager: its GET form sat inside the page's form, so the browser
  dropped it; the select then belonged to the page's form (changing it posted the page) and stretched across the
  region. The form is now detached like the toolbar's forms; the select and its button join it by its id.

## [0.43.0] - 2026-10-14

Sprint 74: the builder's information architecture like APEX's.
Sprint 75: the SQL Workshop's Object Browser like APEX's.
Sprint 76: the interactive report's menus like APEX's, and date items in the application's date format.
Sprint 77: the Page Designer's layout and tree by display position, like APEX's (migration 099).

### Added
- **Shared Components as a grid** (APEX): ten groups of component types with counts; each type opens a list with
  search (filtering while you type), sort and Create; Settings-backed types (authentication, PWA, globalization,
  navigation bar list, user interface attributes) open their Settings tab; **Breadcrumbs** (the pages by their
  breadcrumb parent). The earlier page stays as *Tree view*. The parity matrix maps every APEX Shared Components
  link to pgkiln (or *not planned*).
- **Settings in tabs**: Definition, Security, Sign-in, User Interface, Globalization, Errors and Sessions,
  Progressive Web App; Save returns to the tab; the authentication type shows only its own fields.
- **Application home**: search by page name or number, a Report / Icons view, Create page, and a Tasks sidebar.
- **Object Browser by object type**: a schema in the header (the session's schema by default), folders for tables,
  views, materialized views, indexes, sequences, types, functions, procedures and triggers, a filter, a Create menu
  and create tiles that start a CREATE statement in SQL Commands. pgkiln's schemas and extension objects show only
  with *Show system objects*.
- **A table in tabs**: Columns, Data (paged), Indexes, Constraints, Triggers, Grants, Row level security,
  Dependencies, Statistics and DDL. Add, rename and drop column write the ALTER TABLE statement into SQL Commands to
  review and run.
- **Column heading menu**: sort either way, hide the column, control break, and the column's values with counts
  (with the report's search and filters) to filter by, with a search box. New route
  `GET /a/:alias/:page/report/:id/values?col=` (a visible interactive report, a column the user may see).
- **Search in one column**: a column list at the start of the search field (`r<id>_qc`).
- **Hidden columns** per user (`r<id>_x`): from the heading menu or Actions → Columns, shown as chips.
- **Pagination**: *1–14 of 14* also on one page, first and last page, rows per page in the pager.
- **Date items in the application's date format** (or their own date mask): a text field with a calendar button
  (the browser's picker), read back on submit; a wrong date is refused.
- **Display positions**: a region's *Position* (`meta.region.position`): banner, breadcrumb bar, left or right
  column, body (the default) or footer.
- **Left side column** and **Right side column** page templates: the left (or right) regions in a column beside
  the body; on other pages those regions show in the body.
- **Button positions**: a region button's *Button position* (`meta.button.slot`): create, edit, change, copy, help
  and up in the region's header, previous, close and delete at the left of its bottom bar, next at the right.
- **The Page Designer's layout** draws the page template's positions as drop zones and a region's button positions;
  dropping a region or button there sets its position (also from the gallery), with undo.
- **The rendering tree** groups regions by position and buttons by button position, colours type icons, and has a
  context menu: create in or below, **Duplicate**, **Copy to other page**, expand or collapse all below, delete.
- **The property editor**: *Common* / *All*, *Go to group*, Template options in a dialog; a page number field in
  the toolbar.

### Changed
- The default-password warning shows on the App Builder home and Developers only and can be dismissed until the
  next sign-in; the avatar has a red dot until the password is changed.
- The SQL Workshop's tools are five main tabs and a More menu: the strip no longer scrolls sideways.
- **The Actions menu** is a short menu (Columns, Filter, Data, Format, Chart, Group by, Pivot, Report, Download);
  each entry opens a dialog with its form (without JavaScript it unfolds in place).

## [0.42.0] - 2026-10-14

Sprint 71: generated applications read like APEX's (from a comparison of a pgkiln application made from existing
tables with one made by APEX 26.2 on the same HR data).
Sprint 72: the application's chrome like APEX 26.2's: the developer toolbar, the Iris look, the header's Help menu and
Install button.
Sprint 73: the Create Application wizard on one page, like APEX's.

### Added
- **Human labels in generated applications** (migration 097): `meta.wizard_label` splits `snake_case` and
  `camelCase`, recognises run-together words (`hiredate` → *Hire Date*) and expands common abbreviations (`emp`,
  `dept`, `sal`, `comm`, `mgr`, `no`, `qty`, `desc`, `pct`, `crm`, `id` …). New `meta.wizard_table_label` and
  `meta.wizard_column_label` prefer a short `COMMENT ON TABLE`/`COLUMN` (a longer column comment becomes the item's
  help), drop a foreign key's `_id`/`no` suffix and a leading table letter (`ename` → *Name*). Report pages and menu
  entries are plural (*Employees*), forms and dialog titles singular (*Employee*); report headings are Title Case.
- **Foreign keys by name in generated reports**: `meta.wizard_report` joins each foreign key to its parent's display
  column (the key stays hidden for filters); the wizards' report and form pages (`meta.generate_page` *report_form*,
  new `meta.wizard_report_form`) use it, with headings and number format masks.
- **File columns**: a `bytea` column is one file upload item bound to the columns that go with it (`<col>_name`,
  `<col>_mime`, `<col>_size`, `<col>_updated`, or `filename`/`mime_type`); reports leave them out
  (`meta.wizard_files`). File items take `size_column` (also for files in the database) and `updated_column`.
- **Number format masks** for generated number columns and items (`999G999G999G990D00`): the same notation in the
  report and the form.
- **A pencil per report row**: `{"link": {"icon": true}}` gives a report an edit column of its own; the key is then
  plain text.
- **A Home page** for new applications: a hero with the application's icon and name (no builder wording), and a card
  per page of the menu (list `HOME_PAGES`).
- **Charts**: horizontal bars get a value axis with gridlines; `"top": N` shows the N-1 largest rows and an *Other*
  row; generated charts label rows without a value *(none)* and are titled *Employees by Manager*.
- **Developer toolbar as a bar of icons** (APEX: the Runtime Developer Toolbar): App Builder, Application, Edit page,
  Session, Debug, Quick edit, **Customize** (the Theme Roller) and **Info** as icons with tooltips, centred at the
  bottom. It shrinks to a slim tab after a few seconds without use and comes back when pointed at or focused;
  **Settings** docks it at the bottom, top, left or right and turns the hiding off (kept in the browser). The page
  keeps room for it: it no longer covers the menu's last entry or a report's pager.
- **Lavender** base style: pgkiln's Iris until 0.41, for applications that want to keep it.
- **About page and Help menu** in generated applications (page 9000, list `NAVBAR` with Help → About).
- **Install app** button in the header of an installable application, where the browser offers the installation.
- The user menu shows the account's **display name** (the user name under it).
- Menu colour tokens (`--nav-text`, `--nav-muted`, `--nav-hover`, `--nav-current`) for styles with a dark menu.
- **Create Application on one page** (APEX: the Create Application wizard): name, description and icon; appearance
  (theme style, side or top menu, accent colour); a **page type per table and view** of the chosen schema (interactive
  report with form, faceted search, cards, calendar, master detail, interactive grid, report, or none; only the types
  a table can have are offered; tables of more than 100,000 rows are proposed as an interactive grid); **features**
  (About page, access control, activity reporting, feedback, theme style selection, install as an app, push
  notifications); settings with the primary language; a boilerplate under Advanced. The other sources (a file,
  pasted data, a blueprint, the App Gallery) are links at the top.
- **Activity reporting** (migration 098): `meta.app_activity(days)` gives an application's administrators its page
  views, sign-ins and errors; the feature adds an Activity page for them (page 9010).

### Changed
- The Dashboard of a generated application comes right after Home in the menu. Tables with row-level security are
  left out of it (their charts would be empty for the application's role), and the result page says so.
- The menu marks the Home entry only on the home page (it was highlighted on every page below it); a long menu
  scrolls to the current page's entry.
- Report headings are no longer upper case (`text-transform`); the heading text is shown as it is.
- `meta.generate_page` and the page wizards: `form_label` option; page labels from `meta.wizard_table_label`.
  `meta.generate_crud` is unchanged.
- **Iris looks like APEX 26's Iris**: a white body, a dark warm-grey header with a thin accent strip and a dark menu,
  a blue accent, 4 px corners, a rule under region headers, a dark primary button and a large bold page title on
  the body instead of a title band. Applications on Iris change with it; choose Lavender for the earlier look.
- New applications start in the light theme (users may still choose dark).
- The icon `info` works on its own (it was taken as the *info* colour modifier).
- After **Create application** the builder opens the new application (a progress message while it works), with
  what was created as a message, instead of a result page. "From existing tables" is part of the Create page
  (`/builder/create/tables` shows the same page).
- The proposed application name is selected when clicked, so typing replaces it.

## [0.41.0] - 2026-10-14

Sprint 67: REST source catalogs and a workspace's export and import. Sprint 68: the Data Reporter's welcome
page and Find my workspace. Sprint 69: dragging tasks on a Gantt chart. Sprint 70: treemap, sunburst and timeline
charts.

### Added
- **REST source catalogs** (migration 095; APEX: Workspace Utilities → REST Source Catalogs): a workspace's web
  services described once, with a base URL and services. Import an **OpenAPI 3 or Swagger 2.0** document (JSON: a
  file, pasted, or read from a URL on the allow-list) or a catalog file, or enter one by hand: services get their
  parameters, row selector, typed columns and write-back operations from the document, and what can't be used is
  listed. Shared Components → REST data sources → ＋ Add → **From a REST source catalog** makes a data source (a copy)
  from a service, with the application's own web credential.
- REST data source parameters take a **`key`**: the service's own name for a query, header or body parameter
  (`pageSize`, `X-Request-ID`) when it isn't lower case with `_`.
- **Workspace export and import** (APEX: Workspace Utilities → Export): Workspace utilities → *Export and import*
  writes the current workspace's settings, developers, application groups, extension links, REST source catalogs, SQL
  scripts, blueprints and data generators to one file (`pgkiln-workspace/1`) and imports such a file into the current
  workspace in one transaction, keeping or replacing components with the same name. For administrators and the
  workspace's administrators.
- **The Data Reporter's welcome page** (APEX 26.1): a greeting, the data sources as cards that start a report (label,
  description, number of columns), the user's own reports with the latest changed first, shared reports, and a search
  over names and descriptions. `welcome_title` / `welcome_text` replace the greeting; `"welcome": false` keeps the
  compact start. New texts in all 22 languages.
- **Find my workspace** (migration 096; APEX: the sign-in page's Find My Workspace): developers' e-mail addresses
  (their own on the Developers page; administrators set anyone's), Workspace utilities → Mail services → **Builder
  mail**, and a page under the builder's sign-in form that mails an address's accounts their workspaces. The same
  answer for every address, the mail after the answer, at most three mails an hour per address and ten requests an
  hour per IP address.
- **Gantt editing by drag and drop** (APEX: Gantt task dragging): a Gantt chart with `gantt_move` (SQL with
  `:TASK_ID`, `:NEW_START`, `:NEW_END`) and a `task_id` column lets users who pass `gantt_move_authz` drag a task to
  new dates, drag a bar's end to change its length, or do both with the arrow keys (Shift: the end; Enter saves). The
  server checks the dates and that the task is in the chart's query, runs the SQL as the application's role and
  sends the chart back. Builder: Chart settings → *Gantt: drag and drop*. HR example part 59 makes the office move on
  page 32 editable for managers.
- **Treemap, sunburst and timeline charts** (APEX: Oracle JET treemap, sunburst and timeline): a treemap and a
  sunburst read `label, value` and optional `node_id` / `parent_id` columns for a hierarchy (squarified rectangles;
  rings with the total in the centre); a timeline reads `label, start, end` with an optional `series` column for
  lanes (points and periods, overlaps in rows). Tooltips, drill-down links and data tables like the other charts.
  HR example part 60 adds one of each to page 32.

### Security
- Reserved headers (`Authorization`, `Cookie`, `Host`, the transport headers) can't be REST data source header
  parameters, also not under a `key`.

### Fixed
- **Offline pages keep their script and styles after an update:** a page kept on the device under an older version of
  pgkiln's static files got neither `app.js` nor `app.css` offline once the service worker had cached the newer ones;
  it now gets the cached copy of the other version. (This was also the cause of the intermittent CI failure of the
  e2e test "a form sent offline …".)

## [0.40.0] - 2026-10-14

Sprint 65: facet charts. Sprint 66: a blueprint from an existing application.

### Added
- **Facet charts** (APEX: facet charts): a faceted search facet with `"chart": "bar"` or `"pie"` (builder: the *Chart*
  column of the facets table) shows its counts as a chart, collapsed under its heading; a bar or slice links to the
  page filtered on its value. HR example part 58 adds them to page 21.
- **A blueprint from an existing application** (APEX 26.1): Blueprints → *From an application* opens a blueprint of an
  application of the workspace in the editor: the tables its pages read (columns, types, required, unique, allowed
  values, references), its pages and its menu, and up to 20 sample rows per table when asked for, with notes on what
  didn't carry over. Review and create it like any blueprint, e.g. for a copy or a test system.

## [0.39.0] - 2026-10-13

Sprint 62: workspace preferences, Manage backups and the SQL Workshop utilities. Sprint 63: range, box plot and stock
charts. Sprint 64: vacation rules and expiration policies for approvals.

### Added
- **Workspace preferences** (migration 093; APEX: Set Workspace Preferences): administrators and a workspace's
  administrators turn the **SQL Workshop** off for the workspace (every SQL Workshop page answers 403 while it is
  current, and it leaves the rail) and its applications' **RESTful services** (their REST modules answer 404).
- **Extension links** (APEX: Manage Extension Links): a workspace's links to other tools, in an **Extensions** menu of
  the builder's rail.
- **Manage backups** in Workspace utilities: the backups of every application of the workspace on one page, and
  *Back up now* for all of them (only the changed ones by default).
- **SQL Workshop → Utilities** (APEX: SQL Workshop Utilities): the workshop's tools on one page, **Object Reports**
  (tables without a primary key, foreign keys without an index with the index to add, row-level security without
  policies or not enabled, PUBLIC grants, unused indexes, largest tables, tables without a comment), **About
  Database** (version, settings, extensions, schema sizes) and a read-only **Database Monitor** of sessions and
  blocked queries for administrators.
- **Range, box plot and stock charts** (APEX: Oracle JET range, box plot and stock charts): floating columns from low
  to high (several pairs per row); boxes with whiskers from one value column with a row per observation (computed
  per label, like `percentile_cont`) or from five statistics per row; candlesticks from open, high, low and close. Texts
  in the 22 built-in languages; HR example part 56 adds them to page 32.
- **Vacation rules for approvals** (migration 094; APEX: vacation rules): on a task list of *my tasks* users name a
  stand-in from one day until another; while the rule is active, the stand-in acts on the tasks they own by name or
  are assigned, checked on every request. `meta.set_vacation_rule`, `meta.clear_vacation_rule`, `meta.vacation_rule`.
- **Expiration policies for task definitions** (APEX: expiration policy): an overdue task expires, has its due date
  renewed (up to a maximum), or escalates once to a role with priority 1; the scheduler applies them every minute
  (`meta.task_expire_tick`). A workflow waiting for an expired task goes on with the outcome `expired`. HR example
  part 57 sets them for leave and access requests.

### Fixed
- A chart axis with many labels showed them cut off (e.g. "0." for "02 Sep"): the labels shown use the room of the
  hidden ones, and a narrow chart shows every other one.
- Progressive Web Apps: the service worker could be stopped before it kept a visited page, so a form sent offline right
  after opening its page showed the offline page instead of "Saved on this device" (the cause of an intermittent e2e
  failure).

### Changed
- APEX parity: the Manage Service and SQL Workshop rows lose their Missing notes on workspace preferences, extension
  links and the SQL Workshop utilities.

## [0.38.0] - 2026-10-13

Sprint 61: the builder's screens like APEX 26.1's.

### Added
- **A sign-in page like APEX's**: a pgkiln panel beside the form, an optional **workspace** (it becomes the current
  one; a wrong one answers like a wrong password), a *Show* button for the password, **Remember workspace and
  username** (an HttpOnly cookie for `/builder`, never the password) and an *Administration* link that opens
  Workspace utilities after signing in.
- **The Administration menu** in the icon rail (it replaces the Users and Developers icons): Workspace utilities;
  *Manage service* for the current workspace's administrators (workspace message and environment banner, workspace
  utilization, the workspace's page); Manage users and groups, Developers, Monitor activity, Change my password.
- **A workspace message** (on the App Builder home) and an **environment banner** (a coloured label such as
  DEVELOPMENT across the top of every builder page of the workspace), set by administrators and workspace
  administrators (migration 091).
- **Workspace utilization**: applications, pages, developers, page views and users of the last 30 days, static
  files and the storage of the schemas the workspace's roles use.
- **The SQL Workshop home**: tiles, recently created tables, your recent SQL commands (click to open one) and the
  workspace's recent scripts, and the session's **schema**, first in the search path of SQL Commands and SQL
  Scripts. SQL Commands moved to `/builder/sql/commands` (a post to `/builder/sql` still runs).
- **The App Gallery**: *Sample Apps* (HR Demo, Tasks) installed by administrators; *Starter Apps* (Team Tasks,
  Contacts, Expense Claims, Asset Inventory, Event Registrations) shipped as blueprints and created after their review;
  *Custom Apps*: the workspace's boilerplates.
- **Application groups** (migration 092): a workspace's named groups of applications, a group filter and labels on
  the App Builder home.
- **Cross Application Reports** in Workspace utilities: application attributes, build options, developer comments,
  authentication, authorization schemes, password items and theme summary over the workspace's applications.

### Fixed
- A calendar region whose query has no `end_date` column (e.g. one made by the calendar wizard without an end
  column) failed with "column __q.end_date does not exist".

### Changed
- APEX parity: 144 features compared (four builder screens added), 141 available, none partial or missing, 3 not
  planned.

## [0.37.0] - 2026-10-13

Sprint 60: isolated workspaces.

### Added
- **Isolated workspaces** (APEX: a workspace as a tenant boundary): an administrator isolates a workspace on its page
  (Workspace utilities → Workspaces). Its applications then run on a PostgreSQL login of their own and its developers'
  SQL (SQL Commands, SQL Scripts, Quick SQL, Load and Unload Data, Sample Data, DDL and Compare, the Advisor, code
  checks, document previews) on another; SQL that runs `RESET ROLE` only gets back to that login. Row-level security
  on pgkiln's own tables shows each login its own workspace's applications, pages, sessions and accounts, and hides
  isolated workspaces from the shared runtime connection. The logins' passwords are derived from `PGKILN_SECRET_KEY`;
  `RUNTIME_DATABASE_URL` must be set (migration 090).
- **A workspace's database roles** (APEX: workspace schemas): an isolated workspace's applications run only as the roles
  an administrator gave it (isolating gives it the roles its applications use); a new application there gets a new
  role and schema of its own. An import or a settings change can't claim another workspace's (or any other) role.
- SQL scripts and their runs, blueprints and sample data generators belong to the workspace they were made in.
- **Workspace administrators** (APEX: workspace administrators): an administrator marks developers of a workspace as
  its administrators; they open its page from Workspace utilities and manage its name and developers.

### Changed
- `meta.app_id()` refuses an application of another isolated workspace, so `meta.web_request`, `meta.ai_generate`,
  `meta.send_mail`, `meta.send_push` and `meta.page_url` can no longer act for another workspace's application
  (the known gap in SECURITY.md, for isolated workspaces).
- A workflow step's SQL in an isolated workspace runs on the workspace's login and commits just before the
  workflow's own state (a step may run again after a crash between the two).
- Data load definitions can only be saved for applications of the current workspace.
- Sample data generators' and SQL scripts' names are unique per workspace (`on conflict (workspace_id, name)`).
- APEX parity: 140 features compared, 137 available, none partial or missing, 3 not planned.

## [0.36.0] - 2026-10-12

Sprints 54 to 59: interactive grid views; the login page and "Forgot password?"; Generate DDL and Schema Comparison; region templates; page groups; Quick edit and the help pane.

### Added
- **Interactive grid views** (APEX: Single Row View, Group By, Chart): the **single row view** shows one row of the
  search as a form, with First/Previous/Next/Last and *Add row*, opened from Actions or a row's menu and saved by the
  grid's `grid_dml` process with the same checks; **group by** and **chart** are set up in the Actions menu, as for an
  interactive report. The region attribute `views` (builder: *Views*) limits them.
- **An editable login page** (APEX: the login page): *Application settings → Sign-in methods → Create a login page*
  adds page 9999 with the new **Login** region (the sign-in form) and makes it the application's login page;
  `/a/<alias>/login` sends visitors there and failed sign-ins come back to it with their message. Add any regions
  around the form in the Page Designer (migration 087).
- **Page template *Minimal (no navigation)***: a page without the header and navigation menu.
- **Forgot password?** for user directory passwords, when the application has an enabled mail service: a single-use
  link valid for 30 minutes, mailed in the user's language; the answer is the same whether or not an account
  exists; limited per address and account; setting the new password ends the account's sessions.
- The Advisor reports a login page that is missing, requires authentication or has no Login region.
- **Generate DDL** and **Schema Comparison** (APEX: SQL Workshop → Utilities): SQL Workshop → *DDL* writes a schema's
  objects from the catalog in an order that runs (types, sequences, tables, functions, views, constraints, indexes,
  triggers, row level security, comments, grants), unqualified so the script also creates them in another schema;
  *Compare* lists the differences between two schemas with a diff and writes a change script that makes the target
  like the source (drops commented out for review). Also `pgkiln ddl`, `pgkiln compare` and the MCP tools
  `generate_ddl` and `compare_schemas`.
- **Region templates** (APEX: Hero, Title Bar, Buttons Container, Inline Dialog, Inline Drawer, Wizard Container,
  Carousel): templates `hero`, `title_bar`, `buttons_container`, `inline_dialog`, `inline_drawer` (opened by the dynamic
  action *Open region* or a link to `#R<id>`) and `wizard` (migration 088); the list template `wizard_progress`; the
  display selector style `carousel` (Previous, Next, dots, optional `interval`). HR example page 44.
- **Page groups** (APEX: Page Groups): Shared Components → Page groups, a page's *Page group*, the App Builder's page list
  with a group column and filter; renaming or deleting a group follows on its pages; exported with the application
  (migration 089). The HR pages are in four groups.
- **Quick edit** (APEX: Quick Edit) on the developer toolbar: point at a region, item or button of a running page and
  click it to open it in the Page Designer.
- The Page Designer's **Help pane**: the focused property's help, the name it is stored under and the guide section
  of the component's type.

### Fixed
- Pages could keep an old `app.css`, `app.js` or icon sprite from a PWA's service worker cache after pgkiln's
  static files changed (unstyled navigation bar items and developer toolbar): the files are now asked for with a
  version from their contents (`?v=…`), looked up again when they change, and the service worker matches the exact URL.
- A refused sign-in (throttled, an expired form, a sign-in method that is off) could answer with an empty page:
  the handler no longer returns before the sign-in page is sent.

### Changed
- The code editor's line numbers have enough contrast (WCAG AA) in light and dark mode.
- After **Save**, a grid comes back with its search, page, sort and view instead of the page's defaults.
- APEX parity: 140 features compared, 136 available, 1 partial (workspace isolation), none missing, 3 not planned.
  The row for built-in runtime messages in ~34 languages is removed: more built-in languages are not planned (the 22
  stay; an application's own text messages cover others).

## [0.35.0] - 2026-10-12

Sprint 53: data and settings.

### Added
- **Application settings** (APEX: `APEX_APP_SETTING`): Shared Components → Application settings, with valid values
  and *required*; `meta.get_app_setting` and `meta.set_app_setting` from application code. Exported with the
  application; an import over it keeps the installed values (migration 086).
- **User preferences** (APEX: `APEX_UTIL.GET/SET/REMOVE_PREFERENCE`): `meta.get_preference`, `meta.set_preference`,
  `meta.remove_preference`; items with `{"persist": "user"}` keep their value per user across sessions.
- **Dynamic translations** (APEX: `APEX_LANG.LANG`): Shared Components → Dynamic translations and `meta.lang(text)`
  for values from tables, e.g. in a list of values.
- **Data export** (APEX: `APEX_DATA_EXPORT`): `meta.data_export(query, format, options)` returns a query's rows as
  CSV, JSON, XML or HTML with the caller's privileges; the download process's `{"export": …}` sends them as CSV,
  JSON, XML, HTML, Excel or PDF.
- **Display image** items: a picture from an https URL, a path, or a BLOB from a query.
- **Geocoded address** items: *Check address* asks the installation's geocoder (`GEOCODER_URL`, Nominatim-compatible)
  and puts the chosen address's position into another item.
- HR example page 43 *Data and settings*.

### Changed
- APEX parity: 140 features compared, 130 available, 5 partial, 2 not yet, 3 not planned.

## [0.34.0] - 2026-10-12

Sprint 52: page behaviour.

### Added
- **Dynamic actions**: the events Get/Lose Focus, Key Release, After Refresh, Selection Change, Before Page Submit and
  custom events (`pgkiln.trigger`); the actions Confirm, Close Dialog, Cancel Dialog, Clear, Open/Close Region,
  Download, Print, Get Current Position and Share. The actions of one event now run one after the other in sequence
  order, and a declined Confirm stops the ones after it (migration 085).
- **Ajax callbacks** (APEX: On Demand processes): page and application processes with point *ajax*, called from
  JavaScript with `pgkiln.server.process(name, {items, x01 … x10})`, answer JSON.
- **Error handling function** (APEX): an application's `schema.function(jsonb) returns jsonb` rewrites the error
  messages users see.
- **Session timeout warning**: a dialog before the session ends, with *Stay signed in*.

### Changed
- APEX parity: 140 features compared, 126 available, 5 partial, 6 not yet, 3 not planned.

## [0.33.2] - 2026-10-12

### Added
- **Mail services: check before saving.** *Test connection* checks the settings as filled in without sending
  (SMTP sign-in, an Entra token, the SES account, or a read-only call with the API key), and *Send test mail*
  sends one message; both while adding a service too, the answer shown in place.

## [0.33.1] - 2026-10-12

### Changed
- **Mail services**: *Add service* first asks for the provider (tiles with a description each), then shows only that
  provider's settings in groups, with OAuth2 and the API base URL folded away; a service's page switches provider with
  *Provider → Change*. The services list is full width.

## [0.33.0] - 2026-10-12

Sprint 51: safe deployments and feedback.

### Added
- **Checked imports**: `pgkiln import --check` runs the Advisor on the imported application inside the import's
  transaction (every SQL fragment planned as the application's role, references checked) and refuses on errors,
  so nothing changes; `--dry-run` only checks, `--force` imports anyway. The MCP server's `import_app` checks by
  default (`force`, `dry_run`), and the builder's Import has the check ticked.
- **Application backups** (APEX: Application Backups): before every import that replaces an application (CLI,
  MCP, working copy merge, restore), daily when it changed, and by hand; download, restore, keep the newest N
  (Application → Backups; migration 082).
- **Application availability and build status** (APEX: Availability, Build Status): available, developers only,
  restricted to named users or unavailable with a message, for pages, downloads, REST modules and PostgREST;
  *Run only* refuses builder changes as if the application were locked. Not exported, kept by an import
  (migration 083).
- **Feedback** (APEX: Feedback): users send a comment, idea or problem from the navigation bar and see the
  developers' answers; developers answer under Application → Feedback (migration 084).
- A region's *Attributes (JSON)* help in the Page Designer shows its own type's keys with a link to the guide.

### Changed
- APEX parity: 140 features compared, 121 available, 6 partial, 10 not yet, 3 not planned.

## [0.32.0] - 2026-10-12

Sprint 50: six APEX parity items, e-mail among them.

### Added
- **E-mail** (APEX: `APEX_MAIL`, the Send E-Mail process, Email Templates): `meta.send_mail`,
  `meta.send_mail_template`, `meta.add_mail_attachment` and `meta.mail_status` queue mail in the caller's
  transaction; the server sends it after the commit, with retries, and keeps a 30-day log (Applications → Activity →
  Mail, with retry and cancel). **Mail services** (Workspace utilities, administrators) go further than APEX's SMTP:
  SMTP with a password or **OAuth2** (XOAUTH2, e.g. Exchange Online), **Microsoft 365 through Graph**, **Amazon
  SES**, **Resend**, **Postmark**, **SendGrid**, **Mailgun**, or log only; secrets encrypted and write-only; allowed
  senders; a service, From address and daily limit per application. A `send_email` process and Shared Components →
  **E-mail templates** (exported). Only the current application, called as its own database role, can send.
  Migration 081; new dependency `nodemailer`. The HR example mails a decided leave request (through a log-only
  service). This reverses the earlier "no e-mail" decision (migration 008).
- **Search configurations and the search region** (APEX 22.2): one search field over tables, queries and lists, the
  results grouped, the words marked, searching as you type (migration 080; HR page 42).
- **URL region**: another site's page in a sandboxed frame; the origin is literal and the page's CSP gets
  `frame-src` for exactly that origin (migration 078).
- **Developer toolbar** (APEX: Runtime Developer Toolbar) on the pages of a developer's applications: App Builder,
  Edit page, the **session state viewer** and debug messages for one session (migration 079).
- **Warn on unsaved changes** (APEX: the page attribute of the same name): the browser asks before leaving a page
  with changed items; `pgkiln.isChanged()` (migration 077).
- **Lost update detection** for forms (APEX: Prevent Lost Updates, Lock Row): a checksum of the row as shown,
  checked with the row locked on Save and Delete; `meta.row_version()` (migration 076).

### Changed
- **APEX parity matrix** reviewed: what an import checks (the export, not the application's tables, columns and
  functions) and that an import with `--replace` is live at its commit; new rows for property help in the Page
  Designer (partial), application availability (not yet) and e-mail. 140 features compared: 119 available,
  5 partial, 13 not yet, 3 not planned.
- The interactive grid's "unsaved changes" question is translated.
- Dependencies: `xml-crypto` 6.3.3 (SAML signature checks), `@fastify/multipart` 10.1.3, `@fastify/static` 10.1.6,
  `@fastify/cookie` 11.1.3, `pg` 8.23.1 and other patch releases; new: `nodemailer` 10 (SMTP).

## [0.31.0] - 2026-10-09

The first public release, on GitHub, Docker Hub (`pgkiln/pgkiln`) and npm (`pgkiln`).

### Added
- **Website** at [pgkiln.vargar.eu](https://pgkiln.vargar.eu): a landing page and the user guide with search, built
  with VitePress from `website/` (the guide is synced from `docs/` at build time), published with
  `website/scripts/deploy.sh`.
- **MCP server for AI coding agents** (`pgkiln mcp`, docs/guide/20-ai-agents.md): Claude Code, Cursor and other
  agents can list applications, read an application's settings, pages and shared components as YAML, describe
  tables with their RLS policies, run read-only queries, search the user guide and read recent errors; and change an
  application by exporting it to `apps/<alias>`, editing the files, `diff_app`, and `import_app` with `replace`
  (one transaction, as `pgkiln import --replace`). `.mcp.json` starts it for Claude Code in a checkout; `CLAUDE.md`
  tells agents how to work on applications and on pgkiln. `run_query` runs one statement in a read-only
  transaction and hides password, secret and token columns.
- **Screenshots** in the README (`docs/images/`, made by `npm run screenshots` from the HR example).
- **Docker**: a `Dockerfile` and `deploy/compose.yaml` (PostgreSQL 17 + pgkiln, optional Caddy for HTTPS):
  `cp .env.example .env`, fill in four secrets, `docker compose up -d`. The container (`scripts/docker-start.ts`)
  refuses empty or too short secrets (listing all problems at once), migrates under an advisory lock, sets the
  runtime role's password from `.env` unless it already works, replaces the builder's `admin` / `admin` and gives
  `pgkiln_authenticator` a random password while it has its default (roles it creates get their passwords at once;
  what it can't check, e.g. under `trust`, it logs); a wrong database password stops it at once, an unreachable
  host after the 2-minute wait; works with Docker Engine before 25; optional HR example (`PGKILN_EXAMPLE=hr`). Port bound to 127.0.0.1 by default;
  your own PostgreSQL by leaving out the `db` profile. `GET /healthz` for health checks; a CI job starts the
  stack as a user would. `tsx` moved to the runtime dependencies (the server and the CLI run with it).
- Installation guide: installing into an existing database (the grants an administrator gives).
- **Static application files** (migration 068): Shared Components → Static application files uploads or writes
  JavaScript, CSS, JSON, images and fonts (no HTML), served at `/a/<alias>/static/<name>` with long caching per
  version; every page or one page loads chosen `.js` and `.css` files; exported with the application (as the files
  themselves under `static/` in a directory export).
- **Execute JavaScript** dynamic action: calls a function a static file registered with
  `pgkiln.actions.register(name, fn)`; the page receives only the name, so the CSP stays `script-src 'self'`.
  `window.pgkiln` also offers `getValue`, `setValue`, `showSuccess`, `showError` and `clearErrors`. HR example:
  the salary per year on the employee form (`hr_46`).
- **Plug-ins with their own code** (migration 069): region, item, dynamic action and process plug-ins in one
  `pgkiln-plugin/2` file (attributes, JavaScript/CSS as static files registered with `pgkiln.plugins.register`, a
  template component for regions, a PL/pgSQL function for processes, install SQL run only on request as the app's
  role). Shared Components → Plug-ins; `meta.import_plugin()`; `pgkiln plugin build|install`; four examples in
  `examples/plugins/` used on HR page 40 (`hr_47`).
- **Conditional and dynamic theme styles**: a Theme Roller style may have a SQL condition (the first style whose
  condition holds applies, unless the user chose one) and take any of its colours from an item (`&ITEM.`, used only
  when the value is `#rrggbb`).
- **More APEX APIs in SQL** (migration 070): `meta.parse_data` reads XML (the data loader's rules) and Excel files;
  APEX_ZIP as `meta.zip_add` / `zip_finish` / the aggregate `zip_agg` / `zip_entries` / `zip_entry`; the server
  unpacks .zip and .xlsx files it receives (uploads, web responses) for SQL, for 24 hours; `meta.v_boolean(item)`;
  an APEX_JSON → PostgreSQL mapping in the reference.
- **Object storage for file items** (migration 071): `object_store` keeps a file item's files in an S3-compatible
  bucket (AWS Signature Version 4, web credentials of the new type `aws_sigv4`); the source column holds the key;
  replaced and removed files are deleted after the commit, files of a failed save at once; downloads go through
  the app as before.
- **Map layers for large data sets**: a layer loads only the places in the visible area, again after each move
  (`"visible_area": true`, at most 2,000 with a "zoom in" note), or is served as **Mapbox Vector Tiles**
  (`"tiles": true`, MVT 2.1 encoded by pgkiln without a dependency, at most 10,000 rows per tile), drawn on canvases
  with popups. Both filter on the server (PostGIS or latitude/longitude) as the application's role. *Load* in the
  map's settings; HR example page 41, 20,000 weather stations (`hr_48`).
- **Graphical query builder**: SQL Workshop → Query Builder shows the chosen tables as boxes on a canvas (dragged
  by a handle or moved with the arrow keys, placed where left), the joins as lines; drag a column onto a column of
  another table to join them (or choose the pair under Joins), instead of a cross join or the foreign key; column
  functions (count, count distinct, sum, average, minimum, maximum) with an automatic `group by`.
- **Tenants for workflows and tasks** (migration 072): `meta.set_tenant(tenant)` / `meta.tenant_id()` (APEX:
  `APEX_SESSION.SET_TENANT_ID`). Workflows, the tasks they create, tasks and background execution chains carry the
  session's tenant; the task list, the workflow console, `meta.tasks` / `meta.workflows` and every action reach only
  the session's tenant (a session without one: those without one).
- **Application files as text** (APEX 26.1: APEXlang): `pgkiln export --format text` (and the builder's
  `?format=text` zip) writes the directory export as YAML, a strict subset any YAML tool reads, with SQL and templates
  inline as literal blocks; `import`, `diff` and zips read JSON and YAML files alike.
- **Region Static ID** (migration 073): optional, unique on the page; names the region in exported files (so renaming
  it keeps its file, references and, on `import --replace`, saved reports) and is rendered as `data-static-id`.
- **Lucide icons and icon modifiers** (APEX: Font APEX): about 1,600 more line icons (the `lucide-static` package,
  ISC) next to pgkiln's 136, each served as its own cached file; modifiers after the name (`lg`, `2x`, `spin`,
  `rotate-90`, `flip-h`, `success`, …) and Font APEX names (`fa-users fa-lg`); the builder's icon picker searches
  them and takes any value.
- **Push notifications for Progressive Web Apps** (migration 074; APEX: APEX_PWA push notifications): Settings →
  Progressive Web App → *Push notifications*; users turn them on per device (My account → Notifications, or the
  new dynamic action `push_subscribe`); `meta.send_push(user, title, body, page, items, tag, urgency, ttl)`,
  `meta.has_push_subscription(user)` and the new process type `send_push` queue them, and the server sends them
  after the commit (NOTIFY, else the scheduler), encrypted per device (RFC 8291) and signed with the application's
  own VAPID key (RFC 8292; `meta.push_key`, encrypted with `PGKILN_SECRET_KEY`, never exported). Links are pages of
  the app signed for the recipient. Endpoints only at the browsers' push services (`PGKILN_PUSH_HOSTS`); devices
  end at sign-out, a new password, deactivation or removed access, and on 404/410. Builder: devices, results, a
  test notification, new keys. No new dependency. HR example (`hr_49`): a leave request notifies the manager's
  devices, a decision the employee's; the notification opens the request.
- **Parity review**: `docs/apex-feature-parity.md` compares 18 more APEX features (Ajax callbacks, dynamic action
  events and actions, lost update detection, region templates, the developer toolbar, …); the form, PWA and
  unsaved-changes rows were 🟡 or ❌ in fact and now say so.

### Security
Fixes from the security review of 2026-10-08 (details and severities in SECURITY.md; migration 075).
- **Hidden report columns** can no longer be shown, searched, filtered, sorted or aggregated by editing
  the URL (computed columns, filters, highlights, control breaks, group by, pivot and chart views).
- **REST modules**: `:APP_USER`, `:APP_ID` and the other built-in binds come from the server; a caller's
  `?app_user=…` (or body field) no longer sets them. AI assistant tool arguments can't either.
- **Single sign-on** links an existing account with the same username only when the provider allows it
  (*Link existing accounts*, new column `auth_provider.link_existing`; **on for providers that exist at the
  upgrade** so sign-in keeps working: review it), and with the e-mail claim only when the address is
  verified. SAML usernames are checked like OpenID Connect ones.
- **Lists of values are enforced**: select lists, radio groups, checkbox groups, shuttles and grid select
  columns only accept values their list returns (`"any_value": true` opts out).
- **URL checksums** are unambiguous (byte lengths and a version in the signed text): links signed before
  the upgrade (bookmarks, notifications) ask for a new checksum.
- **My account**: wrong current passwords count towards the sign-in throttle; database, custom and header
  apps no longer offer the password form.
- **Identity providers, LDAP directories and the password policy** are for administrators only; granting
  access is limited to applications of the developer's workspaces.
- A **DELETE** runs the validations made for it (`when_button` `DELETE`); before, it ran none.
- **`TRUST_PROXY=true`** trusts one proxy, not every `X-Forwarded-For` entry; a number or addresses for more.
- **`?doc=`** on a page that doesn't require sign-in only gives the templates the page offers with a button.
- The **bind scanner** follows PostgreSQL's lexer for non-ASCII dollar-quote tags, `$` in identifiers,
  `\r` ending a comment and `WHERE'…'`.
- SECURITY.md: the application role is not a sandbox for developer SQL (`RESET ROLE`), and the
  administrator pages are not a boundary while the SQL Workshop runs as the owner.

### Fixed
- **The server could freeze under load.** A page request holds a database connection for its transaction, and the
  navigation lists and map regions asked the same pool for a second one. With as many simultaneous requests as pool
  connections (10 by default, so about 20 users signing in at once), every connection waited for another and the
  server stopped answering until it was restarted. Such queries now use a small pool of their own
  (`DB_NESTED_POOL_SIZE`); waiting for a connection fails after `DB_ACQUIRE_TIMEOUT_MS` instead of forever, and the
  database ends transactions left idle (`DB_IDLE_IN_TRANSACTION_MS`). Regression test: `test/pool.test.ts`.
- Query Builder: after *Apply* the tables kept the order of the list instead of the order chosen, so the aliases
  (and the ticked columns and conditions) could point at the other table.
- The e2e test of the crop dialog failed on CI: it waited with an async predicate, which Playwright treats as true
  at once.

## [0.30.0] - 2026-10-06

### Added
- **Icons**: 136 line icons (was 39), and an icon picker in the builder (a grid with a filter box, without script a list of radio buttons).
- **Accessibility audit**: axe-core checks every page of the HR example (light, dark and Iris) and the builder's main
  pages against WCAG 2.1 A and AA in the e2e tests; no violations allowed.
- **Cropping pictures** before upload: file items with `"crop"` (free, 1:1, 4:3, 3:4, 16:9, 3:2, 2:3) open a crop
  dialog (mouse and keyboard) for the chosen picture. HR example: the employee photo is square (`hr_45`).
- **Session sharing between applications** (migration 067): applications with the same session sharing group share a
  sign-in, each with its own access check and roles; signing out of one signs out of all.
- **Eight more built-in languages**: Finnish, Turkish, Greek, Russian, Ukrainian, Korean, Arabic and Hebrew (twenty-two
  in all; Arabic and Hebrew right to left).

### Fixed
- Accessibility: chart bars and groups with a description get `role="img"`; gauge drill links are named by their
  visible text; rich-text toolbar buttons are named by their action, not their glyph; a tree's linked branches no
  longer put a link inside the disclosure; tables that scroll sideways can be reached and scrolled from the keyboard.
- The region display selector's current tab was drawn in the accent's text colour (white on white in the light theme).
- Search hits in the builder are readable in the dark theme.

## [0.29.0] - 2026-10-06

### Added
- **Workspaces** (migration 064): workspaces group applications and the developers who build them. The App Builder
  shows the current workspace's applications (home, Recent, dashboard, boilerplates, subscription sources) and answers
  *Not found* for applications of other workspaces; developers with several workspaces switch in the account menu.
  New, imported and copied applications go into the current workspace (the CLI imports into Default). Administrators
  manage workspaces on Workspace utilities → Workspaces: add, rename, developers, move applications, delete when
  empty. Existing applications and developers are in the Default workspace. Not a security boundary between
  developers who write SQL: use separate installations for tenants that must not see each other.
- **Base style Iris** (like APEX 26.1's new default theme style): indigo accent, a deep indigo header, larger corners,
  softer shadows and its own dark palette, all with WCAG AA contrast. New applications start with it; existing ones
  keep *Standard* until switched in Settings → Theme → Base style. Own accent and header colours and Theme Roller
  styles still apply on top.
- **Drawers** (migration 065): a modal page opens as a centred dialog or as a drawer from the left, right, top or
  bottom edge (APEX: the Drawer page template, 26.1's top and bottom drawers), small, medium or large (Page Designer
  → Page → Dialog position and size). HR example: *Leave request* (page 7) is a drawer from the right.
- **Built-in template components**: avatar (and avatar groups), badge, comments, media list, metric card (APEX
  26.1) and timeline, available in every application as regions and report column templates; *Copy into this
  application* makes an editable copy that replaces the built-in one. HR example page 39 *Team overview*.
- **Theme Roller**: accent and header colours for dark mode (style variants and Settings → Theme), a live preview
  while you edit a style, and template options on items (migration 066: stretch, large, quiet, bold, hidden label)
  and report columns (bold, muted, no wrapping, monospace, right-aligned, centred).
- **Report row selection across pages**: rows chosen on one page of a report stay chosen while paging (each change
  is recorded in the selection item's session state), with a count of the selected rows.
- **Instance settings** (Workspace utilities, administrators): session idle time and length and sign-in throttling
  set in the builder (over the environment variables, picked up by every server within 30 seconds), and an overview
  of the server's configuration with secrets hidden.
- **Nine more built-in languages** for pgkiln's own texts: Italian, Portuguese, Polish, Swedish, Danish, Norwegian,
  Czech, Japanese and Chinese (simplified), with their date formats and currency (fourteen in all).

## [0.28.0] - 2026-10-06

### Added
- **AI services and *Generate text with AI*** (migration 060): Workspace utilities → AI services
  (administrators) configures Claude (official `@anthropic-ai/sdk`, default model `claude-opus-5-5`, effort
  and server-side refusal fallback) or OpenAI (official `openai` SDK) with an encrypted, write-only API key
  (or `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`), base URL, limits, per-app access with daily request and
  token limits, a Test button and a usage log (tokens, model, duration; never prompt or answer text
  below debug level 9). Page process `ai_generate`: text into an item, or structured output into several
  items (a schema built from the items, or your own). A dynamic action runs it without a page submit.
  From SQL: `meta.ai_generate`, `meta.ai_result`, `meta.ai_available`. Builder: AI usage per application.
  HR example page 37 "Leave assistant". Prompts, including item values, are sent to the chosen provider.
- **AI assistant region, agents and tools, natural-language report filters** (migration 061): region type
  `ai_assistant` with a conversation per session, context queries (RAG over developer queries, run as the
  app's role, read-only) and tools the model may call: SQL with bound, checked arguments (read-only unless
  marked as writing, row limit and timeout) and REST data sources, each optionally behind an authorization
  scheme. Report regions get an "Ask in your own words" box (NL2IR) that turns a question into the report's
  normal filters, search and sort. HR example page 38 "HR assistant".
- **App Builder AI** (migration 062): SQL Workshop → AI (SQL from a question, shown and never run
  automatically; explain a query or an error; describe tables and columns for LLMs, optionally as
  `COMMENT ON`, with AI drafts), and **Create pages with AI** on the application dashboard (proposed pages
  the developer reviews before they are generated). The builder's AI service is chosen by administrators.
- **Blueprints** (migration 063): Create → From a blueprint: a JSON spec of tables, pages, navigation and
  sample data, optionally drafted by AI, always reviewed, then created as a new application in one
  transaction. Blueprints can be saved.

### Fixed
- A server whose database lacks migrations no longer fails page by page with "column … does not exist":
  it answers every request with 503 and names the missing migrations, or applies them when started with
  `MIGRATE_ON_START=true`.

## [0.27.0] - 2026-10-05

### Added
- **Data Reporter** (migration 057): a region type where signed-in users build their own reports from
  tables and views the developer offers: columns, filters, grouping with totals, sorting and a chart;
  saved privately or shared with the application's users. Runs as the application's role (grants and
  RLS apply). HR example page 36 "My reports".
- **Sample data** (migration 058): SQL Workshop → Sample Data generates realistic rows for one or more
  tables, with generators proposed from the catalog and column names, foreign keys, unique and simple
  CHECK constraints respected, a seed, preview, insert in one transaction (parents first) or download
  as SQL or CSV, and saved generator definitions. New settings `SAMPLE_DATA_STATEMENT_TIMEOUT` and
  `SAMPLE_DATA_MAX_ROWS`.
- **Create application** from an Excel workbook with several sheets (or JSON with several arrays) as
  several tables with proposed foreign keys, from pasted CSV/TSV data, and from existing tables and
  views of a schema.

## [0.26.0] - 2026-10-05

### Added
- **Working copies** (migration 055): Working copies on an application makes a second application
  to change in isolation (same schema and data, no automations of its own). Compare and merge
  compares it with the main application per component, three ways, with a line diff; changes on
  one side merge, conflicts are chosen per component. Merge into the main application, or refresh
  the copy with the main application's changes; users, sessions, saved reports, secrets and
  automation switches stay. Locks are respected; merges are logged.
- **Theme, library and boilerplate applications** (migration 056): an application type in Settings.
  Other applications subscribe to a theme application's theme and template components, or a library
  application's lists of values, authorization schemes, build options, template components and
  lists (Shared Components → Subscriptions): the component is copied, shown as in sync or not, and
  refreshed on demand; the master publishes to all subscribers. Create application can start from a
  boilerplate application.

## [0.25.0] - 2026-10-05

### Added
- **Gantt, pyramid and polar charts**: Gantt with start/end, progress, milestones, dependencies, a
  today line and a time axis from hours to years; pyramid (area-proportional, or two series back to
  back as a population pyramid); polar area. Server-side SVG with tooltips, a data table and
  drill-down links like the other charts. HR example page 32 "Project plan".
- **Map layers and clustering**: up to 8 layers per map, each with its own query (markers, GeoJSON or
  PostGIS lines and areas, heat map), a legend to switch them, and marker clustering. A report can be
  filtered by the distance from the map's centre (`r<id>_near`) as well as by the visible area; with
  PostGIS installed the filters use `ST_Intersects`/`ST_DWithin`, otherwise latitude/longitude. HR
  example page 33 "Field visits".
- **REST data sources write back and synchronise**: insert, update, delete and fetch operations (path
  and JSON body templates) let forms and interactive grids edit a web service's rows; a
  synchronisation copies a source's rows into a local table (merge on key columns, optionally
  deleting missing rows; replace; append) from the builder, on a cron schedule or from SQL with
  `meta.request_rest_sync(name)` / `meta.rest_sync_status(id)`, with a run log. HR example page 34
  "Contacts (REST)". Migration 050.
- **OAuth2 password and refresh-token grants** for web credentials; refresh tokens returned by the
  token endpoint are stored encrypted (and replaced when rotated), so they survive restarts.

- **Debug messages** (APEX_DEBUG): a debug level per application (1–9) and a retention (1–90 days);
  `meta.debug(level, text)` and `meta.debug_enabled(level)` from application SQL; timed entries per
  request (page steps, regions, processes, branches, errors, SQL notices), viewed per page view under
  Activity → Debug messages. With debug off nothing is written. Migration 051.
- **Installation log**: every migration run is logged in `public.pgkiln_install_log`; Workspace
  utilities → Installation (administrators) shows the version, install and upgrade runs, applied
  migrations and mismatches.

- **Web requests from SQL** (APEX_WEB_SERVICE): `meta.web_request(url, method, body, headers,
  credential, timeout_s)` and `meta.web_request_source(source, params)` queue a call that the server
  makes (right after the page process that queued it, otherwise on the scheduler pass after commit)
  through the allow-list, address checks and the app's web credentials; `meta.web_response(id)` /
  `meta.web_response_blob(id)` read the result. Responses are kept 24 hours. Migration 052.
- **Parsing files in SQL** (APEX_DATA_PARSER): `meta.parse_data()` and `meta.parse_data_columns()` for
  CSV/TSV and JSON in a bytea, with the data loader's column names and types (XLSX and XML: use the
  data loader). HR example page 35 "Parse and fetch".

- **Theme Roller style variants**: up to 10 saved styles per application (accent and header colour,
  font, font size, corner radius) with a default; users may pick one in the user menu or on My
  account (kept per app on the account). **Template options** on regions and buttons: fixed lists of
  CSS classes, chosen in the Page Designer. Migration 053.

### Changed
- The export leaves out OAuth2 passwords, refresh tokens and a synchronisation's run state; an
  imported synchronisation starts switched off. `pgkiln import --replace` keeps the new secrets.

### Fixed
- The Gantt "today" line uses the session's time zone.

### Security
- See SECURITY.md for the notes on charts, map layers, REST write-back and synchronisation, debug
  messages, `meta.web_request()`/`meta.parse_data()` and the Theme Roller.

## [0.24.0] - 2026-10-05

### Added
- **Automations** (migration 044): several ordered **actions** per automation, each with its own
  condition (row values as binds); **error handling** per automation: stop (as before), skip the row
  and continue, or disable; failed rows and their errors in the run history (status `warning`);
  **`meta.run_automation(name)`** runs an automation from application SQL, synchronously in the
  caller's transaction (like `APEX_AUTOMATION.EXECUTE`). Existing automations become one action.
  Export/import and the CLI directory format carry the actions. HR example part 33.
- **Workflows**: an **invoke API** step calls a REST data source of the app or a URL through the same
  code as the invoke-API process (allow-list, SSRF checks, web credentials); response values and the
  HTTP status go into workflow variables; no transaction stays open during the call; a failed call
  faults the step (retry in the console). HR example part 34.
- **Data Workshop → Unload Data**: a table or view (chosen columns, where, order) or a query to CSV
  (separator, enclosure, heading, BOM; formulas neutralised), JSON, XLSX or XML; streamed with a cursor
  (capped by `DOWNLOAD_MAX_ROWS`) in a read-only transaction with a statement timeout
  (`UNLOAD_STATEMENT_TIMEOUT`, default 5min); logged as `sql_unload`.
- **Create page wizards** (migration 047) for form, cards, calendar, chart, map, faceted search and
  master-detail pages, next to report and form and interactive grid: pick a table or view, review the
  options proposed from the catalog (columns, key, dates, positions, foreign keys), optionally add a
  modal form page and a navigation entry. Also from SQL with `meta.generate_page(...)`.
- **Create application from a file**: Create → From a file uploads a CSV, TSV or XLSX file (JSON and
  XML work too), shows a preview with editable table and column names and types, and creates the app
  with its own schema and role, the table (identity key) with the rows, a report and form, and an
  optional dashboard chart and faceted search page, all with navigation.

### Changed
- CI: `actions/checkout`, `actions/setup-node` and `actions/upload-artifact` v7 (Node.js 24).

### Fixed
- A flaky custom-authentication test (page views are logged without awaiting).

### Security
- The create-application wizard refuses `meta`, `information_schema` and `pg_*` as the parsing
  schema (before, a developer could make an app role with DML on `meta`); a blank app needs a name and
  its alias is at most 50 characters.

## [0.23.0] - 2026-10-05

### Added
- **Interactive grid** (migration 038): aggregates over the whole result in a footer (developer and
  user defined); 1–5 frozen columns; column reorder, resize and hide (Actions → Columns without
  JavaScript, drag and drop with it); layouts and saved grid reports per user (private or public);
  **master-detail** (a master grid's signed row selection sets a page item, detail regions refresh in
  place, detail grids fill the master column); a row actions menu (edit, duplicate, delete, links);
  copy and paste of cell ranges as tab-separated text. HR example page 27 "Departments and staff".
- **Page logic** (migration 039): a **download** process (a file from a query; several rows in one
  zip; on submit or on load); **execution chains** with child processes and their own conditions,
  optionally run **in the background** (a queue with SKIP LOCKED, NOTIFY and polling, status view
  `meta.process_jobs`, a Jobs tab in the designer); **workflow** processes (start a version, terminate,
  retry); branches to a **function returning a URL** and to a page of **another application**; the
  dynamic action event **Dialog Closed**. New settings `BACKGROUND_PROCESSES` and
  `PROCESS_JOB_INTERVAL_S`. HR example page 28 "Employee toolkit".
- **Globalization** (migration 040): Oracle-style **number format masks** on report, grid and cards
  columns, charts, PDF columns and number/display items, with the language's separators and the app's
  currency; **Automatic Time Zone** (the browser's zone at sign-in and from app.js, a choice on My
  account, the app's or the database's), `timestamptz` shown in it; built-in runtime messages in
  **German, French and Spanish**. HR example page 29.
- **SQL Workshop and Data Workshop** (migration 041): **SQL Scripts** (saved, upload/download, a
  result per statement, stop or continue, optionally one transaction, run history); **Quick SQL**
  (shorthand to DDL); a simple **query builder**; **XML loading**; saved **data load definitions**
  (mapping, transformations, format masks, defaults) for Load Data and the `data_load` process,
  exported with the app.
- **Builder** (migration 042): **custom authentication** (a PL/pgSQL function or body, with
  post-authentication code); generic **Lists** as a shared component, a list region and the
  navigation menu or bar; **page and application locks** and **developer comments**, with an
  administrator flag for developers; **supporting objects** (install, upgrade and deinstall scripts in
  the export, run from the builder). HR example page 31 "Shortcuts".

### Changed
- Export and import (migration 043) include data load definitions, lists, list entries and supporting
  scripts.
- Number items refuse text that isn't a number (422), as in APEX.
- SQL Commands run on their own connection and are written to the activity log (up to 2,000
  characters).

## [0.22.0] - 2026-10-05

### Added
- **Keyset ("seek") paging** for row-range reports (`"keyset": ["id"]`): Next and Previous carry the
  last/first row's sort values in a signed parameter, so deep pages stay fast on an indexed sort.
- **Database-account authentication** (APEX: Database Accounts; migration 037): an app type
  `database` where users sign in with a PostgreSQL login role and its password, checked by
  PostgreSQL through a short-lived connection. Only the listed roles or members of a role may sign
  in; superusers and pgkiln's own roles never.

### Changed
- Report PDFs read their rows from a cursor in batches of 500 and draw them as they arrive
  (`PDF_MAX_ROWS`, default 5,000, at most 100,000).
- REST collection handlers stream a chunked JSON array from a cursor.

## [0.21.0] - 2026-10-04

### Added
- **HTTP header authentication** (APEX: HTTP Header Variable; migration 036): an app type `header` for
  apps behind a reverse proxy or SSO gateway that sets the user in a header (`X-Remote-User` by
  default). The header is trusted only from the proxy addresses in `PGKILN_AUTH_HEADER_PROXIES`; the
  session is bound to its value; accounts can be created automatically; an optional sign-out URL.

## [0.20.0] - 2026-10-04

### Added
- **Popup LOV** item (`popup_lov`): a dialog with a search field that searches the item's list of
  values on the server, a page at a time (`page_size`, at most 100), with extra columns and a return
  value separate from the shown one. The posted value is checked against the list. Without
  JavaScript it is a select list.
- HR example page 26 "Pick an employee".

## [0.19.0] - 2026-10-04

### Added
- **Row ranges** for reports and grids (`"pagination": "range"`): "Rows X–Y" without counting every
  row, and a **maximum row count** (`max_rows`: "of more than N", downloads capped too).
- **Row limits** for cards (500), charts (1000), dynamic content (1000) and lists of values (5000),
  configurable with `max_rows`; "Showing the first N rows." when cut off.
- **Lazy loading of regions** (`"lazy": true`): a placeholder, fetched after the page shows, with a
  link when JavaScript is off.
- **Region caching** per user, session or all users for a duration (`"cache"`), emptied when the page
  is submitted; `REGION_CACHE_MAX_ENTRIES` and `REGION_CACHE_MAX_MB`.
- Page Designer → Report settings: a *Large tables* section.
- HR example page 25 "Large tables" (200,000 rows).

### Changed
- CSV and Excel downloads stream from a database cursor, so memory stays flat; the limit is
  `DOWNLOAD_MAX_ROWS` (default 1,000,000, was 100,000).
- Page numbers and page sizes are clamped on the server; a select list shows at most 5,000 options
  unless the item sets `max_rows`.
- The grid no longer shows "Rows: 0" when it is empty.

### Fixed
- The App Builder home's table was wider than a tablet screen with some fonts (CI e2e failure).
- HR page 23's hint now names `PGKILN_REST_PRIVATE_HOSTS=127.0.0.1:3100`.

## [0.18.0] - 2026-10-04

### Added
- **Calendar views** (APEX: calendar): month, week, day and list views, create on click (a
  checksummed link with the clicked slot) and drag and drop to move events through the region's
  move SQL, run as the application's role. Works without JavaScript; dragging adds on top.
- **Bubble, gauge, funnel and radar charts**, and **drill-down links** on chart marks
  (checksummed, only to pages the user may open).
- **Smart filters** region (APEX 22.2+): one search field with filter chips and suggestions over a
  report, URL-based, no JavaScript needed.
- **Region display selector** (migration 031): tabs or a select list over the regions of a page,
  shared tabs, *Show all*, the choice remembered in the session, `#R<id>` links.
- **Faceted search**: range facets (predefined, or a custom from/to on numbers and dates), star
  rating and search facets, and *exclude* on checkbox facets (26.1).
- **Computations** and **conditional branches** (migration 029): computations before header and
  after submit (static, item, SQL query, SQL expression, PL/pgSQL), branches before header and
  after processing to a page or a URL in the app, with conditions and *When button pressed*.
- **Build options**: include/exclude switches on pages and every component, navigation entries and
  application processes, with *Used in*, the Advisor and export.
- **Menu buttons and button badges** (26.1), and the dynamic actions **Set Focus**, **Add/Remove
  Class**, **Show Success/Error Message** and **Clear Errors** (26.1).
- **REST data sources and web credentials** (migration 030, new chapter 19): JSON web services as
  rows for reports, cards, charts, calendars, maps, trees, template components and lists of values;
  basic, API-key, bearer and OAuth2 client-credentials sign-in with encrypted, write-only secrets;
  an **Invoke API** page process. Outgoing calls only to hosts on `PGKILN_REST_ALLOWED_HOSTS`, with
  SSRF checks; secrets need `PGKILN_SECRET_KEY`.
- **New item types** (migration 032): `richtext` (HTML rebuilt from an allow-list on the server
  every time it is saved and shown; pasted HTML is cleaned), `markdown` (rendered on the server),
  `rating` (stars), `combobox` (free text with suggestions, as tags), `daterange` (`from:to`) and
  `qrcode` (SVG drawn on the server, no dependency), and a show/hide button on password items
  (`{"reveal": true}`). All work without JavaScript.
- HR example pages 20 (Reviews), 21 (Explore), 22 (Leave planner), 23 (Web services) and 24 (Planner).

### Changed
- Report search terms, facet values and range bounds are sent to PostgreSQL as query parameters.
- A facet filter in a report's URL (`r<id>_x_<column>`) only applies when the page has a facet on
  that column.
- Migration 034 brings the export and import functions of migrations 029–031 together.

## [0.17.1] - 2026-10-01

### Fixed
- Workspace Utilities → Password policy answered with a server error: it now opens the Users page
  at Account settings.
- A builder URL with an id that isn't a number (e.g. `/builder/apps/abc`) answered 500 with the
  database's error message; it is now a 404.

## [0.17.0] - 2026-10-01

### Added
- **App Builder home like APEX's**: four tiles (Create, Import, Dashboard, Workspace Utilities), the
  applications as a report (id, name, alias, pages, views, sign-in, updated, Edit / Run) or as
  cards, a search that filters as you type, sortable columns and an Actions menu, and a side column
  with About, Recent (the applications you opened) and Tasks. Create and Import are pages of their
  own.
- **Workspace dashboard** (`/builder/dashboard`): applications, pages, active accounts, page views,
  users, failed sign-ins and errors of the last 24 hours, and per application the last 7 days.
- **Workspace utilities** (`/builder/utilities`): users, identity providers, LDAP directories,
  password policy, developers and the SQL Workshop in one place.
- A status bar on every builder page: who is signed in, the database, the language and the
  pgkiln version.

### Fixed
- **Map tiles from OpenStreetMap showed "Access blocked" (403)**: pgkiln's `Referrer-Policy:
  same-origin` sent tile requests without a `Referer`, which OpenStreetMap's tile policy refuses.
  The tile layer now sends the site's origin (never the page's path or query).
- The page designer's gallery showed the raw type name of template component regions.

## [0.16.0] - 2026-10-01

### Added
- **Page Designer and builder look** (APEX: Page Designer): an IDE-style builder window with an
  icon rail, a toolbar and breadcrumb, dark by default (light or system from the account menu).
  The Page Designer has a component tree, a layout canvas where regions, items and buttons are
  dragged into place or wider/narrower, a gallery to add new ones, a filterable property editor
  with an Attributes tab for region settings, undo/redo, zoom and maximize. Keyboard shortcuts
  (Alt+↑/↓, Alt+Shift+←/→) and Arrange buttons do the same without a mouse; below 1024px the panes
  become Tree / Layout / Properties tabs.
- **Code editor** for the builder's SQL, PL/pgSQL, JSON and HTML fields and the SQL Workshop:
  highlighting, line numbers, bracket matching, indenting, and suggestions for tables, columns
  and `:ITEM` binds of the application's own database role (Ctrl+Space, or a Suggest button on
  touch screens). Plain JavaScript, no new dependency; without JavaScript it's a normal text field.
- **Template components** (APEX 23.1+; migration 028): HTML templates with escaped
  `#PLACEHOLDERS#`, `{if}`, `{case}` and `{loop}` directives, custom attributes and a wrapper,
  used as a `template_component` region and as report column templates, with a preview.
  Templates are checked against an allow-list (no scripts, styles, event handlers or
  `javascript:` links). Included in application export/import.
- **Plug-ins**: a template component is exported and imported as one file; three examples in
  `examples/plugins` (status badge, contact card, timeline item).
- **Parallel branches in workflows** (APEX 26.1; migration 027): a `parallel` step runs branches
  side by side until a `join` that waits for all of them or for the first (the others are
  cancelled), nested branches included.
- **Workflow versions** (APEX: development / active / inactive): a new version is edited while
  the active one runs, then activated; running instances keep the version they started with.
  Instance diagrams in the builder show where each branch is.
- **The `pgkiln` command line**: `migrate`, `apps`, `export` (one JSON file or a directory),
  `import` (JSON, directory or .zip; `--replace` updates an application in place and keeps its
  access, sessions, saved reports, tasks and workflows), `diff` and `users`.
- **One file per component** (APEX 26.1: APEXlang-like app files): `pgkiln export --format dir`
  writes sorted JSON per component, SQL and HTML in sibling files, and references by static id
  instead of database ids, for git; the builder downloads the same layout as a .zip.
- HR example: onboarding version 2 prepares the workplace and access in parallel; page 19 "Team"
  uses template components.

### Fixed
- Workflow definitions and REST modules could not be saved in the builder: their check read the
  JSON field as text and refused every save.
- Importing an export without workflow versions fills in version 1.

## [0.15.0] - 2026-10-01

### Added
- **Drop and paste files** (APEX 26.1: paste files): file items are drop zones, and a pasted file
  (a screenshot, a copied file) goes into the focused file item, or the page's only one. Text
  fields keep their normal paste; a file dropped next to a zone doesn't open in the browser.
- **Heat maps** (`"layer": "heat"` on a map region): places drawn as a heat map, weighted by a
  `weight` column, with a legend.
- **Filter a report by the map area** (`"report": <id>` on a map region; APEX: map bounding box):
  after moving the map, "Show this area in the list" filters the report on the same page to the
  visible area (its lat/lng or location columns), with a "Map area" chip. Migration 026 keeps the
  link when an application is imported. Both are in the builder's map settings.
- HR example: page 16 "Locations" (a payroll heat map, and an offices map that filters the
  employee list).

### Changed
- Report column headings set in the region's configuration are translated like generated ones.

## [0.14.0] - 2026-10-01

### Added
- **More chart types** (APEX: stacked, combination, scatter and pie charts): `stacked` columns
  (negative values stack downwards), `combo` (the first series as columns, the others as lines),
  `scatter` (a numeric first column as the x axis) and `pie`, next to bar, column, line, area and
  donut. The interactive report's chart view also offers pie. The HR example has an "Analytics"
  page with one chart of each new kind.
- **Several files per upload item** (`"multiple": true`; APEX: Allow Multiple Files): users choose
  several files at once. In a form region each file becomes a row of a child table (`table`,
  `parent_column`, `key_column`), listed with signed download links and a remove box per file;
  without one the item holds a list of temporary files for a process. `max_files` (at most 10)
  limits the number. The HR employee form has a "Documents" item (`hr.emp_document`, with row
  level security). With `max_px`, every chosen photo is made smaller before upload.

## [0.13.0] - 2026-10-01

### Added
- **Map region** (`map`, migration 025; APEX: Map region): markers from `lat`/`lng` columns or
  `location` text, GeoJSON lines and areas, popups with links, sized small/medium/large. Leaflet
  1.9 ships with pgkiln and loads only on pages with a map; tiles come from OpenStreetMap or the
  server in `MAP_TILE_URL`, the only image origin added to the Content-Security-Policy.
- **Tree region** (`tree`; APEX: Tree): id/parent id/label rows as an expandable tree with icons
  and links, drawn on the server (works without JavaScript).
- Builder settings forms for both; the Advisor checks their SQL. The HR example maps its offices
  and shows its reporting lines as a tree.

## [0.12.0] - 2026-10-01

### Added
- **REST modules** (Shared Components → REST modules, migration 024; APEX: RESTful Services):
  handlers with a method, a path with parameters and SQL (a paged collection, one item, or
  statements), roles and public endpoints, served by pgkiln under `/a/<alias>/rest/<module>/` with
  bearer tokens, as the application's role (RLS applies), and an OpenAPI description per module.
  The HR example has a `v1` module.

### Changed
- Tokens and OAuth clients no longer need an API role: without one they are valid for the REST
  modules pgkiln serves (PostgREST treats them as anonymous).
- Builder property groups (fieldsets) no longer grow wider than the screen with long content.

## [0.11.0] - 2026-10-01

### Added
- **Progressive Web Apps** for mobile and field work (App → Settings, migration 023): installable
  (manifest, icon, service worker per application), offline pages (opt-in; wiped at sign-in and
  sign-out), an offline page, and **forms sent offline** kept on the device (files included) and
  sent when the connection is back, under the same user, at most once. New chapter 17.
- **Field items**: `location` (*Use my location*, `latitude,longitude`, checked on the server), camera
  capture and photos made smaller before upload on file items, a barcode/QR *Scan* button on text items.
- Page forms carry a submission id (a resend is never processed twice) and their form's record key,
  signed, so a form sent later updates the record it was opened for.
- **Workflows** (Shared Components → Workflows, migration 022): definitions of task, SQL, switch,
  wait and end steps with variables, started from application SQL with `meta.start_workflow(…)`,
  run by the pgkiln server (on `NOTIFY` and every few seconds; `WORKFLOWS=off` to disable) one step
  per transaction as the application's role. A `workflows` region is the console (terminate, retry
  a faulted step); the builder checks the steps and draws them. The HR example starts an onboarding
  workflow from its employee form.

### Changed
- `Permissions-Policy` allows the camera and geolocation for the application itself
  (`camera=(self), geolocation=(self)`); the microphone stays off.

## [0.10.0] - 2026-10-01

### Changed
- **pgkiln installs no application.** The HR sample moved from `db/seed/` to `examples/hr/` as an
  example application built on pgkiln: `npm run setup` and `npm run db:reset` install the framework
  only, `npm run example:hr` adds the example, and `npm test` / `npm run test:e2e` install it first
  as their fixture. `npm run db:seed` is gone; `migrate.ts --seed` still reads an older release's
  `db/seed/` (upgrade test). Databases that have the sample carry on: files are recorded by name.
- Builder defaults, placeholders and help texts use neutral examples instead of HR tables, and the
  report-layout preview shows made-up order rows.

### Added
- **Approvals and the task list** (migration 021): task definitions (Shared Components), tasks created
  from application SQL with `meta.create_task(…)`, a `tasks` region type (claim, approve / reject /
  complete with a comment, release, delegate, cancel, comments and history) and completion SQL that
  runs as the application's role in the same transaction. Rights are checked by the `meta.*_task`
  functions and the `meta.tasks` view. The HR example's leave requests use it (*My tasks*, page 14).
- **Document templates** (Shared Components → Document templates, migration 020; APEX: Document
  Generator): a query fills an HTML template with Mustache-style tags (values always escaped;
  lists from JSON columns; number and date filters), drawn as a PDF with a report layout. Buttons
  with action *document* and `?doc=NAME` links download them; the builder previews them. The HR
  sample's employee form has a *Print* button (employee sheet).
- Data loading reads **JSON**: an array of objects, an object holding one, or JSON Lines.
- **"Keep me signed in"** (APEX: persistent authentication), per application for 1–365 days: a
  rotating one-time token in a long-lived cookie starts a new session when the old one has ended.
  Signing out, a new password, deactivation or removed access ends it; My account has *Sign out on
  all devices*. Migration 017.
- **LDAP and Active Directory** sign-in (Users → LDAP directories, migration 018): the password form
  checks local accounts, then the app's directories (search, bind as the user, groups → roles,
  StartTLS/LDAPS). Demo directory: `docker compose --profile ldap`, `examples/ldap-directory.sql`.
- **SAML 2.0** single sign-on next to OpenID Connect (migration 019): signed assertions, issuer,
  audience and one-time `InResponseTo` checks, SP metadata at `/sso/saml/<name>/metadata`. The
  development Keycloak realm has a SAML client (`examples/keycloak-saml.sql`).

## [0.9.0] - 2026-10-01

### Added
- App Builder **Search** over every page and component of an application, and a **Used in** list
  under items, pages, lists of values, authorization schemes and report layouts.
- **Advisor**: plans every SQL fragment of an application with EXPLAIN as its database role
  (rolled back, nothing runs), compiles PL/pgSQL blocks, finds references to missing pages,
  items, lists of values, schemes and layouts, and checks PL/pgSQL functions with `plpgsql_check`
  when that extension is installed.
- **Top SQL** per application (Activity → Top SQL) from `pg_stat_statements`. Migration 016
  creates the extension when possible; `docker-compose.yml` and CI load the module.
- **Region settings** in the page designer for grid, chart, cards, calendar and faceted search
  regions, like the report settings: grid columns (heading, shown, read-only, required, list of
  values) and add/change/delete switches; chart type; cards style and link; calendar link; the
  facets' report and per facet its label, values shown and order. Saving keeps unknown keys and
  leaves defaults out; links, lists of values and the report are checked server-side.
- Interactive reports: **computed columns** (Actions → Compute, e.g. `sal * 12`; a small
  expression language that is parsed, never pasted into SQL), **group by** (up to three columns
  with row counts and functions), **pivot** (values of a column as columns, with row totals) and
  a **chart view** (bar, column, line, area or donut), with Report / Group by / Pivot / Chart links
  once set up. All of them are kept in saved reports.
- **Row selection** for report regions: `"selection": {"column": …, "item": …}` (also in the
  Report settings form) adds a checkbox per row and a *select all*; on submit the checked values
  reach the item, colon separated.

### Security
- The Content-Security-Policy no longer allows inline styles: `style-src 'self' 'nonce-…'` with a
  new nonce per response. Chart geometry and theme colours go into the page's one nonce'd
  `<style>` as classes (`src/css.ts`); a refreshed region sends its rules along and `app.js` adds
  them through the CSSOM. The builder uses CSS classes instead of `style` attributes.
  **Upgrade note:** `style="…"` attributes and `<style>` blocks in your own static or dynamic
  region HTML are now ignored by browsers; use the classes in `/static/app.css`.

### Fixed
- Chart legend swatches were grey since 0.8.0 (the highlight chip's swatch rule applied to them).

## [0.8.0] - 2026-09-30

### Changed
- Long help texts (JSON examples) wrap instead of widening the builder on phones.
- Application export and import are one pair of functions again (migration 013 replaces the
  wrapped `export_app_base`/`import_app_base` chain). The format stays `pgkiln/2` and is now
  documented, with a compatibility promise: sections are only added, and missing sections import
  as empty.
- The builder's route file is split into `routes.ts`, `shared.ts`, `designer.ts`, `sql.ts` and
  `forms.ts` (no behaviour change).

### Added
- Interactive reports: **control break** (group rows by a column), **aggregates** (sum,
  average, count, minimum, maximum over all filtered rows, with subtotals per group and a
  total), **highlights** (color matching rows) and **saved reports** (private per user; public
  ones for users who pass the region's `public_reports` scheme). Migration 014 adds
  `meta.saved_report`, reached through `meta.saved_reports`, `meta.save_report()` and
  `meta.delete_saved_report()`.
- **Automations** (Shared Components → Automations, migration 015): SQL or PL/pgSQL on a cron
  schedule with a time zone, once or for each row of a query, as the application's database role
  with the automation's roles for `meta.has_role()`. Run now, next run and run history in the
  builder. The pgkiln server schedules them (no extension needed); several servers never run
  one twice; `AUTOMATIONS=off` switches the scheduler off. Exported with the app; imported
  copies start switched off. HR sample: *Remind managers*.
- **Report settings** in the page designer: a form for a report region's rows per page,
  search/sort/Actions switches, saved and public reports, per-column heading, visibility, printing
  and PDF width, the link and the PDF layout. Columns are read from the query. It writes the
  region's JSON attributes and keeps other keys.
- CI: an `upgrade` job installs v0.6.0 and v0.7.0 with sample data, upgrades and runs the tests;
  `scripts/migrate.ts --root` applies another release's `db/` folder.
- `test/export.test.ts`: export → import → export round trip, older files, and a check that every
  table of an app or page is exported (or deliberately left out).

## [0.7.0] - 2026-09-30

### Added
- OAuth clients for the REST API, like ORDS's `oauth.create_client`: client credentials
  (`POST /oauth/token`, HTTP Basic or form fields) give short-lived tokens that PostgREST accepts,
  so tokens never need rotating by hand. Clients act as `client:<name>` with roles that are read
  live; revoking works at once. Secret rotation with a grace period. Managed under Builder → REST
  API → OAuth clients or with `meta.oauth_create_client()`, `oauth_rotate_secret()`,
  `oauth_revoke_client()`, `oauth_grant_role()` and `oauth_revoke_role()` (migration 011).
- **Download Excel** for interactive reports: an `.xlsx` with the rows, filters and headings
  of the report; numbers, dates and booleans keep their type, text never becomes a formula.
- **Report layouts** (Shared Components → Report layouts, migration 012): paper size (A3, A4,
  A5, Letter, Legal), orientation, font size, margins, table width, title/header/footer texts
  with substitutions, colors and a PNG/JPEG logo, with a PDF preview. Reports pick one in their
  settings (`"pdf": {"layout": …, "columns": […], "widths": {…}, "align": {…}}`), or use the
  application's default layout. Layouts are included in exports. HR sample: the Directory
  prints with `HR_DIRECTORY`.
- Printing: interactive reports get **Download PDF** (A4, landscape when wide; title, active
  filters, repeated headings, page numbers; same query, filters and access checks as the
  screen) and **Print** in the Actions menu; every page has a print stylesheet without
  navigation and toolbars. `PDF_FONT` / `PDF_FONT_BOLD` embed a TrueType font for scripts
  beyond Western European; `PDF_MAX_ROWS` (default 5000) limits the rows.
- Data loading (CSV, TSV, Excel .xlsx):
  - SQL Workshop → **Load Data**: upload, preview, then load into a new table (column names
    and types inferred) or an existing one (columns mapped by name; append, merge by primary
    key, or replace), with a per-row error report. Nothing is loaded when a row fails unless
    "skip rows with errors" is ticked.
  - Page process type `data_load` loads a file item's file into a table as the application's
    role (grants, RLS, triggers apply); row errors are shown on the file item. HR sample:
    page 13 *Import employees*.
- File upload items (APEX *File Browse*): item type `file` saves into a form's bytea column
  (with file name and MIME type columns) or into the session's temporary files
  (`meta.temp_files`, like `APEX_APPLICATION_TEMP_FILES`). Image previews, remove option,
  size (`max_mb`, `MAX_UPLOAD_MB`) and type (`accept`) limits, and signed downloads that run
  as the application's role (row level security applies). Uploads survive validation errors.
  HR sample: employee photo.
- Role suggestions in the builder: roles fields (Users → account, and the app's Access control)
  list the roles the application checks (authorization schemes, `meta.has_role()` in SQL, group
  mappings, roles in use); click to add, hover to see where each role is checked.

## [0.6.0] - 2026-09-30

### Added
- Chapter 15, *Useful PostgreSQL extensions*: contrib and third-party extensions mapped to APEX
  features (scheduling, web services, maps, AI search, auditing, Oracle compatibility), with
  security notes and tested examples (`test/extensions.test.ts`).
- Exclusion-constraint violations (e.g. overlapping date ranges with `btree_gist`) get a friendly
  message, like check constraints.

### Changed
- The APEX 26.1 parity matrix was re-reviewed: 116 features compared, with counts per area and
  sections on deliberate differences and gaps that extensions close. The CSP row is now partial
  (inline styles are still allowed).

### Removed
- **E-mail and "forgot password"** (they were in the unreleased 0.5.0 development builds): the mail
  queue, `meta.send_mail()`/`send_mail_template()`/`add_attachment()`, e-mail templates, the *Send
  e-mail* process, Builder → Mail, the SMTP settings, the Mailpit container, and the forgot/reset
  password pages. pgkiln doesn't send mail; administrators set temporary passwords (with change on
  first use) instead. Migration `008_drop_mail.sql` removes the objects from databases that ran the
  development builds; fresh installs never create them.

## [0.5.0] - 2026-09-29

Not tagged as a release: its development builds included e-mail, which 0.6.0 removed again.

### Added
- **My account** in every application: change your own password, choose light or dark and the language.
- Password policy and APEX-style account controls:
  - change of password on first use;
  - password lifetime (expiry);
  - expire/unexpire and admin reset (also as `meta.set_password()`, `meta.expire_password()`);
  - minimum length, letters and digits;
  - unlock after failed sign-ins (Builder → Users).
- **Light/dark switch**: an app theme style (automatic, light, dark) and "users may choose", saved on the account.
- **Globalization**:
  - a primary language and translated languages per app, chosen from the browser, the user's preference or `?lang=`;
  - translations of all app texts in the builder, with XLIFF 1.2 and CSV export/import;
  - text messages (`meta.message()`, `&APP_TEXT$NAME.`);
  - pgkiln's own texts in English and Dutch;
  - date and timestamp masks;
  - right-to-left languages.
- The HR sample in Dutch.
- New chapter 14, *Globalization*.

### Changed
- Upgrade note: migrations 006–007 add the new tables. Existing passwords count as changed at upgrade time for the password lifetime.

## [0.4.0] - 2026-09-29

### Added
- User directory (Builder → Users): one account per person for all applications, with per-application access control ("only listed accounts" or "any active account") and roles per application, like APEX workspace accounts with Application Access Control.
- Single sign-on with OpenID Connect: identity providers (Builder → Users → Identity providers), sign-in methods per application, identity-provider groups mapped to application roles, account linking by subject, optional automatic account creation. A Keycloak demo is included (`docker compose --profile sso`, `examples/keycloak-sso.sql`).
- REST APIs with PostgREST running next to pgkiln (`docker compose --profile api`): `meta.app_user()`, `meta.app_id()` and `meta.has_role()` understand PostgREST's JWT claims, so the same RLS policies protect the UI and the API; a per-application API role; the pre-request check `meta.api_check()` (inactive accounts and revoked access are refused at once); Builder → App → REST API with endpoints, token issuing and curl examples. The HR sample has an `api` schema (`db/seed/hr_03_api.sql`). New chapter 13.
- `PUBLIC_URL`, `API_URL` and `API_JWT_SECRET` settings.

### Changed
- Roles are resolved at sign-in and stored with the session; `meta.has_role()` reads them.
- `meta.app_user` is now a compatibility view over `meta.account` and `meta.app_access`.
- **Upgrade note:** migration 003 moves existing per-application users into the directory. A username that existed in several applications is kept for the first application and renamed `username@alias` for the others (they can't be assumed to be the same person). Existing application sessions end.

## [0.3.0] - 2026-09-29

### Added
- Responsive layout for phones, tablets and desktops: navigation drawer, reflowing reports and grids, full-screen dialogs, bottom-sheet menus, touch-sized controls; browser tests at four viewport sizes (`npm run test:e2e`).
- Interactive grid region with inline editing, adding and deleting rows (signed row keys, per-row errors).
- Charts: column, line, area and donut, with multi-series support, tooltips and data tables.
- Calendar, faceted search and dynamic content regions.
- Item types: checkbox group, multi-select, searchable popup list of values, email, phone, URL, colour.
- Shared lists of values, theme colours and top navigation.
- "Interactive grid" page wizard.
- APEX feature parity matrix (`docs/apex-feature-parity.md`).
- Open source packaging: Apache-2.0 license, contributing guide, code of conduct, CI, issue templates.

## [0.2.0] - 2026-09-29

### Added
- Universal Theme-style UI: side navigation, breadcrumbs, user menu, 12-column grid, dark mode.
- Interactive report actions (column filters, rows per page, CSV download), cards and metric cards, modal dialog pages.
- Dynamic actions, cascading lists of values, radio/switch items, read-only conditions, static lists of values.
- Shared components: navigation menu, authorization schemes, application items, application processes.
- Builder: tree-based page designer, shared components, activity monitor, SQL Workshop object browser, developer accounts.
- HR sample with PL/pgSQL workflows, triggers and row level security.
- Security hardening (see SECURITY.md) and a security regression test suite.
- Versioned migrations (`npm run db:migrate`).

## [0.1.0] - 2026-09-29

### Added
- First version: metadata repository, runtime (reports, forms, charts, static regions), bind variables, validations, processes, login, builder, CRUD wizard, export/import.
