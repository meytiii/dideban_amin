# Findings Register

Engagement: Dideban-e Amin (herasat.local/backend)
Baseline commit: `36d859b` · Remediation head: see `git log --oneline`
Date: 2026-12-05
Standards: OWASP ASVS 5.0 Level 2 (Level 3 for auth, crypto, logging), OWASP Top 10:2025,
CWE for classification.

Method note: findings come from a read-only audit sweep (nine auditors over backend,
frontend and deployment, each candidate then re-read by the author) plus manual review.
The sweep's automated adversarial-verification stage was interrupted by an API rate
limit, so every finding below was verified by hand against the source before it entered
this register. Scanner tooling (gosec, govulncheck, gitleaks, trivy, semgrep, ZAP) is not
installed in this environment — see `security/03-tooling.md` for what was run instead.

## Summary

| ID | Title | Sev | CVSS | CWE | OWASP | ASVS | Status | Commit |
|---|---|---|---|---|---|---|---|---|
| SEC-017 | App connects to PostgreSQL as superuser; least-privilege role unused | High | 8.1 | CWE-250 | A01:2025 | 1.2.3 | Fixed | `734bd0d` |
| SEC-001 | Audit chain accepts unkeyed legacy hashes anywhere in the chain | High | 7.2 | CWE-347 | A08:2025 | 16.3.3 | Fixed | `97c9507` |
| SEC-002 | Forwarding history leaks every region's rows to a regional user | High | 7.1 | CWE-639 | A01:2025 | 4.2.1 | Fixed | `d7c9dc4` |
| SEC-004 | Global upload slot held across a 5-minute body read (intake DoS) | Medium | 5.3 | CWE-400 | A04:2025 | 4.4.1 | Fixed | `4473b00` |
| SEC-005 | CSRF audit throttle keyed on attacker cookie (write amplification) | Medium | 5.0 | CWE-770 | A04:2025 | 16.4.2 | Fixed | `324ce3a` |
| SEC-003 | Startup rewrites the WORM trigger function as the app role | Medium | 5.0 | CWE-693 | A08:2025 | 16.3.3 | Fixed | `a0d5625` |
| SEC-007 | Every blocked admin request wrote an audit row (amplification) | Medium | 5.0 | CWE-770 | A04:2025 | 16.4.2 | Fixed | `83d7361` |
| SEC-008 | Unbounded lockout map and `admin_login_attempts` growth | Medium | 5.0 | CWE-770 | A04:2025 | 2.2.1 | Fixed | `661c051` |
| SEC-018 | Redaction bypasses the two-person deletion control | Medium | 4.7 | CWE-693 | A04:2025 | 2.5.5 | Fixed | `853a581`, `337b804` |
| SEC-006 | Captcha answer space of 18 values (17% blind guess) | Low | 3.7 | CWE-804 | A07:2025 | 2.2.1 | Fixed | `75ace24` |
| SEC-009 | Syslog MSGID carries attacker-controlled text | Low | 3.1 | CWE-117 | A09:2025 | 16.4.1 | Fixed | `4359b63` |
| SEC-010 | Password-history table writable by the app role in schema.sql | Low | 3.4 | CWE-732 | A01:2025 | 2.1.10 | Fixed | `f9bada4` |
| SEC-011 | Bootstrap creates an admin with a password nobody can know | Low | 3.1 | CWE-1392 | A07:2025 | 5.2.1 | Fixed | `8dd833c` |
| SEC-012 | Unbounded upload filename stored in the database | Low | 3.1 | CWE-400 | A04:2025 | 5.3.3 | Fixed | `ed7e226` |
| SEC-013 | Session re-fetch failure ignored (fail-open context) | Low | 3.5 | CWE-636 | A01:2025 | 3.3.1 | Fixed | `3f050cb` |
| SEC-014 | Revocation reason consumed once; parallel requests disagree | Low | 2.6 | CWE-362 | A01:2025 | 3.3.1 | Fixed | `54c276e` |
| SEC-015 | Unbounded DOCX export subprocesses | Low | 3.3 | CWE-400 | A04:2025 | 5.2.2 | Fixed | `6b862fd` |
| SEC-016 | Re-encryption reads an arbitrary path from the database | Low | 3.1 | CWE-22 | A01:2025 | 12.3.1 | Fixed | `cf83ac4` |
| SEC-019 | Cross-IP aggregate lockout allows targeted admin lockout | Low | 3.7 | CWE-645 | A04:2025 | 2.2.1 | **Accepted risk** | — |
| SEC-020 | `sslmode=disable` shipped for the app→DB hop | Low | 3.0 | CWE-319 | A02:2025 | 9.1.1 | **Accepted risk** | — |
| SEC-021 | Syslog exporter defaults to plaintext UDP | Info | — | CWE-319 | A09:2025 | 16.4.2 | Accepted risk | — |
| SEC-022 | No row-level security; app role holds blanket DML | Info | — | CWE-732 | A01:2025 | 1.2.3 | Accepted risk | — |
| SEC-023 | Key-ring decrypt tries every key, ignoring the kid label | Info | — | CWE-320 | A02:2025 | 6.2.1 | Accepted risk | — |
| SEC-024 | MFA/takeover UA binding skipped when UA header absent | Info | — | CWE-287 | A07:2025 | 3.3.3 | Accepted risk | — |
| SEC-025 | `totp_enforced` needs the global env flag to be enforced | Info | — | CWE-693 | A07:2025 | 2.9.1 | Accepted risk | — |
| SEC-026 | Bulk report list is not audited as a read event | Info | — | CWE-778 | A09:2025 | 16.2.1 | Accepted risk | — |
| SEC-027 | Zip inspection checks inner extensions only | Info | — | CWE-434 | A05:2025 | 5.3.2 | Accepted risk | — |
| SEC-028 | Report-list preview decrypts bound ciphertext with the wrong helper | Info | — | CWE-693 | A04:2025 | 6.2.1 | Observation | — |
| SEC-029 | CSV export lacks formula-injection escaping | Info | — | CWE-1236 | A03:2025 | 1.2.4 | Observation | — |

Counts: Critical 0 · High 3 (all fixed) · Medium 6 (all fixed) · Low 12 (2 accepted) · Info 9.

## Top risks for the pentest

1. **Database privilege separation** (SEC-017, fixed) — before this engagement the
   shipped compose DSN used the PostgreSQL superuser and the stack could not boot
   without `HERASAT_DEV_MODE=1`. Now the app connects as `herasat_app` and migrations
   run once as `herasat_migrator`. Retest: connect as the app role and attempt
   `ALTER TABLE audit_logs DISABLE TRIGGER ALL` — expect permission denied.
2. **Redaction approval** (SEC-018, fixed) — with `HERASAT_TWO_PERSON_DELETION=true`,
   redaction now files a `pending_redactions` request that a different superuser must
   approve within 24 hours. Retest: request as one superuser, approve as the same user
   (expect 403), then approve as another (expect success).
3. **Audit-chain forgery by append** (SEC-001, fixed) — before this engagement, an
   INSERT-only attacker could fabricate audit entries and the verifier reported
   `valid: true`. Retest by inserting a legacy-hashed row after a keyed one.
4. **Regional compartmentalization** (SEC-002, fixed) — forwarding history used to
   return every region's rows; retest with two regional accounts on one report.
5. **Intake availability** (SEC-004, SEC-007, SEC-008, fixed) — the anonymous report
   endpoint, the blocked-IP audit path and the lockout store were all amplification
   vectors; retest with slow-body and unique-username floods.

## Findings

### SEC-017 — App connects to PostgreSQL as superuser; least-privilege role unused

```
Severity:     High
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:H/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H (8.1)
CWE:          CWE-250 (Execution with Unnecessary Privileges)
OWASP:        A01:2025 Broken Access Control
ASVS 5.0:     1.2.3, 1.3.2
Location:     docker-compose.yml:1-40, db.go:19-130, docker/init/03_least_privilege_roles.sh
Path:         compose DSN → sql.Open → every statement ran as the DB superuser and
              table owner
Impact:       Any SQL primitive or app-process compromise escalated to full database
              control: triggers could be disabled, the schema rewritten, and encrypted
              columns read with the app's own keys. The least-privilege role created in
              docker/init/03 was never used, and the shipped stack could not boot in
              production because db.go refuses a superuser connection — so the only way
              to run it was HERASAT_DEV_MODE=1, which also disabled the Host, admin-CIDR
              and TLS gates.
Evidence:     Old compose used herasat_user for both POSTGRES_USER and the app DSN;
              docker/init/03 created herasat_app/herasat_migrator with no consumer.
Fix:          Server verifies schema_migrations and runs no DDL (`InitDBServer`);
              `herasat migrate` applies migrations with HERASAT_MIGRATOR_DB_CONN; the
              compose migrate service runs once before the app and the app connects as
              herasat_app; init SQL seeds schema_migrations and makes herasat_migrator
              the table owner; WORM self-heal is skipped when the triggers verify.
Blast radius: deployment config and startup sequence; no request/response change.
Verification: go test . -run 'TestRequiredMigration|TestMissingMigration|TestInitSQL|TestServerStartup' -count=1
Status:       Fixed (734bd0d)
```

### SEC-001 — Audit chain accepts unkeyed legacy hashes anywhere in the chain

```
Severity:     High
CVSS:         CVSS:4.0/AV:N/AC:H/AT:N/PR:H/UI:N/VC:N/VI:H/VA:N/SC:N/SI:H/SA:N (7.2)
CWE:          CWE-347 (Improper Verification of Cryptographic Signature)
OWASP:        A08:2025 Software and Data Integrity Failures
ASVS 5.0:     16.3.3
Location:     audit.go:171-202 (was audit.go:238-246)
Path:         INSERT into audit_logs (the one write the WORM triggers allow) → verifier
              accepts computeLegacyAuditHash rows → /api/admin/audit-logs/verify true
Impact:       An attacker holding only INSERT can append an entry hashed with unkeyed
              SHA-256, attributing any action to any administrator, and the verifier
              reports the whole chain as valid.
Evidence:     computeLegacyAuditHash is plain SHA-256 and omits detail (audit.go:42-49);
              the old gate needed both HERASAT_AUDIT_STRICT and a cutover id, and
              .env.example ships STRICT=0 with no cutover.
Fix:          One-way latch: once a keyed entry is seen, later legacy hashes are
              rejected; cutover bound applies unconditionally; unparsable cutover id
              aborts verification.
Verification: go test . -run TestAudit -count=1 (5 cases);
              security/evidence/SEC-001/before-after.md
Status:       Fixed (97c9507)
```

### SEC-002 — Forwarding history leaks every region's rows to a regional user

```
Severity:     High
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:H/SI:N/SA:N (7.1)
CWE:          CWE-639 (Authorization Bypass Through User-Controlled Key)
OWASP:        A01:2025 Broken Access Control
ASVS 5.0:     4.2.1
Location:     admin_handlers.go:3602-3626 (was :3616-3630)
Path:         GET /api/admin/report/forward-history?id=N → query filtered only by
              report_id → every forwarding row plus response_text returned
Impact:       A navahi_manategh expert named in one forwarding row learns every other
              region's involvement, their names and titles, view/response timestamps
              and their response text — the exact data the details handler hides from
              that role (admin_handlers.go:880-940).
Evidence:     Old query had no recipient_username predicate while the list query
              (admin_handlers.go:336-341) and details handler both scope navahi.
Fix:          buildForwardingHistoryQuery adds `AND rf.recipient_username = $2` for
              navahi_manategh, and response_text decrypts through the AAD-bound helper.
Verification: go test . -run TestForwarding -count=1
Status:       Fixed (d7c9dc4)
```

### SEC-003 — Startup rewrites the WORM trigger function as the app role

```
Severity:     Medium
CVSS:         CVSS:4.0/AV:N/AC:H/AT:N/PR:H/UI:N/VC:N/VI:H/VA:N/SC:N/SI:H/SA:N (5.0)
CWE:          CWE-693 (Protection Mechanism Failure)
OWASP:        A08:2025
ASVS 5.0:     16.3.3
Location:     db.go:592-630 (was :593-628)
Path:         any app-role write primitive → replace prevent_audit_log_modification()
              body → WORM silently stops raising
Impact:       The immutability guarantee for audit_logs is unenforceable against the
              application role while the boot self-check keeps reporting compliance.
Evidence:     CREATE OR REPLACE FUNCTION ran on every boot; trigger lookups matched by
              name only, across any table.
Fix:          Create function and triggers only when absent, scope lookups to
              audit_logs, and verify at startup that the function body still contains
              RAISE EXCEPTION.
Verification: go test . -run TestImmutableAuditLogs -count=1
Status:       Fixed (a0d5625)
```

### SEC-004 — Global upload slot held across a five-minute body read

```
Severity:     Medium
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:H/SC:N/SI:N/SA:N (5.3)
CWE:          CWE-400 (Uncontrolled Resource Consumption)
OWASP:        A04:2025 Insecure Design
ASVS 5.0:     4.4.1
Location:     public_handlers.go:184-226 (was :183-196)
Path:         POST /api/report with a multipart Content-Type and no body → semaphore
              taken → read deadline extended to 5 minutes → handler blocks
Impact:       Ten silent connections from one IP (the submit limiter permits ~10 in
              steady state) deny the only anonymous whistleblowing intake channel.
Evidence:     Semaphore acquired at handler entry, before the blocking
              ParseMultipartForm; captcha at :214 ran after it.
Fix:          Parse and validate first, then take the slot for the report and
              attachment work.
Verification: go test . -run TestUploadSlot -count=1
Status:       Fixed (4473b00)
```

### SEC-005 — CSRF audit throttle keyed on an attacker-chosen cookie

```
Severity:     Medium
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N (5.0)
CWE:          CWE-770 (Allocation of Resources Without Limits)
OWASP:        A04:2025
ASVS 5.0:     16.4.2
Location:     csrf.go:19-76 (was :19-56), main.go:362
Path:         POST /api/admin/logout with a fresh random session cookie and no CSRF
              header → new throttle key each request → audit insert each request
Impact:       Unauthenticated audit_logs growth and serialisation of the process-wide
              audit mutex; the throttle map itself grew without a hard bound.
Evidence:     Key was safeAlert + ":" + hashToken(cookie) + ":" + IP; cleanup only
              removed entries older than a minute. The logout route had no rate limit.
Fix:          Key unauthenticated failures on IP + alert type, prune to a hard cap, and
              rate limit the logout route.
Verification: go test . -run TestCSRFThrottle -count=1
Status:       Fixed (324ce3a)
```

### SEC-007 — Every blocked admin request wrote an audit row

```
Severity:     Medium
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N (5.0)
CWE:          CWE-770
OWASP:        A04:2025
ASVS 5.0:     16.4.2
Location:     middleware.go:85-129 (was :76-90)
Path:         any /api/admin/* request from outside the allow-list → logAudit each time
Impact:       Unauthenticated write amplification against audit_logs and the global
              audit lock.
Fix:          One audit row per client IP per minute, bounded map.
Verification: go test . -run TestAdminIPBlockAudit -count=1
Status:       Fixed (83d7361)
```

### SEC-008 — Unbounded lockout map and login-attempt table growth

```
Severity:     Medium
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N (5.0)
CWE:          CWE-770
OWASP:        A04:2025
ASVS 5.0:     2.2.1
Location:     security.go:893-948, 1037-1113
Path:         POST /api/admin/login with invented usernames → map entry + DB row each
Impact:       Memory exhaustion and unbounded table growth by an unauthenticated caller
              able to solve the captcha.
Fix:          Cache capped at 20k with stale-first eviction; 30-minute reaper drops
              attempts older than 24 hours.
Verification: go test . -run TestLockoutCache -count=1
Status:       Fixed (661c051)
```

### SEC-018 — Redaction bypasses the two-person deletion control

```
Severity:     Medium
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:H/UI:N/VC:N/VI:H/VA:H/SC:N/SI:N/SA:N (4.7)
CWE:          CWE-693 (Protection Mechanism Failure)
OWASP:        A04:2025 Insecure Design
ASVS 5.0:     2.5.5
Location:     admin_handlers.go:2917-3100, redaction_requests.go, db.go (migration 3)
Path:         POST /api/admin/report/redact with one superuser session → description,
              reporter identity and every attachment destroyed
Impact:       The destructive outcome that DeleteReportHandler gates behind a second
              superuser was reachable in one request, so the control protected an empty
              case. Every redaction was audited with fields and reason.
Fix:          pending_redactions table (additive, reversible migration 3). With
              HERASAT_TWO_PERSON_DELETION=true the handler files a request and returns
              202; a different superuser approves within 24 hours, which runs the same
              redaction body in one transaction. Reject supported; GET
              /api/admin/report/pending-redactions lists requests. With the flag off,
              behaviour is unchanged.
Blast radius: one migration, one new GET route, no change to existing responses when the
              flag is off.
Verification: go test . -run 'TestRedaction|TestValidatePendingRedaction' -count=1
Status:       Fixed (853a581); approval screen in 337b804
```

### SEC-006 — Captcha answer space of 18 values

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:H/AT:N/PR:N/UI:N/VC:N/VI:L/VA:L/SC:N/SI:N/SA:N (3.7)
CWE:          CWE-804 (Guessable CAPTCHA)
OWASP:        A07:2025
ASVS 5.0:     2.2.1
Location:     captcha.go:367-374 (was :367-385)
Path:         GET /api/captcha → POST /api/report with captcha_answer=1 without reading
              the image
Impact:       A blind guess of "1" succeeded about 17% of the time, so the only
              anti-automation control on anonymous intake was defeated without OCR.
Fix:          Two-digit operands; about 200 answers; expression shortened to fit the
              180px canvas. Token, expiry and single-use redemption unchanged.
Verification: go test . -run TestCaptchaChallengeHasWideAnswerSpace -count=1
Status:       Fixed (75ace24)
```

### SEC-009 — Syslog MSGID carries attacker-controlled text

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:H/AT:N/PR:N/UI:N/VC:N/VI:L/VA:N/SC:N/SI:L/SA:N (3.1)
CWE:          CWE-117 (Improper Output Neutralization for Logs)
OWASP:        A09:2025
ASVS 5.0:     16.4.1
Location:     syslog.go:221-241
Path:         crafted Origin header → CSRF_INVALID_ORIGIN:<origin> → RFC 5424 MSGID
Impact:       Spaces and control characters break SIEM field parsing when the exporter
              is enabled.
Fix:          MSGID restricted to 1-32 printable non-space ASCII, NILVALUE fallback.
Verification: go test . -run TestSyslogMsgID -count=1
Status:       Fixed (4359b63)
```

### SEC-010 — Password-history table writable by the app role

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:H/AT:N/PR:H/UI:N/VC:N/VI:L/VA:N/SC:N/SI:N/SA:N (3.4)
CWE:          CWE-732
OWASP:        A01:2025
ASVS 5.0:     2.1.10
Location:     schema.sql:258-261, docker/init/01_schema.sql:260-263
Path:         app role → UPDATE/DELETE admin_password_history → password-reuse control
              can be erased
Fix:          Same REVOKE the shell init script already applied.
Verification: grep -n admin_password_history on all three files
Status:       Fixed (f9bada4)
```

### SEC-011 — Bootstrap creates an admin with a password nobody can know

```
Severity:     Low
CVSS:         CVSS:4.0/AV:L/AC:L/AT:P/PR:H/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N (3.1)
CWE:          CWE-1392 (Use of Default Credentials)
OWASP:        A07:2025
ASVS 5.0:     5.2.1
Location:     db.go:705-715, db.go:740-755
Path:         first boot without HERASAT_INITIAL_ADMIN_PASSWORD → random password
              generated and discarded → unusable account
Impact:       Operators had to bake a long-lived static credential into the environment
              to get a usable admin.
Fix:          Fail closed with a clear message; the variable is now required on first
              boot. Intentional behaviour change, documented.
Verification: go test . -run TestInitialAdminPassword -count=1
Status:       Fixed (8dd833c)
```

### SEC-012 — Unbounded upload filename

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N (3.1)
CWE:          CWE-400
OWASP:        A04:2025
ASVS 5.0:     5.3.3
Location:     public_handlers.go:182-184, :547
Fix:          sanitizeUploadFileName keeps the basename and caps at 200 runes.
Verification: go test . -run TestUploadFileName -count=1
Status:       Fixed (ed7e226)
```

### SEC-013 — Session re-fetch failure ignored

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:H/AT:P/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N (3.5)
CWE:          CWE-636 (Not Failing Securely)
OWASP:        A01:2025
ASVS 5.0:     3.3.1
Location:     admin_handlers.go:62-68 (was :62-63)
Impact:       A session that vanished between UpdateActivity and the second lookup
              continued as a zero-value AdminSession; role-scoped list and analytics
              handlers then took the unrestricted branch. Window is microseconds wide,
              hence Low.
Fix:          GetWithReason after UpdateActivity; 401 with reason when invalid.
Verification: security/evidence/SEC-013/before-after.md + full suite
Status:       Fixed (3f050cb)
```

### SEC-014 — Revocation reason consumed once

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:H/AT:N/PR:L/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N (2.6)
CWE:          CWE-362
OWASP:        A01:2025
ASVS 5.0:     3.3.1
Location:     security.go:373-397
Impact:       Parallel requests from a revoked session raced; some received
              session_invalid instead of session_terminated. No auth decision depends
              on the record.
Fix:          Keep the reason for its 24-hour window; DB row pruned after, in-memory
              map capped; logout still clears it.
Verification: go test . -run TestSessionTerminatedParallelPersistence -count=1 ×15
Status:       Fixed (54c276e)
```

### SEC-015 — Unbounded DOCX export subprocesses

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N (3.3)
CWE:          CWE-400
OWASP:        A04:2025
ASVS 5.0:     5.2.2
Location:     admin_handlers.go:4005-4013, :4186-4195
Fix:          Four-slot global limiter around the subprocess; 503 when busy.
Verification: go test . -run TestDocxExport -count=1
Status:       Fixed (6b862fd)
```

### SEC-016 — Re-encryption reads an arbitrary path from the database

```
Severity:     Low
CVSS:         CVSS:4.0/AV:L/AC:H/AT:P/PR:H/UI:N/VC:L/VI:L/VA:L/SC:N/SI:N/SA:N (3.1)
CWE:          CWE-22
OWASP:        A01:2025
ASVS 5.0:     12.3.1
Location:     migration_v2.go:23, :194
Fix:          Paths outside ./secure_uploads are skipped.
Verification: go build ./... && go vet ./...
Status:       Fixed (cf83ac4)
```

### SEC-019 — Cross-IP aggregate lockout enables targeted admin lockout

```
Severity:     Low
CVSS:         CVSS:4.0/AV:N/AC:H/AT:N/PR:N/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N (3.7)
CWE:          CWE-645 (Excessive Authentication Attempts)
OWASP:        A04:2025
ASVS 5.0:     2.2.1
Location:     security.go:1000-1010 (aggregate counter ≥ 15 failures across IPs)
Path:         three source IPs × five captcha-solved failures → 15-minute lockout of
              any known username, including the only superuser
Impact:       Availability of the admin panel; bounded to 15 minutes per attempt.
Confidence:   Confirmed (by code trace; not exercised against a live DB here)
Fix plan:     Either raise the aggregate threshold to ~50, or skip the aggregate gate
              when the per-IP counter is low, or move the check after password
              verification. Each is a posture trade-off, so it is the owner's call.
Compensating: per-IP lockout at 5 failures, captcha on every attempt, progressive
              delay up to 2s, and the account automatically unlocks after 15 minutes.
Status:       Accepted risk — pending owner acknowledgement
```

### SEC-020 — `sslmode=disable` for the app→DB hop

```
Severity:     Low
CVSS:         CVSS:4.0/AV:A/AC:H/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N (3.0)
CWE:          CWE-319
OWASP:        A02:2025
ASVS 5.0:     9.1.1
Location:     docker-compose.yml:12 with HERASAT_DB_ALLOW_INSECURE_LOCAL=true
Impact:       An attacker on the container network can read or alter the DB session.
Compensating: the DB port is bound to 127.0.0.1 and the app and DB share a private
              compose network; InitDB refuses sslmode=disable in production unless the
              escape hatch is set explicitly.
Status:       Accepted risk — document in the AFTA pack; recommend sslmode=require with
              a managed CA when the DB leaves the compose network.
```

### SEC-021 to SEC-029 — Informational

| ID | Observation | Why it is not a vulnerability |
|---|---|---|
| SEC-021 | Syslog exporter defaults to plaintext UDP (`.env.example:70`) | Disabled by default; audit data also stays in the WORM table. Enable TLS/TCP before production SIEM export. |
| SEC-022 | No row-level security; the app role holds DML on every table | Access control is enforced in handlers (`canAdminAccessReport`); RLS would be defence in depth. The app role no longer owns tables or holds DDL (SEC-017). |
| SEC-023 | `DecryptBoundField` falls back to trying every ring key, ignoring the kid label (crypto.go:340-349) | Each attempt still requires the correct AAD and a valid GCM tag, so a retired key cannot forge data; the fallback only affects which key succeeds. |
| SEC-024 | MFA/takeover UA binding is skipped when the client sends no User-Agent (mfa.go:271, :808) | IP binding still applies, tokens are single-use and expire in 3 minutes. |
| SEC-025 | Per-user `totp_enforced` is only enforced when `HERASAT_REQUIRE_2FA` is set (admin_auth.go:187) | Configuration semantics, documented; set the global flag in production. |
| SEC-026 | Bulk report listing writes no audit row (admin_handlers.go:295) | Read of data the caller is already authorised to see; the detail view is audited. Add a read event if AFTA requires it. |
| SEC-027 | Zip inspection checks inner extensions only (public_handlers.go:36-127) | Content is stored encrypted outside the web root and served only with `Content-Disposition: attachment` and `nosniff`; ClamAV scans first when enabled. |
| SEC-028 | Report-list preview calls `DecryptAES` on an AAD-bound description (admin_handlers.go:543), so the preview shows the decryption-error placeholder | Functional defect introduced by the v3 migration; the detail view and DOCX export decrypt correctly. Not a security issue — flag for the product owner. |
| SEC-029 | CSV export does not prefix `=`, `+`, `-`, `@` | The exported columns are an allowlisted category, an alphanumeric tracking code and fixed Persian labels; no free text reaches the file. |

## Refuted candidates (recorded so they are not re-reported)

| Candidate | Verdict |
|---|---|
| IDOR in `DownloadAttachmentHandler` | Not exploitable: `canAdminAccessReport` plus `report_id` in the SQL predicate plus `isWithinDirectory` containment. |
| SQL injection in report filters/sort | Not exploitable: every value is a bound parameter; only placeholder indexes are formatted. |
| Stored XSS from report description/messages in the admin panel | Not exploitable: `escapeHTML` runs before the highlight regex (admin.js:4498-4506), the public thread escapes message and sender (app.js:2490-2500), and CSP `script-src 'self'` blocks inline handlers. |
| SSRF | Not applicable: the server never fetches a user-supplied URL. |
| Open redirect | Not applicable: the only redirect is the HTTPS upgrade, and the Host header is allowlisted in production. |
| Path traversal on static files | Not exploitable: `http.Dir` plus the containment checks; dotfiles are not present in the served trees. |
| Command injection in DOCX export | Not exploitable: fixed argv, JSON on stdin, restricted environment, `cmd.Dir` in the temp dir. |
| Zip-slip in backup restore | Not exploitable: each tar entry is contained with `isWithinDirectory` and symlinks are removed first. |
| JWT weaknesses | Not applicable: no JWT; sessions are opaque 256-bit tokens stored as SHA-256 hashes. |
| Default credentials | Not applicable: no seeded accounts; placeholder keys and empty bootstrap passwords are rejected at startup. |
