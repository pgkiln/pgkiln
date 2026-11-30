-- =====================================================================
-- HR example, part 126: a button among the region's items (sprint 266;
-- docs/guide/04-pages-and-regions.md, button positions: body).
--
-- Page 37 "Leave request": Request leave after Reason, on the row of
-- First day, Last day and Reason.
-- =====================================================================

update meta.button b set slot = 'body', seq = 70
  from meta.region r join meta.page p on p.id = r.page_id join meta.app a on a.id = p.app_id
 where b.region_id = r.id and a.alias = 'hr' and p.page_no = 37 and r.title = 'Leave request' and b.name = 'REQUEST';
