alter table public.alert_rules drop constraint alert_rules_event_fkey;
alter table public.alert_rules
  add constraint alert_rules_event_fkey foreign key (event)
  references public.alert_event_kinds (event)
  on update no action on delete no action
  deferrable initially immediate;