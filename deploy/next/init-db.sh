#!/bin/sh
set -eu
case "$POSTGRES_DB" in ctnext_dev|ctnext_test) ;; *) exit 1 ;; esac
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v dbname="$POSTGRES_DB" -v owner="${POSTGRES_DB}_owner" -v app="${POSTGRES_DB}_app" <<'SQL'
\getenv owner_pass CTNEXT_MIGRATION_PASSWORD
\getenv app_pass CTNEXT_APP_PASSWORD
CREATE ROLE :"owner" LOGIN PASSWORD :'owner_pass';
CREATE ROLE :"app" LOGIN PASSWORD :'app_pass';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CREATE, CONNECT ON DATABASE :"dbname" TO :"owner";
GRANT USAGE, CREATE ON SCHEMA public TO :"owner";
GRANT CONNECT ON DATABASE :"dbname" TO :"app";
GRANT USAGE ON SCHEMA public TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO :"app";
SQL
