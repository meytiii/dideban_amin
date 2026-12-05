# 06 — Logging and monitoring

## What is logged

| Event | Action name | Where |
|---|---|---|
| Successful login | `LOGIN` | `admin_auth.go:243` |
| Failed login / locked / deactivated | `FAILED_LOGIN`, `ACCOUNT_LOCKED`, `LOCKED_LOGIN_ATTEMPT`, `DEACTIVATED_LOGIN_ATTEMPT` | `admin_auth.go:92-120` |
| MFA required / failed / replayed | `MFA_REQUIRED`, `FAILED_MFA_VERIFICATION`, `REPLAYED_MFA_VERIFICATION` | `mfa.go` |
| Logout | `LOGOUT` | `admin_auth.go:382` |
| Session takeover / concurrent login | `CONCURRENT_LOGIN` kick records + SSE event | `security.go:190-237` |
| Report read / unread / responded | `MARK_READ`, `MARK_UNREAD`, `RESPOND_REPORT` | `admin_handlers.go` |
| Attachment download | `DOWNLOAD_ATTACHMENT`, `DOWNLOAD_ALL_ATTACHMENTS_ZIP` | `admin_handlers.go:1228, 1381` |
| Illegal file access | `ILLEGAL_FILE_ACCESS_ATTEMPT` | `admin_handlers.go:1211` |
| User management | `CREATE_ADMIN_USER:*`, `UPDATE_ADMIN_USER:*`, `DELETE_ADMIN_USER:*`, `TOGGLE_USER_ACTIVE:*`, `DISABLE_2FA` | `admin_handlers.go`, `mfa.go` |
| Forwarding | `FORWARD_REPORT:*_TO_*_RECIPIENTS`, `REQUEST_REPORT_DELETION`, `REJECT_REPORT_DELETION` | `admin_handlers.go` |
| Deletion / redaction | `DELETE_REPORTS`, `REPORT_REDACTION` (with field list and reason) | `admin_handlers.go` |
| Security alerts | `ADMIN_IP_WHITELIST_BLOCKED:*`, `CSRF_*`, `LOGOUT_INVALID_ORIGIN:*`, `UNAUTHORIZED_*_ATTEMPT` | middleware, csrf |
| Malware / upload rejects | `REJECTED_MALICIOUS_FILE`, `CLAMAV_SERVICE_UNAVAILABLE`, `REJECTED_UNSAFE_ZIP_PAYLOAD`, `REJECTED_ACTIVE_PDF_PAYLOAD` | `public_handlers.go` |
| Audit chain failure | startup `[AUDIT ALERT]` + fatal in strict mode | `audit.go:273-285` |

## Structure and integrity

Each entry stores username, title, action, target report id, client IP, free-text detail,
`prev_hash`, `entry_hash` and a microsecond timestamp. `entry_hash` is
HMAC-SHA256 over the previous hash and the fields, serialised by a PostgreSQL advisory
transaction lock so the chain cannot fork. The `audit_logs` table is protected by WORM
triggers and the app role has no DELETE/TRUNCATE grant.

## What is not logged

- Report content, reporter identity, message text, TOTP codes, passwords, session
  tokens. Audit rows reference a report id, never its content.
- Anonymous actions record the literal string `anonymous` rather than a client IP.
- Full request bodies. CSP violation reports are truncated to 200 characters and have
  CR/LF stripped (`main.go:124-131`).

## Log injection

Syslog output is sanitised per field: quotes, brackets and newlines removed from
structured-data values, and the MSGID restricted to 1-32 printable non-space characters
(SEC-009). The local log uses Go's `log` package; user-controlled strings that reach it
(CSP reports, audit actions) are truncated and stripped.

## Retention and shipping

- Local `audit_logs` rows: indefinite, append-only.
- Optional RFC 5424 syslog export to a SIEM (`HERASAT_SYSLOG_*`), disabled by default.
  The shipped example uses UDP; enable TCP/TLS before production export (SEC-021).
- Application stdout logs: whatever the container runtime retains; not configured here.

## Alerting

The application emits `[AUDIT ALERT]` and `CRITICAL AUDIT LOG FAILURE` lines, and the
superuser system-status endpoint exposes counts. There is no built-in alerting pipeline;
the operator must alert on those log lines and on `ADMIN_IP_WHITELIST_BLOCKED`,
`ACCOUNT_LOCKED` bursts and audit-chain verification failures. This is an operational
gap recorded in `11-residual-risk.md`, not a code defect.

## Verification

- Chain integrity: `GET /api/admin/audit-logs/verify` (superuser) and boot-time
  verification; legacy-hash latch covered by `TestAudit*`.
- WORM: `VerifyWORMTriggers` at boot checks both triggers are enabled on `audit_logs` and
  that the function body still raises (SEC-003).
- Failure behaviour: audit write failure in a destructive transaction aborts the
  operation with 503 (`admin_handlers.go:1793-1796` pattern).
