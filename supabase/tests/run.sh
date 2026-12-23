#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
bin=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGDATABASE PGUSER PGHOST PGPORT
root=$(mktemp -d /tmp/scopeswap.XXXXXXXX)
cleanup() {
  if [[ -f "$root/data/postmaster.pid" ]]; then
    "$bin/pg_ctl" -D "$root/data" -m immediate -w stop >/dev/null || exit 1
  fi
  rm -rf -- "$root"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
"$bin/initdb" -U postgres -D "$root/data" -A trust --no-locale -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$root/data" -l "$root/server.log" -o "-c listen_addresses='' -k $root -p 5432" -w start >/dev/null ||
  { cat "$root/server.log"; exit 1; }
"$bin/psql" -X -q -v ON_ERROR_STOP=1 -h "$root" -p 5432 -U postgres -d postgres \
  -f bootstrap.sql $(printf -- '-f %s ' ../migrations/*.sql) -f assertions.sql
