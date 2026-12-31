create or replace function public.card_locked(pid bigint, r smallint) returns boolean language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.card_checks k where k.participant_id = pid and k.round = r and k.status in ('verified','corrected')); $$;
create or replace function public.can_score_hole(pid bigint, r smallint, h smallint) returns boolean language sql stable security definer set search_path='' as $$
  select pid in (select public.my_card_ids()) and public.my_day_ok(pid) and not public.card_locked(pid, r) and exists (select 1 from public.participants p join public.cities c on c.id = p.city_id
   where p.id = pid and c.scoring_open and c.phase = 'game' and r between 1 and c.rounds_count and h between 1 and c.holes_count); $$;
drop policy if exists "players edit own card" on public.hole_scores;
create policy "players edit own card" on public.hole_scores for update to authenticated using ((select public.can_score_hole(participant_id, round, hole))) with check ((select public.can_score_hole(participant_id, round, hole)));
drop policy if exists "players clear own hole" on public.hole_scores;
create policy "players clear own hole" on public.hole_scores for delete to authenticated using ((select public.can_score_hole(participant_id, round, hole)));
create or replace function public.event_cards(p_city smallint) returns json language plpgsql stable security definer set search_path='' as $$
declare staff boolean := public.is_staff(); vis text; st text; mine bigint[];
begin
  select coalesce(format->>'lb_visibility','live'), status into vis, st from public.cities where id = p_city;
  select array_agg(x) into mine from public.my_card_ids() x;
  if not staff and not (p_city in (select public.my_city_ids())) then raise exception 'not allowed'; end if;
  return json_build_object('restricted', not staff and (vis = 'hidden' or (vis = 'final' and st <> 'completed')),
    'players', (select coalesce(json_agg(json_build_object('id',p.id,'full_name',p.full_name,'home_club',p.home_club,'team',p.team,'play_day',p.play_day,
                  'playing_handicap', case when p.hcp_mode = 'super36' then p.s36_handicap else p.playing_handicap end,
                  'hcp_mode', p.hcp_mode, 'handicap_index', p.handicap_index, 'is_me', lower(p.email) = lower(auth.jwt() ->> 'email')) order by p.id), '[]')
               from public.participants p where p.city_id = p_city
                 and (staff or not (vis = 'hidden' or (vis = 'final' and st <> 'completed')) or p.id = any(coalesce(mine,'{}')))),
    'scores', (select coalesce(json_agg(json_build_array(hs.participant_id, hs.round, hs.hole, hs.strokes)), '[]')
               from public.hole_scores hs join public.participants p on p.id = hs.participant_id where p.city_id = p_city
                 and (staff or not (vis = 'hidden' or (vis = 'final' and st <> 'completed')) or p.id = any(coalesce(mine,'{}')))),
    'verified', (select coalesce(json_agg(json_build_array(k.participant_id, k.round, coalesce(k.signed_name, k.checked_by), k.checked_at)), '[]')
               from public.card_checks k join public.participants p on p.id = k.participant_id where p.city_id = p_city and k.status in ('verified','corrected')
                 and (staff or p.id = any(coalesce(mine,'{}')))));
end $$;
revoke execute on function public.card_locked(bigint, smallint) from public, anon;
revoke execute on function public.event_cards(smallint) from public, anon;
