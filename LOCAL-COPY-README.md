# ISL Golf App: local copy

A separate copy of the app and its whole database, taken from the live system on 29 Dec 2026, 10:49 pm IST.
It talks only to the database on this computer. Nothing done here reaches the live app.

- **Start:** double-click `Start Golf Copy.command`. Needs Docker and internet. The first start downloads a few GB.
- **Open:** http://127.0.0.1:8080/ (public home page). Players sign in from there. Admins sign in at http://127.0.0.1:8080/admin.html (no page links to it; bookmark it). The logins are the same as in the live app.
- **Stop:** double-click `Stop Golf Copy.command`. Data is kept.
- **Back to the original snapshot:** run `.tools/supabase stop --no-backup` in this folder, then start again. This erases changes made in the copy's database.

## New pages (30 Dec 2026)
- Public, no sign-in: home, event page, registration, watch and photos (`index.html`).
- Watch in the menu shows the videos of all live events to everyone. For a signed-in player, their own live event is on top, marked "Your event".
- Players: scorecard, leaderboard, finished round (`play.html`), clubhouse TV (`tv.html?event=ID`).
- Admin (`app.html`): all events, event details, registrations, sponsors, sponsor places, watch and photos, next to the existing pages.
- Who is an admin is decided by the database, not by the page used (`staff` table, `is_staff()`, migration 20261230080000). A player's login can never be an admin, and an admin's login cannot be entered as a player; an admin who plays gets a separate User ID. New admins are added only by hand: make the login in Supabase first, then add its email to `staff`.
- Before signing in, a visitor sees only events, registration, Watch, the golf game and Sign in. Scorecard, Leaderboard and results appear after signing in.
- Golf game, Pocket Fairway (`game.html` and the `game/` folder): open to everyone. The score lasts only while someone keeps playing; nothing is stored or sent. `serve.py` refuses .json files, so the game's data files end in .js. The golfer, swing, trees and water are our own work. The drawing library (three.js) keeps its licence notice at the top of `game/three.bundle.js`; do not remove it.
- `Open On Phone.command` lets a phone on the same Wi-Fi open this copy through a link with a new secret code each time (`phone.py`). It listens on the Wi-Fi address only, refuses the database master keys, and switches off after 3 hours or when its window closes. The traffic is not encrypted, so use it on a home or office Wi-Fi, not a public one.
- `Add Samples.command` adds three sample events (made-up sponsors and players, photos from Wikimedia Commons credited in their captions, YouTube videos). `Remove Samples.command` takes them away again. Neither touches other events.
- Sponsor logos: a wide logo (1.8 times as wide as high, or more) shows alone and larger, because it already holds the name. A square logo keeps the name beside it.
- Every existing event starts hidden from the home page. In admin, All events, press Show on Home.
- Registrations are a separate table (`registrations`) and never enter the player list by themselves. Admin, Registrations shows them per event and downloads everything people entered as Excel. ISL makes the User IDs and passwords, then imports its own file on Players, as before.
- `Start Golf Copy.command` adds the new database parts by itself. It does not erase anything.
- Overall winner (Course and format): Stableford ranks by points as usual; the admin can choose lowest gross strokes instead.
- `config.js`: CONTACT is the help email or phone number that the pages show.
- Ties: players tied for first share the place and the prize (1, 1, 3). The admin can choose countback or lower handicap under Course and format. Events that already chose countback keep it.
- Tests: `TAG=x node tests/db.test.mjs`, and in `tests/auto/`: player, admin, scoring, tournament-day, safari, sense. They make and remove their own fake events. They need Node, Chrome and puppeteer-core (PPTR=path, CHROME=path).
- For the live system later: apply only the three `20261230...` files, never `db push`, and turn off public sign-up in Supabase Auth settings first.

## Private
`supabase/seed.sql` holds real players' details and scrambled passwords. Never commit, publish or share it. Git ignores it.
Pushing from this folder to the live GitHub repository is switched off.

## Differences from live
- Everyone is signed out: active sessions were not copied.
- AI card reading needs an NVIDIA key in `supabase/functions/.env`. Secrets cannot be read out of the live project.
- Works on this computer only, not on phones.
- Two migrations named `unrecorded_...` record live changes that live's own history had missed.
- Dashboard settings (for example email templates) are defaults here.
- Emails do not leave this computer. They land at http://127.0.0.1:54324

## Changing the app
Edit `src.html`, never `app.html`, then run `python3 build.py`. Put database changes in new files in `supabase/migrations/`.
