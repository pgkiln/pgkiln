# Roadmap

pgkiln aims for functional parity with Oracle APEX on PostgreSQL. The full comparison, row by row,
is in [docs/apex-feature-parity.md](docs/apex-feature-parity.md); this page is the short version.
Released changes are in the [changelog](CHANGELOG.md).

## Where it stands

- **Current release:** 0.130.0 (December 2026): document templates laid out like a hand-placed form (a header and footer on every page with page numbers, inline styles, column widths, tables kept on one page). 0.129.0 before it: Page Designer property help as a tooltip behind a ? (JSON examples and type lists laid out), a label's second click closes its list; three new tutorials. 0.128.0 before it: a button among the region's items (button position Body). 0.127.0 before it: link buttons (redirect, document) greyed or hidden by dynamic actions too. 0.126.0 before it: a button grey until the fields it needs are filled in (dynamic actions on buttons, condition `all_not_null`). 0.125.0 before it: an item's help text as a tooltip of a ? after its label (`help_icon`). 0.124.0 before it: fixes to date-time items (date formats with a T or a space, an error on the item for what can't be read, `getValue` in ISO) and link columns with text for users who may not open the page. 0.123.0 before it: date-time items in the date format with a time field, a file item as a button, read-only items as greyed fields, required for some buttons only (`required_when`), link columns with text where the link doesn't show. 0.122.0 before it: a link column between the report's own columns (`after`). 0.121.0 before it: items in rows and columns (column span, new row); button positions Top/Bottom of Region and button CSS classes; report rows that open their record; colours of your own in highlights; item defaults from SQL; rich text keeps colours and alignment. 0.120.0 before it: report highlights the developer sets (a row or one column's cell); read-only dates in the application's format. 0.119.0 before it: region header buttons wrap on phones. 0.118.0 before it: labels beside the fields (template options `to-labels-left` / `to-label-left`). 0.117.0 before it: layout settings found next to Appsmith (MG-32 … MG-35): a content width per application and page, an image box of its own height (fit, position), list template tiles, inline dialogs always centred with notification options. 0.116.0 before it: files kept in object storage (OneDrive, SharePoint, S3) in document templates (`<img src="stored:ITEM:key">`) and mail attachments (`meta.add_mail_attachment_stored`), a folder per record (`&ITEM.` in `object_store.folder` / `prefix`), and fixes for Authorize on web credentials and Entra token answers over 2 KB. 0.115.0 before it: multiple file items outside a form region (`parent_item`). 0.114.0 before it: gaps found migrating a second Appsmith application (MG-17 … MG-29).
- **APEX parity (26.2):** 174 features compared: 171 available, none partial, none missing (WS-7, the builder in
  more languages, arrived in sprint 121), 3 deliberately not planned (PostgreSQL or the platform covers them).

## Next

Partial features first, then the missing ones, roughly in this order:

1. ~~**Partial:** the remaining region templates~~ (done in sprint 57), ~~multi-tenant workspaces~~ (isolated workspaces, sprint 60).
2. ~~**Page behaviour**~~: done in sprint 52 (every dynamic action event and action, Ajax callbacks,
   an error handling function, the session timeout warning).
3. ~~**Reports and data:** interactive grid views (single row, chart, group by)~~ (done in sprint 54);
   ~~display image and geocoded address items, data export from SQL~~ (done in sprint 53).
4. **Users and apps:** ~~page groups~~ (done in sprint 58); ~~user preferences and application settings, dynamic
   translations of data values~~ (done in sprint 53).
5. **Developer tools:** ~~Quick Edit from the developer toolbar, the Page Designer's help pane for the
   selected property~~ (done in sprint 59); ~~schema comparison and DDL generation in the SQL Workshop~~ (done in sprint 56).
6. **Next level (November 2026), in this order:** ~~browser security per application (NX-S4, sprint 188)~~,
   ~~session limits and Expire bookmarks per application (NX-S5, sprint 189)~~, ~~the APEX importer on real 26.2
   exports (sprint 190)~~; then
   - **NX-S6** a production readiness check, also as `pgkiln admin check --production` for deploy pipelines;
   - **NX-F5 from Oracle to pgkiln**: the schema and data path for teams leaving APEX. pgkiln doesn't translate
     Oracle DDL itself: [ora2pg](https://ora2pg.darold.net/) moves the tables, data and a first pass of the PL/SQL,
     and pgkiln adds a tested recipe in chapter 11, `pgkiln import-apex --check` (the tables, columns and sequences an
     APEX application uses that the PostgreSQL schema doesn't have), import reports that point PL/SQL to port at what
     ora2pg converted, and an end-to-end run on Oracle Database Free (schema and data through ora2pg, then the
     application, every page showing data);
   - **NX-F3** page type, alias and who changed what in the Pages report; **NX-F2** nested regions; **NX-F4** builder
     tokens for the command line and MCP; then the builder UX findings NX-U1, NX-U3 … NX-U6.
   - More real APEX exports to test the importer against (each one so far showed gaps the samples didn't).

7. ~~**A second Appsmith migration (November 2026):**~~ done in 0.114.0: the Hewa-Techniek app (46 pages, a Django REST API and
   Microsoft Graph) rebuilt in 0.113.0 found thirteen more gaps, MG-17 … MG-29 in the
   [parity list](docs/apex-feature-parity.md#still-open). Planned in this order:
   - **243** binary request bodies for `meta.web_request` (MG-17);
   - **244** OneDrive / SharePoint as object storage for file items, through Microsoft Graph (MG-29);
   - **245** document templates: the PDF as a temporary file in SQL (MG-18), images in table cells, line breaks and
     reserved names (MG-26);
   - **246** a form region from a JSON schema, answers as `jsonb` (MG-19);
   - **247** multi-file items on a shared child table, and a picture gallery (MG-20);
   - **248** password hashes of other systems for custom authentication (MG-21);
   - **249** back to the calling page, branches from a dialog to another page, `&ITEM.` in button labels (MG-22, MG-23, MG-27);
   - **250** a mail redirect for test environments and absolute links in SQL (MG-24, MG-25);
   - **251** import errors that name the file and key, condition keys either way (MG-28).

Priorities can change with what users need: open an
[issue](https://github.com/pgkiln/pgkiln/issues) for a feature you miss, or see
[CONTRIBUTING.md](CONTRIBUTING.md) to help build one.
