-- =====================================================================
-- HR example, part 125: a link button grey until the field it needs is
-- filled in (sprint 265; docs/guide/07-dynamic-actions.md, buttons as
-- affected items: a link button gets aria-disabled).
--
-- Page 3 "Employee": Print (a document button, so a link) is greyed out
-- while the employee's name is empty.
-- =====================================================================

insert into meta.dynamic_action (page_id, seq, name, event, trigger_element, condition_type, action, affected_items)
select p.id, 900, 'Print once the employee has a name', 'change', 'P3_ENAME', 'is_not_null', 'enable', 'PRINT'
  from meta.page p join meta.app a on a.id = p.app_id
 where a.alias = 'hr' and p.page_no = 3;
