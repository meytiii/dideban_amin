#!/bin/sh
set -e

APP_PASSWORD="${HERASAT_APP_DB_PASSWORD:-${POSTGRES_PASSWORD}}"
MIGRATOR_PASSWORD="${HERASAT_MIGRATOR_DB_PASSWORD:-${POSTGRES_PASSWORD}}"

if [ "$HERASAT_DEV_MODE" != "1" ] && [ -z "$HERASAT_APP_DB_PASSWORD" ]; then
    echo "ERROR: HERASAT_APP_DB_PASSWORD must be set in production" >&2
    exit 1
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<EOSQL
DO \$\$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'herasat_app') THEN
        CREATE ROLE herasat_app WITH LOGIN PASSWORD '$APP_PASSWORD';
    ELSE
        ALTER ROLE herasat_app WITH PASSWORD '$APP_PASSWORD';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'herasat_migrator') THEN
        CREATE ROLE herasat_migrator WITH LOGIN PASSWORD '$MIGRATOR_PASSWORD';
    ELSE
        ALTER ROLE herasat_migrator WITH PASSWORD '$MIGRATOR_PASSWORD';
    END IF;
END \$\$;

GRANT CONNECT ON DATABASE herasat_db TO herasat_app, herasat_migrator;
GRANT USAGE ON SCHEMA public TO herasat_app, herasat_migrator;
GRANT ALL PRIVILEGES ON SCHEMA public TO herasat_migrator;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO herasat_migrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO herasat_migrator;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO herasat_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO herasat_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM herasat_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON admin_password_history FROM herasat_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO herasat_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO herasat_app;

DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
        EXECUTE format('ALTER TABLE public.%I OWNER TO herasat_migrator', r.tablename);
    END LOOP;
    FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public' LOOP
        EXECUTE format('ALTER SEQUENCE public.%I OWNER TO herasat_migrator', r.sequence_name);
    END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO herasat_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO herasat_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM herasat_app;
REVOKE UPDATE, DELETE, TRUNCATE ON admin_password_history FROM herasat_app;
EOSQL
