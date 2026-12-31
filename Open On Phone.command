#!/bin/bash
# Lets a phone on the same Wi-Fi open the LOCAL COPY, through a link with a secret code. Off again when this window closes.
cd "$(dirname "$0")" || exit 1
if ! curl -fs http://127.0.0.1:8080/config.js 2>/dev/null | grep -q "127.0.0.1:54321" || ! curl -s -o /dev/null http://127.0.0.1:54321/rest/v1/; then
  bash "./Start Golf Copy.command" --no-open || exit 1
fi
python3 -B phone.py; [ $? = 0 ] || { [ -t 0 ] && read -r -p "Press Enter to close."; }
