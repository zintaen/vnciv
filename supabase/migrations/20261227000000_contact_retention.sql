-- Contact messages go 12 months after they came (the owner's decision, 27 December 2026). Texts: PRIVACY.md, web/js/ui/pedia.js,
-- web/js/app/contact.js. The copy in the mailbox is not reached from here.
-- No pg_cron: it goes along with the purge that the telemetry function already calls on about 1 request in 200.
-- The first call deletes everything already older than 12 months, for good.
create or replace function public.vnciv_telemetry_purge() returns void
language sql security invoker set search_path = public as $$
  delete from public.vnciv_telemetry_rate where hour < now() - interval '2 days';
  delete from public.vnciv_contact_messages where created_at < now() - interval '12 months';
$$;
grant select, delete on public.vnciv_contact_messages to service_role;
