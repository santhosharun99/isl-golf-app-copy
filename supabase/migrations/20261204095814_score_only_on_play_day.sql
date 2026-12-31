create or replace function public.my_day_ok(pid bigint) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select c.days <= 1 or (now() at time zone 'Asia/Kolkata')::date = c.start_date + (p.play_day - 1)
    from public.participants p join public.cities c on c.id = p.city_id where p.id = pid), false); $$;
create or replace function public.can_score(pid bigint) returns boolean language sql stable security definer set search_path='' as $$
  select pid in (select public.my_card_ids()) and public.my_day_ok(pid) and exists (select 1 from public.participants p join public.cities c on c.id = p.city_id where p.id = pid and c.scoring_open and c.phase = 'game'); $$;
create or replace function public.can_score_hole(pid bigint, r smallint, h smallint) returns boolean language sql stable security definer set search_path='' as $$
  select pid in (select public.my_card_ids()) and public.my_day_ok(pid) and exists (select 1 from public.participants p join public.cities c on c.id = p.city_id
   where p.id = pid and c.scoring_open and c.phase = 'game' and r between 1 and c.rounds_count and h between 1 and c.holes_count); $$;
revoke execute on function public.my_day_ok(bigint) from public, anon;
