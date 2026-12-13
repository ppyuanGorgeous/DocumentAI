#!/bin/sh
cd "$(dirname "$0")" || exit 1
sh scripts/local.sh stop
printf '\nPress Return to close this window.\n'
read -r unused
