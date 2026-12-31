create or replace function public.sync_score() returns trigger language plpgsql security definer set search_path='' as $$
declare v_pid bigint := coalesce(new.participant_id, old.participant_id); c record; s record; hc int; tot int; pa int; bi int; ea int; base int; f jsonb;
begin
  select ci.id, ci.handicap_method, ci.holes_count, ci.rounds_count, ci.format, p.playing_handicap, p.handicap_index, p.hcp_mode, p.s36_handicap into c
  from public.participants p join public.cities ci on ci.id = p.city_id where p.id = v_pid;
  if c.id is null then return null; end if;
  f := coalesce(c.format, '{}');
  select cs.* into s from public.card_stats(c.id::smallint) cs where cs.pid = v_pid;
  tot := c.holes_count * c.rounds_count;
  if s.pid is null or s.n < tot then delete from public.scores where participant_id = v_pid; return null; end if;
  select count(*) filter (where hs.strokes = h.par), count(*) filter (where hs.strokes = h.par-1), count(*) filter (where hs.strokes <= h.par-2) into pa, bi, ea
  from public.hole_scores hs join public.holes h on h.city_id = c.id and h.hole = hs.hole where hs.participant_id = v_pid and hs.hole <= c.holes_count;
  if coalesce(f->>'handicap','admin') = 'none' or coalesce(f->>'basis','net') = 'gross' then hc := 0;
  elsif c.handicap_method = 'super36' or f->>'handicap' = 'system36' then hc := coalesce(s.s36_hcp, 0);
  else
    base := case when c.hcp_mode = 'super36' then c.s36_handicap else coalesce(c.playing_handicap, round(c.handicap_index*125/113)::int) end;
    hc := round(round(coalesce(base,0) * c.holes_count / 18.0) * coalesce((f->>'allowance')::numeric, 100) / 100);
    hc := least(hc, round(coalesce((f->>'hcp_max')::numeric, 36) * c.holes_count / 18.0)::int) * c.rounds_count;
  end if;
  insert into public.scores (participant_id, city_id, gross, pars, birdies, eagles, handicap_applied, net, updated_at)
  values (v_pid, c.id, s.gross, pa, bi, ea, hc, s.gross - hc, now())
  on conflict (participant_id) do update set gross = excluded.gross, pars = excluded.pars, birdies = excluded.birdies,
    eagles = excluded.eagles, handicap_applied = excluded.handicap_applied, net = excluded.net, updated_at = now();
  return null;
end $$;
revoke execute on function public.sync_score() from authenticated;
update public.hole_scores set strokes = strokes where hole = 1;
