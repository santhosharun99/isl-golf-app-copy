-- Changes after the full automatic test on 30 Dec 2026.

-- Places taken: everyone in the player list, plus registered people who are not in it yet (same mobile, or same name).
create or replace function public.places_taken(p_city smallint) returns int language sql stable security definer set search_path = '' as $$
  select ((select count(*) from public.participants where city_id = p_city)
        + (select count(*) from public.registrations r where r.city_id = p_city and r.status = 'registered' and not exists (
             select 1 from public.participants p where p.city_id = p_city
               and (right(regexp_replace(coalesce(p.mobile, ''), '[^0-9]', '', 'g'), 10) = right(regexp_replace(r.mobile, '[^0-9]', '', 'g'), 10)
                 or lower(regexp_replace(trim(p.full_name), '\s+', ' ', 'g')) = lower(r.full_name)))))::int $$;

-- No registration after the last day of the event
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
  select id, show_home, status, registration_status, places, coalesce(end_date, start_date) as last_day into c from public.cities where id = p_city for no key update;
  if c.id is null or not c.show_home then raise exception 'This event is not available.'; end if;
  if c.last_day < (now() at time zone 'Asia/Kolkata')::date then raise exception 'This event is over.'; end if;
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

-- Tee sheet: replaced in one step, so a lost connection can never leave an event without groups.
-- p_seen = ids of the groups the admin had loaded; when somebody else saved meanwhile nothing changes.
create or replace function public.save_groups(p_city int, p_day smallint, p_round smallint, p_groups jsonb, p_seen bigint[]) returns setof public.tee_groups
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Only admins can save groups.' using errcode = '42501'; end if;
  perform 1 from public.cities where id = p_city for no key update;
  if (select coalesce(array_agg(id order by id), '{}') from public.tee_groups where city_id = p_city and day = p_day and round = p_round)
     is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(p_seen) x) then
    raise exception 'Another admin changed these groups. Reload the page to see them, then make your changes again.' using errcode = 'P0001', hint = 'changed'; end if;
  delete from public.tee_groups where city_id = p_city and day = p_day and round = p_round;
  return query insert into public.tee_groups (city_id, day, round, group_no, start_time, start_hole, members)
    select p_city, p_day, p_round, (g.n)::smallint, nullif(g.x ->> 'start_time', '')::time, coalesce((g.x ->> 'start_hole')::smallint, 1),
           coalesce((select array_agg(m.v::bigint order by m.o) from jsonb_array_elements_text(g.x -> 'members') with ordinality m(v, o)), '{}')
    from jsonb_array_elements(p_groups) with ordinality g(x, n) returning *;
end $$;
revoke execute on function public.save_groups(int, smallint, smallint, jsonb, bigint[]) from public, anon;
grant execute on function public.save_groups(int, smallint, smallint, jsonb, bigint[]) to authenticated;

-- Card photos of an event that no longer exists may be removed by admins
create or replace function public.card_photos_purgeable(cid int) returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from cities where id = cid) or (
     exists (select 1 from cities where id = cid and status = 'completed')
     and not exists (
       select 1 from participants p cross join generate_series(1, greatest(1, coalesce((select rounds_count from cities where id = cid),1))) r
       where p.city_id = cid
         and not exists (select 1 from card_checks k where k.participant_id = p.id and k.round = r and k.status in ('verified','corrected')))
     and exists (select 1 from participants where city_id = cid)) $$;

-- Players better than scratch: +2 is stored as -2
alter table public.participants drop constraint participants_playing_handicap_check;
alter table public.participants add constraint participants_playing_handicap_check check (playing_handicap between -10 and 54);
notify pgrst, 'reload schema';
