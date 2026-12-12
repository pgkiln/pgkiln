-- =====================================================================
-- HR example, part 131: a document template's PDF from a REST handler
-- (sprint 274; migration 215; docs/guide/16-files.md "Document
-- templates", 13-rest-api.md "Documents and mail from a handler").
--
-- POST /a/hr/rest/v1/employees/:empno/record keeps the employee record
-- (EMPLOYEE_RECORD, part 109) as a PDF among the employee's Documents
-- (hr.emp_document, part 16), as "Keep a copy" on page 3 does. A handler
-- can't read a PDF it asks for (the server draws it after the handler)
-- and has no session for meta.document_temp_file, so it uses
-- meta.document_call(template, items, function, key): when the handler
-- ends, the server draws the PDF and calls hr.keep_record(key, content,
-- file name) in the same transaction, as HR's role. The insert policy of
-- hr.emp_document decides who may: managers of the employee and
-- administrators; anyone else gets 403 and nothing is kept.
-- =====================================================================

create function hr.keep_record(p_key text, p_content bytea, p_filename text) returns void
language sql as $$
  insert into hr.emp_document (empno, filename, mime_type, content)
  values (p_key::int, p_filename, 'application/pdf', p_content)
$$;
grant execute on function hr.keep_record(text, bytea, text) to hr_app;

update meta.rest_module m set handlers = m.handlers || $h$[
  {"method": "POST", "path": "employees/:empno/record", "type": "plpgsql",
   "description": "Keep the employee record as a PDF among the employee's documents (managers of the employee, administrators)",
   "source": "begin\n  if not exists (select 1 from hr.emp where empno = :EMPNO::int) then\n    perform meta.rest_reply(jsonb_build_object('error', 'No such employee.'), 404);\n    return;\n  end if;\n  perform meta.document_call('EMPLOYEE_RECORD', jsonb_build_object('P3_EMPNO', :EMPNO::int), 'hr.keep_record(text, bytea, text)', :EMPNO);\n  perform meta.rest_reply(jsonb_build_object('empno', :EMPNO::int, 'kept', true), 201);\nend"}
]$h$::jsonb
  from meta.app a
 where a.id = m.app_id and a.alias = 'hr' and m.name = 'v1';
