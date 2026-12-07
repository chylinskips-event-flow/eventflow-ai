-- Zespół: dostęp do wybranych wydarzeń.
--
-- event_ids = NULL — wszystkie wydarzenia organizacji (jak dotąd); lista — tylko te wydarzenia.
-- Osoba z dostępem do wybranych wydarzeń nie tworzy nowych wydarzeń (nie miałaby do nich dostępu)
-- i nie zmienia ustawień całej organizacji (płatności, edycje).

alter table public.organization_members add column event_ids uuid[];
alter table public.organization_invitations add column event_ids uuid[];

alter table public.organization_members
  add constraint organization_members_event_ids_not_empty check (event_ids is null or cardinality(event_ids) > 0);
alter table public.organization_invitations
  add constraint organization_invitations_event_ids_not_empty check (event_ids is null or cardinality(event_ids) > 0);

-- Rola i zakres zalogowanego (zmiana kolumn wyniku wymaga ponownego utworzenia funkcji).
drop function public.current_user_org_role();
create function public.current_user_org_role()
returns table (organization_id uuid, role text, event_ids uuid[])
language sql
stable
security definer
set search_path = public
as $$
  select x.organization_id, x.role, x.event_ids
  from (
    select o.id as organization_id, 'owner'::text as role, null::uuid[] as event_ids, 0 as rank, o.created_at
    from public.organizations o
    where o.owner_user_id = auth.uid()
    union all
    select m.organization_id, m.role, m.event_ids, 1, m.created_at
    from public.organization_members m
    where m.user_id = auth.uid()
  ) x
  order by x.rank, x.created_at
  limit 1;
$$;
revoke all on function public.current_user_org_role() from public, anon;
grant execute on function public.current_user_org_role() to authenticated, service_role;

-- Dostęp do konkretnego wydarzenia: właściciel organizacji albo członek z rolą co najmniej min_role,
-- którego zakres obejmuje to wydarzenie.
create or replace function public.has_event_access(ev uuid, min_role text default 'organizer')
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.events e join public.organizations o on o.id = e.organization_id
      where e.id = ev and o.owner_user_id = auth.uid()
    )
    or exists (
      select 1
      from public.events e
      join public.organization_members m on m.organization_id = e.organization_id
      where e.id = ev
        and m.user_id = auth.uid()
        and (m.event_ids is null or ev = any (m.event_ids))
        and (case m.role when 'organizer' then 2 when 'reception' then 1 else 0 end)
          >= (case min_role when 'owner' then 3 when 'organizer' then 2 when 'reception' then 1 else 99 end)
    );
$$;

-- Zmiany obejmujące całą organizację (np. nowe wydarzenie): właściciel albo organizator
-- z dostępem do wszystkich wydarzeń.
create or replace function public.has_org_wide_access(org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (select 1 from public.organizations o where o.id = org and o.owner_user_id = auth.uid())
    or exists (
      select 1 from public.organization_members m
      where m.organization_id = org and m.user_id = auth.uid() and m.role = 'organizer' and m.event_ids is null
    );
$$;

revoke all on function public.has_event_access(uuid, text) from public, anon;
revoke all on function public.has_org_wide_access(uuid) from public, anon;
grant execute on function public.has_event_access(uuid, text) to authenticated, service_role;
grant execute on function public.has_org_wide_access(uuid) to authenticated, service_role;

-- Polityki tabel wydarzeń i plików: warunek organizacji → warunek konkretnego wydarzenia.
-- Dodawanie wydarzeń: tylko z dostępem do całej organizacji.
do $$
declare
  p record;
  new_qual text;
  new_check text;
  target text;
  stmt text;
begin
  for p in
    select schemaname, tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') like '%has_org_access(organizations.id)%'
        or coalesce(with_check, '') like '%has_org_access(organizations.id)%')
  loop
    if p.schemaname = 'public' and p.tablename = 'events' and p.cmd = 'INSERT' then
      target := 'public.has_org_wide_access(organizations.id)';
    elsif coalesce(p.qual, '') || coalesce(p.with_check, '') ~ 'events\.id' then
      target := 'public.has_event_access(events.id)';
    else
      -- Polityka bez wydarzenia w warunku — zostaje na poziomie organizacji.
      continue;
    end if;
    new_qual := replace(p.qual, 'has_org_access(organizations.id)', target);
    new_check := replace(p.with_check, 'has_org_access(organizations.id)', target);
    stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if new_qual is not null then
      stmt := stmt || format(' using (%s)', new_qual);
    end if;
    if new_check is not null then
      stmt := stmt || format(' with check (%s)', new_check);
    end if;
    execute stmt;
  end loop;
end $$;

-- Polityki tabeli events (wiersz to samo wydarzenie): select/update/delete przez has_event_access.
do $$
declare
  p record;
  new_qual text;
  new_check text;
  stmt text;
begin
  for p in
    select policyname, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public' and tablename = 'events' and cmd in ('SELECT', 'UPDATE', 'DELETE')
      and (coalesce(qual, '') like '%has_org_access(organizations.id)%'
        or coalesce(with_check, '') like '%has_org_access(organizations.id)%')
  loop
    new_qual := replace(p.qual, 'has_org_access(organizations.id)', 'public.has_event_access(events.id)');
    new_check := replace(p.with_check, 'has_org_access(organizations.id)', 'public.has_event_access(events.id)');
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
