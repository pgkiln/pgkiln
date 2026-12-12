-- 215 (sprint 274): the PDF of a document template handed to the application's own function, and document templates
-- after REST handlers.
--
-- meta.document_call(template, items, function, key) registers a document like meta.document_pdf; when the process
-- (or, from this sprint, the REST handler) ends, the server draws it and calls function(key text, content bytea,
-- filename text) in the same transaction, as the application's role: to attach it to a mail it queued
-- (meta.add_mail_attachment), keep a copy in its own table, or both. A REST handler can't read a PDF it asked for
-- (the server draws it after the handler), and has no session for meta.document_temp_file: this is how it gets one.

-- The function a document is handed to: (text, bytea, text), not pgkiln's or PostgreSQL's own. Its name, quoted, to
-- call; null when it is not such a function. Checked again when the server calls it (the registration is a setting
-- the application could write itself); the privilege to execute it is the application role's, checked by the call.
create function meta.document_call_target(p_function oid) returns text
language sql stable security definer set search_path = meta, pg_catalog as $$
  select format('%I.%I', n.nspname, p.proname)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.oid = p_function and p.prokind = 'f' and p.pronargs = 3
     and p.proargtypes = '25 17 25'::oidvector
     and n.nspname not in ('meta', 'pg_catalog', 'information_schema', 'pg_toast') and n.nspname !~ '^pg_'
$$;
revoke all on function meta.document_call_target(oid) from public;

-- Register the document (as meta.document_pdf: the template, the items and the limits are checked there) with the
-- function to hand it to. p_key (at most 1,000 characters) is passed to the function as it is, e.g. a mail's id.
create function meta.document_call(p_template text, p_items jsonb, p_function regprocedure, p_key text default null) returns void
language plpgsql volatile security definer set search_path = meta, pg_catalog as $$
declare
  v_ref  bytea;
  v_id   text;
  v_reqs jsonb;
begin
  if p_function is null or meta.document_call_target(p_function) is null then
    raise exception 'meta.document_call: % is no function (key text, content bytea, filename text) of the application', coalesce(p_function::text, '(none)');
  end if;
  if length(p_key) > 1000 then
    raise exception 'meta.document_call: the key is longer than 1,000 characters';
  end if;
  v_ref := meta.document_pdf(p_template, p_items);
  v_id := convert_from(substring(v_ref from 21), 'UTF8');
  v_reqs := meta.document_pdf_requests();
  perform set_config('pgkiln.document_pdf',
    (v_reqs || jsonb_build_object(v_id, (v_reqs -> v_id) || jsonb_build_object('call', p_function::oid, 'key', p_key, 'n', (select count(*) from jsonb_object_keys(v_reqs)))))::text, true);
end
$$;
grant execute on function meta.document_call(text, jsonb, regprocedure, text) to public;
comment on function meta.document_call(text, jsonb, regprocedure, text) is
  'The PDF of a document template, drawn when the process or REST handler ends and handed to function(key, content, filename) (sprint 274)';

-- (server) A document of meta.document_call handed over: not drawn again after the next process.
create function meta.document_call_done(p_id text) returns void
language plpgsql volatile security definer set search_path = meta, pg_catalog as $$
begin
  perform set_config('pgkiln.document_pdf', (meta.document_pdf_requests() - p_id)::text, true);
end
$$;
grant execute on function meta.document_call_done(text) to public;

-- 202's list, and (kind "call", ref = the request's id) the documents of meta.document_call, with the function's name.
drop function meta.document_pending(int);
create function meta.document_pending(p_app int)
returns table (kind text, ref text, template text, items jsonb, filename text, call text, call_key text)
language plpgsql stable security definer set search_path = meta, pg_catalog as $$
declare
  v_reqs    jsonb := meta.document_pdf_requests();
  v_session uuid := nullif(current_setting('pgkiln.session_id', true), '')::uuid;
begin
  if v_reqs = '{}' then
    return;
  end if;
  if p_app is distinct from meta.document_pdf_caller() then
    return;
  end if;
  return query
    select 'mail'::text, d.attachment_id::text, d.template, d.items, null::text, null::text, null::text from meta.document_pdf_pending(p_app) d;
  if v_session is not null then
    return query
      select 'temp_file'::text, t.id::text, r.value->>'template', r.value->'items', r.value->>'filename', null::text, null::text
        from meta.temp_file t
        join jsonb_each(v_reqs) r on t.id::text = r.key
       where t.session_id = v_session and t.size = -1
         and r.value->>'temp_file' = 'true' and (r.value->>'app')::int = p_app
       order by t.created_at, t.id;
  end if;
  return query
    select 'call'::text, r.key, r.value->>'template', r.value->'items', null::text,
           meta.document_call_target((r.value->>'call')::oid), r.value->>'key'
      from jsonb_each(v_reqs) r
     where r.value ? 'call' and (r.value->>'call') ~ '^[0-9]{1,10}$' and (r.value->>'app')::int = p_app
       and meta.document_call_target((r.value->>'call')::oid) is not null
     order by (r.value->>'n')::int, r.key; -- in the order they were registered
end
$$;
grant execute on function meta.document_pending(int) to public;
