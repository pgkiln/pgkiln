-- (sprint 271) An application's own database scripts (its repository's db/NNN_*.sql: tables, functions, grants) and
-- whether they ran here: pgkiln scripts <alias> <dir> runs the ones that didn't, in order, and records them; pgkiln
-- import warns when the directory beside the application's has scripts that didn't run.
create table meta.app_script (
  app_id   int not null references meta.app on delete cascade,
  file     text not null check (file ~ '^[^/\\]+\.sql$'),
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  ran_at   timestamptz not null default now(),
  ran_by   text not null default current_user,
  baseline boolean not null default false,
  primary key (app_id, file)
);
comment on table meta.app_script is 'an application''s database scripts that ran (or were marked as run: baseline) here; pgkiln scripts';
