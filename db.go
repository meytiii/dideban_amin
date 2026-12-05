package main

import (
	"context"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	_ "github.com/lib/pq"
)

var DB *sql.DB

func openDatabase(connStr string) *sql.DB {
	if strings.Contains(strings.ToLower(connStr), "sslmode=disable") {
		if os.Getenv("HERASAT_DEV_MODE") != "1" && os.Getenv("HERASAT_DB_ALLOW_INSECURE_LOCAL") != "true" && flag.Lookup("test.v") == nil {
			log.Fatal("FATAL: PostgreSQL sslmode=disable is forbidden in production. Use sslmode=require or set HERASAT_DB_ALLOW_INSECURE_LOCAL=true for local network setups.")
		}
	}
	var err error
	DB, err = sql.Open("postgres", connStr)
	if err != nil {
		log.Fatalf("Failed to open database connection: %v", err)
	}

	DB.SetMaxOpenConns(25)
	DB.SetMaxIdleConns(5)
	DB.SetConnMaxLifetime(5 * time.Minute)
	DB.SetConnMaxIdleTime(2 * time.Minute)

	pingCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err = DB.PingContext(pingCtx); err != nil {
		log.Fatalf("Failed to establish ping connection to PostgreSQL: %v", err)
	}

	log.Println("Successfully initialized native PostgreSQL connection pool.")
	return DB
}

func initDBServices() {
	_ = migrateTrackingCodes(DB)
	bootstrapInitialAdmin(DB)

	if Sessions != nil {
		Sessions.init(DB)
	}
	if Lockouts != nil {
		Lockouts.init(DB)
	}
	if UsedCaptchas != nil {
		UsedCaptchas.init(DB)
	}

	enforceImmutableAuditLogs()

	if err := VerifyWORMTriggers(DB); err != nil {
		log.Fatalf("AFTA WORM Trigger verification failed: %v", err)
	}
	if err := VerifyAppRolePrivileges(DB); err != nil {
		log.Fatalf("Database role privilege verification failed: %v", err)
	}
}

func InitDBServer(connStr string) {
	openDatabase(connStr)
	if err := VerifySchemaCurrent(DB); err != nil {
		log.Fatalf("Database schema is not current: %v. Run `herasat migrate` with HERASAT_MIGRATOR_DB_CONN before starting the server.", err)
	}
	initDBServices()
}

func InitDBMigrate(connStr string) {
	openDatabase(connStr)
	runMigrations()
	if err := VerifySchemaCurrent(DB); err != nil {
		log.Fatalf("Database schema is still not current after migration: %v", err)
	}
}

func requiredMigrationVersions() []int {
	versions := make([]int, 0, len(schemaMigrations()))
	for _, m := range schemaMigrations() {
		versions = append(versions, m.version)
	}
	return versions
}

func missingMigrationVersions(present map[int]bool) []int {
	var missing []int
	for _, v := range requiredMigrationVersions() {
		if !present[v] {
			missing = append(missing, v)
		}
	}
	return missing
}

func VerifySchemaCurrent(db *sql.DB) error {
	present := make(map[int]bool)
	rows, err := db.Query("SELECT version FROM schema_migrations")
	if err != nil {
		return fmt.Errorf("schema_migrations is unreadable: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var v int
		if err := rows.Scan(&v); err == nil {
			present[v] = true
		}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("schema_migrations read failed: %w", err)
	}
	if missing := missingMigrationVersions(present); len(missing) > 0 {
		return fmt.Errorf("missing migration versions %v", missing)
	}
	return nil
}

type schemaMigration struct {
	version int
	name    string
	sql     string
}

func schemaMigrations() []schemaMigration {
	return []schemaMigration{
		{
			version: 1,
			name:    "initial_schema_and_extensions",
			sql:     legacyMigrationSQL,
		},
		{
			version: 2,
			name:    "unique_tracking_hash_index",
			sql: `
				DROP INDEX IF EXISTS idx_reports_tracking_hash;
				CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_tracking_hash ON reports(tracking_code_hash);
			`,
		},
		{
			version: 3,
			name:    "pending_redactions",
			sql: `
				CREATE TABLE IF NOT EXISTS pending_redactions (
					id BIGSERIAL PRIMARY KEY,
					report_id BIGINT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
					requested_by VARCHAR(64) NOT NULL,
					reason TEXT NOT NULL,
					redact_name BOOLEAN NOT NULL DEFAULT FALSE,
					redact_phone BOOLEAN NOT NULL DEFAULT FALSE,
					redact_description BOOLEAN NOT NULL DEFAULT FALSE,
					redact_file_ids BIGINT[] NOT NULL DEFAULT '{}',
					requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
					status VARCHAR(32) NOT NULL DEFAULT 'pending',
					approved_by VARCHAR(64) DEFAULT NULL,
					approved_at TIMESTAMPTZ DEFAULT NULL
				);
				CREATE INDEX IF NOT EXISTS idx_pending_redactions_status ON pending_redactions(status);
				CREATE INDEX IF NOT EXISTS idx_pending_redactions_report ON pending_redactions(report_id);
			`,
		},
	}
}

func runMigrations() {
	if _, err := DB.Exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version INT PRIMARY KEY,
			name VARCHAR(255) NOT NULL,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
	`); err != nil {
		log.Fatalf("Failed to initialize schema_migrations: %v", err)
	}

	for _, m := range schemaMigrations() {
		var exists bool
		err := DB.QueryRow("SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = $1)", m.version).Scan(&exists)
		if err != nil {
			log.Fatalf("Failed to check migration version %d: %v", m.version, err)
		}
		if exists {
			continue
		}

		tx, err := DB.Begin()
		if err != nil {
			log.Fatalf("Failed to begin transaction for migration %d (%s): %v", m.version, m.name, err)
		}

		if _, err := tx.Exec(m.sql); err != nil {
			_ = tx.Rollback()
			log.Fatalf("Migration %d (%s) failed: %v", m.version, m.name, err)
		}

		if _, err := tx.Exec("INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, NOW())", m.version, m.name); err != nil {
			_ = tx.Rollback()
			log.Fatalf("Failed to record migration %d: %v", m.version, err)
		}

		if err := tx.Commit(); err != nil {
			log.Fatalf("Failed to commit migration %d: %v", m.version, err)
		}
		log.Printf("Applied database migration %d: %s", m.version, m.name)
	}
}

const legacyMigrationSQL = `
	DO $$
	BEGIN
		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'priority'
		) THEN
			ALTER TABLE reports ADD COLUMN priority VARCHAR(32) NOT NULL DEFAULT 'normal';
			CREATE INDEX IF NOT EXISTS idx_reports_priority ON reports(priority);
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'internal_notes'
		) THEN
			ALTER TABLE reports ADD COLUMN internal_notes TEXT DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'admin_response'
		) THEN
			ALTER TABLE reports ADD COLUMN admin_response TEXT DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'responded_by'
		) THEN
			ALTER TABLE reports ADD COLUMN responded_by VARCHAR(64) DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'responded_at'
		) THEN
			ALTER TABLE reports ADD COLUMN responded_at TIMESTAMPTZ DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'password_changed_at'
		) THEN
			ALTER TABLE admin_users ADD COLUMN password_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'must_change_password'
		) THEN
			ALTER TABLE admin_users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'updated_at'
		) THEN
			ALTER TABLE admin_users ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'role'
		) THEN
			ALTER TABLE admin_users ADD COLUMN role VARCHAR(32) NOT NULL DEFAULT 'edare_kol';
			UPDATE admin_users SET role = 'superuser' WHERE is_superuser = true;
			UPDATE admin_users SET role = 'edare_kol' WHERE username IN ('admin_herasat', 'admin_personeli');
			UPDATE admin_users SET role = 'navahi_manategh' WHERE username = 'nahie1';
			UPDATE admin_users SET role = 'edare_kol' WHERE role IS NULL OR role = '';
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'read_by'
		) THEN
			ALTER TABLE reports ADD COLUMN read_by VARCHAR(64) DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'has_new_message'
		) THEN
			ALTER TABLE reports ADD COLUMN has_new_message BOOLEAN NOT NULL DEFAULT FALSE;
			CREATE INDEX IF NOT EXISTS idx_reports_has_new_message ON reports(has_new_message);
			CREATE INDEX IF NOT EXISTS idx_reports_updated_at ON reports(updated_at DESC);
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'evidence_files' AND column_name = 'file_name'
		) THEN
			ALTER TABLE evidence_files ADD COLUMN file_name TEXT DEFAULT '';
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'evidence_files' AND column_name = 'file_size'
		) THEN
			ALTER TABLE evidence_files ADD COLUMN file_size BIGINT DEFAULT 0;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'classification'
		) THEN
			ALTER TABLE reports ADD COLUMN classification VARCHAR(32) DEFAULT NULL;
			CREATE INDEX IF NOT EXISTS idx_reports_classification ON reports(classification);
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'classified_by'
		) THEN
			ALTER TABLE reports ADD COLUMN classified_by VARCHAR(64) DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'classified_at'
		) THEN
			ALTER TABLE reports ADD COLUMN classified_at TIMESTAMPTZ DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'totp_secret'
		) THEN
			ALTER TABLE admin_users ADD COLUMN totp_secret TEXT DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'totp_enabled'
		) THEN
			ALTER TABLE admin_users ADD COLUMN totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'totp_enforced'
		) THEN
			ALTER TABLE admin_users ADD COLUMN totp_enforced BOOLEAN NOT NULL DEFAULT FALSE;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_users' AND column_name = 'last_login_at'
		) THEN
			ALTER TABLE admin_users ADD COLUMN last_login_at TIMESTAMPTZ DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'audit_logs' AND column_name = 'prev_hash'
		) THEN
			ALTER TABLE audit_logs ADD COLUMN prev_hash VARCHAR(64) NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000';
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'audit_logs' AND column_name = 'entry_hash'
		) THEN
			ALTER TABLE audit_logs ADD COLUMN entry_hash VARCHAR(64) NOT NULL DEFAULT '';
			CREATE INDEX IF NOT EXISTS idx_audit_logs_entry_hash ON audit_logs(entry_hash);
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'audit_logs' AND column_name = 'detail'
		) THEN
			ALTER TABLE audit_logs ADD COLUMN detail TEXT DEFAULT '';
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'reports' AND column_name = 'tracking_code_hash'
		) THEN
			ALTER TABLE reports ADD COLUMN tracking_code_hash VARCHAR(64) DEFAULT NULL;
			ALTER TABLE reports ALTER COLUMN tracking_code TYPE TEXT;
			ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_tracking_code_key;
			CREATE INDEX IF NOT EXISTS idx_reports_tracking_hash ON reports(tracking_code_hash);
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.tables
			WHERE table_name = 'admin_password_history'
		) THEN
			CREATE TABLE admin_password_history (
				id BIGSERIAL PRIMARY KEY,
				admin_username VARCHAR(64) DEFAULT '',
				user_id BIGINT DEFAULT NULL,
				password_hash TEXT NOT NULL,
				created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			);
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_password_history' AND column_name = 'user_id'
		) THEN
			ALTER TABLE admin_password_history ADD COLUMN user_id BIGINT DEFAULT NULL;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'admin_password_history' AND column_name = 'admin_username'
		) THEN
			ALTER TABLE admin_password_history ADD COLUMN admin_username VARCHAR(64) DEFAULT '';
		END IF;

		ALTER TABLE admin_password_history ALTER COLUMN admin_username DROP NOT NULL;

		UPDATE admin_password_history h
		SET user_id = u.id
		FROM admin_users u
		WHERE h.admin_username = u.username AND h.user_id IS NULL;

		UPDATE admin_password_history h
		SET admin_username = u.username
		FROM admin_users u
		WHERE h.user_id = u.id AND (h.admin_username IS NULL OR h.admin_username = '');
	END $$;

	CREATE TABLE IF NOT EXISTS admin_password_history (
		id BIGSERIAL PRIMARY KEY,
		admin_username VARCHAR(64) DEFAULT '',
		user_id BIGINT DEFAULT NULL,
		password_hash TEXT NOT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);
	CREATE INDEX IF NOT EXISTS idx_pwd_hist_user_created ON admin_password_history(admin_username, created_at DESC);
	CREATE INDEX IF NOT EXISTS idx_pwd_hist_user_id ON admin_password_history(user_id, created_at DESC);

	CREATE TABLE IF NOT EXISTS report_forwardings (
		id BIGSERIAL PRIMARY KEY,
		report_id BIGINT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
		forwarded_by VARCHAR(64) NOT NULL,
		recipient_username VARCHAR(64) NOT NULL,
		forwarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		is_viewed BOOLEAN NOT NULL DEFAULT FALSE,
		viewed_at TIMESTAMPTZ DEFAULT NULL,
		response_text TEXT DEFAULT NULL,
		responded_at TIMESTAMPTZ DEFAULT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);
	ALTER TABLE report_forwardings ADD COLUMN IF NOT EXISTS response_text TEXT DEFAULT NULL;
	ALTER TABLE report_forwardings ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ DEFAULT NULL;
	CREATE INDEX IF NOT EXISTS idx_report_forwardings_report ON report_forwardings(report_id);
	CREATE INDEX IF NOT EXISTS idx_report_forwardings_recipient ON report_forwardings(recipient_username);
	CREATE UNIQUE INDEX IF NOT EXISTS idx_report_forwardings_unique ON report_forwardings(report_id, recipient_username);

	CREATE TABLE IF NOT EXISTS report_messages (
		id BIGSERIAL PRIMARY KEY,
		report_id BIGINT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
		sender_type VARCHAR(16) NOT NULL,
		message_text TEXT NOT NULL,
		admin_username VARCHAR(64) DEFAULT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);
	CREATE INDEX IF NOT EXISTS idx_report_messages_report ON report_messages(report_id);

	CREATE TABLE IF NOT EXISTS admin_notifications (
		id BIGSERIAL PRIMARY KEY,
		notif_type VARCHAR(50) NOT NULL,
		title VARCHAR(255) NOT NULL,
		message TEXT NOT NULL,
		target_report_id BIGINT REFERENCES reports(id) ON DELETE CASCADE,
		target_tracking_code VARCHAR(100),
		recipient_username VARCHAR(64) DEFAULT NULL,
		is_read BOOLEAN NOT NULL DEFAULT FALSE,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);
	ALTER TABLE admin_notifications ADD COLUMN IF NOT EXISTS recipient_username VARCHAR(64) DEFAULT NULL;
	CREATE INDEX IF NOT EXISTS idx_admin_notifs_is_read ON admin_notifications(is_read);
	CREATE INDEX IF NOT EXISTS idx_admin_notifs_created_at ON admin_notifications(created_at);
	CREATE INDEX IF NOT EXISTS idx_admin_notifs_recipient ON admin_notifications(recipient_username);

	CREATE TABLE IF NOT EXISTS admin_report_views (
		id BIGSERIAL PRIMARY KEY,
		admin_username VARCHAR(64) NOT NULL,
		report_id BIGINT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
		viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		last_viewed_message_id BIGINT NOT NULL DEFAULT 0,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		UNIQUE(admin_username, report_id)
	);
	CREATE INDEX IF NOT EXISTS idx_admin_report_views_user ON admin_report_views(admin_username);
	CREATE INDEX IF NOT EXISTS idx_admin_report_views_report ON admin_report_views(report_id);

	INSERT INTO admin_report_views (admin_username, report_id, viewed_at)
	SELECT read_by, id, COALESCE(read_at, NOW())
	FROM reports
	WHERE is_read = true AND read_by IS NOT NULL AND read_by != ''
	ON CONFLICT (admin_username, report_id) DO NOTHING;

	CREATE TABLE IF NOT EXISTS admin_sessions (
		token_hash CHAR(64) PRIMARY KEY,
		username VARCHAR(64) NOT NULL,
		full_name VARCHAR(128) NOT NULL,
		role_title VARCHAR(128) NOT NULL,
		role VARCHAR(32) NOT NULL,
		is_superuser BOOLEAN NOT NULL DEFAULT FALSE,
		ip VARCHAR(45) NOT NULL,
		user_agent TEXT NOT NULL,
		requires_2fa_setup BOOLEAN NOT NULL DEFAULT FALSE,
		requires_password_change BOOLEAN NOT NULL DEFAULT FALSE,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		last_active TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		expiry TIMESTAMPTZ NOT NULL
	);
	ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS requires_2fa_setup BOOLEAN NOT NULL DEFAULT FALSE;
	ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS requires_password_change BOOLEAN NOT NULL DEFAULT FALSE;
	CREATE INDEX IF NOT EXISTS idx_admin_sessions_username ON admin_sessions(username);
	CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expiry);

	CREATE TABLE IF NOT EXISTS admin_session_kicks (
		token_hash CHAR(64) PRIMARY KEY,
		reason VARCHAR(64) NOT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	CREATE TABLE IF NOT EXISTS admin_login_attempts (
		username VARCHAR(64) NOT NULL,
		ip VARCHAR(45) NOT NULL DEFAULT '',
		consecutive_failures INT NOT NULL DEFAULT 0,
		locked_until TIMESTAMPTZ,
		updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		PRIMARY KEY (username, ip)
	);
	ALTER TABLE admin_login_attempts ADD COLUMN IF NOT EXISTS ip VARCHAR(45) NOT NULL DEFAULT '';
	DO $$
	BEGIN
		IF EXISTS (
			SELECT 1 FROM pg_constraint
			WHERE conrelid = 'admin_login_attempts'::regclass
			AND contype = 'p'
			AND array_length(conkey, 1) = 1
		) THEN
			ALTER TABLE admin_login_attempts DROP CONSTRAINT admin_login_attempts_pkey;
			ALTER TABLE admin_login_attempts ADD PRIMARY KEY (username, ip);
		END IF;
	EXCEPTION WHEN OTHERS THEN
		NULL;
	END $$;

	CREATE TABLE IF NOT EXISTS used_captcha_tokens (
		signature_b64 TEXT PRIMARY KEY,
		expires_at TIMESTAMPTZ NOT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);
	CREATE INDEX IF NOT EXISTS idx_used_captcha_expires ON used_captcha_tokens(expires_at);

	CREATE TABLE IF NOT EXISTS used_mfa_nonces (
		nonce VARCHAR(64) PRIMARY KEY,
		expires_at TIMESTAMPTZ NOT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);
	CREATE INDEX IF NOT EXISTS idx_used_mfa_nonces_expiry ON used_mfa_nonces(expires_at);

	CREATE TABLE IF NOT EXISTS pending_deletions (
		id BIGSERIAL PRIMARY KEY,
		report_id BIGINT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
		requested_by VARCHAR(64) NOT NULL,
		reason TEXT NOT NULL,
		requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		status VARCHAR(32) NOT NULL DEFAULT 'pending',
		approved_by VARCHAR(64) DEFAULT NULL,
		approved_at TIMESTAMPTZ DEFAULT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_pending_del_status ON pending_deletions(status);

	CREATE OR REPLACE FUNCTION touch_reports_updated_at()
	RETURNS TRIGGER AS $$
	BEGIN
		IF NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at THEN
			NEW.updated_at := NOW();
		END IF;
		RETURN NEW;
	END;
	$$ LANGUAGE plpgsql;

	DROP TRIGGER IF EXISTS trg_reports_updated_at ON reports;
	CREATE TRIGGER trg_reports_updated_at
	BEFORE UPDATE ON reports
	FOR EACH ROW
	EXECUTE FUNCTION touch_reports_updated_at();

	DROP TRIGGER IF EXISTS trg_admin_users_updated_at ON admin_users;
	CREATE TRIGGER trg_admin_users_updated_at
	BEFORE UPDATE ON admin_users
	FOR EACH ROW
	EXECUTE FUNCTION touch_reports_updated_at();

	DO $$
	BEGIN
		IF EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_name = 'report_forwardings' AND column_name = 'updated_at'
		) THEN
			DROP TRIGGER IF EXISTS trg_report_forwardings_updated_at ON report_forwardings;
			CREATE TRIGGER trg_report_forwardings_updated_at
			BEFORE UPDATE ON report_forwardings
			FOR EACH ROW
			EXECUTE FUNCTION touch_reports_updated_at();
		END IF;
	END $$;

	ALTER TABLE report_messages ADD COLUMN IF NOT EXISTS admin_username VARCHAR(64) DEFAULT NULL;

	INSERT INTO report_messages (report_id, sender_type, message_text, admin_username, created_at)
	SELECT id, 'admin', admin_response, COALESCE(NULLIF(responded_by, ''), 'admin'), COALESCE(responded_at, created_at)
	FROM reports
	WHERE admin_response IS NOT NULL AND admin_response != ''
	  AND NOT EXISTS (
	      SELECT 1 FROM report_messages rm WHERE rm.report_id = reports.id AND rm.sender_type = 'admin'
	  );
`

func migrateTrackingCodes(db *sql.DB) error {
	if db == nil {
		return nil
	}
	rows, err := db.Query("SELECT id, tracking_code FROM reports WHERE tracking_code_hash IS NULL OR tracking_code_hash = ''")
	if err != nil {
		return err
	}
	defer rows.Close()

	type item struct {
		id   int64
		code string
	}
	var items []item
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.id, &it.code); err == nil {
			items = append(items, it)
		}
	}
	_ = rows.Close()

	for _, it := range items {
		plainCode := it.code
		if strings.HasPrefix(plainCode, "v2:") || strings.HasPrefix(plainCode, "v3:") {
			if dec, err := DecryptAES(plainCode); err == nil && dec != "" {
				plainCode = dec
			}
		}
		hash := HashTrackingCode(plainCode)
		enc, err := EncryptAES(plainCode)
		if err != nil {
			continue
		}
		_, _ = db.Exec("UPDATE reports SET tracking_code = $1, tracking_code_hash = $2 WHERE id = $3", enc, hash, it.id)
	}
	return nil
}

const immutableAuditLogsSQL = `
	DO $$
	BEGIN
		IF NOT EXISTS (
			SELECT 1 FROM pg_proc WHERE proname = 'prevent_audit_log_modification'
		) THEN
			CREATE FUNCTION prevent_audit_log_modification()
			RETURNS TRIGGER AS $body$
			BEGIN
				RAISE EXCEPTION 'AFTA SECURITY VIOLATION: Audit logs are immutable (WORM) and cannot be updated or deleted.';
			END;
			$body$ LANGUAGE plpgsql;
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM pg_trigger
			WHERE tgname = 'trg_immutable_audit_logs' AND tgrelid = 'audit_logs'::regclass
		) THEN
			CREATE TRIGGER trg_immutable_audit_logs
			BEFORE UPDATE OR DELETE ON audit_logs
			FOR EACH ROW
			EXECUTE FUNCTION prevent_audit_log_modification();
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM pg_trigger
			WHERE tgname = 'trg_immutable_audit_logs_truncate' AND tgrelid = 'audit_logs'::regclass
		) THEN
			CREATE TRIGGER trg_immutable_audit_logs_truncate
			BEFORE TRUNCATE ON audit_logs
			FOR EACH STATEMENT
			EXECUTE FUNCTION prevent_audit_log_modification();
		END IF;
	END $$;
	`

func enforceImmutableAuditLogs() {
	if err := VerifyWORMTriggers(DB); err == nil {
		return
	}
	if _, err := DB.Exec(immutableAuditLogsSQL); err != nil {
		log.Printf("Notice: Immutable audit log trigger status: %v", err)
	} else {
		log.Println("Immutable audit log security constraints active (AFTA WORM Compliant).")
	}
}

func VerifyWORMTriggers(db *sql.DB) error {
	var count int
	err := db.QueryRow(`
		SELECT COUNT(*)
		FROM pg_trigger
		WHERE tgname IN ('trg_immutable_audit_logs', 'trg_immutable_audit_logs_truncate')
		  AND tgrelid = 'audit_logs'::regclass
		  AND tgenabled = 'O'
	`).Scan(&count)
	if err != nil {
		return fmt.Errorf("failed to verify WORM triggers on audit_logs: %w", err)
	}
	if count < 2 {
		return fmt.Errorf("WORM triggers missing or disabled on audit_logs table (found %d of 2)", count)
	}

	var raises bool
	err = db.QueryRow(`
		SELECT EXISTS(
			SELECT 1 FROM pg_proc
			WHERE proname = 'prevent_audit_log_modification'
			  AND pg_get_functiondef(oid) ILIKE '%RAISE EXCEPTION%'
		)
	`).Scan(&raises)
	if err != nil {
		return fmt.Errorf("failed to verify WORM trigger function body: %w", err)
	}
	if !raises {
		return errors.New("WORM trigger function prevent_audit_log_modification() no longer raises an exception")
	}
	return nil
}

func VerifyAppRolePrivileges(db *sql.DB) error {
	var currentUser string
	var isSuperuser bool
	if err := db.QueryRow("SELECT current_user, usesuper FROM pg_user WHERE usename = current_user").Scan(&currentUser, &isSuperuser); err != nil {
		if err2 := db.QueryRow("SELECT current_user").Scan(&currentUser); err2 != nil {
			return fmt.Errorf("failed to query current database user: %w", err)
		}
	}

	if isDev := os.Getenv("HERASAT_DEV_MODE") == "1" || flag.Lookup("test.v") != nil; !isDev {
		if isSuperuser {
			return fmt.Errorf("security violation: application connected to database as superuser %q; least privilege role required in production", currentUser)
		}
		var hasPrivilege bool
		err := db.QueryRow(`
			SELECT has_table_privilege(current_user, 'audit_logs', 'TRUNCATE') OR
			       has_table_privilege(current_user, 'audit_logs', 'DELETE')
		`).Scan(&hasPrivilege)
		if err == nil && hasPrivilege {
			return fmt.Errorf("security violation: database user %q possesses prohibited TRUNCATE or DELETE privileges on audit_logs", currentUser)
		}
	}

	if currentUser == "herasat_app" {
		var hasPrivilege bool
		err := db.QueryRow(`
			SELECT has_table_privilege('herasat_app', 'audit_logs', 'TRUNCATE') OR
			       has_table_privilege('herasat_app', 'audit_logs', 'DELETE')
		`).Scan(&hasPrivilege)
		if err == nil && hasPrivilege {
			return fmt.Errorf("security violation: herasat_app possesses prohibited TRUNCATE or DELETE privileges on audit_logs")
		}
	}
	return nil
}

func resolveInitialAdminPassword() (string, error) {
	raw := strings.TrimSpace(os.Getenv("HERASAT_INITIAL_ADMIN_PASSWORD"))
	if raw == "" {
		return "", errors.New("HERASAT_INITIAL_ADMIN_PASSWORD is not set")
	}
	if len(raw) < 12 {
		return "", errors.New("HERASAT_INITIAL_ADMIN_PASSWORD must be at least 12 characters long")
	}
	return raw, nil
}

func bootstrapInitialAdmin(db *sql.DB) {
	if db == nil {
		return
	}

	var count int
	err := db.QueryRow("SELECT COUNT(*) FROM admin_users WHERE is_superuser = true OR role = 'superuser'").Scan(&count)
	if err != nil || count > 0 {
		return
	}

	adminUsername := strings.TrimSpace(os.Getenv("HERASAT_INITIAL_ADMIN_USERNAME"))
	if adminUsername == "" {
		adminUsername = "admin_it"
	}
	adminFullName := strings.TrimSpace(os.Getenv("HERASAT_INITIAL_ADMIN_FULL_NAME"))
	if adminFullName == "" {
		adminFullName = "مدیر ارشد فناوری اطلاعات"
	}

	rawPassword, pwErr := resolveInitialAdminPassword()
	if pwErr != nil {
		log.Fatalf("FATAL: no superuser exists and %v. Set HERASAT_INITIAL_ADMIN_PASSWORD for the first boot (at least 12 characters), log in, change it, then unset it.", pwErr)
	}

	hashed, err := HashPassword(rawPassword)
	if err != nil {
		log.Fatalf("Failed to hash initial admin password: %v", err)
	}

	_, err = db.Exec(`
		INSERT INTO admin_users (username, password_hash, full_name, role_title, role, is_superuser, is_active, must_change_password, totp_enforced, created_at, updated_at)
		VALUES ($1, $2, $3, 'پشتیبانی و امنیت فاوا', 'superuser', true, true, true, true, NOW(), NOW())
		ON CONFLICT (username) DO NOTHING
	`, adminUsername, hashed, adminFullName)
	if err != nil {
		log.Fatalf("Failed to provision initial administrator: %v", err)
	}
}
