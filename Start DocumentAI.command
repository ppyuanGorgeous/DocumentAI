#!/bin/sh
cd "$(dirname "$0")" || exit 1
sh scripts/local.sh up
printf '\nPress Return to close this window.\n'
read -r unused
