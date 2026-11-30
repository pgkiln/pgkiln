-- =====================================================================
-- 211: a button among the region's items (sprint 266; APEX: Button
-- Position Body)
--
-- meta.button.slot gains body: the button shows among the region's items
-- in sequence order, in a cell of its own on their row (a filter field
-- with its "Clear filters" button, a date with "Save"). Older exports
-- import unchanged.
-- =====================================================================

alter table meta.button drop constraint button_slot_check;
alter table meta.button add constraint button_slot_check
  check (slot in ('create', 'edit', 'change', 'copy', 'help', 'up', 'previous', 'close', 'delete', 'next', 'region',
                  'top_of_region', 'bottom_of_region', 'body'));
comment on column meta.button.slot is 'Where a region''s button shows (099): the top bar (create, edit, change, copy, help, up), the bottom bar (previous, close, delete; next on the right), with the other buttons (region, null), (209) in the body above or under its content (top_of_region, bottom_of_region), or (211) among its items (body).';
