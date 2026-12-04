-- Sprint 270: the PDF viewer region (pdf), a PDF of the application drawn by pdf.js (bundled in public/vendor/pdfjs),
-- so it shows on phones too, whose browsers show no PDF inside a page.
--
-- Source: a path on this server (&ITEM. substitutions) or a SELECT returning one; config {"height": 600}. Nothing new is
-- stored, so export and import carry it as they are.

alter table meta.region drop constraint region_type_check;
alter table meta.region add constraint region_type_check check (type in (
  'report', 'form', 'chart', 'cards', 'static', 'grid', 'calendar', 'dynamic', 'facets', 'tasks', 'workflows', 'map', 'tree',
  'template_component', 'smart_filters', 'display_selector', 'list', 'data_reporter', 'ai_assistant', 'plugin', 'url', 'search', 'login',
  'form_designer', 'classic_report', 'breadcrumb', 'help_text', 'workflow_diagram', 'json_form', 'pdf'));
