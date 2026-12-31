alter table public.cities add column if not exists days smallint not null default 1 check (days between 1 and 30);
update public.cities set days = greatest(1, least(30, end_date - start_date + 1));
alter table public.participants add column if not exists play_day smallint not null default 1 check (play_day between 1 and 30);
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
                 and (staff or not (vis = 'hidden' or (vis = 'final' and st <> 'completed')) or p.id = any(coalesce(mine,'{}')))));
end $$;
revoke execute on function public.event_cards(smallint) from public, anon;
