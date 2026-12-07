-- Statystyki strony wydarzenia: odsłony i rejestracje ze strony, bez ciasteczek.
--
-- Odwiedzający to dzienny skrót (SHA-256 z soli serwera, dnia, wydarzenia, adresu IP i przeglądarki),
-- obcięty do 16 znaków. Adresu IP ani nagłówka User-Agent nie zapisujemy, a skrót zmienia się
-- codziennie, więc nie da się śledzić osoby między dniami.
-- Rejestracja przypisywana jest do źródła pierwszej odsłony tego samego odwiedzającego tego dnia.

create table public.event_page_visits (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  kind text not null check (kind in ('view', 'registration')),
  page text not null default 'home' check (char_length(page) <= 40),
  visitor text not null check (char_length(visitor) = 16),
  source text not null default 'direct' check (char_length(source) <= 100),
  medium text check (char_length(medium) <= 100),
  campaign text check (char_length(campaign) <= 100),
  device text not null default 'desktop' check (device in ('mobile', 'tablet', 'desktop')),
  created_at timestamptz not null default now()
);

create index event_page_visits_event_time on public.event_page_visits (event_id, created_at);

-- Zapis i odczyt wyłącznie przez serwer (service role), po sprawdzeniu dostępu w kodzie.
alter table public.event_page_visits enable row level security;

-- Zestawienie dla panelu: sumy, dni, źródła, podstrony i urządzenia w jednym zapytaniu.
-- Dni liczone w strefie czasowej wydarzenia.
create or replace function public.event_visit_stats(p_event_id uuid, p_since timestamptz, p_tz text default 'Europe/Warsaw')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with v as (
    select * from public.event_page_visits
    where event_id = p_event_id and created_at >= p_since
  ),
  views as (select * from v where kind = 'view'),
  regs as (select * from v where kind = 'registration'),
  -- Źródło odwiedzającego danego dnia: pierwsza odsłona (skrót odwiedzającego jest dzienny).
  first_touch as (
    select distinct on (visitor) visitor, source
    from views
    order by visitor, created_at
  ),
  regs_src as (
    select r.*, coalesce(f.source, r.source) as src
    from regs r left join first_touch f on f.visitor = r.visitor
  )
  select jsonb_build_object(
    'views', (select count(*) from views),
    'visitors', (select count(distinct visitor) from views),
    'registrations', (select count(distinct visitor) from regs),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'views', d.views, 'visitors', d.visitors, 'registrations', d.registrations) order by d.day)
      from (
        select day, sum(views)::int as views, sum(visitors)::int as visitors, sum(registrations)::int as registrations
        from (
          select (created_at at time zone p_tz)::date as day, count(*) as views, count(distinct visitor) as visitors, 0 as registrations
          from views group by 1
          union all
          select (created_at at time zone p_tz)::date, 0, 0, count(distinct visitor)
          from regs group by 1
        ) x group by day
      ) d
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', s.source, 'visitors', s.visitors, 'registrations', s.registrations) order by s.visitors desc, s.registrations desc)
      from (
        select source, sum(visitors)::int as visitors, sum(registrations)::int as registrations
        from (
          select source, count(distinct visitor) as visitors, 0 as registrations from views group by 1
          union all
          select src, 0, count(distinct visitor) from regs_src group by 1
        ) x group by source
        order by 2 desc, 3 desc
        limit 20
      ) s
    ), '[]'::jsonb),
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object('campaign', c.campaign, 'source', c.source, 'visitors', c.visitors) order by c.visitors desc)
      from (
        select campaign, source, count(distinct visitor)::int as visitors
        from views where campaign is not null
        group by 1, 2 order by 3 desc limit 10
      ) c
    ), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('page', p.page, 'views', p.views) order by p.views desc)
      from (select page, count(*)::int as views from views group by 1 order by 2 desc limit 12) p
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('device', dv.device, 'visitors', dv.visitors) order by dv.visitors desc)
      from (select device, count(distinct visitor)::int as visitors from views group by 1) dv
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.event_visit_stats(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.event_visit_stats(uuid, timestamptz, text) to service_role;
