#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
root="$PWD/.local/postgres"
data="$root/data"
socket="$root/socket"
mkdir -p "$socket"
# Use this project's peer-authenticated socket only, even if the shell has PG* settings.
postgres_local() {
  env -i PATH="$PATH" HOME="$root" PGHOST="$socket" PGPORT=5432 "$@"
}

case "${1:-}" in
  start)
    version=$(cat .postgres-version)
    if [[ $(postgres --version) != "postgres (PostgreSQL) $version" ]]; then
      echo "Use PostgreSQL $version on PATH." >&2
      exit 1
    fi
    if [[ ! -f "$data/PG_VERSION" ]]; then
      postgres_local initdb -D "$data" --auth-local=peer --auth-host=reject --encoding=UTF8 --locale=C
      printf "\nlisten_addresses = ''\nunix_socket_directories = '%s'\ntimezone = 'Asia/Kolkata'\n" "${socket//\'/\'\'}" >> "$data/postgresql.conf"
    fi
    if ! postgres_local pg_ctl -D "$data" status >/dev/null; then
      postgres_local pg_ctl -D "$data" -l "$root/postgres.log" -w start
    fi
    for name in twiggy twiggy_test; do
      exists=$(postgres_local psql -XAt -d postgres -c "SELECT 1 FROM pg_database WHERE datname = '$name'")
      if [[ "$exists" != 1 ]]; then
        postgres_local createdb "$name"
      fi
    done
    ;;
  stop)
    postgres_local pg_ctl -D "$data" -m fast -w stop
    ;;
  *) exit 2 ;;
esac
