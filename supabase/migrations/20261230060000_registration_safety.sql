-- Fairer waiting list, one form for mobile numbers, flood limit, checked file names.

alter table public.registrations add column if not exists source text;
comment on column public.registrations.source is 'Scrambled network address of the sender, only used to stop floods';
create index if not exists registrations_source on public.registrations (city_id, source, created_at);

create or replace function public.request_source() returns text language plpgsql stable set search_path = '' as $$
declare h json := nullif(current_setting('request.headers', true), '')::json; ip inet;
begin
  ip := trim(coalesce(h ->> 'cf-connecting-ip', split_part(h ->> 'x-forwarded-for', ',', 1)))::inet;
  return md5(host(network(set_masklen(ip, case family(ip) when 4 then 32 else 64 end))));
exception when others then return null; end $$;

-- Places a newcomer can still have: free places minus the people already waiting for them. null = no limit.
create or replace function public.places_open(p_city smallint) returns int language sql stable security definer set search_path = '' as $$
  select greatest(0, c.places - public.places_taken(c.id) - (select count(*) from public.registrations r where r.city_id = c.id and r.status = 'waiting'))::int
  from public.cities c where c.id = p_city $$;

create or replace function public.register_for_event(p_city smallint, p_name text, p_mobile text, p_email text default null, p_handicap numeric default null, p_gender text default null, p_club text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare c record; nm text; mob text; intl boolean; em text; club text; src text; st text; ex text;
begin
  if length(p_name) > 300 then raise exception 'Enter your full name.'; end if;
  if length(p_mobile) > 40 then raise exception 'Enter a correct mobile number.'; end if;
  if length(p_email) > 200 then raise exception 'Enter a correct email address, or leave it empty.'; end if;
  if length(p_club) > 300 then raise exception 'Home club name is too long.'; end if;

  -- drop text-direction marks (they can disguise a name); joiners used in Indian scripts stay
  nm := trim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[\u202A-\u202E\u2066-\u2069]', '', 'g'), '[\s[:cntrl:]]+', ' ', 'g'));
  if length(nm) not between 2 and 80 or nm !~ '[[:alpha:]]' then raise exception 'Enter your full name.'; end if;
  club := nullif(trim(regexp_replace(regexp_replace(coalesce(p_club, ''), '[\u202A-\u202E\u2066-\u2069]', '', 'g'), '[\s[:cntrl:]]+', ' ', 'g')), '');
  if length(club) > 80 then raise exception 'Home club name is too long.'; end if;

  mob := regexp_replace(coalesce(p_mobile, ''), '[^0-9+]', '', 'g');
  intl := mob ~ '^(\+|00)';
  mob := regexp_replace(regexp_replace(mob, '[^0-9]', '', 'g'), '^0+', '');
  if mob ~ '^910?[6-9][0-9]{9}$' then mob := '+91' || right(mob, 10);
  elsif not intl and mob ~ '^[6-9][0-9]{9}$' then mob := '+91' || mob;
  elsif intl and mob !~ '^91' and mob ~ '^[1-9][0-9]{7,14}$' then mob := '+' || mob;
  else raise exception 'Enter a correct mobile number: 10 digits, or + and the country code for a number outside India.'; end if;

  em := nullif(lower(trim(coalesce(p_email, ''))), '');
  if em is not null and (length(em) > 120 or em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then raise exception 'Enter a correct email address, or leave it empty.'; end if;
  if p_handicap is not null and (p_handicap < -10 or p_handicap > 54) then raise exception 'Handicap must be between -10 and 54.'; end if;
  if p_gender is not null and p_gender not in ('M','F') then raise exception 'Choose male or female.'; end if;

  -- "no key update": sign-ups still queue one by one, but saving scores and uploading players no longer wait for them
  select id, show_home, status, registration_status, places into c from public.cities where id = p_city for no key update;
  if c.id is null or not c.show_home then raise exception 'This event is not available.'; end if;
  if c.status = 'completed' or c.registration_status <> 'open' then raise exception 'Registration is not open for this event.'; end if;

  select status into ex from public.registrations where city_id = p_city and mobile = mob and status <> 'cancelled';
  if ex is not null then return json_build_object('status', ex, 'already', true); end if;

  src := public.request_source();
  if src is not null and (select count(*) from public.registrations where city_id = p_city and source = src and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Too many registrations from this connection. Please try again in an hour, or contact the organiser.'; end if;
  if (select count(*) from public.registrations where city_id = p_city and status <> 'cancelled') >= coalesce(c.places, 500) + 200 then
    raise exception 'The waiting list is full. Please contact the organiser.'; end if;

  st := case when c.places is null or public.places_open(p_city) > 0 then 'registered' else 'waiting' end;
  insert into public.registrations (city_id, full_name, mobile, email, handicap, gender, home_club, status, source)
    values (p_city, nm, mob, em, p_handicap, p_gender, club, st, src);
  return json_build_object('status', st, 'already', false);
end $$;


-- the public pages count places the same way
create or replace function public.event_json(p_city smallint) returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('id', c.id, 'name', c.name, 'status', c.status, 'start_date', c.start_date, 'end_date', c.end_date, 'days', c.days,
    'start_time', to_char(c.start_time, 'HH24:MI'), 'course', c.venue, 'city', c.city, 'registration', c.registration_status, 'reg_opens_on', c.reg_opens_on,
    'places', c.places, 'places_left', case when c.places is null then null else public.places_open(c.id) end,
    'youtube_url', c.youtube_url, 'show_home', c.show_home,
    'sponsors', (select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'title', s.title, 'logo', s.logo_path) order by s.sort, s.id), '[]') from public.event_sponsors s where s.city_id = c.id),
    'sponsor_places', (select coalesce(json_agg(json_build_object('place', x.place, 'hole', x.hole, 'sponsor_id', x.sponsor_id, 'mode', x.mode, 'flyer', x.flyer_path) order by x.place, x.hole), '[]') from public.sponsor_places x where x.city_id = c.id),
    'media', (select coalesce(json_agg(json_build_object('id', m.id, 'path', m.path, 'caption', m.caption) order by m.sort, m.id), '[]') from public.event_media m where m.city_id = c.id))
  from public.cities c where c.id = p_city $$;

alter table public.event_sponsors add constraint event_sponsors_logo_path_check check (logo_path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$' and logo_path !~ '\.\.');
alter table public.sponsor_places add constraint sponsor_places_flyer_path_check check (flyer_path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$' and flyer_path !~ '\.\.');
alter table public.event_media add constraint event_media_path_check check (path ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$' and path !~ '\.\.');

revoke truncate, references, trigger on public.event_sponsors, public.sponsor_places, public.event_media, public.registrations from authenticated;
revoke all on sequence public.event_sponsors_id_seq, public.event_media_id_seq, public.registrations_id_seq from anon;
revoke execute on function public.places_open(smallint), public.request_source() from public, anon, authenticated;
revoke execute on function public.register_for_event(smallint, text, text, text, numeric, text, text) from public;
grant execute on function public.register_for_event(smallint, text, text, text, numeric, text, text) to anon, authenticated;
notify pgrst, 'reload schema';
