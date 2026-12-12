# 13. REST APIs

pgkiln offers three ways to expose data securely over REST (mobile apps, integrations, scripts),
which can be combined:

| | [REST modules](#rest-modules-in-the-builder) | [AutoREST](#autorest-tables-and-views-from-the-sql-workshop) | [PostgREST](#how-it-works) |
|---|---|---|---|
| What | Endpoints you define in the builder: a method, a path and the SQL | A table or view published as it is: rows, one row, insert, update, delete | A separate service that turns a schema of views and functions into an API |
| Served by | pgkiln itself, under `/a/<alias>/rest/<module>/` | pgkiln itself, under `/a/<alias>/autorest/<object>/` | PostgREST, next to pgkiln |
| Runs as | the application's database role (like its pages) | the application's database role | a dedicated API role |
| Good for | a handful of tailored endpoints, field apps, integrations | quick CRUD access to a table, prototypes, simple integrations | broad data access with filtering, sorting and embedding |

All three use the same tokens (App → REST API: tokens and OAuth clients), the same accounts and the
same row level security, and all publish an OpenAPI description.

## REST modules in the builder

**Shared Components → REST modules** (APEX: RESTful Services). A module is a set of handlers under
`/a/<alias>/rest/<name>/`. A workspace's administrators can turn the REST modules of all its applications off with
the workspace preference *Enable RESTful services* ([chapter 3](03-builder.md#workspace-preferences)): they then
answer 404.

```json
[{"method": "GET",  "path": "orders",     "type": "collection", "source": "select id, customer, total from sales.orders order by id"},
 {"method": "GET",  "path": "orders/:id", "type": "item",       "source": "select * from sales.orders where id = :ID::int"},
 {"method": "POST", "path": "orders",     "type": "sql",        "source": "select sales.create_order(:CUSTOMER, :TOTAL::numeric) as id", "roles": ["sales"]},
 {"method": "GET",  "path": "products",   "type": "collection", "source": "select id, name from sales.product", "auth": "public"}]
```

| Key | Meaning |
|---|---|
| `method` | `GET`, `POST`, `PUT`, `PATCH` or `DELETE` |
| `path` | Segments with `:parameters`, e.g. `orders/:id/lines` |
| `type` | `collection`: a SELECT, returned page by page as `{items, offset, limit, has_more}` (`?limit=` up to 500, `?offset=`, `page_size` for the default); the page streams from a cursor as a chunked JSON array (an error before the first rows is still a 4xx/5xx, a failure after them ends the response short) · `item`: one row as an object, 404 when there is none · `sql`: statements; the first row of the last one is the response (201 for POST, 204 without a row; `status` overrides) · `plpgsql` (sprint 104): a PL/pgSQL block that answers with `meta.rest_reply(body, status)` ([below](#modules-templates-and-handlers-in-the-sql-workshop)) · `media`: a query whose row has `content_type`, `content` and optionally `filename`, sent as that content |
| `source` | The SQL. Binds: path parameters, query parameters and the fields of a JSON (or form) body, upper case (`:ID`, `:CUSTOMER`); `:BODY` is the whole JSON body. `:APP_USER` (the caller), `:APP_ID` and `:APP_ALIAS` are set by the server: a parameter of that name (or `APP_SESSION`, `APP_PAGE_ID`, `REQUEST`, `APP_LANGUAGE`, `APP_PREVIOUS_PAGE`, `APP_PREVIOUS_URL`) is ignored, and can't be a path parameter |
| `roles` | The caller needs one of these roles (as `meta.has_role()` sees them) |
| `auth` | `token` (default) or `public` (no token; the SQL runs with `meta.app_user()` = `nobody`) |
| `description` | For the OpenAPI description |
| `body` | (sprint 243) `"blob"`: an `sql` or `plpgsql` handler of `POST`, `PUT` or `PATCH` reads the body as bytes, whatever its content type ([below](#binary-request-bodies)) |
| `params` | (sprint 104) Documented parameters: `[{"name": "start_date", "in": "body", "type": "string", "required": true, "description": "…"}]` (`in`: `query`, `body` or, since sprint 175, `header`; types `string`, `integer`, `number`, `boolean`). They go into the OpenAPI document; a required one that is missing or empty answers 400 |

**The REST API page.** An application's **REST API** page opens with *Which one do I need?* and has a tab for each
way in: **Data API** (the API role and what PostgREST serves), **Developer tokens** (you, trying it out),
**Server clients** (another system, client credentials) and **App sign-in** (people in a phone or desktop app,
authorization code with PKCE). The page reopens the tab used last; `…/api#api-server` or `#api-app` opens one.

**Calling them.** Send `Authorization: Bearer <token>` with a token from **App → REST API**: a token
issued for an account, or one from `POST /oauth/token` for an OAuth client ([below](#tokens)). An
application needs no API role for these endpoints. On every request pgkiln checks the token's
signature and application, and that the account is active with access (or that the client is not
revoked). The SQL then runs **as the application's database role** with `meta.app_user()` = the
caller and `meta.has_role()` = the caller's roles, so the same grants and RLS policies as the
application's pages apply. A browser session (cookie) is not accepted, so pages of other sites
can't call the API on a user's behalf.

**Errors** are JSON `{"error": "…"}`: 401 (no or invalid token), 403 (no access, a missing role,
or a missing grant), 404, 405, and 400 for errors of the SQL itself such as a PL/pgSQL
`raise exception` (its message) or invalid input.

**OpenAPI.** `GET /a/<alias>/rest/<module>/openapi.json` describes the module's endpoints (without
their SQL), for Swagger UI, Postman or client generators. The builder lists every endpoint with a
curl example; the Advisor checks the handlers' SQL.

**Example:** the HR example application's module `v1` (`examples/hr/hr_13_rest.sql`):

```bash
TOKEN=…   # App → REST API → Developer tokens: a token for allen
curl http://127.0.0.1:3100/a/hr/rest/v1/my/leave -H "Authorization: Bearer $TOKEN"
curl -X POST http://127.0.0.1:3100/a/hr/rest/v1/leave -H "Authorization: Bearer $TOKEN" \
     -H "Content-Type: application/json" -d '{"start_date": "2027-05-03", "end_date": "2027-05-04", "reason": "dentist"}'
```

## Modules, templates and handlers in the SQL Workshop

**SQL Workshop → RESTful Services → Modules** (sprint 104; Oracle Database Actions / ORDS: REST › Modules) edits
the same REST modules the ORDS way, for every application of the workspace:

- a **module** is a base path, `/a/<alias>/rest/<name>/`, with a title, a description, *Enabled* and its
  **privilege**: application roles (as `meta.has_role()` sees them) of which a caller needs one for *every*
  handler of the module, public ones included;
- a **template** is a URI below it with `:parameters`, e.g. `emp/:id`, with a description for the OpenAPI document
  (a template can exist before its first handler; renaming it moves its handlers);
- a **handler** answers one method of a template: its source type (*collection query*, *single row*, *SQL*,
  *PL/pgSQL*, *media*), the source, who may call it (a token, or explicitly *public*), further roles, the page size
  or status, and documented parameters, one per line: `start_date body string required First day`.

The tree on the left of each page shows module › templates › handlers. A Run only or locked application refuses
changes. The module's page checks the role the handlers run as and links the module's **OpenAPI** document.

**PL/pgSQL handlers** run their block as a `DO` statement as the application's database role. A `DO` block takes
no parameters, so pgkiln sets the request's binds as transaction-local settings (with query parameters: values
never become SQL text) and turns `:NAME` in the block into `meta.rest_param('NAME')` (text, NULL when absent):

```sql
declare
  v_id int;
begin
  v_id := sales.create_order(:CUSTOMER, :TOTAL::numeric);
  perform meta.rest_reply(jsonb_build_object('id', v_id), 201);
end
```

`meta.rest_reply(body jsonb, status int)` sets the response (status 200–599, also 4xx for your own errors; the
transaction is still committed); without it the handler answers 204. A `raise exception` answers 400 with its
message and rolls back. Statements without `begin … end` are wrapped in one.

**Response headers** (sprint 176). `meta.rest_header(name text, value text)` sets a header of the response, which
is what ORDS does with an OUT parameter bound to an HTTP header:

```sql
  perform meta.rest_header('Location', '/a/sales/rest/orders/orders/' || v_id);
  perform meta.rest_reply(jsonb_build_object('id', v_id), 201);
```

A value is one line of at most 2000 characters, a handler sets at most 20 headers, and `null` as the value takes a
header back. The headers the server answers with itself are refused: the content type and length, cookies,
`ETag`, the security headers and the CORS (`Access-Control-…`) headers. The HR example's `POST leave` answers with
the `Location` of the new request (`examples/hr/hr_85_rest_response_header.sql`).

**Media handlers** run a query whose first row has `content_type`, `content` (bytea or text) and optionally
`filename`; the response is that content, sent with `X-Content-Type-Options: nosniff` and a sandboxing
Content-Security-Policy, so HTML or SVG from a table can't run script in the application's origin. No row: 404.

**Header parameters** (sprint 175). A parameter `in` `header` is the request header of its name with `-` for `_`:
`x_request_id header` in the handler's *Parameters* makes `:X_REQUEST_ID` the value of the `X-Request-Id` header
(null without it; `required` makes a request without it a 400). The bind comes from the header only: a query or
body field of that name does not set it. `Authorization`, `Proxy-Authorization` and `Cookie` can't be parameters,
so a handler's SQL never sees a token or a session cookie. The OpenAPI document lists the header, and *Try it* has
a field for it. The HR module's `GET whoami` (`examples/hr/hr_84_rest_header_parameter.sql`) echoes `X-Request-Id`.

**ETags** (sprint 175). The answer of a single row, SQL, PL/pgSQL or media GET carries an `ETag` header: a tag of
its content. A client that kept the answer sends the tag back in `If-None-Match` and gets `304 Not Modified`
without the content when nothing changed, or the new content with a new tag. The handler runs either way (the
token, the module privilege, the roles and row level security are checked first), so a tag never gives access:
it only saves the transfer. Collections are streamed and carry no tag.

```bash
curl -i http://127.0.0.1:3100/a/hr/rest/hr/emp/7839 -H "Authorization: Bearer $TOKEN"        # ETag: "Zk3…"
curl -i http://127.0.0.1:3100/a/hr/rest/hr/emp/7839 -H "Authorization: Bearer $TOKEN" \
     -H 'If-None-Match: "Zk3…"'                                                              # 304 Not Modified
```

**Try it.** A handler's page sends a request to the real endpoint, with path parameters, a query string and a JSON
body, either without a token (to see the 401) or *as* an account of the application with a short-lived token (the
same as issuing one on App → REST API). A PUT, POST or DELETE changes data. The response's status and body are
shown in the page; it works without JavaScript.

**Example:** the HR example's module `hr` (`examples/hr/hr_62_rest_module.sql`): `GET emp/:id` (single row),
`GET emp/:id/photo` (media), `POST leave` (PL/pgSQL with body parameters) and `GET payroll/:deptno` (roles manager or
admin):

```bash
curl http://127.0.0.1:3100/a/hr/rest/hr/emp/7839 -H "Authorization: Bearer $TOKEN"
curl -X POST http://127.0.0.1:3100/a/hr/rest/hr/leave -H "Authorization: Bearer $TOKEN" \
     -H "Content-Type: application/json" -d '{"start_date": "2027-05-03", "end_date": "2027-05-04", "reason": "dentist"}'
# {"id": 12, "status": "requested"}
```

Handlers never run as a superuser, a role that bypasses row level security or pgkiln's owner: such a request
answers 403 (set `RUNTIME_DATABASE_URL` and give the application its own database role).

### Binary request bodies

(sprint 243) A handler with `"body": "blob"` (types `sql` and `plpgsql`, methods `POST`, `PUT`, `PATCH`) receives a
file: the body is read as bytes whatever its `Content-Type`, at most `MAX_UPLOAD_MB` (default 10 MB; larger answers
413). The binds `:BODY_BLOB` (the bytes as `bytea` text: write `:BODY_BLOB::bytea`) and `:CONTENT_TYPE` (the sender's
`Content-Type`) are set by the server: a query parameter of that name never replaces them. A `Content-Range` header
is read as a [header parameter](#modules-templates-and-handlers-in-the-sql-workshop) (`content_range`), so a
handler can take a file in ranges and answer `202` until the last one.

```json
{"method": "PUT", "path": "files/:name", "type": "sql", "body": "blob", "roles": ["clerk"],
 "source": "insert into docs.file (name, content_type, content) values (:NAME, :CONTENT_TYPE, :BODY_BLOB::bytea) returning name, octet_length(content) as size"}
```

The HR example's module `crm` has `PUT files/:name` (`examples/hr/hr_107_send_file.sql`, PL/pgSQL, whole files and
ranges); page 71 sends a file item's upload to it with
[`meta.web_request(..., p_body_blob)`](09-reference.md#binary-request-bodies-files).

### Documents and mail from a handler

(sprint 274) An `sql` or `plpgsql` handler can mail a [document template](16-files.md#document-templates) as PDF, as a
page's process does: `meta.add_mail_attachment(id, meta.document_pdf('ORDER_SHEET', jsonb_build_object('P3_ID', 42)),
'order.pdf')` is drawn when the handler ends, in its transaction. A handler can't read a PDF it asked for (the server
draws it after the handler) and has no session for `meta.document_temp_file`; to keep one, hand it to a function of the
application with `meta.document_call(template, items, function, key)`: the server draws the PDF and calls
`function(key text, content bytea, filename text)` in the same transaction, as the application's role. The function
can attach it to a mail and store a copy; the key (text, at most 1,000 characters) says which:

```sql
create function sales.order_pdf(p_key text, p_content bytea, p_filename text) returns void language sql as $$
  select meta.add_mail_attachment((p_key::jsonb ->> 'mail')::bigint, p_content, p_filename, 'application/pdf');
  insert into sales.order_document (order_id, filename, content) values ((p_key::jsonb ->> 'order')::int, p_filename, p_content);
$$;
```

```sql
-- the handler of POST orders/:key/send
declare v bigint := meta.send_mail('office@example.com', 'Order ' || :KEY, '<p>The order is attached.</p>');
begin
  perform meta.document_call('ORDER_SHEET', jsonb_build_object('P3_ID', :KEY::int), 'sales.order_pdf(text, bytea, text)',
                             jsonb_build_object('mail', v, 'order', :KEY::int)::text);
  perform meta.rest_reply(jsonb_build_object('sent', true), 200);
end
```

The handler's binds are the template's items too (`items` win). If the function fails, the handler fails (400 with
its message) and nothing commits. The HR example's `POST employees/:empno/record` (module `v1`,
`examples/hr/hr_131_document_call.sql`) keeps the employee record among the employee's documents.

## Webhooks

(sprint 177, migration 161) A handler of source type **Webhook** receives another system's events: a payment
provider, a code host, a partner's system. It differs from a public PL/pgSQL handler in three ways: the request
must be **signed** with a shared secret, an event is handled **once**, and the request is **answered at once**
while the work happens afterwards.

```json
{"method": "POST", "path": "payments", "type": "webhook",
 "source": "insert into sales.payment_event (id, kind, payload) values (:ID, :TYPE, :BODY::jsonb) on conflict do nothing",
 "webhook": {"scheme": "stripe", "credential": "STRIPE_WEBHOOK", "event_id": "body:id", "tolerance_s": 300}}
```

In the builder: SQL Workshop → RESTful Services → Modules, a template's *Add handler* with source type
*Webhook*, and the **Webhook** settings of the handler form.

| Setting | JSON | Meaning |
|---|---|---|
| Signature | `scheme` | `hmac-sha256`: the header holds the HMAC-SHA256 of the raw body (GitHub and most others). `stripe`: the `Stripe-Signature` header (`t=…,v1=…`), the HMAC-SHA256 of `t.body` |
| Signing secret | `credential` | The name of a [web credential](19-rest-data-sources.md#web-credentials) of the application or its workspace: its **secret** is the shared secret (type `bearer` fits; the other fields are not used). Stored encrypted with `PGKILN_SECRET_KEY`, write-only in the builder, never in an export: enter it again after importing the application elsewhere |
| Signature header | `header` | Default `X-Signature`; for `stripe` `Stripe-Signature`. GitHub: `X-Hub-Signature-256` |
| Encoding, prefix | `encoding`, `prefix` | `hmac-sha256` only: `hex` (default) or `base64`, and a text before the signature (GitHub: `sha256=`) |
| Tolerance | `tolerance_s` | `stripe` only: how far the signed timestamp may be from now (default 300 seconds), against replays of a captured request |
| Event id | `event_id` | `body:<path>` (a field of the JSON body: `body:id`, `body:data.object.id`) or `header:<name>` (`header:X-GitHub-Delivery`) |
| Headers to keep | `headers` | Request headers stored with the event (never `Authorization`, `Cookie` or the signature) |
| Retention | `retention_days` | Events are removed this many days after they were received (default 30, at most 365) |
| Attempts | `max_attempts` | How often the block runs for an event before the event is `failed` (default 5) |
| | `max_bytes` | The largest body (default and at most 1 MB) |

**What happens to a request** (`POST /a/<alias>/rest/<module>/<path>`, no token):

1. The **signature** is checked on the **raw bytes** of the body, exactly as they arrived (whatever the
   `Content-Type` says: JSON, a form, XML), and compared in constant time. A missing or wrong signature, or a
   Stripe timestamp outside the tolerance, answers **401**; nothing is stored, and the refusal is in the
   application's activity log (event `webhook_refused`, with the reason but never the signature or the body;
   (sprint 180) at most one row per handler a minute, which says how many more were refused since the last one). A
   body over the limit answers 413. A credential without a secret answers 503: a webhook is never accepted unsigned.
2. The **event id** is looked up: one seen before for this handler answers **200** `{"status": "duplicate"}` and
   nothing else happens. Providers send an event again when they did not see your answer; this makes that safe.
   Ids are remembered as long as the events are kept (the retention).
3. The event is **stored** (the raw body, the headers you chose, the time) and the request answered **202**
   `{"status": "accepted"}` (or the handler's *Status*).
4. The server then runs the handler's **PL/pgSQL block** as the application's database role, in a transaction
   of its own: at once (`NOTIFY`, with polling as the fallback), on any of your servers (each event is claimed
   by one). In the block `:BODY` is the body as text (null when it is not text), the fields of a JSON body are
   binds (`:TYPE`, `:ID`; objects as JSON text), `:EVENT_ID` is the sender's id, and
   [`meta.webhook_event()`](09-reference.md) has the event's `id`, `received_at`, `attempt`, `content_type`
   and `headers`. A block that raises is rolled back and tried again with the backoff of the
   [outbox](09-reference.md#the-outbox-retries-callbacks-ordering) (30 seconds, doubling); after the last
   attempt the event is `failed`.

**Webhook events** (SQL Workshop → RESTful Services → *Webhook events*) lists the events of the workspace's
applications per handler with their state, attempts and error; an event's page shows its headers and body, and
*Re-process* queues a failed (or done) event again. Only developers of the application's workspace see events;
application roles can't read `meta.webhook_event`. A webhook handler has no roles or parameters and ignores the
module's roles (the sender has no token); `WEBHOOKS=off` stops a server from processing events (it still
receives them). (sprint 180) Events of a **disabled module** wait: they are stored, and processed once the module
is enabled again (the list says *Waits: the module is disabled*). A server that receives many events at once
processes them in passes of 100 and starts the next pass straight away. Webhooks work in [isolated workspaces](03-builder.md) as other REST module handlers do.

GitHub, signed with HMAC-SHA256:

```json
{"method": "POST", "path": "github", "type": "webhook", "source": "perform ci.on_push(:BODY::jsonb)",
 "webhook": {"scheme": "hmac-sha256", "credential": "GITHUB_WEBHOOK", "header": "X-Hub-Signature-256",
             "prefix": "sha256=", "event_id": "header:X-GitHub-Delivery", "headers": ["X-GitHub-Event"]}}
```

```bash
body='{"id": "evt-1", "type": "contact.updated"}'
sig=$(printf '%s' "$body" | openssl dgst -sha256 -hmac "$SECRET" -hex | sed 's/^.* //')
curl -i -X POST http://127.0.0.1:3100/a/hr/rest/hr/events/crm \
     -H "Content-Type: application/json" -H "X-Signature: sha256=$sig" -d "$body"     # 202, then 200 for the same id
```

The HR example has this handler (`examples/hr/hr_87_webhook.sql`: enter a secret for the web credential
`HR_WEBHOOK` first). To *send* events to another system with retries, see the
[outbox](09-reference.md#the-outbox-retries-callbacks-ordering).

## AutoREST: tables and views from the SQL Workshop

**SQL Workshop → RESTful Services** (`/builder/sql/rest`; Database Actions: a table's *REST › Enable*, ORDS
AutoREST), or **REST › Enable / Disable** in a table's or view's ⋯ menu (SQL Worksheet navigator, Object Browser).
Choose:

| Setting | Meaning |
|---|---|
| Table or view | Any table, partitioned table, view, materialized view or foreign table of a schema the SQL Workshop may use (not `meta`) |
| Application | An application of the current workspace with a database role. It decides how requests run (below) and gives the URL |
| URL name | The segment in `/a/<alias>/autorest/<name>/`: lower case letters, digits, `_` and `-`; the object's name by default |
| Methods | `GET` (rows and one row), `POST` (insert), `PUT` (update), `DELETE`. `PUT` and `DELETE` need a primary key; a materialized view answers `GET` only |
| Who may call it | **A bearer token of the application** (the default), or **public**: anyone, without a token. Public is never implied: it is a choice on the form |
| Roles | Optional application roles; the caller needs one of them (`meta.has_role()`), else 403 |
| Page size | Rows per page without `?limit=` (1–500, default 25) |

The object's page shows the checks (the role is not the owner and doesn't bypass row level security; its grants per
method; row level security on or off; for a view whether it is `security_invoker`; the primary key; columns the role
may not read), the endpoints with their URLs, cURL and `fetch` examples, and the OpenAPI link. Its settings can be
changed, the object disabled (404) or removed (*Disable REST*). The table itself is never changed.

**Endpoints** (`/a/hr/autorest/dept/` for `hr.dept` published through `hr`):

| Request | Answer |
|---|---|
| `GET …/dept/` | `{"items": […], "offset": 0, "limit": 25, "has_more": true}`. `?limit=` (1–500) and `?offset=` page; `?<column>=<value>` keeps rows whose column equals the value (several are combined with AND); `?q=<text>` keeps rows where a text column contains the text (case-insensitive; `%` and `_` are literal); `?order=dname,deptno.desc` sorts (default: the primary key). An unknown parameter or column is a 400 |
| `GET …/dept/10` | The row as an object, or 404. A composite key is comma separated: `…/pair/1,x` (URL-encode a comma inside a value) |
| `POST …/dept/` | A JSON object of column values → 201 with the new row and a `Location` header. Columns left out get their defaults; an unknown column is a 400 |
| `PUT …/dept/10` | A JSON object of the columns to change → 200 with the row, or 404 (also when row level security hides it). Columns left out keep their values |
| `DELETE …/dept/10` | 204, or 404 |
| `GET /a/hr/autorest/openapi.json` | OpenAPI 3 of the application's published objects: without a token the public ones, with a valid token all of them; column types as JSON Schema |

A method that isn't enabled answers 405 with an `Allow` header. Errors are JSON `{"error": "…"}`, as for REST modules:
400 for invalid input, a check or unique constraint, or a `raise exception`; 403 for a missing role or grant
(including column grants and a row level security `with check`).

**How a request runs.** As for [REST modules](#rest-modules-in-the-builder): the token is checked (signature, expiry,
the application, an active account with access or a client that isn't revoked) at every request; a browser session is
not accepted. The statement then runs in a transaction **as the application's database role**, with
`meta.app_user()` = the caller (`nobody` for a public object without a token), `meta.has_role()` reading the caller's
roles, and a 30-second statement timeout. So the role's grants, column grants and the table's row level security
apply exactly as on the application's pages. Columns the role may not select are left out of every answer and can't
be filtered or sorted on. AutoREST refuses, when the object is enabled and again at every request (after `SET ROLE`),
a role that owns the object or is a member of its owner (row level security doesn't apply to the owner), a superuser
and a role with `BYPASSRLS`. An application without a database role can't publish objects. Names come from the
catalog and are quoted; filter values, keys and bodies are query parameters, never SQL text.

The workspace preference *Enable RESTful services* turns AutoREST off with the REST modules (404), and the
application's availability applies too.

```bash
TOKEN=…   # App → REST API → Developer tokens: a token for king
curl "http://127.0.0.1:3100/a/hr/autorest/dept/?limit=2" -H "Authorization: Bearer $TOKEN"
# {"items":[{"deptno":10,"dname":"ACCOUNTING",…},{"deptno":20,…}],"offset":0,"limit":2,"has_more":true}
curl "http://127.0.0.1:3100/a/hr/autorest/dept/?limit=2"            # 401: no token
```

**Views.** A view without `security_invoker = true` runs with its owner's rights, so the row level security of the
tables beneath it does not apply to the caller; the page warns about it. Views have no primary key: they publish the
collection (`GET`, and `POST` when PostgreSQL can insert into the view).

**Export.** The published objects are installation data, like OAuth clients: they name objects of this database and
are not part of an application export; an in-place import (`pgkiln import --replace`) keeps them. Tailored endpoints
that travel with the application are [REST modules](#rest-modules-in-the-builder).

## PostgREST

[PostgREST](https://postgrest.org) runs as a separate service **next to** pgkiln and turns
a PostgreSQL schema into a REST API. Both use the same database, the same accounts and the same
row level security policies, so a rule like "employees see only their own leave requests" holds in
the web app and in the API without writing it twice.

```
Browser ───> pgkiln (pages, builder)      ─┐
                                           ├──> PostgreSQL (RLS: meta.app_user(), meta.has_role())
Client ──JWT──> PostgREST (schema "api")  ─┘
```

This is the pgkiln counterpart of ORDS RESTful services in APEX; see
[chapter 11](11-from-apex.md#ords-and-postgrest) for the mapping.

## How it works

1. A client sends `Authorization: Bearer <token>`. The token is a JWT signed with a secret
   (or key) that PostgREST trusts.
2. PostgREST connects as `pgkiln_authenticator`, verifies the token and switches to the database
   role in its `role` claim, e.g. `hr_api`. It puts all claims in the setting `request.jwt.claims`.
3. PostgREST first calls the pre-request function **`meta.api_check()`**, which rejects the request
   unless the token's application uses that role as its API role and the account is active with
   access to the application.
4. The request runs as `hr_api`. Views and functions in the `api` schema run with the caller's
   privileges, so the RLS policies on the base tables apply. `meta.app_user()` and
   `meta.has_role()` read the token's claims:

| Claim | Meaning |
|---|---|
| `role` | Database role PostgREST switches to: the application's **API role** |
| `app` | Application alias. `meta.app_id()` returns its id; roles come from the account's access to it |
| `app_user` | The user. If it's missing, `meta.app_user()` uses `preferred_username`, then `email`, then `sub` |
| `roles` | Optional extra application roles (useful for identity-provider tokens) |

Inside pgkiln nothing changes: the session's user and roles take precedence over JWT claims, and
outside both `meta.app_user()` is `nobody`.

## Setup

### 1. Run PostgREST

For development, the bundled Compose file has a PostgREST service:

```bash
docker compose --profile api up -d postgrest     # http://127.0.0.1:3000
```

It uses these settings (set the same in your own deployment):

| PostgREST setting | Value | Why |
|---|---|---|
| `db-uri` | `postgres://pgkiln_authenticator:…@db/pgkiln` | Login role that may only switch to API roles |
| `db-schemas` | `api` | Only the API schema is exposed, never `hr`, `meta` or `public` |
| `db-anon-role` | `pgkiln_anon` | Role for requests without a token; it has no privileges |
| `db-pre-request` | `meta.api_check` | Rejects tokens of inactive accounts or accounts without access |
| `jwt-secret` | `API_JWT_SECRET` | Shared with pgkiln, which signs tokens with it |
| `db-max-rows` | `1000` | Caps the rows per response |

And in pgkiln's `.env`:

| Variable | Example | Meaning |
|---|---|---|
| `API_URL` | `http://127.0.0.1:3000` | Where PostgREST is reachable (shown in the builder, used for its status check) |
| `API_JWT_SECRET` | 32+ random characters | Signs the tokens pgkiln issues; must equal PostgREST's `jwt-secret` |

Migration 005 creates `pgkiln_authenticator` with the password `pgkiln_authenticator`. **Change it**
outside development: `alter role pgkiln_authenticator password '…';`.

### 2. Create the API role and schema

The HR sample does this in `examples/hr/hr_03_api.sql`. The pattern:

```sql
-- A role for API callers of this application, and permission for PostgREST to use it.
create role hr_api nologin;
grant hr_api to pgkiln_authenticator;
update meta.app set api_role = 'hr_api' where alias = 'hr';

-- The API is a separate schema of views and functions: a stable contract, never the base tables.
create schema api;
grant usage on schema api to hr_api;

-- The views run with the caller's privileges (security_invoker), so it needs base privileges,
-- and RLS then filters the rows. Column grants keep salaries out of reach.
grant usage on schema hr to hr_api;
grant select (empno, ename, job, mgr, hiredate, deptno, active, username) on hr.emp to hr_api;
grant select, insert, update on hr.leave_request to hr_api;

create view api.leave_requests with (security_invoker = true) as
  select l.id, l.empno as employee_id, l.start_date, l.end_date, l.status
    from hr.leave_request l;

-- Functions become POST /rpc/<name>. Reuse the PL/pgSQL the web app calls.
create function api.decide_leave(id int, decision text, note text default null) returns void
language sql as $$ select hr.decide_leave(id, upper(decision), note) $$;

grant select on api.leave_requests to hr_api;
grant execute on function api.decide_leave(int, text, text) to hr_api;

notify pgrst, 'reload schema';   -- after every change to the api schema
```

You can also set the API role under **Builder → App → REST API**. pgkiln refuses roles that bypass
row level security (superusers, `BYPASSRLS`) and its own roles.

### 3. Check it in the builder

**Builder → App → REST API** shows:

- whether PostgREST answers at `API_URL`, and whether `pgkiln_authenticator` may switch to the API role;
- the **endpoints**: every view and function in `api` with the HTTP methods the API role may use;
- a form to **issue a token** for an account, and ready-to-run `curl` examples.

## Tokens

There are four kinds of token:

| Kind | For | Lifetime | Acts as |
|---|---|---|---|
| **OAuth clients** (client credentials) | Systems and integrations: ETL jobs, other servers, scheduled scripts | Minutes (default 60); the client fetches new tokens itself | `client:<name>`, with the client's roles |
| **Native clients** (authorization code with PKCE) | Phone apps and single-page apps whose users sign in | Minutes (default 15), renewed with a refresh token for up to 30 days | The user who signed in, with the roles of that sign-in |
| Tokens issued in the builder | Development and trying things out | 1 hour to 30 days | An account |
| Identity-provider tokens | Apps whose users already sign in with your provider | Set by the provider | An account |

### OAuth clients (client credentials)

This is the pgkiln counterpart of ORDS's `oauth.create_client` and `/oauth/token`, and the way
to connect other systems. A client gets a **client ID and secret** once. With them it asks
pgkiln for a **short-lived access token** whenever it needs one, using the standard OAuth 2.0
client credentials grant. Tokens expire on their own, so nobody has to rotate them by hand, and
every OAuth library handles the renewal.

Create a client in the builder under **REST API → Server clients** (name, roles, token lifetime),
or in SQL (owner only):

```sql
select * from meta.oauth_create_client('hr', 'payroll-sync', '{manager}', 'Nightly payroll export', 60);
--  client_id               | client_secret
--  H4oHJkaIYQaqiOJqBgA5WQ  | (shown once, stored as a SHA-256 hash)

select meta.oauth_grant_role('H4oHJkaIYQaqiOJqBgA5WQ', 'auditor');
select meta.oauth_revoke_role('H4oHJkaIYQaqiOJqBgA5WQ', 'auditor');
select meta.oauth_rotate_secret('H4oHJkaIYQaqiOJqBgA5WQ');          -- old secret valid 24 hours
select meta.oauth_rotate_secret('H4oHJkaIYQaqiOJqBgA5WQ', '0');     -- old secret invalid at once
select meta.oauth_revoke_client('H4oHJkaIYQaqiOJqBgA5WQ');
```

Get a token and use it:

```bash
curl -u "$CLIENT_ID:$CLIENT_SECRET" -d grant_type=client_credentials https://apps.example.com/oauth/token
# {"access_token":"eyJ…","token_type":"bearer","expires_in":3600}

curl https://api.example.com/employees -H "Authorization: Bearer eyJ…"
```

- **Credentials:** the token endpoint accepts HTTP Basic (`client_secret_basic`) or
  `client_id` / `client_secret` form fields (`client_secret_post`). Errors follow RFC 6749
  (`invalid_client` → 401, `unsupported_grant_type` → 400). Failed attempts are logged
  (`oauth_failed`) and throttled per IP address like sign-ins.
- **What a client token may do:** it acts as application user `client:<name>`, so RLS policies
  and audit triggers can tell integrations apart. It has the client's roles, which are **read at
  every request**: granting or revoking a role, or revoking the client, works immediately, even
  for tokens already issued. A `roles` claim in the token doesn't count for clients.
- **Rotating a secret:** *New secret* in the builder, or `meta.oauth_rotate_secret()`. The old
  secret keeps working for a grace period (24 hours by default, 7 days, or none), so you can
  update the integration without downtime.
- **Limiting a client to REST modules** (ORDS: a privilege on a module, granted to a client): in the
  client's row, *REST modules* takes the names of REST modules of the application, comma-separated.
  Every name must be a module of the application, or nothing is saved. The client's tokens then work
  for the handlers of those modules only. Other modules, AutoREST and the data API answer 403.
  Public handlers and public AutoREST objects stay public: there the client is anonymous, as without
  a token (its identity and roles don't count). Blank means the whole application, as before. The
  limit is read at every request, so it applies to tokens already issued, both ways: a client's
  tokens carry the API role, and once the limit is cleared they work on the data API too. It is not
  a grant, so a module's and a handler's roles still apply. The activity log (`oauth_client`) records
  the new list, or `none (the whole application)`.
  The limit links to the modules, not to their names (sprint 184): renaming a module keeps its
  clients; deleting one takes it out of their limits, and a client whose modules are all gone stays
  limited and is refused everywhere (the builder says so). A module created later with an old name
  is never granted by that name. Importing over the application (replace) keeps a client's modules
  that are in the import by name; a module the import drops is gone from the limit.
  In SQL (owner only): `select meta.oauth_limit_client('<client_id>', '{payroll}');` (`null` for no limit).
- **Lifetime** is 5 to 1440 minutes per client. Shorter means a leaked token is useful for less
  time. Because revocation is checked live, a leaked token is also stopped by revoking the client.

### Native clients (authorization code with PKCE)

(sprint 273, migration 214) A phone app (React Native, Flutter, Swift, Kotlin) or a single-page app signs its users
in the way OAuth 2.1 and [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) prescribe for native apps: in the
system browser, with the **authorization code** grant and **PKCE** ([RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)).
The app holds no secret and never sees the password, and every sign-in method of the application applies
(the user directory, custom authentication, LDAP, single sign-on, the second step, passkeys).

Create a client under **REST API → App sign-in** (name, redirect URIs, token lifetime, how long a sign-in lasts),
or in SQL (owner only):

```sql
select meta.oauth_create_native_client('sales', 'field-app', '{com.example.fieldapp:/callback}');
--  client_id: kW3…  (public: it may be in the app)
select meta.oauth_revoke_grants('<client id>');            -- sign out every device
select meta.oauth_revoke_grants('<client id>', 'allen');   -- one user's devices
```

**Redirect URIs** are 1 to 10 of: `https://…`, `http://127.0.0.1/…` or `http://localhost/…` (a loopback address; any
port matches, RFC 8252 7.3), or a private-use scheme such as `com.example.fieldapp:/callback` (RFC 8252 7.1; Expo's
`exp://` during development). A fragment, `javascript:`, `data:`, `file:` and plain `http` on another host are refused.
A redirect URI must match a registered one exactly.

**The flow:**

1. The app makes a random `code_verifier` (43–128 characters) and its `code_challenge` = BASE64URL(SHA-256(verifier)),
   and opens in the system browser (`ASWebAuthenticationSession`, Custom Tabs, `expo-auth-session`):

   ```
   https://apps.example.com/a/sales/oauth/authorize?response_type=code&client_id=kW3…
       &redirect_uri=com.example.fieldapp:/callback&code_challenge=…&code_challenge_method=S256&state=…
   ```

2. Signed out, the user signs in to the application first (its sign-in page, then back). Then pgkiln asks
   *Allow field-app?* and, on **Allow**, sends the browser to the redirect URI with `?code=…&state=…` (a one-time code,
   valid 2 minutes). **Cancel** sends `?error=access_denied`. An unknown client or an unregistered redirect URI is
   answered on the page itself, never sent anywhere.
3. The app exchanges the code:

   ```bash
   curl https://apps.example.com/oauth/token -d grant_type=authorization_code -d client_id=kW3… \
        -d code=… -d code_verifier=… -d redirect_uri=com.example.fieldapp:/callback
   # {"access_token":"eyJ…","token_type":"bearer","expires_in":900,"refresh_token":"Qm9…"}
   ```

4. It calls the application's REST modules and AutoREST objects with `Authorization: Bearer <access_token>`, as the
   user: `:APP_USER` and `meta.app_user()` are the user, `meta.has_role()` has the roles of the sign-in.
5. Before the access token expires it renews both tokens:

   ```bash
   curl https://apps.example.com/oauth/token -d grant_type=refresh_token -d client_id=kW3… -d refresh_token=Qm9…
   ```

6. Signing out: `POST /oauth/revoke` with `client_id` and `token` (the refresh token; [RFC 7009](https://www.rfc-editor.org/rfc/rfc7009)).

**What protects it:**

- The code is bound to the client, the redirect URI, the code challenge and the user; it works once. A code used
  twice is refused, and the sign-in it gave ends (RFC 6749 4.1.2).
- Each refresh replaces the refresh token. A replaced refresh token used again (a stolen copy) ends the sign-in at
  once, for the thief and the app (RFC 9700 4.14.2); the user signs in again.
- Allowing needs the signed-in session's CSRF token, so a page of another site can't get a code by opening the URL.
- Access tokens are checked against their sign-in (the grant) at every request: **Sign out all devices**,
  `meta.oauth_revoke_grants()`, `/oauth/revoke` or revoking the client stop tokens already issued. For the user
  directory, a deactivated account or one that lost access is refused too, as for other tokens.
- A sign-in lasts *Sign-in lasts (days)* (default 30) from the moment the user signed in, refreshes included; then the
  user signs in again. The roles are those of that sign-in, as for a session: role changes apply at the next sign-in,
  or at once when you sign the devices out.
- Failed exchanges are logged (`oauth_failed`) and throttled per IP address with the client credentials; successful
  ones are `oauth_token`, a consent `oauth_authorized` or `oauth_denied`.

The tokens are for pgkiln's own REST modules and AutoREST; they carry no API role, so PostgREST's data API refuses
them. With custom or database authentication there is no account to check at each request: a user removed from the
application's own user table keeps a running sign-in until it ends or you sign the devices out (handlers can join
`:APP_USER` with that table). With *deep linking* off (chapter 8) the sign-in lands on the home page instead of
coming back: the app then opens the authorization URL again.

A native app makes its requests outside the browser, so CORS doesn't apply; a single-page app on another origin
needs CORS headers from the reverse proxy for `/oauth/token` and the REST modules.

The HR example's client `hr-mobile` (`examples/hr/hr_130_native_client.sql`) has the redirect URIs
`com.example.hr:/callback` and `http://127.0.0.1/callback`.

### Tokens issued in the builder

Under **REST API → Developer tokens**, pick an account and a lifetime (1 hour to 30 days). The token
is shown once and not stored. Issuing is logged in the activity log (`api_token`).

An account the application requires two-factor sign-in of gets no token here: with **Users create their
own tokens** on, it creates one on *My account → REST API token* after a recent second step
([chapter 8](08-security.md#rest-api-tokens)).

Such a token contains `role`, `app` and `app_user`, but **no roles**. `meta.has_role()` reads the
account's roles in the application at every request, and `meta.api_check()` rejects the token as
soon as the account is deactivated or loses access. Changing `API_JWT_SECRET` (in pgkiln and
PostgREST) invalidates all tokens at once.

Use them for development, scripts and trusted integrations. The account needs access to the
application, like a person signing in. For a script, create a dedicated account (for example
`payroll-sync`) with only the roles it needs.

### Tokens from your identity provider

For apps and services that already sign in with your identity provider (see
[chapter 8](08-security.md#single-sign-on-openid-connect)), PostgREST can verify the provider's
access tokens directly:

- Set PostgREST's `jwt-secret` to the provider's **JSON Web Key Set** (for Keycloak:
  `<issuer>/protocol/openid-connect/certs`) and `jwt-aud` to the audience of your API. PostgREST
  doesn't refresh the key set itself; update it when the provider rotates keys. To keep accepting
  pgkiln-issued tokens too, add the shared secret to the set as a symmetric (`"kty": "oct"`) key.
- Add claims at the provider (in Keycloak: *hardcoded claim* and *audience* mappers on a client
  scope): `role` = the API role (e.g. `hr_api`) and `app` = the application alias (`hr`).
- The username comes from `preferred_username` (or add `app_user`). It must match a pgkiln account
  with access to the app, as `meta.api_check()` requires; roles come from that access, plus an
  optional `roles` claim.

This path isn't covered by the automated tests; try it with the bundled Keycloak before relying on it.

## Using the API

```bash
TOKEN=eyJ...    # from Builder → HR → REST API

# Rows the caller may see (RLS), with PostgREST's filtering, ordering and paging
curl "http://127.0.0.1:3000/leave_requests?status=eq.PENDING&order=start_date&limit=20" \
     -H "Authorization: Bearer $TOKEN"

# Call a function: request leave (as allen) or decide on it (as blake)
curl -X POST http://127.0.0.1:3000/rpc/request_leave -H "Authorization: Bearer $TOKEN" \
     -H "Content-Type: application/json" -d '{"start_date": "2026-12-01", "end_date": "2026-12-04"}'
curl -X POST http://127.0.0.1:3000/rpc/decide_leave -H "Authorization: Bearer $TOKEN" \
     -H "Content-Type: application/json" -d '{"id": 12, "decision": "approved", "note": "Enjoy"}'

# OpenAPI description of everything the caller may use
curl http://127.0.0.1:3000/ -H "Authorization: Bearer $TOKEN"
```

What the HR sample shows:

- `allen` sees only his own leave requests, `blake` sees his team's, and `king` (admin) sees all of them.
- `allen` can't approve his own request: `hr.decide_leave` raises an error, which PostgREST returns
  as HTTP 400 with the message.
- Approving through the API fires the same trigger as the web app: allen gets a notification, and
  the audit log records `blake` as the user.
- `api.employees` has no salary column, and `hr.emp.sal` isn't granted to `hr_api` at all.

## Responses to expect

| Status | Cause |
|---|---|
| 401 | No token for an endpoint (the anonymous role has no rights), a bad signature, or an expired token. Also `meta.api_check()`: the token's app doesn't use this API role |
| 403 | `meta.api_check()`: the account doesn't exist, is inactive or has no access. Or a missing grant (`permission denied`) |
| 404 | The view or function isn't in the `api` schema, or PostgREST's schema cache is stale: `notify pgrst, 'reload schema';` |
| 400 | An error raised by your PL/pgSQL (`raise exception`), a check constraint, or an RLS `with check` failure |

## Security notes

- **Expose only the `api` schema.** Base tables stay private, so you can change them without
  breaking clients, and nothing is exposed by accident when a table gets a new column.
- **Views are `security_invoker`** (PostgreSQL 15+). Without it, a view runs as its owner and
  **skips RLS**.
- **Give the API role column grants** for sensitive tables, as the HR sample does for salaries.
- **One API role per application**, granted only what its API needs. Never use the app's
  `db_role` for the API if the web app needs more than the API should allow.
- **Use HTTPS** in front of PostgREST, and consider rate limits and CORS rules at the reverse proxy.
- **Keep `API_JWT_SECRET` secret and long**; everyone who knows it can sign tokens for any account.
- Change the `pgkiln_authenticator` password, and don't grant it roles other than API roles.
