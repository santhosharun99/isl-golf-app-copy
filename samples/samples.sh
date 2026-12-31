#!/bin/bash
# Adds or removes the three SAMPLE events in the LOCAL COPY. Usage: samples.sh add | remove
# It touches only what it made itself: the events named below, the logins sample-1 to sample-12 and their pictures.
cd "$(dirname "$0")/.." || exit 1
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin" DO_NOT_TRACK=1 SUPABASE_TELEMETRY_DISABLED=1
API=http://127.0.0.1:54321; DB=supabase_db_isl-golf-local
fail(){ echo; echo "PROBLEM: $1"; [ -t 0 ] && read -r -p "Press Enter to close."; exit 1; }
curl -s -o /dev/null http://127.0.0.1:54321/rest/v1/ || fail "The golf app copy is not running. Double-click Start Golf Copy first, then try this again."
KEY=$(.tools/supabase status -o env 2>/dev/null | sed -n 's/^SERVICE_ROLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p'); [ -n "$KEY" ] || fail "The copy's database did not answer. Double-click Start Golf Copy, then try again."
sql(){ docker exec -i "$DB" psql -U postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
NAMES="'Sample Open, Kodaikanal','Sample Masters, Shillong','Sample Cup, Ooty'"

remove(){
  sql -c "select o.name from storage.objects o join public.cities c on o.name like c.id||'/%' where o.bucket_id='event-media' and c.name in ($NAMES)" | while read -r f; do
    curl -fsS -o /dev/null -X DELETE "$API/storage/v1/object/event-media/$f" -H "Authorization: Bearer $KEY" -H "apikey: $KEY" </dev/null || echo "Could not remove the picture $f"; done
  sql -c "begin; delete from public.cities where name in ($NAMES); delete from auth.users where email ~ '^sample-[0-9]+@players\.islgolf\.app$'; commit;" || fail "The sample events could not be removed."
}
put(){ curl -fsS -o /dev/null -X POST "$API/storage/v1/object/event-media/$2" -H "Authorization: Bearer $KEY" -H "apikey: $KEY" -H "Content-Type: $3" -H "cache-control: max-age=31536000" --data-binary @"samples/$1" || fail "A sample picture could not be added: $1"; }

if [ "$1" = remove ]; then remove; echo; echo "The sample events, sample players and sample pictures are gone. Everything else is as it was."; exit 0; fi
[ "$1" = add ] || fail "Use: samples.sh add, or samples.sh remove"

echo "Adding the sample events..."; remove
PASS="golf$(( (RANDOM * 32768 + RANDOM) % 900000 + 100000 ))"
sql -v pass="$PASS" < samples/samples.sql >/dev/null || fail "The sample events could not be added."
for id in $(sql -c "select id from public.cities where name in ($NAMES) order by id"); do
  for l in aurum northpeak kaveri tanpura tamarind; do put "$l.png" "$id/$l.png" image/png; done
  for f in flyer-motors flyer-water photo-1 photo-2 photo-3 photo-4; do put "$f.jpg" "$id/$f.jpg" image/jpeg; done
done
echo; echo "Done. Refresh the app: http://127.0.0.1:8080/index.html"
echo; echo "To see the scorecard and leaderboard, sign in as a player:"
echo "    User ID:   sample-1"; echo "    Password:  $PASS"
echo; echo "Run this again on another day to move the samples to that day. The password changes each time."
