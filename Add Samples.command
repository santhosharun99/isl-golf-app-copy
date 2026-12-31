#!/bin/bash
# Adds three sample events with made-up sponsors and players to the LOCAL COPY.
bash "$(dirname "$0")/samples/samples.sh" add; [ -t 0 ] && { echo; read -r -p "Press Enter to close."; }
