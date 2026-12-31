create table if not exists public.tee_groups (
  id bigint generated always as identity primary key,
  city_id int not null references cities(id) on delete cascade,
  day smallint not null default 1,
  round smallint not null default 1,
  group_no smallint not null,
  start_time time,
  start_hole smallint not null default 1,
  members bigint[] not null default '{}',
  note text,
  created_at timestamptz default now()
);
create index if not exists tee_groups_city on tee_groups(city_id, day, round);
alter table tee_groups enable row level security;
drop policy if exists "staff manage tee groups" on tee_groups;
create policy "staff manage tee groups" on tee_groups for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on tee_groups from anon;
