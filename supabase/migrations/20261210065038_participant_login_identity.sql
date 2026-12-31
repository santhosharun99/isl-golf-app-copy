create or replace function public.norm_mobile(m text) returns text language sql immutable as $$
  select case when d ~ '^91\d{10}$' then right(d,10) when d ~ '^0\d{10}$' then right(d,10) else nullif(d,'') end
  from (select regexp_replace(coalesce(m,''),'\D','','g') d) x $$;

create or replace function public.participants_identity_check() returns trigger language plpgsql security definer set search_path = public as $$
declare clash record;
begin
  new.email := nullif(lower(trim(new.email)),'');
  new.mobile := norm_mobile(new.mobile);
  if new.email is null then raise exception 'Email is required (it is the player''s login)'; end if;
  if new.mobile is null then raise exception 'Mobile number is required (it is the player''s password)'; end if;
  if length(new.mobile) < 6 then raise exception 'Mobile number % is too short to be a password', new.mobile; end if;
  select full_name, email, mobile into clash from participants
    where id is distinct from new.id and ((lower(email) = new.email and norm_mobile(mobile) is distinct from new.mobile and mobile is not null)
       or (norm_mobile(mobile) = new.mobile and lower(email) is distinct from new.email)) limit 1;
  if found then
    if lower(clash.email) = new.email then raise exception 'Email % is already used by % with a different mobile number', new.email, clash.full_name;
    else raise exception 'Mobile % is already used by % (%)', new.mobile, clash.full_name, clash.email; end if;
  end if;
  if exists (select 1 from participants where id is distinct from new.id and city_id = new.city_id and lower(email) = new.email) then
    raise exception '% is already entered in this tournament', new.email; end if;
  return new;
end $$;

drop trigger if exists participants_identity on participants;
create trigger participants_identity before insert or update of email, mobile, city_id on participants
  for each row execute function participants_identity_check();
revoke execute on function public.participants_identity_check() from public, anon;
