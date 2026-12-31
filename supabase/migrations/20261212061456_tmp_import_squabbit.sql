create or replace function public.tmp_import_squabbit(d jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare p jsonb; c jsonb; i int := 0; h int; ph numeric; ns int := 0;
begin
  if not is_staff() then raise exception 'admins only'; end if;
  truncate hole_scores, hcp_scores, scores, card_checks, participants, holes, cities restart identity cascade;
  alter table participants disable trigger participants_identity;
  insert into cities (name,sort_order,start_date,end_date,status,handicap_method,venue,is_final,registration_status,scoring_open,holes_count,rounds_count,tees,format,phase,created_by,days)
  values (d->>'name',1,(d->>'date')::date,(d->>'date')::date,'completed','registered',d->>'venue',false,'closed',false,18,1,d->'tees',d->'format','game','admin@islgolf.app',1);
  for h in 1..18 loop insert into holes (city_id,hole,par,stroke_index,yards) values (1,h,(d->'par'->>(h-1))::int,(d->'si'->>(h-1))::int,'{}'); end loop;
  for p in select * from jsonb_array_elements(d->'players') loop
    i := i + 1; c := d->'cards'->(p->>'name');
    ph := coalesce(nullif(c->>'ph','')::numeric, nullif(p->>'hcp','')::numeric);
    insert into participants (id,city_id,full_name,email,mobile,gender,handicap_index,playing_handicap,hcp_mode,play_day,registered_at)
    values (i,1,p->>'name',p->>'email',p->>'mobile',p->>'gender',nullif(p->>'hcp','')::numeric, case when ph is null then null else greatest(0,round(ph)) end,'set',1,now());
    if c is not null then for h in 1..18 loop
      if nullif(c->'gross'->>(h-1),'') is not null then insert into hole_scores (participant_id,round,hole,strokes) values (i,1,h,(c->'gross'->>(h-1))::int); ns := ns + 1; end if;
    end loop; end if;
  end loop;
  perform setval(pg_get_serial_sequence('participants','id'), i);
  alter table participants enable trigger participants_identity;
  return jsonb_build_object('players', i, 'hole_scores', ns);
end $$;
revoke execute on function public.tmp_import_squabbit(jsonb) from public, anon;
grant execute on function public.tmp_import_squabbit(jsonb) to authenticated;
