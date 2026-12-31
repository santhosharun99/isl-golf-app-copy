-- The live database has this column, but no live migration recorded it. Added here so the copy matches.
alter table public.participants add column age smallint constraint participants_age_check check (age >= 5 and age <= 110);
