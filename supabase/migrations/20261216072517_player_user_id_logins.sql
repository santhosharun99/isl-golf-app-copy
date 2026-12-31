-- Players can now sign in with a User ID (from the import file or the Add player form) instead of email + mobile.
-- login_email is the address behind the sign-in: <userid>@players.islgolf.app, the user ID itself if it is an email,
-- or (older players without a user ID) their email, so existing logins keep working.
create or replace function public.login_email_of(p_login text, p_email text) returns text
language sql immutable set search_path = '' as $$
  select case when nullif(trim(p_login),'') is null then lower(trim(p_email))
              when p_login like '%@%' then lower(trim(p_login))
              else lower(trim(p_login)) || '@players.islgolf.app' end $$;

alter table public.participants add column if not exists login_id text;
alter table public.participants add column if not exists login_email text generated always as (public.login_email_of(login_id, email)) stored;
create index if not exists participants_login_email_idx on public.participants (login_email);

-- identity rules
create or replace function public.participants_identity_check() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare clash record; le text; nm text;
begin
  new.email := nullif(lower(trim(new.email)),'');
  new.mobile := norm_mobile(new.mobile);
  new.login_id := nullif(lower(trim(new.login_id)),'');
  if new.login_id is not null then
    if new.login_id !~ '^[a-z0-9._-]{3,40}$' and new.login_id !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      raise exception 'User ID "%" can only use letters, numbers, dots, dashes and underscores (3 to 40 characters)', new.login_id; end if;
    le := public.login_email_of(new.login_id, new.email);
    if exists (select 1 from participants where id is distinct from new.id and city_id = new.city_id and login_email = le) then
      raise exception 'User ID % is already entered in this tournament', new.login_id; end if;
    nm := lower(regexp_replace(trim(new.full_name), '\s+', ' ', 'g'));
    select full_name into clash from participants where id is distinct from new.id and login_email = le
      and lower(regexp_replace(trim(full_name), '\s+', ' ', 'g')) <> nm limit 1;
    if found then raise exception 'User ID % is already used by %', new.login_id, clash.full_name; end if;
    return new;
  end if;
  -- older players: email is the login, mobile the password
  if new.email is null then raise exception 'A User ID is required (it is the player''s login)'; end if;
  if new.mobile is null then raise exception 'Mobile number is required (it is the player''s password)'; end if;
  if length(new.mobile) < 6 then raise exception 'Mobile number % is too short to be a password', new.mobile; end if;
  select full_name, email, mobile into clash from participants
    where id is distinct from new.id and login_id is null and ((lower(email) = new.email and norm_mobile(mobile) is distinct from new.mobile and mobile is not null)
       or (norm_mobile(mobile) = new.mobile and lower(email) is distinct from new.email)) limit 1;
  if found then
    if lower(clash.email) = new.email then raise exception 'Email % is already used by % with a different mobile number', new.email, clash.full_name;
    else raise exception 'Mobile % is already used by % (%)', new.mobile, clash.full_name, clash.email; end if;
  end if;
  if exists (select 1 from participants where id is distinct from new.id and city_id = new.city_id and login_email = new.email) then
    raise exception '% is already entered in this tournament', new.email; end if;
  return new;
end $function$;
drop trigger if exists participants_identity on public.participants;
create trigger participants_identity before insert or update of email, mobile, city_id, login_id, full_name on public.participants
  for each row execute function public.participants_identity_check();

-- everything that asks "which player is signed in" now matches login_email
create or replace function public.my_participant_ids() returns setof bigint language sql stable security definer set search_path to '' as $$
  select p.id from public.participants p where p.login_email = lower(auth.jwt() ->> 'email'); $$;
create or replace function public.my_city_ids() returns setof smallint language sql stable security definer set search_path to '' as $$
  select p.city_id from public.participants p where p.login_email = lower(auth.jwt() ->> 'email'); $$;
create or replace function public.my_card_ids() returns setof bigint language sql stable security definer set search_path to '' as $$
  select p.id from public.participants p where p.login_email = lower(auth.jwt() ->> 'email')
  union
  select t.id from public.participants me join public.participants t on t.city_id = me.city_id and t.team is not null and t.team = me.team
   join public.cities c on c.id = me.city_id
  where me.login_email = lower(auth.jwt() ->> 'email') and coalesce(c.format->>'team_format','none') in ('scramble','ambrose','foursomes','greensomes','chapman'); $$;
create or replace function public.can_hcp_score(pid bigint, h smallint) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.participants p join public.cities c on c.id = p.city_id
    where p.id = pid and p.login_email = lower(auth.jwt() ->> 'email') and p.hcp_mode = 'super36' and c.phase = 'handicap' and c.scoring_open and h between 1 and c.holes_count); $$;
create or replace function public.whoami() returns json language sql stable security definer set search_path to '' as $$
  select json_build_object('email', auth.jwt() ->> 'email', 'is_staff', public.is_staff(),
    'player', (select json_build_object('id', p.id, 'full_name', p.full_name, 'city_id', p.city_id, 'home_club', p.home_club)
               from public.participants p join public.cities c on c.id=p.city_id where p.login_email = lower(auth.jwt() ->> 'email')
               order by (c.status='live') desc, (c.status='upcoming') desc, c.start_date desc, p.id desc limit 1),
    'entries', (select coalesce(json_agg(json_build_object('id',p.id,'city_id',c.id,'name',c.name,'status',c.status,'start_date',c.start_date,'venue',c.venue) order by c.start_date desc),'[]')
               from public.participants p join public.cities c on c.id=p.city_id where p.login_email = lower(auth.jwt() ->> 'email'))); $$;
create or replace function public.event_cards(p_city smallint) returns json language plpgsql stable security definer set search_path to '' as $function$
declare staff boolean := public.is_staff(); vis text; st text; mine bigint[];
begin
  select coalesce(format->>'lb_visibility','live'), status into vis, st from public.cities where id = p_city;
  select array_agg(x) into mine from public.my_card_ids() x;
  if not staff and not (p_city in (select public.my_city_ids())) then raise exception 'not allowed'; end if;
  return json_build_object('restricted', not staff and (vis = 'hidden' or (vis = 'final' and st <> 'completed')),
    'players', (select coalesce(json_agg(json_build_object('id',p.id,'full_name',p.full_name,'home_club',p.home_club,'team',p.team,'play_day',p.play_day,'gender',p.gender,'age',p.age,
                  'playing_handicap', case when p.hcp_mode = 'super36' then p.s36_handicap else p.playing_handicap end,
                  'hcp_mode', p.hcp_mode, 'handicap_index', p.handicap_index, 'is_me', p.login_email = lower(auth.jwt() ->> 'email')) order by p.id), '[]')
               from public.participants p where p.city_id = p_city
                 and (staff or not (vis = 'hidden' or (vis = 'final' and st <> 'completed')) or p.id = any(coalesce(mine,'{}')))),
    'scores', (select coalesce(json_agg(json_build_array(hs.participant_id, hs.round, hs.hole, hs.strokes)), '[]')
               from public.hole_scores hs join public.participants p on p.id = hs.participant_id where p.city_id = p_city
                 and (staff or not (vis = 'hidden' or (vis = 'final' and st <> 'completed')) or p.id = any(coalesce(mine,'{}')))),
    'verified', (select coalesce(json_agg(json_build_array(k.participant_id, k.round, coalesce(k.signed_name, k.checked_by), k.checked_at)), '[]')
               from public.card_checks k join public.participants p on p.id = k.participant_id where p.city_id = p_city and k.status in ('verified','corrected')
                 and (staff or p.id = any(coalesce(mine,'{}')))));
end $function$;
create or replace function public.leaderboard_v2(p_city smallint)
 returns table(participant_id bigint, full_name text, home_club text, handicap integer, thru integer, total_holes integer, gross integer, to_par integer, net integer, net_to_par integer, is_me boolean)
 language plpgsql stable security definer set search_path to '' as $function$
declare meth text; hc_n int; rd int;
begin
  if not (public.is_staff() or p_city in (select public.my_city_ids())) then raise exception 'not allowed'; end if;
  select handicap_method, holes_count, rounds_count into meth, hc_n, rd from public.cities where id = p_city;
  return query
  select p.id, p.full_name, p.home_club,
    (case when meth = 'super36' then s.s36_hcp else coalesce(p.playing_handicap, round(p.handicap_index*125/113)::int) end)::int,
    coalesce(s.n, 0), hc_n * rd, s.gross, s.to_par,
    (case when s.n = hc_n*rd then s.gross - (case when meth='super36' then s.s36_hcp else coalesce(p.playing_handicap, round(p.handicap_index*125/113)::int)*rd end) end)::int,
    (case when s.n is null then null when meth = 'super36' then s.to_par - coalesce(s.s36_hcp, 0)
          else s.to_par - round(coalesce(p.playing_handicap, round(p.handicap_index*125/113)) * s.n::numeric / hc_n)::int end)::int,
    p.login_email = lower(auth.jwt() ->> 'email')
  from public.participants p left join public.card_stats(p_city) s on s.pid = p.id where p.city_id = p_city;
end $function$;

drop policy if exists "read players" on public.participants;
create policy "read players" on public.participants for select
  using ((select public.is_staff()) or login_email = lower(auth.jwt() ->> 'email'));
