-- Poprawka 20261215100000: polityki samej tabeli events nie mogą sprawdzać dostępu funkcją,
-- która szuka wydarzenia w tabeli events. Przy INSERT … RETURNING (nowe wydarzenie z panelu)
-- wstawiany wiersz nie jest jeszcze widoczny dla takiego zapytania, więc odczyt zwrotny był
-- odrzucany. Dla tabeli events dostęp liczymy z organizacji i identyfikatora samego wiersza.

create or replace function public.has_event_row_access(org uuid, ev uuid, min_role text default 'organizer')
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (select 1 from public.organizations o where o.id = org and o.owner_user_id = auth.uid())
    or exists (
      select 1
      from public.organization_members m
      where m.organization_id = org
        and m.user_id = auth.uid()
        and (m.event_ids is null or ev = any (m.event_ids))
        and (case m.role when 'organizer' then 2 when 'reception' then 1 else 0 end)
          >= (case min_role when 'owner' then 3 when 'organizer' then 2 when 'reception' then 1 else 99 end)
    );
$$;

revoke all on function public.has_event_row_access(uuid, uuid, text) from public, anon;
grant execute on function public.has_event_row_access(uuid, uuid, text) to authenticated, service_role;

do $$
declare
  p record;
  new_qual text;
  new_check text;
  stmt text;
begin
  for p in
    select policyname, qual, with_check
    from pg_policies
    where schemaname = 'public' and tablename = 'events'
      and (coalesce(qual, '') like '%has_event_access(events.id)%'
        or coalesce(with_check, '') like '%has_event_access(events.id)%')
  loop
    new_qual := replace(p.qual, 'has_event_access(events.id)', 'has_event_row_access(organizations.id, events.id)');
    new_check := replace(p.with_check, 'has_event_access(events.id)', 'has_event_row_access(organizations.id, events.id)');
    stmt := format('alter policy %I on public.events', p.policyname);
    if new_qual is not null then
      stmt := stmt || format(' using (%s)', new_qual);
    end if;
    if new_check is not null then
      stmt := stmt || format(' with check (%s)', new_check);
    end if;
    execute stmt;
  end loop;
end $$;
