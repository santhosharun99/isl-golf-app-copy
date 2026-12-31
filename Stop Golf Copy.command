#!/bin/bash
# Stops the copy. Its data is kept for next time.
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin" SUPABASE_TELEMETRY_DISABLED=1
[ -f .tools/web.pid ] && ps -p "$(cat .tools/web.pid)" -o command= | grep -q "serve.py" && kill "$(cat .tools/web.pid)"
rm -f .tools/web.pid
.tools/supabase stop && echo "Stopped. Data kept."
