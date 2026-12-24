#!/bin/sh
cd "$(dirname "$0")" || exit 1
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null || ! node -e "process.exit(Number(process.versions.node.split('.')[0]) < 20 ? 1 : 0)"; then
  echo "Node.js 20 ou plus est requis. Installe la version LTS gratuite : https://nodejs.org"
  exit 1
fi
exec node server/main.js --open
