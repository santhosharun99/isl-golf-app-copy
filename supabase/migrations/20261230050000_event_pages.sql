-- Public event pages, sponsors per event, registrations, event photos.
-- Additive only: no existing column, score, player or policy is changed.

alter table public.cities
  add column if not exists city text,
  add column if not exists places smallint check (places between 1 and 1000),
  add column if not exists start_time time,
  add column if not exists reg_opens_on date,
  add column if not exists show_home boolean not null default false,
  add column if not exists youtube_url text check (youtube_url is null or youtube_url ~ '^https://');
comment on column public.cities.places is 'Number of places; null = no limit';
comment on column public.cities.show_home is 'Shown on the public Home page. Hiding keeps players and scores.';

create table public.event_sponsors (
  id bigint generated always as identity primary key,
  city_id smallint not null references public.cities(id) on delete cascade,
  name text not null default '' check (length(name) <= 60),
  title text not null default '' check (length(title) <= 60),
  logo_path text, sort smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (id, city_id));
create index on public.event_sponsors (city_id, sort);

-- place: 1 event tile, 2 "you are in", 3 scorecard top, 4 sponsored hole, 5 scorecard banner, 6 leaderboard, 7 watch, 8 finished round, 9 clubhouse TV.
-- No row = filled automatically from the sponsor list. A row with no sponsor = the admin chose nothing.
create table public.sponsor_places (
  city_id smallint not null references public.cities(id) on delete cascade,
  place smallint not null check (place between 1 and 9),
  hole smallint not null default 0 check (hole between 0 and 54),
  sponsor_id bigint, mode text not null default 'logo' check (mode in ('logo','flyer')), flyer_path text,
  primary key (city_id, place, hole),
  check ((place = 4) = (hole > 0)),
  foreign key (sponsor_id, city_id) references public.event_sponsors (id, city_id) on delete cascade);

create table public.event_media (
  id bigint generated always as identity primary key,
  city_id smallint not null references public.cities(id) on delete cascade,
  path text not null, caption text not null default '' check (length(caption) <= 120),
  sort smallint not null default 0, created_at timestamptz not null default now());
create index on public.event_media (city_id, sort);

create table public.registrations (
  id bigint generated always as identity primary key,
  city_id smallint not null references public.cities(id) on delete cascade,
  full_name text not null check (length(full_name) between 2 and 80),
  mobile text not null check (length(mobile) between 6 and 20),
  email text check (length(email) <= 120), handicap numeric(4,1) check (handicap between -10 and 54),
  gender text check (gender in ('M','F')), home_club text check (length(home_club) <= 80),
  status text not null default 'registered' check (status in ('registered','waiting','cancelled')),
  created_at timestamptz not null default now());
create index on public.registrations (city_id, status);
create unique index registrations_one_per_mobile on public.registrations (city_id, mobile) where status <> 'cancelled';

alter table public.event_sponsors enable row level security;
alter table public.sponsor_places enable row level security;
alter table public.event_media enable row level security;
alter table public.registrations enable row level security;
revoke all on public.event_sponsors, public.sponsor_places, public.event_media, public.registrations from anon;
create policy "staff manage event sponsors" on public.event_sponsors for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff manage sponsor places" on public.sponsor_places for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff manage event media" on public.event_media for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff manage registrations" on public.registrations for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

-- Places taken: registrations, or players already entered, whichever is higher (registered people are later uploaded as players).
create or replace function public.places_taken(p_city smallint) returns int language sql stable security definer set search_path = '' as $$
  select greatest((select count(*) from public.registrations where city_id = p_city and status = 'registered'),
                  (select count(*) from public.participants where city_id = p_city))::int $$;

-- What anyone may see about one event. Never includes players, contacts or scores.
create or replace function public.event_json(p_city smallint) returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('id', c.id, 'name', c.name, 'status', c.status, 'start_date', c.start_date, 'end_date', c.end_date, 'days', c.days,
    'start_time', to_char(c.start_time, 'HH24:MI'), 'course', c.venue, 'city', c.city, 'registration', c.registration_status, 'reg_opens_on', c.reg_opens_on,
    'places', c.places, 'places_left', case when c.places is null then null else greatest(0, c.places - public.places_taken(c.id)) end,
    'youtube_url', c.youtube_url, 'show_home', c.show_home,
    'sponsors', (select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'title', s.title, 'logo', s.logo_path) order by s.sort, s.id), '[]') from public.event_sponsors s where s.city_id = c.id),
    'sponsor_places', (select coalesce(json_agg(json_build_object('place', x.place, 'hole', x.hole, 'sponsor_id', x.sponsor_id, 'mode', x.mode, 'flyer', x.flyer_path) order by x.place, x.hole), '[]') from public.sponsor_places x where x.city_id = c.id),
    'media', (select coalesce(json_agg(json_build_object('id', m.id, 'path', m.path, 'caption', m.caption) order by m.sort, m.id), '[]') from public.event_media m where m.city_id = c.id))
  from public.cities c where c.id = p_city $$;

create or replace function public.public_events() returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(public.event_json(c.id) order by (c.status = 'completed'), case when c.status = 'completed' then current_date - c.start_date else c.start_date - current_date end, c.id), '[]')
  from public.cities c where c.show_home and not c.is_final $$;

-- One event page: shown events for anyone; hidden events only for admins and that event's own players.
create or replace function public.event_page(p_city smallint) returns json language sql stable security definer set search_path = '' as $$
  select public.event_json(c.id) from public.cities c
  where c.id = p_city and (c.show_home or public.is_staff() or c.id in (select public.my_city_ids())) $$;

-- Sign up for an event without a login. Counts places under a lock, so the last place goes to one person only.
create or replace function public.register_for_event(p_city smallint, p_name text, p_mobile text, p_email text default null, p_handicap numeric default null, p_gender text default null, p_club text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; nm text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); mob text := regexp_replace(coalesce(p_mobile, ''), '[^0-9+]', '', 'g');
  em text := nullif(lower(trim(coalesce(p_email, ''))), ''); st text; ex text;
begin
  select id, show_home, status, registration_status, places into c from public.cities where id = p_city for update;
  if c.id is null or not c.show_home then raise exception 'This event is not available.'; end if;
  if c.status = 'completed' or c.registration_status <> 'open' then raise exception 'Registration is not open for this event.'; end if;
  if length(nm) < 2 or length(nm) > 80 then raise exception 'Enter your full name.'; end if;
  mob := regexp_replace(mob, '^0+', '');
  if mob ~ '^[6-9][0-9]{9}$' then mob := '+91' || mob; elsif mob ~ '^91[6-9][0-9]{9}$' then mob := '+' || mob; end if;
  if mob !~ '^\+?[0-9]{8,15}$' then raise exception 'Enter a correct mobile number.'; end if;
  if em is not null and (length(em) > 120 or em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then raise exception 'Enter a correct email address, or leave it empty.'; end if;
  if p_handicap is not null and (p_handicap < -10 or p_handicap > 54) then raise exception 'Handicap must be between -10 and 54.'; end if;
  if p_gender is not null and p_gender not in ('M','F') then raise exception 'Choose male or female.'; end if;
  if length(coalesce(p_club, '')) > 80 then raise exception 'Home club name is too long.'; end if;
  select status into ex from public.registrations where city_id = p_city and mobile = mob and status <> 'cancelled';
  if ex is not null then return json_build_object('status', ex, 'already', true); end if;
  st := case when c.places is null or public.places_taken(p_city) < c.places then 'registered' else 'waiting' end;
  if (select count(*) from public.registrations where city_id = p_city and status <> 'cancelled') >= coalesce(c.places, 500) + 200 then
    raise exception 'The waiting list is full. Please contact the organiser.'; end if;
  insert into public.registrations (city_id, full_name, mobile, email, handicap, gender, home_club, status)
    values (p_city, nm, mob, em, p_handicap, p_gender, nullif(trim(coalesce(p_club, '')), ''), st);
  return json_build_object('status', st, 'already', false);
end $$;

-- A signed-in player's own groups and start holes (shotgun, hole 1 or split start).
create or replace function public.my_groups(p_city smallint) returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object('day', t.day, 'round', t.round, 'group_no', t.group_no, 'start_hole', t.start_hole, 'start_time', to_char(t.start_time, 'HH24:MI'),
      'players', (select json_agg(p.full_name order by array_position(t.members, p.id)) from public.participants p where p.id = any(t.members) and p.city_id = t.city_id)) order by t.day, t.round, t.group_no), '[]')
  from public.tee_groups t where t.city_id = p_city and exists (select 1 from public.participants me where me.city_id = p_city and me.login_email = lower(auth.jwt() ->> 'email') and me.id = any(t.members)) $$;

revoke execute on function public.places_taken(smallint), public.event_json(smallint), public.public_events(), public.event_page(smallint),
  public.register_for_event(smallint, text, text, text, numeric, text, text), public.my_groups(smallint) from public, anon, authenticated;
grant execute on function public.public_events(), public.event_page(smallint), public.register_for_event(smallint, text, text, text, numeric, text, text) to anon, authenticated;
grant execute on function public.my_groups(smallint) to authenticated;

-- Logos, flyers and event photos: anyone can view, only admins can add or remove.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-media', 'event-media', true, 5242880, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy "staff see event media files" on storage.objects for select to authenticated using (bucket_id = 'event-media' and public.is_staff());
create policy "staff add event media files" on storage.objects for insert to authenticated with check (bucket_id = 'event-media' and public.is_staff());
create policy "staff change event media files" on storage.objects for update to authenticated using (bucket_id = 'event-media' and public.is_staff()) with check (bucket_id = 'event-media' and public.is_staff());
create policy "staff remove event media files" on storage.objects for delete to authenticated using (bucket_id = 'event-media' and public.is_staff());
notify pgrst, 'reload schema';
