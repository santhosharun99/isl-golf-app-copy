create or replace function public.sync_s36() returns trigger language plpgsql security definer set search_path='' as $$
declare v_pid bigint := coalesce(new.participant_id, old.participant_id); c record; n int; played int; pts int; base int; t jsonb; m text;
  ph int[]; k int; got int; over int; g numeric; par int; gross int; halves int; adj int; ded int; worst int[]; hcp int; i int; nh int;
begin
  select ci.id, ci.holes_count, ci.format into c from public.participants p join public.cities ci on ci.id = p.city_id where p.id = v_pid;
  n := c.holes_count; m := coalesce(c.format->>'hcp_round', 's36');
  select count(*) into played from public.hcp_scores hs where hs.participant_id = v_pid and hs.hole <= n;
  if played < n then update public.participants set s36_handicap = null where id = v_pid; return null; end if;
  if m in ('s36','stableford36') then
    t := case when m = 's36' then '{"albatross":2,"eagle":2,"birdie":2,"par":2,"bogey":1,"double":0}'::jsonb || coalesce(c.format->'s36', '{}'::jsonb)
              else '{"albatross":5,"eagle":4,"birdie":3,"par":2,"bogey":1,"double":0}'::jsonb end;
    base := round(coalesce((c.format->>'s36_base')::numeric, 36) * n / 18.0);
    select coalesce(sum(case when hs.strokes - h.par <= -3 then (t->>'albatross')::int when hs.strokes - h.par = -2 then (t->>'eagle')::int
        when hs.strokes - h.par = -1 then (t->>'birdie')::int when hs.strokes - h.par = 0 then (t->>'par')::int
        when hs.strokes - h.par = 1 then (t->>'bogey')::int else (t->>'double')::int end), 0) into pts
    from public.hcp_scores hs join public.holes h on h.city_id = c.id and h.hole = hs.hole where hs.participant_id = v_pid and hs.hole <= n;
    hcp := greatest(0, base - pts);
  elsif m = 'peoria' then
    select array_agg(x::int) into ph from jsonb_array_elements_text(coalesce(c.format->'peoria_holes','[]')) x;
    k := coalesce(array_length(ph,1),0);
    if k = 0 then hcp := null; else
      select coalesce(sum(least(greatest(hs.strokes - h.par,0),2)),0) into over from public.hcp_scores hs join public.holes h on h.city_id = c.id and h.hole = hs.hole
       where hs.participant_id = v_pid and hs.hole = any(ph);
      hcp := greatest(0, round(over * n::numeric / k * 0.8)); end if;
  else -- callaway
    select sum(h.par) into par from public.holes h where h.city_id = c.id and h.hole <= n;
    select sum(least(hs.strokes, 2*h.par)) into g from public.hcp_scores hs join public.holes h on h.city_id = c.id and h.hole = hs.hole where hs.participant_id = v_pid and hs.hole <= n;
    gross := round(g * 18.0 / n) - round(par * 18.0 / n - 72);
    halves := case when gross <= 72 then 0 when gross <= 75 then 1 else 1 + greatest(0, ceil((gross - 75) / 5.0)::int) end;
    adj := case when gross <= 72 then 0 when gross <= 75 then gross - 74 else ((gross - 76) % 5) - 2 end;
    nh := case when n = 18 then 17 else n + 1 end;
    select array_agg(v order by v desc) into worst from (select least(hs.strokes, 2*h.par) v from public.hcp_scores hs join public.holes h on h.city_id = c.id and h.hole = hs.hole
      where hs.participant_id = v_pid and hs.hole < nh) q;
    ded := 0; i := 1;
    while i <= halves / 2 loop ded := ded + coalesce(worst[i],0); i := i + 1; end loop;
    if halves % 2 = 1 then ded := ded + ceil(coalesce(worst[i],0) / 2.0)::int; end if;
    hcp := greatest(0, round((ded + adj) * n / 18.0));
  end if;
  update public.participants set s36_handicap = hcp where id = v_pid;
  return null;
end $$;
