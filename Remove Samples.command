#!/bin/bash
# Removes the sample events, players and pictures again. Your own events stay.
bash "$(dirname "$0")/samples/samples.sh" remove; [ -t 0 ] && { echo; read -r -p "Press Enter to close."; }
