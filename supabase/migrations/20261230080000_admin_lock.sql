-- Admin rights and player logins can never be the same login.
-- 1. The admin list names one exact login (its id), not only an email address.
-- 2. A player's login cannot be put in the admin list, and an admin's login cannot be entered as a player.
-- 3. is_staff() checks all of it again on every request, so a wrong row alone gives nobody admin rights.
-- An admin who also plays gets a separate User ID as a player.

do $$ begin
  if exists (select 1 from public.staff s join public.participants p on p.login_email = lower(trim(s.email))) then
    raise exception 'An admin is entered as a player with the same login. Give that player entry its own User ID first, then run this again.'; end if;
end $$;

alter table public.staff add column if not exists user_id uuid;
update public.staff s set user_id = u.id from auth.users u where lower(u.email) = lower(trim(s.email));
comment on column public.staff.user_id is 'The one login that has these admin rights';

create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s
    where s.user_id = auth.uid() and lower(s.email) = lower(auth.jwt() ->> 'email')
      and lower(s.email) not like '%@players.islgolf.app'
      and not exists (select 1 from public.participants p where p.login_email = lower(s.email))); $$;

create or replace function public.staff_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.email := lower(trim(new.email));
  if new.email like '%@players.islgolf.app' or exists (select 1 from public.participants p where p.login_email = new.email) then
    raise exception 'This is a player''s login. It cannot become an admin.'; end if;
  select u.id into new.user_id from auth.users u where lower(u.email) = new.email;
  if new.user_id is null then raise exception 'Make the login of this admin first, then add it to the admin list.'; end if;
  return new;
end $$;
drop trigger if exists staff_guard on public.staff;
create trigger staff_guard before insert or update on public.staff for each row execute function public.staff_guard();

create or replace function public.participants_not_admin() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.staff s where lower(s.email) = public.login_email_of(new.login_id, new.email)) then
    raise exception 'This is the login of an admin. Give this player a different User ID.'; end if;
  return new;
end $$;
drop trigger if exists participants_not_admin on public.participants;
create trigger participants_not_admin before insert or update of login_id, email on public.participants for each row execute function public.participants_not_admin();
revoke all on function public.staff_guard(), public.participants_not_admin() from public, anon, authenticated;

-- Nobody who signs in through the app can change the admin list, admins included. (Row security already refused it; now the permission is gone too.)
revoke all on public.staff from anon, authenticated;
grant select on public.staff to authenticated;
