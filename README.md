# ISL Golf App: online copy

A separate copy of the ISL Golf App with its own database. Nothing done here reaches the original app or its database.

- Site: https://santhosharun99.github.io/isl-golf-app-copy/ (admins: `admin.html`)
- Database: its own Supabase project, "ISL Golf App Copy" (`config.js` holds the address and the publishable key)
- Original: `santhosharun99/isl-golf-app`, a different repository and a different database

## Changing the app
- Edit `src.html`, never `app.html`, then run `python3 build.py`.
- Raise the version number in `sw.js` with every change, so phones load the new files.
- Put database changes in new files in `supabase/migrations/` and apply them to this copy's project only.
- `supabase/functions/` holds the server functions. The card reader needs the secret `NVIDIA_API_KEY` in Supabase.

## Never put in this repository
It is public. No player lists, `supabase/seed.sql`, passwords, `.env` files or secret keys.

`LOCAL-COPY-README.md` explains the pages and how to run everything on one computer.
