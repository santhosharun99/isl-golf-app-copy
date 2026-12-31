-- The live database no longer has this one-off import helper, but no live migration recorded its removal.
drop function if exists public.tmp_import_squabbit(jsonb);
