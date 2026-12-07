-- Zespół organizacji: członkowie z rolami i zaproszenia mailem.
--
-- Role (od najwyższej):
--   owner     — właściciel organizacji (organizations.owner_user_id, bez wiersza w organization_members):
--               wszystko, w tym plan i płatności, klucze API i zarządzanie zespołem;
--   organizer — pełna praca na wydarzeniach organizacji;
--   reception — tylko recepcja (check-in) wydarzeń organizacji.
--
-- Konto należy najwyżej do jednej organizacji (jako właściciel albo członek) — tak jak dotąd
-- panel zakłada jedną organizację na konto.

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('organizer', 'reception')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id),
  constraint organization_members_one_org_per_user unique (user_id)
);

create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(trim(email)) and length(email) between 3 and 320),
  role text not null check (role in ('organizer', 'reception')),
  -- W bazie tylko skrót SHA-256 tokenu z linku (sam token wyłącznie w mailu).
  token_hash text not null unique,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz
);

-- Jedno aktywne zaproszenie na adres w organizacji (ponowne wysłanie zastępuje poprzednie).
create unique index organization_invitations_active_email
  on public.organization_invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

create index organization_invitations_org on public.organization_invitations (organization_id);

-- Obie tabele obsługuje wyłącznie serwer (service role) po sprawdzeniu roli w kodzie.
alter table public.organization_members enable row level security;
alter table public.organization_invitations enable row level security;

-- Organizacja i rola zalogowanego użytkownika (właściciel ma pierwszeństwo).
create or replace function public.current_user_org_role()
returns table (organization_id uuid, role text)
language sql
stable
security definer
set search_path = public
as $$
  select x.organization_id, x.role
  from (
    select o.id as organization_id, 'owner'::text as role, 0 as rank, o.created_at
    from public.organizations o
    where o.owner_user_id = auth.uid()
    union all
    select m.organization_id, m.role, 1, m.created_at
    from public.organization_members m
    where m.user_id = auth.uid()
  ) x
  order by x.rank, x.created_at
  limit 1;
$$;

-- Czy zalogowany użytkownik ma w organizacji co najmniej daną rolę.
create or replace function public.has_org_access(org uuid, min_role text default 'organizer')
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
        and (case m.role when 'organizer' then 2 when 'reception' then 1 else 0 end)
          >= (case min_role when 'owner' then 3 when 'organizer' then 2 when 'reception' then 1 else 99 end)
    );
$$;

revoke all on function public.current_user_org_role() from public, anon;
revoke all on function public.has_org_access(uuid, text) from public, anon;
grant execute on function public.current_user_org_role() to authenticated, service_role;
grant execute on function public.has_org_access(uuid, text) to authenticated, service_role;

-- Zawieszenie organizacji obejmuje też jej członków.
create or replace function public.is_current_user_suspended()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_suspensions s
    where s.organization_id in (
      select o.id from public.organizations o where o.owner_user_id = auth.uid()
      union all
      select m.organization_id from public.organization_members m where m.user_id = auth.uid()
    )
  );
$$;

-- Członek z rolą organizatora widzi swoją organizację (zmiany organizacji — tylko właściciel).
create policy "members can view their organization"
  on public.organizations for select to authenticated
  using (public.has_org_access(id, 'reception'));

-- Polityki „właściciel organizacji wydarzenia” (tabele wydarzeń i pliki w Storage) obejmują
-- członków z rolą organizatora. Przepisujemy warunek w każdej polityce, która go zawiera,
-- bez zmiany reszty wyrażenia. Recepcja nie dostaje dostępu przez RLS (obsługuje ją serwer).
do $$
declare
  p record;
  new_qual text;
  new_check text;
  stmt text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') like '%organizations.owner_user_id = auth.uid()%'
        or coalesce(with_check, '') like '%organizations.owner_user_id = auth.uid()%')
  loop
    new_qual := replace(p.qual, 'organizations.owner_user_id = auth.uid()', 'public.has_org_access(organizations.id)');
    new_check := replace(p.with_check, 'organizations.owner_user_id = auth.uid()', 'public.has_org_access(organizations.id)');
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

-- Jedna organizacja na konto także między rolami: właściciel nie zostaje członkiem innej
-- organizacji, a członek nie zakłada własnej.
create or replace function public.enforce_single_organization()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'organization_members' then
    if exists (select 1 from public.organizations o where o.owner_user_id = new.user_id) then
      raise exception 'user_id: user already owns an organization' using errcode = '23505';
    end if;
  elsif tg_table_name = 'organizations' then
    if exists (select 1 from public.organization_members m where m.user_id = new.owner_user_id) then
      raise exception 'owner_user_id: user is already a member of an organization' using errcode = '23505';
    end if;
  end if;
  return new;
end;
$$;

create trigger organization_members_single_org
  before insert or update of user_id on public.organization_members
  for each row execute function public.enforce_single_organization();

create trigger organizations_single_org
  before insert or update of owner_user_id on public.organizations
  for each row execute function public.enforce_single_organization();
