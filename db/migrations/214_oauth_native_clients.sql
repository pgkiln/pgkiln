-- (sprint 273) Native and single-page apps that sign their users in: OAuth 2.1 authorization code with PKCE
-- (RFC 6749 4.1, RFC 7636, RFC 8252). A phone app opens /a/<alias>/oauth/authorize in the system browser; the user
-- signs in to the application as on its pages (password, custom authentication, LDAP, single sign-on, the second
-- step) and allows the app once; pgkiln sends a one-time code to the app's redirect URI, and the app exchanges it with
-- its PKCE verifier at /oauth/token for a short-lived access token and a refresh token. The app holds no secret.
--
-- A grant is one signed-in device: its refresh token is stored as a SHA-256 hash and replaced at every refresh; a
-- refresh token used twice revokes the grant (RFC 9700 4.14.2). REST modules check the grant at every request, so
-- revoking it (builder, meta.oauth_revoke_grants, /oauth/revoke) applies to access tokens already issued.
-- Clients, codes and grants are installation data (never exported).

-- an allowed redirect URI: https, http on a loopback address (RFC 8252 7.3), or a private-use scheme (7.1); no fragment
create function meta.oauth_redirect_ok(p_uri text) returns boolean
language sql immutable set search_path = meta, pg_catalog as $$
  select p_uri is not null and length(p_uri) <= 500 and p_uri !~ '[#\s\\]'
     and (p_uri ~* '^https://[^/?@]+(/|$)'
          or p_uri ~* '^http://(127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?(/|$)'
          or (p_uri ~* '^[a-z][a-z0-9+.-]*:' and lower(split_part(p_uri, ':', 1)) not in
              ('http', 'https', 'javascript', 'data', 'file', 'vbscript', 'blob', 'about', 'ftp', 'ws', 'wss', 'mailto', 'tel')))
$$;

create function meta.oauth_redirects_ok(p_uris text[]) returns boolean
language sql immutable set search_path = meta, pg_catalog as $$
  select cardinality(p_uris) between 1 and 10 and coalesce(bool_and(meta.oauth_redirect_ok(u)), false) from unnest(p_uris) u
$$;

create table meta.oauth_native_client (
  id             serial primary key,
  app_id         int  not null references meta.app on delete cascade,
  name           text not null check (name ~ '^[a-z0-9][a-z0-9_.-]{0,62}$'),
  description    text,
  client_id      text not null unique,
  redirect_uris  text[] not null check (meta.oauth_redirects_ok(redirect_uris)),
  token_minutes  int  not null default 15 check (token_minutes between 5 and 1440),
  refresh_days   int  not null default 30 check (refresh_days between 1 and 365),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz,
  unique (app_id, name)
);
comment on table meta.oauth_native_client is 'public OAuth clients (no secret) that sign users in with the authorization code and PKCE';
comment on column meta.oauth_native_client.refresh_days is 'how long a sign-in lasts: a grant ends this many days after the user signed in';

create table meta.oauth_grant (
  id                     uuid primary key default gen_random_uuid(),
  client_id              int  not null references meta.oauth_native_client on delete cascade,
  username               text not null,
  roles                  text[] not null default '{}',
  refresh_hash           text unique,
  previous_refresh_hash  text,
  created_at             timestamptz not null default now(),
  refreshed_at           timestamptz,
  expires_at             timestamptz not null,
  revoked_at             timestamptz,
  revoked_why            text
);
create index on meta.oauth_grant (client_id, lower(username));
create index on meta.oauth_grant (previous_refresh_hash) where previous_refresh_hash is not null;
comment on table meta.oauth_grant is 'one signed-in device of a native client: the roles from its sign-in and its current refresh token (hash)';

create table meta.oauth_code (
  code_hash     text primary key,
  client_id     int  not null references meta.oauth_native_client on delete cascade,
  username      text not null,
  roles         text[] not null default '{}',
  redirect_uri  text not null,
  challenge     text not null check (challenge ~ '^[A-Za-z0-9_-]{43}$'),
  expires_at    timestamptz not null,
  used_at       timestamptz,
  grant_id      uuid references meta.oauth_grant on delete cascade
);
comment on table meta.oauth_code is 'one-time authorization codes (2 minutes); a code used twice revokes the grant it gave';

revoke all on meta.oauth_native_client, meta.oauth_grant, meta.oauth_code from public;

-- Create a native client; there is no secret.
create function meta.oauth_create_native_client(p_app text, p_name text, p_redirect_uris text[], p_description text default null,
                                                p_token_minutes int default 15, p_refresh_days int default 30)
returns text
language plpgsql set search_path = meta, public, pg_catalog as $$
declare
  v_app int;
  v_id  text := translate(encode(gen_random_bytes(16), 'base64'), '+/=', '-_');
begin
  select a.id into v_app from meta.app a where a.alias = p_app;
  if not found then
    raise exception 'Application % does not exist.', p_app;
  end if;
  if not meta.oauth_redirects_ok(p_redirect_uris) then
    raise exception 'Redirect URIs: 1 to 10 of https://…, http://127.0.0.1…, or an app scheme such as com.example.app:/callback (no fragment).';
  end if;
  insert into meta.oauth_native_client (app_id, name, description, client_id, redirect_uris, token_minutes, refresh_days)
  values (v_app, lower(p_name), p_description, v_id, p_redirect_uris, p_token_minutes, p_refresh_days);
  return v_id;
end
$$;

-- Sign out a client's devices: all of them, or one user's. Returns how many grants were revoked.
create function meta.oauth_revoke_grants(p_client_id text, p_username text default null) returns int
language sql set search_path = meta, pg_catalog as $$
  with r as (
    update meta.oauth_grant g set revoked_at = now(), revoked_why = 'revoked', refresh_hash = null
      from meta.oauth_native_client c
     where c.id = g.client_id and c.client_id = p_client_id and g.revoked_at is null
       and (p_username is null or lower(g.username) = lower(p_username))
    returning 1)
  select count(*)::int from r
$$;

revoke all on function meta.oauth_redirect_ok(text), meta.oauth_redirects_ok(text[]),
  meta.oauth_create_native_client(text, text, text[], text, int, int), meta.oauth_revoke_grants(text, text) from public;

-- /a/<app>/oauth/… is the runtime's now: never a page alias (170's list, and src/page-alias.ts). A page that has it
-- gets the next free variant first (oauth-page), as 170 gives reserved names.
create or replace function meta.page_alias_reserved(p text) returns boolean
language sql immutable parallel safe set search_path = pg_catalog as $$
  select p = any (array['account', 'autorest', 'login', 'logout', 'notifications', 'oauth', 'offline', 'password', 'push',
                        'reports', 'rest', 'session', 'sso', 'static', 'tasks', 'telemetry', 'tz', 'workflows',
                        'workspace-files'])
$$;
update meta.page p set alias = meta.page_alias_free(p.app_id, p.id, p.page_no, 'oauth') where p.alias = 'oauth';
