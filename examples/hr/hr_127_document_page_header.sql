-- =====================================================================
-- HR example, part 127: a document laid out like a hand-placed form
-- (sprint 267; docs/guide/16-files.md "Document templates": a header and
-- footer on every page, sizes, colours and lines).
--
-- The employee form (page 3) has a button "Form": the EMPLOYEE_FORM
-- template with
--   - a <header> on every page: the logo, the company in the middle,
--     the employee and "Sheet &PAGE." on the right, a thick line;
--   - a blue bar with white text (a paragraph with a background);
--   - a table with a grey heading row, column widths from <colgroup>
--     and a line under every row (border-bottom on the row);
--   - two signature boxes 60 x 35 mm, kept on one page (class="keep");
--   - a <footer> "Page &PAGE. of &PAGES." instead of the layout's.
-- It uses the report layout HR_LETTERHEAD (part 109) for the logo.
-- =====================================================================

insert into meta.document_template (app_id, name, description, query, template, filename, layout)
select id, 'EMPLOYEE_FORM', 'Employee form',
$q$select e.empno, initcap(e.ename) as name, initcap(e.job) as job, e.hiredate, e.sal,
       d.dname as department, initcap(m.ename) as manager,
       (select json_agg(json_build_object('name', initcap(x.ename), 'job', initcap(x.job), 'hiredate', x.hiredate) order by x.ename)
          from hr.emp x where x.deptno = e.deptno and x.empno <> e.empno) as colleagues
  from hr.emp e
  left join hr.dept d on d.deptno = e.deptno
  left join hr.emp m on m.empno = e.mgr
 where e.empno = :P3_EMPNO::int$q$,
$t$<header style="margin-top: -4mm">
<table class="plain">
  <tr><td width="40mm"><img src="logo" width="32mm"></td>
      <td align="center"><br><span style="font-size: 14pt"><b>Human Resources</b></span></td>
      <td width="60mm" align="right">Employee {{empno}}<br>Printed {{TODAY|date}}<br>Sheet: &PAGE.</td></tr>
</table>
<hr style="border-top: 0.5mm solid #000000; margin-bottom: 3mm">
</header>
<p style="font-size: 18pt; margin-bottom: 2mm"><b>{{name}}</b></p>
<p style="background-color: #0066cc; color: #ffffff"><b>EMPLOYMENT</b></p>
<table class="plain">
  <colgroup><col width="60mm"><col></colgroup>
  <tr style="border-bottom: 0.2mm solid #d2d2d2"><td><b>Job</b></td><td>{{job|default:-}}</td></tr>
  <tr style="border-bottom: 0.2mm solid #d2d2d2"><td><b>Department</b></td><td>{{department|default:-}}</td></tr>
  <tr style="border-bottom: 0.2mm solid #d2d2d2"><td><b>Manager</b></td><td>{{manager|default:-}}</td></tr>
  <tr style="border-bottom: 0.2mm solid #d2d2d2"><td><b>Hired</b></td><td>{{hiredate|date}}</td></tr>
  <tr style="border-bottom: 0.2mm solid #d2d2d2"><td><b>Monthly salary</b></td><td>{{sal|number:2}}</td></tr>
</table>
<p style="background-color: #0066cc; color: #ffffff; margin-top: 3mm"><b>COLLEAGUES</b></p>
<table class="plain">
  <colgroup><col width="70mm"><col width="60mm"><col></colgroup>
  <tr style="background-color: #e6e6e6"><td>Name</td><td>Job</td><td>Hired</td></tr>
  {{#colleagues}}<tr><td>{{name}}</td><td>{{job}}</td><td>{{hiredate|date}}</td></tr>{{/colleagues}}
</table>
<table class="plain keep" style="margin-top: 6mm">
  <colgroup><col width="60mm"><col width="40mm"><col width="60mm"><col></colgroup>
  <tr><td><b>Employee:</b></td><td></td><td><b>Manager:</b></td><td></td></tr>
  <tr><td style="border: 0.57pt solid #000000; height: 35mm"></td><td></td><td style="border: 0.57pt solid #000000; height: 35mm"></td><td></td></tr>
</table>
<footer><p align="right" style="font-size: 8pt">Page &PAGE. of &PAGES.</p></footer>$t$,
       'employee-form-&P3_EMPNO.', 'HR_LETTERHEAD'
  from meta.app where alias = 'hr'
on conflict (app_id, name) do update set query = excluded.query, template = excluded.template, layout = excluded.layout;

insert into meta.button (page_id, region_id, seq, name, label, action, document, condition)
select p.id, r.id, 16, 'FORM', 'Form', 'document', 'EMPLOYEE_FORM', ':P3_EMPNO is not null'
  from meta.page p
  join meta.app a on a.id = p.app_id
  join meta.region r on r.page_id = p.id and r.type = 'form'
 where a.alias = 'hr' and p.page_no = 3
   and not exists (select 1 from meta.button x where x.page_id = p.id and x.name = 'FORM');
