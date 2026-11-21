# Security Remediation Plan

## 1. Project context
- **Application:** Dideban-e Amin (دیده‌بان امین) — confidential whistleblowing and intelligence reporting portal.
- **Backend stack:** Go `1.26.5` (`module herasat.local/backend`, `net/http` stdlib router, `github.com/lib/pq v1.12.3`, `golang.org/x/crypto v0.54.0`), plus a Python 3 subprocess helper (`scripts/generate_docx.py` using `python-docx==1.1.2`) for DOCX export.
- **Database:** PostgreSQL 16 (`docker/init/01_schema.sql`, `docker/init/03_least_privilege_roles.sql`, `db.go`, `migrations/`).
- **Frontend:** Vanilla HTML/CSS/JS served directly by Go under `frontend/public/` (`/`) and `frontend/admin/` (`/admin/`).
- **Core entry points & security files:** `main.go` (routing, headers, TLS, CLI subcommands), `middleware.go`, `network.go` (trusted proxies & admin CIDR allow-list), `admin_auth.go`, `mfa.go`, `csrf.go`, `security.go` (sessions, rate limiting, lockouts), `crypto.go`, `captcha.go`, `public_handlers.go`, `admin_handlers.go`, `metadata.go`, `clamav.go`, `audit.go`, `backup.go`, `events.go`, `syslog.go`.
- **Deployment & config:** `Dockerfile`, `docker-compose.yml` (`app`, `postgres`, `clamav` services), `.env.example`, `.gitignore`, `.dockerignore`.
- **Non-applicable controls:** Control #3 (*Use public DB key*) is **N/A** — there is no client-side BaaS/database SDK; PostgreSQL is accessed exclusively server-side by the Go binary.

---

## 2. Status overview

| # | Control | Status | Severity | Effort |
|---|---|---|---|---|
| 1 | Hide API keys | Partial | High | S |
| 2 | Purge git secrets | Unverified | High | S |
| 3 | Use public DB key | N/A | Low | S |
| 4 | Enable row-level security | Partial | High | M |
| 5 | Encrypt sensitive data | Partial | High | M |
| 6 | Enforce server-side auth | Partial | High | M |
| 7 | Lock record access | Unverified | High | M |
| 8 | Block field tampering | Unverified | Medium | S |
| 9 | Secure session cookies | Partial | High | S |
| 10 | Hash passwords | Partial | Low | S |
| 11 | Rate limit login | Partial | Medium | S |
| 12 | Add bot protection | Partial | High | M |
| 13 | Parameterize queries | Unverified | High | S |
| 14 | Validate all input | Partial | Medium | M |
| 15 | Escape user content | Partial | High | M |
| 16 | Restrict file uploads | Partial | Medium | S |
| 17 | Trim API responses | Partial | Medium | S |
| 18 | Add security headers | Partial | Medium | S |
| 19 | Force HTTPS | Partial | High | S |
| 20 | Scan dependencies | Unverified | Medium | S |

---

## 3. Already implemented (DO NOT CHANGE)
No control passed 100% unconditionally without either a verified gap or an unverified file scope (`admin_handlers.go` / frontend JS / `.git`). However, the following **specific passing sub-controls** are verified and must NOT be weakened or rewritten:

- **Argon2id password hashing & constant-time verification with automatic rehash:** `crypto.go:608-693` (`m=64 MiB, t=3, p=4, keyLen=32, 16-byte CSPRNG salt`), `admin_auth.go:21-23,86,98-115` (dummy Argon2 timing defense on missing users).
- **AES-256-GCM field & file encryption with AAD row/column binding and key ring rotation:** `crypto.go:80-156,225-345,529-606`.
- **Tamper-evident HMAC audit chain & PostgreSQL WORM triggers:** `audit.go:31-149`, `docker/init/01_schema.sql:229-248`, `db.go:574-627`.
- **80-bit CSPRNG public tracking codes stored as HMAC-SHA256 hashes:** `public_handlers.go:157-167,284-286,600-605`, `crypto.go:218-223`.
- **Single-use DB-backed CAPTCHA and MFA nonce replay protection:** `captcha.go:95-140`, `mfa.go:131-174,275-295,721-738`.
- **Server-side DB-backed session store with SHA-256 hashed tokens, 15m idle / 12h absolute timeout, and single-session enforcement:** `security.go:142-371,626-694`.
- **ClamAV fail-closed streaming malware scan, binary magic-byte validation, encrypted storage outside web root (`./secure_uploads`, `0700`/`0600`), and randomized filenames:** `clamav.go:120-203`, `public_handlers.go:392-502`, `metadata.go:567-619`.
- **CSRF double-submit cookie + constant-time token comparison on state-changing admin routes:** `csrf.go:87-122`.
- **Core baseline HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `COOP`, `CORP`, `Referrer-Policy`, `Permissions-Policy`, `HSTS` when secure):** `main.go:56-65`.
- **Committed Go dependency lockfile:** `go.mod:1-10`, `go.sum:1-6`.

---

## 4. Fix tasks (only for Partial / Missing / Unverified controls)

### FIX-12: Replace static-path SVG CAPTCHA with non-deterministic raster CAPTCHA
- **Severity:** High | **Effort:** M
- **Evidence:** `captcha.go:266-281,300-325`
  ```go
  var glyphPaths = map[rune]string{
      '0': "M 3,3 C 3,1 9,1 9,3 L 9,13 C 9,15 3,15 3,13 Z",
      '1': "M 4,4 L 7,2 L 7,15 M 4,15 L 10,15",
      ...
  }
  sb.WriteString(fmt.Sprintf(
      `<g transform="translate(%d,%d) rotate(%d 6 8) scale(1.38)"><path d="%s" .../></g>`,
      currentX, yJitter, rot, pathData, color,
  ))
  ```
  Also `captcha.go:77-93` stores failed attempts only in an un-reaped in-memory `s.attempts` map.
- **Problem:** Because each digit and operator is emitted verbatim as an identical SVG `<path d="...">` string inside base64-encoded XML, automated scripts can decode `image_base64` and map the exact path literals to solve 100% of challenges deterministically without OCR, defeating bot protection on login and public report submission. Additionally, `s.attempts` leaks memory for single-failure tokens and does not survive restarts or multi-instance deployments.
- **Files to change:** `captcha.go`, `tests/captcha_persistence_test.go`
- **Required change:**
  1. Render the CAPTCHA server-side to a raster PNG (`image` + `image/png` from Go stdlib) with per-pixel distortion/wave warping, randomized glyph control-point jitter, overlapping noise arcs, and a wider challenge space (e.g., 5–6 alphanumeric characters excluding ambiguous glyphs like `0/O/1/I`, or 2-digit math expressions rendered to PNG) instead of raw SVG `<path>` markup.
  2. Persist or strictly bound `s.attempts` (e.g., invalidate a CAPTCHA token on the **first** failed attempt by recording it directly in `used_captcha_tokens` inside `VerifyCaptcha`, removing the unbounded `s.attempts` map entirely).
  ```go
  // In VerifyCaptcha (captcha.go), burn token immediately on first wrong answer:
  if err != nil || userAnswer != payload.Answer {
      _ = UsedCaptchas.TryRedeem(sigB64, payload.ExpiresAt)
      return false
  }
  ```
- **Acceptance criteria:**
  - `GET /api/captcha` returns `image_base64` starting with `data:image/png;base64,` (no raw XML/SVG glyph paths).
  - Reusing a token after 1 wrong answer fails even after process restart.
  - `s.attempts` map is removed or bounded and cleaned in `StartReaper`.
- **Verification:**
  ```bash
  go test -v ./tests -run TestCaptcha
  ```
  Manually call `GET /api/captcha`, verify PNG magic bytes after base64 decode, and verify submitting a wrong answer invalidates the `captcha_id` immediately.
- **Risks/compatibility:** Frontend `<img>` elements in `frontend/public/js/app.js` and `frontend/admin/js/admin.js` already consume `image_base64` data URIs, so `data:image/png;base64,` is a drop-in replacement; ensure `img-src 'self' data:` remains in CSP (`main.go:55`).

---

### FIX-04: Enforce least-privilege DB role (`herasat_app`) and PostgreSQL Row-Level Security (RLS)
- **Severity:** High | **Effort:** M
- **Evidence:**
  - `docker-compose.yml:12`:
    ```yaml
    HERASAT_DB_CONN: postgres://herasat_user:${HERASAT_DB_PASSWORD:?err}@postgres:5432/herasat_db?sslmode=disable
    ```
  - `docker/init/03_least_privilege_roles.sql:4,7,22`:
    ```sql
    CREATE ROLE herasat_app WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION';
    ...
    REVOKE UPDATE, DELETE, TRUNCATE ON admin_login_attempts FROM herasat_app;
    ```
  - `db.go:634`:
    ```go
    if currentUser == "herasat_app" {
    ```
  - `docker/init/01_schema.sql:1-257`: zero `ENABLE ROW LEVEL SECURITY` / `CREATE POLICY` statements across all 14 tables.
- **Problem:** The application connects to PostgreSQL as the schema-owning superuser-equivalent role `herasat_user`, bypassing both `herasat_app` privilege revocations and the startup privilege guard in `VerifyAppRolePrivileges` (`db.go:634`). Furthermore, `03_least_privilege_roles.sql` hardcodes `'CHANGE_IN_PRODUCTION'` passwords and revokes `UPDATE`/`DELETE` on `admin_login_attempts` (which `AccountLockoutManager` requires at `security.go:1034,1093`), and no table enforces PostgreSQL RLS policies.
- **Files to change:** `docker/init/01_schema.sql`, `docker/init/03_least_privilege_roles.sql`, `migrations/002_least_privilege_roles.sql`, `docker-compose.yml`, `.env.example`, `db.go`
- **Required change:**
  1. Remove hardcoded `'CHANGE_IN_PRODUCTION'` passwords from SQL init scripts; inject `HERASAT_APP_DB_PASSWORD` and `HERASAT_MIGRATOR_DB_PASSWORD` via a shell init script (`docker/init/03_least_privilege_roles.sh`) using `psql -v` / environment variables (failing if unset).
  2. Update `docker-compose.yml` so the `app` service connects as `herasat_app` (using `HERASAT_APP_DB_PASSWORD`) and run schema migrations (`runMigrations()`) separately under `herasat_migrator` (e.g., via a CLI subcommand `herasat migrate` or dedicated init container).
  3. Fix `03_least_privilege_roles.sql:22` to allow `SELECT, INSERT, UPDATE, DELETE` on `admin_login_attempts` for `herasat_app` (keeping `audit_logs` and `admin_password_history` append-only).
  4. Harden `VerifyAppRolePrivileges` (`db.go:629-645`) to **fail closed** in non-dev mode if `current_user` is a superuser or table owner (`rolsuper = true` or `has_table_privilege(current_user, 'audit_logs', 'DELETE')`).
  5. Enable PostgreSQL RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY; ALTER TABLE ... FORCE ROW LEVEL SECURITY;`) on tenant/role-scoped tables (`reports`, `report_forwardings`, `report_messages`, `evidence_files`, `admin_notifications`) and bind session context variables (`SET LOCAL app.current_user = ...`, `SET LOCAL app.current_role = ...`) per transaction so regional roles (`navahi_manategh`) can only read/write forwarded reports at the DB layer.
- **Acceptance criteria:**
  - `SELECT current_user` from the running app returns `herasat_app`, not `herasat_user`.
  - No literal `'CHANGE_IN_PRODUCTION'` password exists in `docker/init/` or `migrations/`.
  - `VerifyAppRolePrivileges` rejects privileged DB roles when `HERASAT_DEV_MODE != 1`.
  - `pg_class.relrowsecurity = true` on `reports`, `evidence_files`, `report_forwardings`, `report_messages`, and `admin_notifications`.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestDB|TestDeployment|TestLockout"
  psql "$HERASAT_DB_CONN" -c "SELECT current_user, has_table_privilege(current_user, 'audit_logs', 'DELETE');"
  psql "$HERASAT_DB_CONN" -c "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('reports','evidence_files','report_forwardings','report_messages','admin_notifications');"
  ```
- **Risks/compatibility:** Moving DDL migrations out of `InitDB` requires running the migrator role before app boot; RLS policies must explicitly permit public report submission/tracking and superuser/headquarters workflows via transaction-scoped session variables.

---

### FIX-01: Remove hardcoded dev/SQL credentials and audit unread files for secrets
- **Severity:** High | **Effort:** S
- **Evidence:**
  - `docker/init/03_least_privilege_roles.sql:4,7`:
    ```sql
    CREATE ROLE herasat_app WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION';
    CREATE ROLE herasat_migrator WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION';
    ```
  - `crypto.go:180-182,195-197,210-212`:
    ```go
    if os.Getenv("HERASAT_DEV_MODE") == "1" {
        h := sha256.Sum256([]byte("TEST_DEFAULT_AUDIT_HMAC_KEY_32B!"))
        return h[:]
    }
    ```
  - **Unverified scope:** `admin_handlers.go`, `frontend/admin/js/admin.js`, `frontend/public/js/app.js`, and `scripts/seed_50_reports.go` were not read in full during this audit.
- **Problem:** Hardcoded database passwords in init SQL create predictable privileged accounts if operators forget to alter them post-init. Hardcoded fallback key literals in `crypto.go` weaken key isolation if `HERASAT_DEV_MODE=1` is ever set outside unit tests. Any hardcoded secrets in unread JS/Go files remain undetected until scanned.
- **Files to change:** `docker/init/03_least_privilege_roles.sql`, `migrations/002_least_privilege_roles.sql`, `crypto.go`, and any files flagged by the secret scan.
- **Required change:**
  1. Remove static passwords from `03_least_privilege_roles.sql` and `migrations/002_least_privilege_roles.sql` (covered in `FIX-04`).
  2. Restrict `crypto.go:180,195,210` test fallback keys to `flag.Lookup("test.v") != nil` only (never `HERASAT_DEV_MODE=1`), or require `InitCrypto()` in tests.
  3. Scan all remaining project files (`admin_handlers.go`, `frontend/`, `scripts/`) for high-entropy strings, API keys, passwords, or tokens before closing this task.
- **Acceptance criteria:**
  - Zero literal passwords or fallback cryptographic keys remain in non-test runtime paths.
  - Secret scan across `frontend/`, `scripts/`, and `*.go` reports zero leaked keys/tokens.
- **Verification:**
  ```bash
  grep -rnE "CHANGE_IN_PRODUCTION|TEST_DEFAULT_|BEGIN PRIVATE KEY|sk_|AIza|ghp_|Bearer " --exclude-dir=.agents --exclude-dir=graphify-out .
  go test ./...
  ```
- **Risks/compatibility:** Tests that call `GetAuditHMACKey()`/`GetBackupKey()` without `InitCrypto()` must keep working via `flag.Lookup("test.v") != nil` or explicit `InitCrypto` in `TestMain`.

---

### FIX-02: Harden `.gitignore` for key/certificate/backup files and audit full Git history
- **Severity:** High | **Effort:** S
- **Evidence:**
  - `.gitignore:21-35`: covers `.env`, `.env.*`, `.env.local`, `backups/*`, `*.sql.gz`, `secure_uploads/*`, but omits `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `*.hbak`.
  - **Unverified:** `.git/` is absent from the audited ZIP archive (`0` `.git` entries), so commit history could not be inspected.
- **Problem:** TLS private keys (`.key`, `.pem`), PKCS#12 bundles, and encrypted `.hbak` backup files placed outside `backups/` are not ignored by Git and could be accidentally committed. Historical commits may contain previously committed `.env` files or test secrets.
- **Files to change:** `.gitignore`
- **Required change:**
  1. Append private key, certificate, and backup archive patterns to `.gitignore`:
     ```gitignore
     # Keys, certificates & backups
     *.pem
     *.key
     *.p12
     *.pfx
     *.jks
     *.hbak
     ```
  2. Run a read-only full-history secret scan on the real Git repository (see Section 5 if any secrets are discovered in history).
- **Acceptance criteria:**
  - `.gitignore` blocks `*.pem`, `*.key`, `*.p12`, `*.pfx`, and `*.hbak`.
  - Full Git history scan returns zero findings (or all findings are escalated to Section 5 for rotation + history purge).
- **Verification:**
  ```bash
  git check-ignore -v test.key test.pem server.p12 manual_dump.hbak .env
  gitleaks detect --source . --verbose
  ```
- **Risks/compatibility:** None; `.env.example` and `.gitkeep` remain explicitly tracked.

---

### FIX-05: Enforce DB/Syslog transport encryption, honor `HERASAT_HMAC_KEY`, and fix key entropy docs
- **Severity:** High | **Effort:** M
- **Evidence:**
  - `docker-compose.yml:12` & `.env.example:12`: `...sslmode=disable`
  - `syslog.go:50-57` & `.env.example:70`: defaults to plaintext `udp` (`192.168.10.50:514`).
  - `crypto.go:104-136` vs `.env.example:7` & `docker-compose.yml:16`: `HERASAT_HMAC_KEY` is documented as mandatory/distinct, but `InitCrypto` never reads `os.Getenv("HERASAT_HMAC_KEY")` and repeats `keyMFAPending = deriveKey(...)` on lines 133–135.
  - `.env.example:5`: `# e.g.: openssl rand -hex 16 (or 32 hex chars / 32 raw bytes)` — 32 hex chars supply only 128 bits of entropy when used directly as raw bytes.
  - `public_handlers.go:512,514`:
    ```go
    encPath, _ := EncryptBoundField("evidence_files", "file_path", fileID, savePath)
    ...
    encFileName, _ := EncryptBoundField("evidence_files", "file_name", fileID, cleanFileName)
    ```
- **Problem:** Database traffic and remote SIEM audit logs default to unencrypted transport (`sslmode=disable`, UDP syslog). Ignoring `HERASAT_HMAC_KEY` collapses encryption and authentication key separation onto a single secret, and `.env.example`'s `openssl rand -hex 16` command halves AES-256 key entropy to 128 bits. Ignoring `EncryptBoundField` errors in `public_handlers.go` can silently commit corrupt empty metadata rows.
- **Files to change:** `crypto.go`, `main.go`, `public_handlers.go`, `syslog.go`, `docker-compose.yml`, `.env.example`
- **Required change:**
  1. In `crypto.go`, support 64-char hex-encoded (32 decoded bytes) or base64-encoded 32-byte keys cleanly (or update `.env.example:5` to `openssl rand -base64 32` / `openssl rand -hex 32` with hex decoding in `InitCrypto`).
  2. Read `os.Getenv("HERASAT_HMAC_KEY")` in `InitCrypto`: when set (and require it when `HERASAT_DEV_MODE != 1`), enforce length/non-placeholder/distinctness from `HERASAT_AES_KEY` and derive `hmacKey`, `keyAudit`, `keyTracking`, and `keyMFAPending` from it. Remove duplicate lines `crypto.go:134-135`.
  3. Check and handle both `EncryptBoundField` errors at `public_handlers.go:512,514` (abort transaction, call `cleanupDiskFiles()`, return `500`).
  4. In `db.go:InitDB`, reject `sslmode=disable` when `HERASAT_DEV_MODE != 1` (unless an explicit `HERASAT_DB_ALLOW_INSECURE_LOCAL=true` is set for loopback-only), and configure PostgreSQL TLS in `docker-compose.yml` (`sslmode=require` or `verify-full`).
  5. Default `HERASAT_SYSLOG_NETWORK` to `tcp+tls` in `syslog.go:50-53` and `.env.example:70`, and refuse plaintext UDP/TCP syslog when `HERASAT_SYSLOG_ENABLED=true` and `HERASAT_DEV_MODE != 1` unless explicitly opted in.
- **Acceptance criteria:**
  - `HERASAT_HMAC_KEY` is actively used for HMAC derivation and rejected if identical to `HERASAT_AES_KEY`.
  - `public_handlers.go:512-514` checks errors on both `EncryptBoundField` calls.
  - `.env.example` specifies full 256-bit key generation and `sslmode=require` / `tcp+tls`.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestCrypto|TestSyslog|TestDataProtection"
  ```
- **Risks/compatibility:** Switching HMAC derivation from `aesKey` to `HERASAT_HMAC_KEY` affects existing `tracking_code_hash` and `audit_logs.entry_hash` values in existing databases; provide a migration/cutover fallback (`HERASAT_HMAC_KEY` optional fallback to `aesKey` only for verifying historical audit rows before a cutover ID, or run `reencrypt`).

---

### FIX-09: Fix MFA cookie `SameSite` downgrade, enforce CSRF on logout, and rotate session token on privilege/security state changes
- **Severity:** High | **Effort:** S
- **Evidence:**
  - `mfa.go:422-430`:
    ```go
    http.SetCookie(w, &http.Cookie{
        Name:     "herasat_admin_session",
        Value:    sessionToken,
        ...
        SameSite: http.SameSiteLaxMode,
    })
    ```
  - `main.go:323`: `mux.HandleFunc("POST /api/admin/logout", LogoutHandler)` (missing `AdminIPWhitelistMiddleware` and `CSRFMiddleware`).
  - `admin_auth.go:366`: `if origin != "" && !isOriginAllowed(origin, r)` (permits requests with stripped `Origin` and `Referer` and no `X-CSRF-Token`).
  - `admin_auth.go:27,225` and `mfa.go:433`: `rand.Read(...)` return error ignored.
  - `mfa.go:564-567`: `Sessions.Set(admin.Token, admin)` reuses the pre-2FA-setup token instead of rotating it.
- **Problem:** MFA-authenticated sessions receive `SameSite=Lax` instead of `SameSite=Strict`, weakening cross-site request protections for the highest-security accounts. Unprotected logout allows login/logout CSRF when `Origin`/`Referer` are absent. Ignoring `rand.Read` errors could theoretically emit predictable zero-byte session/CSRF tokens on CSPRNG failure, and keeping the same session token across 2FA enrollment skips session rotation on security-state elevation.
- **Files to change:** `mfa.go`, `main.go`, `admin_auth.go`, `csrf.go`
- **Required change:**
  1. Change `mfa.go:429` from `http.SameSiteLaxMode` to `http.SameSiteStrictMode`.
  2. Wrap `POST /api/admin/logout` in `main.go:323` with `AdminIPWhitelistMiddleware(CSRFMiddleware(LogoutHandler))` (ensure frontend sends `X-CSRF-Token` on logout).
  3. In `csrf.go:99`, when `HERASAT_ALLOWED_ORIGINS` is configured, require a valid `Origin` or `Referer` header on state-changing requests rather than bypassing when both are empty.
  4. Check `if _, err := rand.Read(...); err != nil` in `admin_auth.go:27,225` and `mfa.go:433` (return error / abort login).
  5. In `mfa.go:564-567` (and in `ChangeMyPasswordHandler` inside `admin_handlers.go` once inspected), generate a fresh session token via `generateSessionToken()`, delete the old session, and set fresh `herasat_admin_session` and `herasat_csrf` cookies.
- **Acceptance criteria:**
  - `VerifyMFAHandler` sets `SameSite=Strict` on `herasat_admin_session`.
  - `POST /api/admin/logout` without valid `X-CSRF-Token` returns `403`.
  - All `rand.Read` calls check errors.
  - `Enable2FAHandler` issues a new `herasat_admin_session` cookie.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestCookie|TestCSRF|TestMFA|TestSession"
  ```
- **Risks/compatibility:** Verify `frontend/admin/js/admin.js` includes `X-CSRF-Token` header on `POST /api/admin/logout`; update frontend logout fetch call if missing.

---

### FIX-06: Enforce SSE session revocation/expiry termination and audit `admin_handlers.go` authorization middleware
- **Severity:** High | **Effort:** M
- **Evidence:**
  - `events.go:214-238`:
    ```go
    case msg, ok := <-client.send:
        if !ok { return }
        _ = rc.SetWriteDeadline(time.Time{})
        _, err := w.Write(msg)
        ...
        flusher.Flush()
    ```
    No check for session expiration on heartbeat ticks and no connection teardown after writing `event: session_revoked`.
  - `main.go:323`: `LogoutHandler` is not wrapped in `AdminIPWhitelistMiddleware`.
  - **Unverified:** `AdminAuthMiddleware`, `SuperuserAuthMiddleware`, and per-handler authorization checks in `admin_handlers.go` were not inspected before the tool-call limit.
- **Problem:** Once an authenticated admin opens `GET /api/admin/events`, revoking their session (concurrent login, superuser termination, account deactivation, or 15-minute idle / 12-hour absolute timeout) does not close the SSE stream, allowing continued receipt of real-time `new_report`, `new_message`, and `regional_response` events. Additionally, `AdminAuthMiddleware` and `SuperuserAuthMiddleware` in `admin_handlers.go` must be verified to block access when `Requires2FASetup` or `RequiresPasswordChange` is true and when `is_active` is flipped to `false`.
- **Files to change:** `events.go`, `main.go`, `admin_handlers.go` (after inspection)
- **Required change:**
  1. In `events.go`, store `sessionToken` (or `tokenHash`) on `SSEClient` and add a `revokeCh chan struct{}` (or detect `session_revoked` payload). When `BroadcastSessionRevoked` matches `client.id == tokenHash`, write `targetMsg`, flush, and close/return from `AdminEventsHandler`.
  2. On every `heartbeatTicker.C` tick (`events.go:219`), revalidate the session via `Sessions.Get(admin.Token)` (without extending idle activity, so idle streams still expire after 15m); if invalid/expired, terminate the SSE handler immediately.
  3. Audit `AdminAuthMiddleware`, `SuperuserAuthMiddleware`, and every handler in `admin_handlers.go` to verify:
     - `is_active` is checked (or sessions are revoked immediately on deactivation).
     - Sessions with `Requires2FASetup == true` are restricted strictly to `/api/admin/me`, `/api/admin/logout`, `/api/admin/2fa/setup`, `/api/admin/2fa/enable`.
     - Sessions with `RequiresPasswordChange == true` are restricted strictly to `/api/admin/me`, `/api/admin/logout`, `/api/admin/change-my-password`.
- **Acceptance criteria:**
  - Terminating or expiring a session closes its active `/api/admin/events` HTTP stream within <= 15 seconds (and immediately on explicit revocation).
  - `AdminAuthMiddleware` blocks `/api/admin/events` and all business routes when `Requires2FASetup` or `RequiresPasswordChange` is true.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestSSE|TestDeactivated|TestAdminAuth|TestAuthHardening"
  ```
- **Risks/compatibility:** Confirm frontend SSE reconnect logic in `frontend/admin/js/admin.js` does not spin-loop when receiving `401` after `session_revoked`.

---

### FIX-19: Implement HTTPS enforcement (`HERASAT_REQUIRE_HTTPS`) and remove plaintext external exposure in Docker
- **Severity:** High | **Effort:** S
- **Evidence:**
  - `.env.example:32`: `HERASAT_REQUIRE_HTTPS=false` (never referenced anywhere in `*.go`).
  - `docker-compose.yml:13,25-26`:
    ```yaml
    HERASAT_BIND_ADDR: 0.0.0.0:8080
    ports:
      - "8080:8080"
    ```
  - `main.go:391-408`: starts either HTTPS or plain HTTP with no HTTP-to-HTTPS redirect middleware or enforcement when behind a reverse proxy.
- **Problem:** `HERASAT_REQUIRE_HTTPS` is dead configuration, so deployments behind a misconfigured proxy or direct HTTP listener silently accept cleartext HTTP traffic (exposing credentials, session cookies if `HERASAT_COOKIE_SECURE` is off, and whistleblower submissions). `docker-compose.yml` publishes unencrypted port `8080` on all host interfaces (`0.0.0.0:8080`) with no TLS-terminating reverse proxy.
- **Files to change:** `main.go`, `middleware.go`, `docker-compose.yml`, `.env.example`
- **Required change:**
  1. Add `RequireHTTPSMiddleware` in `middleware.go` and wrap `mux` in `main.go:383`. When `HERASAT_REQUIRE_HTTPS=true` (default `true` whenever `HERASAT_DEV_MODE != 1`), verify either `r.TLS != nil` or the request came from a `GetTrustedProxies()` peer with `X-Forwarded-Proto: https` (exempting `GET /health` from loopback if needed for Docker healthcheck). Redirect `GET`/`HEAD` requests to `https://` (`308 Permanent Redirect`) using an allow-listed host (`HERASAT_ALLOWED_HOSTS`) and reject other methods with `426 Upgrade Required` or `403`.
  2. Bind `docker-compose.yml:26` to `"127.0.0.1:8080:8080"` so unencrypted HTTP is never exposed publicly without an upstream TLS reverse proxy (or add an Nginx/Caddy TLS sidecar).
  3. Set `HERASAT_REQUIRE_HTTPS=true` in `.env.example` and `docker-compose.yml`.
- **Acceptance criteria:**
  - With `HERASAT_REQUIRE_HTTPS=true`, non-TLS requests without a trusted proxy `X-Forwarded-Proto: https` header are redirected/rejected.
  - `docker-compose.yml` does not bind plaintext port `8080` to `0.0.0.0`.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestCookie|TestDeployment"
  curl -i http://127.0.0.1:8080/api/captcha  # expect 308/403 when HERASAT_REQUIRE_HTTPS=true
  ```
- **Risks/compatibility:** Docker `HEALTHCHECK` (`Dockerfile:42`) calls `http://127.0.0.1:8080/health`; explicitly exempt loopback `/health` in `RequireHTTPSMiddleware` so container health checks stay green.

---

### FIX-07: Audit and verify object-level authorization (IDOR prevention) in `admin_handlers.go`
- **Severity:** High (Unverified) | **Effort:** M
- **Evidence:**
  - `main.go:325-338,364-366`: Routes `ToggleReadStatusHandler`, `RespondToReportHandler`, `UpdateInternalNotesHandler`, `SetReportPriorityHandler`, `ClassifyReportHandler`, `GetReportsHandler`, `GetReportDetailsHandler`, `DownloadAttachmentHandler`, `ExportReportDocxHandler`, `ForwardReportHandler`, `GetForwardingHistoryHandler`, `SubmitRegionalResponseHandler`, `RemoveForwardingHandler`, `MarkNotificationReadHandler` all use `AdminAuthMiddleware` (any admin role) rather than role-specific middleware.
  - **Unverified:** `admin_handlers.go` (150,829 bytes) was not inspected due to tool budget limits.
- **Problem:** Because all non-superuser admin roles (`raees_herasat`, `edare_kol`, `navahi_manategh`) share `AdminAuthMiddleware`, any missing per-handler ownership/forwarding check in `admin_handlers.go` would allow a restricted regional user (`navahi_manategh`) to read, download attachments from, export, modify, or respond to confidential whistleblower reports never forwarded to them (IDOR).
- **Files to change:** `admin_handlers.go` (pending verification), `tests/forwarding_test.go`
- **Required change:**
  1. Inspect every handler in `admin_handlers.go` that accepts `report_id`, `file_id`, `notification_id`, `forward_id`, or `username`.
  2. Enforce a centralized helper `canAdminAccessReport(db, admin, reportID)` and `canAdminModifyReport(db, admin, reportID)` on **every** read, download, export, note, priority, classification, forward, and response endpoint:
     - `navahi_manategh` must ONLY access reports present in `report_forwardings WHERE report_id = $1 AND recipient_username = $2`, and must NOT invoke `RespondToReportHandler`, `UpdateInternalNotesHandler`, `SetReportPriorityHandler`, `ClassifyReportHandler`, `ForwardReportHandler`, or `RemoveForwardingHandler`.
     - `MarkNotificationReadHandler` must scope `UPDATE admin_notifications ... WHERE id = $1 AND (recipient_username = $2 OR (recipient_username IS NULL AND <authorized_hq_role>))`.
  3. Verify `DownloadAttachmentHandler` checks `canAdminAccessReport` on the parent `report_id` of the requested `evidence_files.id`.
- **Acceptance criteria:**
  - Every report/file/notification endpoint enforces object-level authorization tied to `admin.Role` and `admin.Username`.
  - Automated negative tests confirm a `navahi_manategh` session receives `403 Forbidden` (or `404`) when requesting an unforwarded report ID, attachment ID, DOCX export, or another user's notification ID.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestForwarding|TestPhase|TestRemediation"
  ```
- **Risks/compatibility:** Ensure `edare_kol` and `raees_herasat` legitimate workflows (viewing/forwarding/responding) match the documented RBAC matrix in `AGENTS.md`.

---

### FIX-13: Audit all SQL queries in `admin_handlers.go` for parameterization
- **Severity:** High (Unverified) | **Effort:** S
- **Evidence:**
  - Verified clean: `admin_auth.go`, `audit.go`, `captcha.go`, `db.go`, `mfa.go`, `migration_v2.go`, `public_handlers.go`, `security.go` all use `$1, $2, ...` placeholders.
  - **Unverified:** `admin_handlers.go` (search, pagination, filtering, analytics, audit log queries) was not inspected.
- **Problem:** Any string concatenation or `fmt.Sprintf` interpolation of user-controlled filter, search, date-range, or `ORDER BY` parameters in `admin_handlers.go` would introduce SQL injection into the administrative database.
- **Files to change:** `admin_handlers.go` (if any non-parameterized queries are found)
- **Required change:**
  1. Inspect all `DB.Query`, `DB.QueryRow`, `DB.Exec`, `tx.Query`, `tx.Exec`, and `fmt.Sprintf` calls in `admin_handlers.go` and `scripts/seed_50_reports.go`.
  2. Replace any interpolated values with `$N` positional parameters.
  3. For dynamic `ORDER BY` / column names / sort directions, enforce strict `switch`-statement allow-lists mapping input keys to constant SQL literals.
- **Acceptance criteria:**
  - Zero user-controlled strings are concatenated or formatted into SQL statements across the entire repository.
- **Verification:**
  ```bash
  grep -nE "fmt\.Sprintf|DB\.(Query|Exec)|tx\.(Query|Exec)" admin_handlers.go
  go test -v ./tests -run "TestSearch|TestPagination"
  ```
- **Risks/compatibility:** None if allow-lists preserve all valid frontend sort/filter parameter values.

---

### FIX-15: Tighten CSP (`unsafe-inline`) and audit frontend DOM sinks for XSS
- **Severity:** High | **Effort:** M
- **Evidence:**
  - `main.go:55`:
    ```go
    csp := fmt.Sprintf("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'self'; %s; %s; frame-ancestors 'none'; report-uri /api/security/csp-report;", cspForm, cspConnect)
    ```
  - **Unverified:** `frontend/admin/js/admin.js` (610 KB), `frontend/public/js/app.js` (148 KB), `frontend/admin/js/confirm.js`, `frontend/public/js/confirm.js`, `frontend/admin/index.html`, and `frontend/public/index.html` were not inspected for unsafe DOM sinks.
- **Problem:** Allowing `'unsafe-inline'` in `style-src` weakens CSP against CSS-based data exfiltration and UI redressing. Because both vanilla JS frontends are large and uninspected, any unescaped whistleblower report text, reporter name, filename, or admin note interpolated into `innerHTML` / `insertAdjacentHTML` would create Stored XSS directly inside the privileged admin panel.
- **Files to change:** `main.go`, `frontend/admin/js/admin.js`, `frontend/public/js/app.js`, `frontend/admin/index.html`, `frontend/public/index.html` (as indicated by audit)
- **Required change:**
  1. Audit every occurrence of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `Function(`, and `href=`/`src=` assignments in `frontend/`.
  2. Replace unsafe HTML interpolation of untrusted data with `textContent` / DOM element creation (`document.createElement`) or strict HTML escaping (`escapeHtml`) on every dynamic value; validate any dynamic URLs against `https:`/`/` allow-lists.
  3. Move inline `<style>` / `style="..."` attributes into external CSS classes (`frontend/*/css/`) or use per-request CSP nonces, then remove `'unsafe-inline'` from `style-src` in `main.go:55`.
- **Acceptance criteria:**
  - Zero unescaped untrusted fields flow into `innerHTML` / `outerHTML` / `insertAdjacentHTML`.
  - CSP `style-src` no longer contains `'unsafe-inline'` (or uses strict nonces if inline styles are unavoidable).
- **Verification:**
  ```bash
  grep -rnE "innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|javascript:" frontend/
  curl -sI http://127.0.0.1:8080/ | grep -i content-security-policy
  ```
- **Risks/compatibility:** Removing `style-src 'unsafe-inline'` will block inline `element.style.*` or `style=""` attributes in HTML; test both public and admin UIs thoroughly with browser DevTools Console open for CSP violations.

---

### FIX-11: Add account-wide lockout tracking and rate limit / lockout checks on 2FA endpoints
- **Severity:** Medium | **Effort:** S
- **Evidence:**
  - `security.go:969,1031-1044`: `admin_login_attempts` is keyed strictly by `PRIMARY KEY (username, ip)`.
  - `main.go:321-322`:
    ```go
    mux.HandleFunc("POST /api/admin/2fa/enable", AdminAuthMiddleware(CSRFMiddleware(LimitBodyMiddleware(maxJSONBodyBytes, RequireJSONMiddleware(Enable2FAHandler)))))
    mux.HandleFunc("POST /api/admin/2fa/disable", AdminAuthMiddleware(CSRFMiddleware(LimitBodyMiddleware(maxJSONBodyBytes, RequireJSONMiddleware(Disable2FAHandler)))))
    ```
  - `mfa.go:536-544,611-619`: `Enable2FAHandler` and `Disable2FAHandler` call `Lockouts.RecordFailure(...)` on wrong password, but **never** call `Lockouts.IsLocked(...)` beforehand and have no `RateLimitMiddleware`.
- **Problem:** Keying lockout solely by `(username, ip)` lets an attacker with multiple IPs perform unlimited password guesses against one admin account without triggering lockout. Furthermore, an authenticated session can brute-force the current password or 6-digit TOTP codes via `/api/admin/2fa/enable` and `/api/admin/2fa/disable` without hitting IP throttling or lockout enforcement.
- **Files to change:** `main.go`, `mfa.go`, `security.go`
- **Required change:**
  1. Wrap `POST /api/admin/2fa/enable` and `POST /api/admin/2fa/disable` in `main.go:321-322` with `RateLimitMiddleware(loginLimiter, ...)`.
  2. Call `Lockouts.IsLocked(admin.Username, clientIP)` at the top of `Enable2FAHandler` and `Disable2FAHandler` (returning `429 Too Many Requests` when locked) and record failures on invalid TOTP codes as well as invalid passwords.
  3. Add an aggregate per-username failure ceiling in `AccountLockoutManager` (e.g., `SELECT COALESCE(SUM(consecutive_failures), 0) FROM admin_login_attempts WHERE username = $1 AND updated_at > NOW() - INTERVAL '15 minutes'`, locking the account across all IPs after 15 failures in 15 minutes while preserving the tighter 5-failure `(username, ip)` lockout to avoid easy single-IP DoS).
- **Acceptance criteria:**
  - `/api/admin/2fa/enable` and `/api/admin/2fa/disable` return `429` under rapid requests and when the account is locked.
  - Distributed failed logins across multiple IPs trigger an account-level lockout after the configured threshold.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestLockout|TestMFA|TestAuthHardening"
  ```
- **Risks/compatibility:** Ensure superuser `LiftUserLockoutHandler` (`Reset(username)` with empty IP, `security.go:1095`) clears all rows for that username — already supported.

---

### FIX-16: Bound OOXML decompression, validate full `.txt` uploads, harden PDF stream scanning, and audit download handler
- **Severity:** Medium | **Effort:** S
- **Evidence:**
  - `metadata.go:444-453`:
    ```go
    rc, err := f.Open()
    ...
    content, err := io.ReadAll(rc)
    ```
  - `public_handlers.go:377-392` & `metadata.go:598-605`: only the first 512 bytes (`sniffBuf`) are checked for UTF-8 and control bytes on `.txt` files.
  - `metadata.go:188-200`: `ScanPDFForActiveContent` only inspects `/FlateDecode`/`/Fl` streams and ignores `zlib.NewReader` / `io.ReadAll` errors.
  - `public_handlers.go:169`: `var uploadLimiter = make(chan struct{}, 10)` ignores `HERASAT_MAX_CONCURRENT_UPLOADS` (`.env.example:63`).
  - **Unverified:** `DownloadAttachmentHandler` in `admin_handlers.go` was not inspected.
- **Problem:** A small crafted `.docx`/`.xlsx` upload with high compression ratios can exhaust Go heap memory (OOM DoS) during `SanitizeOOXML`'s unbounded `io.ReadAll(rc)`. A `.txt` file with benign first 512 bytes can smuggle arbitrary binary/control bytes afterward. PDF streams encoded with non-Flate filters or malformed zlib headers bypass active-content inspection.
- **Files to change:** `metadata.go`, `public_handlers.go`, `admin_handlers.go` (verify `DownloadAttachmentHandler`)
- **Required change:**
  1. In `SanitizeOOXML` (`metadata.go:396-474`), enforce a per-entry and cumulative uncompressed byte limit (e.g., 50 MiB total, max 1000 entries, max compression ratio 50:1) using `io.LimitReader(rc, remaining+1)` mirroring `inspectZipArchive`. Remove duplicate checks at `metadata.go:385-391`.
  2. For `.txt` uploads in `public_handlers.go`, validate UTF-8 and disallowed control characters across the entire `rawBytes` payload (not only `sniffBuf[:512]`).
  3. In `ScanPDFForActiveContent` (`metadata.go:188-200`), reject PDFs containing unsupported/obfuscated stream filters (`/ASCIIHexDecode`, `/ASCII85Decode`, `/LZWDecode`, `/RunLengthDecode`, `/JBIG2Decode`, `/JPXDecode` inside non-image objects or chained filter arrays) or unreadable `/FlateDecode` streams rather than silently continuing.
  4. Initialize `uploadLimiter` from `HERASAT_MAX_CONCURRENT_UPLOADS` (default 10, clamped 1–100).
  5. Inspect `DownloadAttachmentHandler` in `admin_handlers.go` to confirm: `isWithinDirectory("./secure_uploads", decryptedPath)`, `Content-Disposition: attachment; filename=...` (RFC 5987 sanitized), `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and report-level authorization.
- **Acceptance criteria:**
  - A highly compressible `.docx`/`.xlsx` exceeding 50 MiB uncompressed is rejected with `400` without OOM.
  - A `.txt` file with NUL/control bytes past byte 512 is rejected.
  - `DownloadAttachmentHandler` enforces path containment, `attachment` disposition, and authorization.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestUpload|TestMetadata|TestClamAV"
  ```
- **Risks/compatibility:** Rejecting uncommon PDF filters could block some scanner-generated PDFs; allow image-specific filters (`/DCTDecode`, `/CCITTFaxDecode`, `/JPXDecode`) only on `/Subtype /Image` objects if legitimate scans require them.

---

### FIX-14: Bind 2FA setup secret server-side, sanitize logout audit input, and audit `admin_handlers.go` input validation
- **Severity:** Medium | **Effort:** M
- **Evidence:**
  - `mfa.go:467-562`: `Setup2FAHandler` returns a newly generated secret without saving it server-side, and `Enable2FAHandler` trusts arbitrary client-provided `req.Secret`.
  - `admin_auth.go:368`: `logAudit("UNKNOWN", "SECURITY_ALERT", "LOGOUT_INVALID_ORIGIN:"+origin, nil, clientIP)` does not truncate/sanitize `origin` (unlike `csrf.go:100`).
  - `main.go:366`: `POST /api/admin/notifications/mark-all-read` omits `RequireJSONMiddleware` (verify whether empty body is intended).
  - **Unverified:** Request decoding and validation across all handlers in `admin_handlers.go`.
- **Problem:** Accepting an arbitrary client-supplied TOTP secret in `Enable2FAHandler` allows a client to bypass server-generated secret entropy controls (e.g., setting a weak/reused 16-byte pattern). Unbounded `Origin` header strings in `LogoutHandler` can bloat audit log entries. Unverified handlers in `admin_handlers.go` may lack length, range, or enum validation.
- **Files to change:** `mfa.go`, `admin_auth.go`, `admin_handlers.go` (after audit)
- **Required change:**
  1. In `Setup2FAHandler` (`mfa.go:467-488`), store the generated pending secret server-side (e.g., in an in-memory/DB pending-2FA map keyed by `tokenHash` with a 10-minute TTL, or encrypted in `admin_sessions`), and in `Enable2FAHandler` verify `req.TOTPCode` against the **server-stored** pending secret (ignoring or asserting equality with `req.Secret`).
  2. In `admin_auth.go:368`, sanitize and truncate `origin` with `truncateRunes(origin, 128)` and strip `\r`/`\n` before logging.
  3. Audit all JSON decoding in `admin_handlers.go` to ensure strict type/length/enum validation (`utf8.RuneCountInString` bounds, allow-listed roles/priorities/classifications, bounded pagination `limit`/`offset`).
- **Acceptance criteria:**
  - `Enable2FAHandler` rejects any secret not issued by `Setup2FAHandler` for the current session.
  - `LogoutHandler` truncates logged `origin` to 128 runes.
  - All handlers in `admin_handlers.go` enforce explicit length and allow-list bounds.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestMFA|TestInputLimits|TestRequireJSON|TestPagination"
  ```
- **Risks/compatibility:** Multi-tab 2FA setup overwrites the session's single pending secret (expected behavior).

---

### FIX-08: Verify strict field allow-lists and reject unknown JSON fields (Mass Assignment)
- **Severity:** Medium (Unverified) | **Effort:** S
- **Evidence:**
  - Verified clean: `admin_auth.go:32-39`, `public_handlers.go:573-577,665-670`, `mfa.go:298-302,497-501,585-588`.
  - **Unverified:** `CreateUserHandler`, `UpdateUserHandler`, `BulkUserActionHandler`, `RespondToReportHandler`, `ClassifyReportHandler`, `SetReportPriorityHandler` in `admin_handlers.go`.
- **Problem:** Without inspecting `admin_handlers.go`, it cannot be guaranteed that user update or report update endpoints prevent tampering with sensitive fields (`is_superuser`, `role`, `is_active`, `password_hash`, `totp_enforced`, `tracking_code`) or reject unexpected JSON keys.
- **Files to change:** `admin_handlers.go` (pending audit)
- **Required change:**
  1. Audit every `json.NewDecoder(r.Body).Decode(...)` call in `admin_handlers.go`.
  2. Call `dec := json.NewDecoder(r.Body); dec.DisallowUnknownFields()` on all mutation endpoints.
  3. Ensure `UpdateUserHandler` only updates explicitly allow-listed columns, never permits a user to self-escalate or demote/deactivate the last active superuser, and strictly validates `role` against `{"superuser", "raees_herasat", "edare_kol", "navahi_manategh"}`.
- **Acceptance criteria:**
  - Sending an unexpected JSON field (e.g. `"is_superuser": true`) to any admin mutation endpoint returns `400 Bad Request`.
  - Only allow-listed fields are written in SQL `UPDATE` statements.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestAdminAuth|TestClassification|TestRemediation"
  ```
- **Risks/compatibility:** Confirm frontend requests in `frontend/admin/js/admin.js` do not send extraneous legacy JSON keys before enabling `DisallowUnknownFields()`.

---

### FIX-17: Remove verbose internal errors from API responses and audit `admin_handlers.go` payloads
- **Severity:** Medium | **Effort:** S
- **Evidence:**
  - `audit.go:299-305`:
    ```go
    _ = json.NewEncoder(w).Encode(map[string]interface{}{
        "status":         "error",
        "valid":          false,
        "verified_count": count,
        "error":          err.Error(),
        "message":        "خطا در اعتبارسنجی زنجیره لاگ‌های امنیتی",
    })
    ```
  - `security.go:564-567`: `ActiveSessionItem` exposes raw 64-char `token_hash` as `"token"` in `/api/admin/sessions`.
  - **Unverified:** All JSON response structs and error paths in `admin_handlers.go`.
- **Problem:** `VerifyAuditLogsHandler` returns raw `err.Error()` (which can include PostgreSQL driver errors or internal computed/stored HMAC hashes from `audit.go:249`). Exposing full `token_hash` values in session listings leaks internal DB primary keys when opaque short IDs suffice, and uninspected handlers in `admin_handlers.go` may leak `password_hash`, `totp_secret`, or raw `err.Error()` strings.
- **Files to change:** `audit.go`, `security.go`, `admin_handlers.go` (after audit)
- **Required change:**
  1. In `audit.go:295-307`, log the full `err` server-side via `log.Printf` and return only a generic error code (`"error": "audit_chain_verification_failed"`) plus optional `broken_row_id` without internal DB errors or hash values.
  2. Audit `admin_handlers.go` for any `err.Error()` written to `http.Error` / JSON responses and confirm `GetUsersHandler` never selects or serializes `password_hash` or `totp_secret`.
  3. Replace full `token_hash` in `ActiveSessionItem.Token` with a non-sensitive surrogate `session_id` (or confirm `TerminateSessionHandler` maps `session_id` to `token_hash` server-side).
- **Acceptance criteria:**
  - `grep -n "err\.Error()" *.go` shows zero occurrences inside HTTP response encoders/writers.
  - `/api/admin/users` never returns `password_hash` or `totp_secret`.
- **Verification:**
  ```bash
  grep -n "err\.Error()" audit.go admin_handlers.go admin_auth.go public_handlers.go mfa.go
  go test -v ./tests -run "TestAudit|TestDataProtection"
  ```
- **Risks/compatibility:** Check `frontend/admin/js/admin.js` to ensure session termination uses `session_id` if `token` is removed from `/api/admin/sessions`.

---

### FIX-18: Apply `NoStoreMiddleware` to admin APIs, log CSP reports, and enforce `HERASAT_ALLOWED_HOSTS`
- **Severity:** Medium | **Effort:** S
- **Evidence:**
  - `middleware.go:30-36`: `NoStoreMiddleware` is defined (`Cache-Control: no-store, no-cache, must-revalidate, max-age=0`) but **never called** in `main.go`.
  - `main.go:107-114`: `CSPReportHandler` discards all reports (`io.Copy(io.Discard, ...)`).
  - `main.go:17-34` & `docker-compose.yml:24`: `HERASAT_ALLOWED_HOSTS` defaults to empty, leaving Host-header validation inactive unless manually set.
- **Problem:** Sensitive whistleblower reports, attachments, and admin user lists served over `/api/admin/*` lack `Cache-Control: no-store`, permitting browser disk caches or intermediate proxies to retain confidential records. Discarding CSP reports blinds defenders to XSS attempts. Leaving `HERASAT_ALLOWED_HOSTS` unset in production disables Host header injection defense.
- **Files to change:** `main.go`, `middleware.go`, `.env.example`, `docker-compose.yml`
- **Required change:**
  1. Apply `NoStoreMiddleware` to all `/api/admin/*`, `/api/profanity-rules`, and `/api/report/track` routes (or apply it globally to `/api/` inside `secureHeadersMiddleware` when `strings.HasPrefix(r.URL.Path, "/api/")`).
  2. In `CSPReportHandler` (`main.go:107-114`), parse and log a truncated, sanitized summary (`blocked-uri`, `violated-directive`, `document-uri`) via `log.Printf` (throttled) instead of discarding silently.
  3. In `main.go` startup checks, emit a fatal error (when `HERASAT_DEV_MODE != 1`) or require explicit opt-out if `HERASAT_ALLOWED_HOSTS` is empty.
- **Acceptance criteria:**
  - All `/api/admin/*` responses include `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`.
  - CSP violation POSTs to `/api/security/csp-report` are logged in sanitized form.
- **Verification:**
  ```bash
  curl -sI http://127.0.0.1:8080/api/admin/me | grep -i cache-control
  go test -v ./tests -run "TestSecurityHardening|TestDeployment"
  ```
- **Risks/compatibility:** `AdminEventsHandler` (`/api/admin/events`) sets `Cache-Control: no-cache, no-transform` (`events.go:179`); ensure middleware does not break SSE streaming headers.

---

### FIX-20: Pin Python/container dependencies and run Go, Python, and container vulnerability audits
- **Severity:** Medium (Unverified) | **Effort:** S
- **Evidence:**
  - `go.mod:1-10` & `go.sum:1-6`: committed lockfile with `go 1.26.5`, `github.com/lib/pq v1.12.3`, `golang.org/x/crypto v0.54.0`, `golang.org/x/sys v0.47.0`.
  - `Dockerfile:1,12,20`:
    ```dockerfile
    FROM golang:1.26-alpine AS builder
    ...
    FROM alpine:3.20
    ...
    pip install --no-cache-dir --break-system-packages python-docx==1.1.2
    ```
  - `docker-compose.yml:34,55`: unpinned mutable image tags `postgres:16-alpine`, `clamav/clamav:1.4`.
  - **Unverified:** Vulnerability scanners (`govulncheck`, `pip-audit`, `trivy`) could not be run offline in this environment.
- **Problem:** `python-docx==1.1.2` pulls unpinned transitive dependencies (notably `lxml`, which wraps native `libxml2`/`libxslt` C libraries frequently receiving CVEs) without hash verification or a lockfile. Mutable Docker base image tags allow unreviewed upstream changes, and unverified Go/Python/Alpine packages may contain known CVEs.
- **Files to change:** `Dockerfile`, `docker-compose.yml`, `scripts/requirements.txt` (new lockfile with hashes), `go.mod`, `go.sum` (if CVEs found)
- **Required change:**
  1. Generate a hash-pinned `scripts/requirements.txt` for `python-docx` and its transitive dependencies (`lxml`, `typing-extensions`) and install via `pip install --no-cache-dir --require-hashes --break-system-packages -r /app/scripts/requirements.txt` in `Dockerfile`.
  2. Run vulnerability scans using the exact commands below and upgrade any affected Go/Python/Alpine packages.
  3. Pin base images in `Dockerfile` and `docker-compose.yml` to immutable `@sha256:...` digests (or upgrade `alpine:3.20` if EOL/vulnerable).
- **Acceptance criteria:**
  - `govulncheck ./...` and `pip-audit -r scripts/requirements.txt` report zero High/Critical vulnerabilities.
  - `Dockerfile` installs Python packages with `--require-hashes`.
- **Verification:**
  ```bash
  govulncheck ./...
  pip-audit -r scripts/requirements.txt
  trivy image herasat_app:latest
  ```
- **Risks/compatibility:** Pinning `lxml` binary/source builds on Alpine may require `py3-lxml` from `apk` instead of compiling from pip source; test `scripts/generate_docx.py` inside the rebuilt Docker image.

---

### FIX-10: Stop printing plaintext bootstrap admin password to logs
- **Severity:** Low | **Effort:** S
- **Evidence:** `db.go:697-703`
  ```go
  if os.Getenv("HERASAT_DEV_MODE") == "1" {
      log.Printf("Username: admin_it")
      log.Printf("Password: %s", rawPassword)
  ```
- **Problem:** Logging plaintext passwords to stdout/stderr — even under `HERASAT_DEV_MODE=1` — risks credential leakage into CI logs, container log collectors, or terminal history.
- **Files to change:** `db.go`, `admin_handlers.go` (verify no password logging on create/reset/change)
- **Required change:**
  1. Require `HERASAT_INITIAL_ADMIN_PASSWORD` to be explicitly provided via environment/secret manager on first bootstrap (or write the one-time generated credential to a `0600` file path configured by `HERASAT_BOOTSTRAP_SECRET_FILE` and immediately zero/remove it after reading), rather than printing it to `log.Printf`.
  2. Also check `db.go:680-722` to honor `HERASAT_INITIAL_ADMIN_USERNAME` and `HERASAT_INITIAL_ADMIN_FULL_NAME` documented in `.env.example:15,17`.
  3. Grep `admin_handlers.go` to confirm passwords are never logged in `CreateUserHandler`, `ResetUserPasswordHandler`, or `ChangeMyPasswordHandler`.
- **Acceptance criteria:**
  - No `log.Printf` / `fmt.Printf` call outputs plaintext passwords anywhere in the codebase.
- **Verification:**
  ```bash
  grep -rnE "log\.(Print|Fatal)|fmt\.Print" *.go | grep -iE "pass|secret|token"
  go test -v ./tests -run "TestDB|TestAuthHardening"
  ```
- **Risks/compatibility:** Update local developer setup docs to pass `HERASAT_INITIAL_ADMIN_PASSWORD` in `.env`.

---

## 5. Human-only actions
An AI coding agent must **NOT** perform any of the following actions autonomously:

1. **Scan and (if needed) purge Git history:**
   - Because `.git/` was not present in the audit archive, an operator must run `gitleaks detect --source . --verbose` (or `trufflehog git file://.`) against the real repository.
   - If any real credentials, `.env` files, or keys exist in commit history:
     1. Immediately rotate every exposed secret (AES key, HMAC key, DB passwords, admin passwords, TLS keys).
     2. Purge history with `git filter-repo --invert-paths --path <leaked-file>` (or `--replace-text`), coordinate with all contributors, and force-push (`git push --force --all && git push --force --tags`).
2. **Generate and inject production cryptographic keys & DB passwords:**
   - Generate distinct, full-entropy 256-bit secrets for `HERASAT_AES_KEY` and `HERASAT_HMAC_KEY` (e.g. `openssl rand -hex 32` once hex decoding is wired in `FIX-05`), and strong random passwords for `herasat_user`, `herasat_app`, and `herasat_migrator`.
   - Store them in the production secret manager or root-owned `0600` `.env` file outside Git.
3. **Provision TLS certificates, DNS, and reverse proxy:**
   - Issue/renew valid TLS certificates for the production domain (`HERASAT_TLS_CERT`/`HERASAT_TLS_KEY` or upstream Nginx/Caddy/HAProxy), configure HTTP -> HTTPS redirects at the edge, and set exact production values for `HERASAT_ALLOWED_HOSTS`, `HERASAT_ALLOWED_ORIGINS`, `HERASAT_TRUSTED_PROXIES` (single reverse proxy IP/32 only!), and `HERASAT_ADMIN_ALLOWED_CIDRS`.
4. **Enable PostgreSQL TLS & rotate existing DB role passwords:**
   - Enable `ssl = on` with server certificates in PostgreSQL, run `ALTER ROLE herasat_app WITH PASSWORD '...'` and `ALTER ROLE herasat_migrator WITH PASSWORD '...'` on any existing database where `'CHANGE_IN_PRODUCTION'` was previously applied.
5. **Re-encrypt production data during key rotation:**
   - Take a verified encrypted backup first, then run `./herasat reencrypt` during a scheduled maintenance window after rotating `HERASAT_AES_KEY` (keeping the old key in `HERASAT_AES_KEY_PREVIOUS` until migration completes).

---

## 6. Additional vulnerabilities

### ADD-01: Default `HERASAT_TRUSTED_PROXIES` trusts all RFC1918 private networks (IP Spoofing)
- **Severity:** Critical | **Effort:** S
- **Evidence:** `docker-compose.yml:18`
  ```yaml
  HERASAT_TRUSTED_PROXIES: ${HERASAT_TRUSTED_PROXIES:-10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.1/32}
  ```
  Paired with `admin_auth.go:331-352`:
  ```go
  if len(trustedNets) == 0 || !ipInCIDRs(remoteIP, trustedNets) {
      return remoteHost
  }
  if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" { ... }
  ```
- **Problem:** Because the Docker Compose default trusts every RFC1918 address (`10/8`, `172.16/12`, `192.168/16`), any internal/intranet host reaching port `8080` directly can forge `X-Forwarded-For` or `X-Real-IP` headers to spoof its client IP, bypassing `AdminIPWhitelistMiddleware`, `IPRateLimiter`, `AccountLockoutManager`, and poisoning audit log IP records.
- **Files to change:** `docker-compose.yml`, `network.go`
- **Required change:**
  1. Remove the broad RFC1918 fallback in `docker-compose.yml:18`; default `HERASAT_TRUSTED_PROXIES` to empty (`${HERASAT_TRUSTED_PROXIES:-}`) or strictly `127.0.0.1/32` so operators must explicitly specify the exact reverse proxy IP/CIDR (e.g., `172.20.0.2/32`).
  2. In `network.go:InitNetworkSecurity()`, log a loud warning (or fail closed when `HERASAT_DEV_MODE != 1`) if any `HERASAT_TRUSTED_PROXIES` CIDR has a prefix length broader than `/24` for IPv4 (e.g., `/8`, `/12`, `/16`).
- **Acceptance criteria:**
  - `docker-compose.yml` does not default `HERASAT_TRUSTED_PROXIES` to `10.0.0.0/8`, `172.16.0.0/12`, or `192.168.0.0/16`.
  - Requests from non-proxy private IPs ignore `X-Forwarded-For` / `X-Real-IP`.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestGetIP|TestDeployment"
  ```
- **Risks/compatibility:** Reverse-proxy deployments must set `HERASAT_TRUSTED_PROXIES` to the exact proxy IP in `.env`.

---

### ADD-02: Fresh-database admin bootstrap crashes due to missing `updated_at` column
- **Severity:** High | **Effort:** S
- **Evidence:**
  - `db.go:714-718`:
    ```go
    _, err = db.Exec(`
        INSERT INTO admin_users (username, password_hash, full_name, role_title, role, is_superuser, is_active, must_change_password, totp_enforced, created_at, updated_at)
        VALUES ('admin_it', $1, ..., NOW(), NOW())
        ON CONFLICT (username) DO NOTHING
    `, hashed)
    ```
  - `docker/init/01_schema.sql:48-64`: `admin_users` defines `created_at` (line 63) and has **no** `updated_at` column.
- **Problem:** On a clean database initialized from `01_schema.sql`, `bootstrapInitialAdmin` fails with a PostgreSQL undefined-column error and terminates the server (`log.Fatalf`), preventing secure initial provisioning.
- **Files to change:** `db.go`, `docker/init/01_schema.sql`, `migrations/001_initial_schema.sql`, `schema.sql`
- **Required change:** Either remove `updated_at` from the `INSERT` in `db.go:715-716` or add `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()` to `admin_users` across `01_schema.sql`, `schema.sql`, `migrations/001_initial_schema.sql`, and a new migration in `db.go:runMigrations()`.
- **Acceptance criteria:**
  - Booting against an empty database initialized solely with `docker/init/01_schema.sql` cleanly creates the initial superuser without errors.
- **Verification:**
  ```bash
  go test -v ./tests -run "TestDB|TestUpdatedAt"
  ```
- **Risks/compatibility:** Adding the column via an idempotent migration (`ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`) preserves full backward compatibility.

---

### ADD-03: Unbounded decompression in legacy V1 backup restore & plaintext temp dumps in `/tmp`
- **Severity:** Medium | **Effort:** S
- **Evidence:**
  - `backup.go:686-689`:
    ```go
    if hdr.Name == "database.sql" {
        if b, err := io.ReadAll(tr); err == nil {
            sqlContent = string(b)
        }
    }
    ```
  - `backup.go:207,214,518,537`: `os.MkdirTemp("", "herasat_backup_*")` writes unencrypted `database.sql.gz` into default `/tmp`.
  - `main.go:163-214`: CLI subcommands (`backup`, `restore`, `reencrypt`) skip `isKnownPlaceholderKey` and `RunCryptographicSelfTests`.
- **Problem:** `restoreLegacyV1Backup` reads `database.sql` without a size limit (OOM risk on crafted archives). Writing plaintext database dumps to system `/tmp` can expose decrypted SQL snapshots on shared or non-encrypted temp filesystems if the process is killed before `defer os.RemoveAll`. CLI subcommands allow running with placeholder keys.
- **Files to change:** `backup.go`, `main.go`
- **Required change:**
  1. Cap `backup.go:687` with `io.LimitReader(tr, 50<<20+1)` matching `executeRestoredSQLGz` (`backup.go:618`).
  2. Create temporary backup/restore directories inside the `0700` `backupDir` (or a dedicated `0700` tmpfs mount) instead of world-accessible `/tmp`, or pipe `pg_dump` directly into the encrypted tar stream without writing plaintext SQL to disk.
  3. Call `isKnownPlaceholderKey(aesMasterKey)` and `RunCryptographicSelfTests()` in `main.go:163-214` for `backup`, `restore`, and `reencrypt`.
- **Acceptance criteria:**
  - Legacy V1 restore rejects `database.sql` payloads > 50 MiB.
  - No plaintext SQL dump is written under `/tmp`.
  - CLI subcommands refuse placeholder keys in non-dev mode.
- **Verification:**
  ```bash
  go test -v ./tests -run TestBackup
  ```
- **Risks/compatibility:** Ensure `backupDir` has sufficient free disk space if temp files are staged there.

---

### ADD-04: Container hardening gaps and development seed script shipped in production image
- **Severity:** Medium | **Effort:** S
- **Evidence:**
  - `Dockerfile:30`: `COPY --chown=herasat:herasat scripts/ /app/scripts/` copies `scripts/seed_50_reports.go` into the production runtime container.
  - `docker-compose.yml:2-31`: `app` service lacks `cap_drop: [ALL]`, `read_only: true` (with `tmpfs: [/tmp]`), and resource limits (`mem_limit`, `pids_limit`).
- **Problem:** Shipping test/seeding scripts in production images increases attack surface, and running containers with a writable root filesystem and default Linux capabilities increases post-compromise blast radius.
- **Files to change:** `Dockerfile`, `docker-compose.yml`
- **Required change:**
  1. Replace `Dockerfile:30` with `COPY --chown=herasat:herasat scripts/generate_docx.py /app/scripts/generate_docx.py` (do not copy `seed_50_reports.go`).
  2. Add `cap_drop: [ALL]`, `read_only: true`, `tmpfs: [/tmp:size=64m,noexec,nosuid]`, and `pids_limit: 128` to the `app` service in `docker-compose.yml`.
- **Acceptance criteria:**
  - `/app/scripts/seed_50_reports.go` does not exist in the built Docker image.
  - `app` container starts healthy with `read_only: true` and `cap_drop: [ALL]`.
- **Verification:**
  ```bash
  docker build -t herasat_audit_test .
  docker run --rm --entrypoint ls herasat_audit_test -la /app/scripts
  go test -v ./tests -run TestDeployment
  ```
- **Risks/compatibility:** Verify `generate_docx.py` and `PerformBackup` write only to `/tmp` or mounted volumes (`/app/secure_uploads`, `/app/backups`) when `read_only: true` is active.

---

## 7. Instructions for the fixing agent
- Work through tasks in order; one task per commit with a clear message.
- Do not touch anything listed under "Already implemented."
- After each fix, run the project's tests/linter and the task's verification step.
- Do not add new dependencies without stating why.
- If a task is ambiguous or risky, stop and ask instead of guessing.
- Do not perform anything listed under "Human-only actions."