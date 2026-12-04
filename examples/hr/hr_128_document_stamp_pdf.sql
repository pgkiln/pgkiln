-- =====================================================================
-- HR example, part 128: drawing on an existing PDF
-- (sprint 268; docs/guide/16-files.md "Document templates": a PDF to
-- draw on).
--
-- The employee form (page 3) has a button "Stamped copy": the
-- EMPLOYEE_RECORD_COPY template takes the newest PDF among the
-- employee's Documents (hr.emp_document, part 16; "Keep a copy" of
-- part 109 stores one) and draws on it, keeping its pages:
--   - a red COPY at the top right of every page (page="all");
--   - on page 1, at the bottom, who printed it and when.
-- The template is a top-level <pdf src="data:application/pdf;base64,…">
-- with <stamp page x y width> elements; everything else of a template
-- (text, styles, images such as a signature) works inside a stamp.
-- (APEX has no equivalent: APEX_PRINT draws new documents only.)
-- =====================================================================

insert into meta.document_template (app_id, name, description, query, template, filename)
select id, 'EMPLOYEE_RECORD_COPY', 'Employee record (stamped copy)',
$q$select encode(d.content, 'base64') as pdf, d.filename, d.uploaded_at, initcap(e.ename) as name
  from hr.emp e
  join lateral (select x.content, x.filename, x.uploaded_at from hr.emp_document x
                 where x.empno = e.empno and x.mime_type = 'application/pdf'
                 order by x.uploaded_at desc, x.id desc limit 1) d on true
 where e.empno = :P3_EMPNO::int$q$,
$t$<pdf src="data:application/pdf;base64,{{pdf}}">
  <stamp page="all" x="140mm" y="6mm" width="60mm" align="right" style="font-size: 16pt; color: #cc0000"><b>COPY</b></stamp>
  <stamp page="1" x="15mm" y="282mm" width="180mm" style="font-size: 8pt; color: #cc0000">Copy of {{filename}} ({{uploaded_at|date}}) for {{name}}, printed {{TODAY|date}} by {{APP_USER}}</stamp>
</pdf>$t$,
       'employee-copy-&P3_EMPNO.'
  from meta.app where alias = 'hr'
on conflict (app_id, name) do update set query = excluded.query, template = excluded.template;

insert into meta.button (page_id, region_id, seq, name, label, action, document, condition)
select p.id, r.id, 17, 'STAMPED_COPY', 'Stamped copy', 'document', 'EMPLOYEE_RECORD_COPY',
       'exists (select 1 from hr.emp_document d where d.empno = :P3_EMPNO::int and d.mime_type = ''application/pdf'')'
  from meta.page p
  join meta.app a on a.id = p.app_id
  join meta.region r on r.page_id = p.id and r.type = 'form'
 where a.alias = 'hr' and p.page_no = 3
   and not exists (select 1 from meta.button x where x.page_id = p.id and x.name = 'STAMPED_COPY');
