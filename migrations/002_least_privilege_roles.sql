DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'herasat_app') THEN
        CREATE ROLE herasat_app WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'herasat_migrator') THEN
        CREATE ROLE herasat_migrator WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION';
    END IF;
END $$;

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

ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_forwardings ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_notifications ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'app_reports_policy' AND tablename = 'reports') THEN
        CREATE POLICY app_reports_policy ON reports USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'app_evidence_policy' AND tablename = 'evidence_files') THEN
        CREATE POLICY app_evidence_policy ON evidence_files USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'app_forwardings_policy' AND tablename = 'report_forwardings') THEN
        CREATE POLICY app_forwardings_policy ON report_forwardings USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'app_messages_policy' AND tablename = 'report_messages') THEN
        CREATE POLICY app_messages_policy ON report_messages USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'app_notifications_policy' AND tablename = 'admin_notifications') THEN
        CREATE POLICY app_notifications_policy ON admin_notifications USING (true) WITH CHECK (true);
    END IF;
END $$;
