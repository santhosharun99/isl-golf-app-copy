#!/bin/bash
# Starts the LOCAL COPY of the ISL Golf App. Never touches the live app.
# Optional: "./Start Golf Copy.command" --no-open
cd "$(dirname "$0")" || exit 1
export DO_NOT_TRACK=1 SUPABASE_TELEMETRY_DISABLED=1
fail(){ echo; echo "PROBLEM: $1"; [ -t 0 ] && read -r -p "Press Enter to close."; exit 1; }
VER=3.8.0; NET=isl-golf-local-only

# 1. Docker
if ! docker info >/dev/null 2>&1; then
  export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin"
  [ "$(uname)" = Darwin ] && open -a Docker
  echo "Waiting for Docker to start (first time: accept its terms if it asks)..."
  for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker info >/dev/null 2>&1 || fail "Docker did not start. Open Docker yourself, wait until it says it is running, then double-click this again."
fi

# 2. Supabase tool (downloaded once into this folder, checked against the published checksum)
if [ ! -x .tools/supabase ]; then
  echo "Downloading the Supabase tool (once only)..."
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) P=darwin-arm64; H="SiZPq584JZOPQK4NEK0KPlajuaI4xnIyIkGyKK6ZGPs7VPpr2Yy2XSSlRqSSanY+GbLHXQmHpC+hcGzXFQnerw==";;
    Darwin-*)     P=darwin-x64;   H="Q+XOLuaHet83Eleu4HzLlwxfP52FwLf3pGey0zxmNUSgDTj987fflw/52S0CbNpMtnRbACHtkaJ4mb5J3t0YUA==";;
    *)            P=linux-x64;    H="Q2D/0aJbegBa2KYcF683AocbbUX+B3idCBY+ptFdpCM8QMoU7v57iIBJJwWoU2ntYI5bu3TAsS1I5OSX2Yu77Q==";;
  esac
  mkdir -p .tools
  curl -fsSL "https://registry.npmjs.org/@supabase/cli-$P/-/cli-$P-$VER.tgz" -o .tools/cli.tgz || fail "Could not download the Supabase tool. Check the internet connection."
  [ "$(openssl dgst -sha512 -binary .tools/cli.tgz | openssl base64 -A)" = "$H" ] || fail "The download was damaged. Try again."
  tar -xzf .tools/cli.tgz -C .tools --strip-components 2 package/bin || fail "Could not unpack the Supabase tool."
  rm -f .tools/cli.tgz
fi

# 3. Database, logins and server functions, reachable from this computer only
docker network inspect $NET >/dev/null 2>&1 || docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 $NET >/dev/null
echo "Starting the copy's database (the first time downloads a few GB and can take a while)..."
.tools/supabase start --network-id $NET -x studio,logflare,vector,imgproxy,realtime,postgres-meta </dev/null > .tools/start.log 2>&1 \
  || { tail -5 .tools/start.log; fail "The database did not start. The details are in .tools/start.log"; }

# 3b. New database changes (keeps everything already in the copy)
.tools/supabase migration up --local </dev/null >> .tools/start.log 2>&1 || fail "A database change could not be added. The details are in .tools/start.log"

# 4. The app itself
URL=http://127.0.0.1:8080/index.html; CFG=http://127.0.0.1:8080/config.js
if ! curl -fs "$CFG" 2>/dev/null | grep -q "127.0.0.1:54321"; then
  command -v python3 >/dev/null || fail "Python 3 is missing."
  nohup python3 serve.py >/dev/null 2>&1 & echo $! > .tools/web.pid; sleep 2
  curl -fs "$CFG" | grep -q "127.0.0.1:54321" || fail "Port 8080 is used by another program."
fi
echo; echo "The golf app copy is running: $URL"
[ "$1" = "--no-open" ] || { command -v open >/dev/null && open "$URL"; }
exit 0
