-- =====================================================================
-- HR example, part 129: a PDF viewer region
-- (sprint 270; docs/guide/04-pages-and-regions.md "pdf (PDF viewer)").
--
-- The employee form (page 3) shows the newest PDF among the employee's
-- Documents (hr.emp_document, part 16) in a region of type pdf: pdf.js,
-- bundled with pgkiln, draws its pages in the page, with zoom, also on
-- phones, whose browsers show no PDF inside a page. The region's source
-- is a SELECT returning the file's address: meta.page_url() to page 79,
-- whose download process sends the document (row level security of
-- hr.emp_document decides who may see it). The region is shown only
-- when the employee has a PDF.
-- =====================================================================

insert into meta.page (app_id, page_no, name, title, parent_page)
select id, 79, 'Employee document', 'Employee document', 3 from meta.app where alias = 'hr';

insert into meta.region (page_id, seq, title, type, source, config)
select p.id, 10, 'Document', 'static', '', '{}'
  from meta.page p join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 79;

insert into meta.item (page_id, region_id, seq, name, label, type)
select p.id, r.id, 10, 'P79_ID', 'Document', 'hidden'
  from meta.page p join meta.app a on a.id = p.app_id join meta.region r on r.page_id = p.id
 where a.alias = 'hr' and p.page_no = 79;

insert into meta.process (page_id, seq, name, type, point, code, config)
select p.id, 10, 'Document', 'download', 'load',
       'select content, filename, mime_type from hr.emp_document where id = nullif(:P79_ID, '''')::int',
       '{"disposition": "inline"}'
  from meta.page p join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 79;

insert into meta.region (page_id, seq, title, type, source, config, condition)
select p.id, 95, 'Newest PDF', 'pdf',
       $q$select meta.page_url(79, jsonb_build_object('P79_ID', d.id))
  from hr.emp_document d
 where d.empno = :P3_EMPNO::int and d.mime_type = 'application/pdf'
 order by d.uploaded_at desc, d.id desc
 limit 1$q$,
       '{"height": 600}',
       'exists (select 1 from hr.emp_document d where d.empno = :P3_EMPNO::int and d.mime_type = ''application/pdf'')'
  from meta.page p join meta.app a on a.id = p.app_id where a.alias = 'hr' and p.page_no = 3;
