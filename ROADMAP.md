# Roadmap

pgkiln aims for functional parity with Oracle APEX on PostgreSQL. The full comparison, row by row,
is in [docs/apex-feature-parity.md](docs/apex-feature-parity.md); this page is the short version.
Released changes are in the [changelog](CHANGELOG.md).

## Where it stands

- **Current release:** 0.137.0 (December 2026): `pgkiln.getValue` and client-side conditions read read-only
  items. 0.136.0 before it: document templates drawn after REST handlers too, and
  `meta.document_call` hands a drawn PDF to the application's own function (keep a copy of a mailed PDF). 0.135.0 before it: sign-in for phone and single-page apps (OAuth authorization code with
  PKCE, rotating refresh tokens, sign out everywhere) and a REST API page with a tab per way in. 0.134.0 before it: an application's database scripts tracked per database
  (`pgkiln scripts`) and `pgkiln deploy <repo>` (scripts, then import --replace --check). 0.133.0 before it: the PDF viewer region (`pdf`): a PDF drawn in the page by the
  bundled pdf.js, with zoom, also on phones. 0.132.0 before it: document templates that draw on an existing PDF (`<pdf src>` with
  `<stamp>`: a signature, name and date on a form's page), downloads of files kept in object storage (OneDrive,
  SharePoint, S3) without copying them into the database. 0.131.0 before it: dependency updates — six npm audit advisories fixed (nodemailer, yaml,
  fastify, fast-uri, glob, minimatch), @anthropic-ai/sdk 1.x (API version 2026-10-21), @fastify/static 11, pdfkit 0.21;
  Node.js 22 or later required.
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

8. **Possible future: an MCP server per application, for its users** (not planned yet). `pgkiln mcp` is for
   developers; an application's users have no MCP access (only REST API tokens). APEX has nothing like it either:
   ORDS 26.2's `/mcp` runs SQL for developers and DBAs, and APEX 26.1's AI agents only serve the AI assistant region.
   - **v1:** `POST /a/<alias>/mcp` (MCP Streamable HTTP) publishes the application's AI tools that are marked for MCP,
     none by default. `sql`, `retrieve`, `rest` and `navigate` as they are; `function` (it writes) only with a second
     opt-in per tool, annotated `destructiveHint`; `javascript` never (it runs in the browser). Each call runs as the
     token's user: the application's role, RLS, the tool's authorization scheme, `meta.ai_tool_call` logging.
     Authentication with a user's token of a separate `mcp` scope (the second-step rule of REST API tokens), so
     Claude Code, Cursor and VS Code work at once. The main work: running tools without a page (`PageContext`).
   - **v2:** OAuth 2.1 authorization code with PKCE and protected resource metadata (RFC 9728), signing in through
     the application's own authentication (single sign-on, second step), for Claude.ai and ChatGPT connectors.
   - **Risks:** prompt injection from row data into write tools (read-only by default, writes opted in per tool, a
     rate limit per token); data going to the user's model provider (a switch per application, off by default,
     perhaps per role).

Priorities can change with what users need: open an
[issue](https://github.com/pgkiln/pgkiln/issues) for a feature you miss, or see
[CONTRIBUTING.md](CONTRIBUTING.md) to help build one.
