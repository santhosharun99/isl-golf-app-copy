-- Handicaps for "calculated" players now come from their own game card; there is no separate handicap round.
-- Applies to every tournament that isn't completed. Completed ones (IGC Bhopal) keep their original scoring unchanged.
update public.cities
   set format = coalesce(format, '{}'::jsonb) || '{"hcp_from_game": true}'::jsonb,
       phase = 'game'
 where status <> 'completed';
