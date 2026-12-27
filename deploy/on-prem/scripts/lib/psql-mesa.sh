# Mesa Mode B: two-channel psql over docker exec.
# Source after POSTGRES_PASSWORD and POSTGRES_DB are set.
# Container name is fixed: supabase-db (Mode B compose).
#
# sql_exec   — run SQL; never use its stdout as data (discarded).
# sql_scalar — one trimmed scalar; never feed heredoc/file through this path.
# sql_rows   — a one-column query, one value per line.
#
# The password reaches docker through its environment: arguments are visible in `ps`.
#
# Do not mix: capturing sql_exec stdout as a file list is forbidden.

: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD required}"
: "${POSTGRES_DB:?POSTGRES_DB required}"

MESA_DB_CONTAINER="${MESA_DB_CONTAINER:-supabase-db}"

sql_exec() {
  # Usage: sql_exec                 < file.sql
  #        sql_exec -f -            < stream
  #        args are passed to psql (e.g. -f /path is NOT used — host paths differ).
  PGPASSWORD="$POSTGRES_PASSWORD" docker exec -i -e PGPASSWORD "$MESA_DB_CONTAINER" \
    psql -U postgres -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q "$@" >/dev/null
}

sql_exec_file() {
  local host_file="$1"
  if [[ ! -f "$host_file" ]]; then
    echo "ERROR: SQL file not found: ${host_file}" >&2
    return 1
  fi
  PGPASSWORD="$POSTGRES_PASSWORD" docker exec -i -e PGPASSWORD "$MESA_DB_CONTAINER" \
    psql -U postgres -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q <"$host_file" >/dev/null
}

# One transaction for migration SQL + ledger stamp (psql -1). Prevents partial
# commits where SQL succeeded but mesa_schema_migrations was not updated (D2).
sql_exec_migration_tx() {
  local host_file="$1"
  local escaped_name="$2"
  if [[ ! -f "$host_file" ]]; then
    echo "ERROR: SQL file not found: ${host_file}" >&2
    return 1
  fi
  {
    cat "$host_file"
    printf "\nINSERT INTO public.mesa_schema_migrations (filename) VALUES ('%s') ON CONFLICT DO NOTHING;\n" "$escaped_name"
  } | PGPASSWORD="$POSTGRES_PASSWORD" docker exec -i -e PGPASSWORD "$MESA_DB_CONTAINER" \
    psql -U postgres -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -1 -q >/dev/null
}

# Read-only report: rows as `col|col|…` lines on stdout (for showing to the operator).
sql_report_file() {
  local host_file="$1"
  if [[ ! -f "$host_file" ]]; then
    echo "ERROR: SQL file not found: ${host_file}" >&2
    return 1
  fi
  PGPASSWORD="$POSTGRES_PASSWORD" docker exec -i -e PGPASSWORD "$MESA_DB_CONTAINER" \
    psql -U postgres -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -tA -F '|' <"$host_file"
}

sql_scalar() {
  local query="$1"
  # No -i: attached empty stdin breaks -tAc batches on some Docker setups.
  PGPASSWORD="$POSTGRES_PASSWORD" docker exec -e PGPASSWORD "$MESA_DB_CONTAINER" \
    psql -U postgres -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -tAc "$query" \
    | tr -d '[:space:]'
}

sql_rows() {
  PGPASSWORD="$POSTGRES_PASSWORD" docker exec -e PGPASSWORD "$MESA_DB_CONTAINER" \
    psql -U postgres -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -tAc "$1"
}
