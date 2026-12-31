-- Saved golf courses: the course card (tees, par, stroke index, yards) kept by course name,
-- so a new tournament at a course used before gets its card filled automatically. Admin only.
create table if not exists public.courses (
  id bigint generated always as identity primary key,
  name text not null,
  name_key text generated always as (lower(regexp_replace(trim(name), '\s+', ' ', 'g'))) stored unique,
  tees jsonb not null default '[]'::jsonb check (jsonb_typeof(tees) = 'array'),
  holes jsonb not null default '[]'::jsonb check (jsonb_typeof(holes) = 'array'),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.courses enable row level security;
revoke all on public.courses from anon;
create policy "staff manage courses" on public.courses for all using ((select public.is_staff())) with check ((select public.is_staff()));

-- start the list from the course cards already entered (latest tournament per venue, complete cards only)
insert into public.courses (name, tees, holes, updated_by)
select distinct on (lower(regexp_replace(trim(c.venue), '\s+', ' ', 'g')))
  trim(c.venue), coalesce(c.tees, '[]'::jsonb),
  (select jsonb_agg(jsonb_build_object('hole', h.hole, 'par', h.par, 'stroke_index', h.stroke_index, 'yards', h.yards) order by h.hole) from public.holes h where h.city_id = c.id),
  'from ' || c.name
from public.cities c
where nullif(trim(c.venue), '') is not null
  and exists (select 1 from public.holes h where h.city_id = c.id)
  and not exists (select 1 from public.holes h where h.city_id = c.id and h.par is null)
order by lower(regexp_replace(trim(c.venue), '\s+', ' ', 'g')), c.start_date desc, c.id desc
on conflict (name_key) do nothing;
