insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scorecards','scorecards',false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

-- a tournament's card photos may be deleted only once it is completed and every card (each player, each round) is verified
create or replace function public.card_photos_purgeable(cid int) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cities where id = cid and status = 'completed')
     and not exists (
       select 1 from participants p cross join generate_series(1, greatest(1, coalesce((select rounds_count from cities where id = cid),1))) r
       where p.city_id = cid
         and not exists (select 1 from card_checks k where k.participant_id = p.id and k.round = r and k.status in ('verified','corrected')))
     and exists (select 1 from participants where city_id = cid) $$;

create or replace function public.storage_usage() returns jsonb language plpgsql stable security definer set search_path = public, storage as $$
begin
  if not is_staff() then raise exception 'Only admins'; end if;
  return jsonb_build_object(
    'bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects),0),
    'files', (select count(*) from storage.objects),
    'limit', 1073741824,
    'cities', coalesce((select jsonb_agg(jsonb_build_object('city_id', cid, 'files', n, 'bytes', b, 'purgeable', card_photos_purgeable(cid)))
       from (select (split_part(name,'/',1))::int cid, count(*) n, sum((metadata->>'size')::bigint) b
             from storage.objects where bucket_id = 'scorecards' and split_part(name,'/',1) ~ '^\d+$' group by 1) x), '[]'::jsonb));
end $$;
revoke execute on function public.storage_usage() from public, anon;
revoke execute on function public.card_photos_purgeable(int) from public, anon;
grant execute on function public.storage_usage() to authenticated;
grant execute on function public.card_photos_purgeable(int) to authenticated;

drop policy if exists "staff read scorecards" on storage.objects;
drop policy if exists "staff add scorecards" on storage.objects;
drop policy if exists "staff delete finished scorecards" on storage.objects;
create policy "staff read scorecards" on storage.objects for select to authenticated using (bucket_id = 'scorecards' and public.is_staff());
create policy "staff add scorecards" on storage.objects for insert to authenticated with check (bucket_id = 'scorecards' and public.is_staff());
create policy "staff delete finished scorecards" on storage.objects for delete to authenticated
  using (bucket_id = 'scorecards' and public.is_staff() and split_part(name,'/',1) ~ '^\d+$' and public.card_photos_purgeable(split_part(name,'/',1)::int));
