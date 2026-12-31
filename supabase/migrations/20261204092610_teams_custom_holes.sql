alter table public.participants add column if not exists team text;
alter table public.cities drop constraint if exists cities_holes_count_check; alter table public.cities add constraint cities_holes_count_check check (holes_count between 1 and 54);
alter table public.cities drop constraint if exists cities_rounds_count_check; alter table public.cities add constraint cities_rounds_count_check check (rounds_count between 1 and 20);
alter table public.holes drop constraint if exists holes_hole_check; alter table public.holes add constraint holes_hole_check check (hole between 1 and 54);
alter table public.holes drop constraint if exists holes_stroke_index_check; alter table public.holes add constraint holes_stroke_index_check check (stroke_index between 1 and 54);
alter table public.hole_scores drop constraint if exists hole_scores_hole_check; alter table public.hole_scores add constraint hole_scores_hole_check check (hole between 1 and 54);
alter table public.hole_scores drop constraint if exists hole_scores_round_check; alter table public.hole_scores add constraint hole_scores_round_check check (round between 1 and 20);
alter table public.hcp_scores drop constraint if exists hcp_scores_hole_check; alter table public.hcp_scores add constraint hcp_scores_hole_check check (hole between 1 and 54);
-- may I write this card? own card, or my team's shared card (captain = lowest id in the team) for one-ball formats
create or replace function public.my_card_ids() returns setof bigint language sql stable security definer set search_path='' as $$
  select p.id from public.participants p where lower(p.email) = lower(auth.jwt() ->> 'email')
  union
  select t.id from public.participants me join public.participants t on t.city_id = me.city_id and t.team is not null and t.team = me.team
   join public.cities c on c.id = me.city_id
  where lower(me.email) = lower(auth.jwt() ->> 'email') and coalesce(c.format->>'team_format','none') in ('scramble','ambrose','foursomes','greensomes','chapman'); $$;
create or replace function public.can_score(pid bigint) returns boolean language sql stable security definer set search_path='' as $$
  select pid in (select public.my_card_ids()) and exists (select 1 from public.participants p join public.cities c on c.id = p.city_id where p.id = pid and c.scoring_open and c.phase = 'game'); $$;
create or replace function public.can_score_hole(pid bigint, r smallint, h smallint) returns boolean language sql stable security definer set search_path='' as $$
  select pid in (select public.my_card_ids()) and exists (select 1 from public.participants p join public.cities c on c.id = p.city_id
   where p.id = pid and c.scoring_open and c.phase = 'game' and r between 1 and c.rounds_count and h between 1 and c.holes_count); $$;
drop policy if exists "players read own card" on public.hole_scores;
create policy "players read own card" on public.hole_scores for select to authenticated using (participant_id in (select public.my_card_ids()));
create or replace function public.event_cards(p_city smallint) returns json language plpgsql stable security definer set search_path='' as $$
declare staff boolean := public.is_staff(); vis text; st text; mine bigint[];
begin
  select coalesce(format->>'lb_visibility','live'), status into vis, st from public.cities where id = p_city;
  select array_agg(x) into mine from public.my_card_ids() x;
  if not staff and not (p_city in (select public.my_city_ids())) then raise exception 'not allowed'; end if;
  return json_build_object('restricted', not staff and (vis = 'hidden' or (vis = 'final' and st <> 'completed')),
    'players', (select coalesce(json_agg(json_build_object('id',p.id,'full_name',p.full_name,'home_club',p.home_club,'team',p.team,
                  'playing_handicap', case when p.hcp_mode = 'super36' then p.s36_handicap else p.playing_handicap end,
                  'hcp_mode', p.hcp_mode, 'handicap_index', p.handicap_index, 'is_me', lower(p.email) = lower(auth.jwt() ->> 'email')) order by p.id), '[]')
               from public.participants p where p.city_id = p_city
                 and (staff or not (vis = 'hidden' or (vis = 'final' and st <> 'completed')) or p.id = any(coalesce(mine,'{}')))),
    'scores', (select coalesce(json_agg(json_build_array(hs.participant_id, hs.round, hs.hole, hs.strokes)), '[]')
               from public.hole_scores hs join public.participants p on p.id = hs.participant_id where p.city_id = p_city
                 and (staff or not (vis = 'hidden' or (vis = 'final' and st <> 'completed')) or p.id = any(coalesce(mine,'{}')))));
end $$;
revoke execute on all functions in schema public from anon;
