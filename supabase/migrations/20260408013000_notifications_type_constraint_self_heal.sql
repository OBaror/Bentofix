begin;

update public.notifications
set type = case
  when type is null or btrim(type) = '' then 'systeme'
  when type in (
    'invitation',
    'ticket',
    'chat',
    'systeme',
    'application',
    'document_status',
    'quote_accepted',
    'maintenance_ticket',
    'tenant_notification',
    'finance',
    'broadcast',
    'signup'
  ) then type
  else 'systeme'
end;

alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type in (
      'invitation',
      'ticket',
      'chat',
      'systeme',
      'application',
      'document_status',
      'quote_accepted',
      'maintenance_ticket',
      'tenant_notification',
      'finance',
      'broadcast',
      'signup'
    )
  );

notify pgrst, 'reload schema';

commit;