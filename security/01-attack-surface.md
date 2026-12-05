# Attack Surface Inventory

Repository: `Setad_Khabari_HMD` (module `herasat.local/backend`)
Baseline commit: `8d40e3d` (after test relocation; code identical to `36d859b`)
Date: 2026-12-05

All routes are registered on a single `http.ServeMux` in `main.go:340-408`. Go 1.22
method+path patterns are used, so method mismatch yields 405 from the mux itself.

## 1. Entry points that are routes

Middleware is written outermost-first. `secureHeadersMiddleware` and
`RequireHTTPSMiddleware` wrap the whole mux (`main.go:422`), so every response —
including 404/405 — receives security headers.

| # | Method | Path | Auth | Role gate | Handler | Registered at |
|---|---|---|---|---|---|---|
| 1 | GET | `/health` | none | none (HTTPS gate bypassed) | `healthCheck` | `main.go:344` |
| 2 | GET | `/api/server-time` | none | admin CIDR | `GetServerTimeHandler` | `main.go:345` |
| 3 | GET | `/api/admin/server-time` | none | admin CIDR | `GetServerTimeHandler` | `main.go:346` |
| 4 | GET | `/api/captcha` | none | none (rate limited) | `GetCaptchaHandler` | `main.go:347` |
| 5 | POST | `/api/report` | none | none (captcha + rate limit) | `SubmitReportHandler` | `main.go:349` |
| 6 | POST | `/api/report/track` | none | none (captcha + rate limit) | `TrackReportHandler` | `main.go:350` |
| 7 | POST | `/api/report/follow-up` | none | none (captcha + rate limit) | `SubmitFollowUpHandler` | `main.go:351` |
| 8 | POST | `/api/security/csp-report` | none | none (rate limited) | `CSPReportHandler` | `main.go:354` |
| 9 | POST | `/api/admin/login` | none | admin CIDR | `LoginHandler` | `main.go:356` |
| 10 | POST | `/api/admin/login/verify-mfa` | none | admin CIDR | `VerifyMFAHandler` | `main.go:357` |
| 11 | GET | `/api/admin/events` | session | any admin | `AdminEventsHandler` (SSE) | `main.go:358` |
| 12 | POST | `/api/admin/2fa/setup` | session + CSRF | any admin | `Setup2FAHandler` | `main.go:359` |
| 13 | POST | `/api/admin/2fa/enable` | session + CSRF | any admin | `Enable2FAHandler` | `main.go:360` |
| 14 | POST | `/api/admin/2fa/disable` | session + CSRF | any admin | `Disable2FAHandler` | `main.go:361` |
| 15 | POST | `/api/admin/logout` | none (session cookie) | admin CIDR + CSRF | `LogoutHandler` | `main.go:362` |
| 16 | GET | `/api/admin/me` | session | any admin | `GetCurrentAdminHandler` | `main.go:363` |
| 17 | POST | `/api/admin/toggle-read` | session + CSRF | any admin | `ToggleReadStatusHandler` | `main.go:364` |
| 18 | POST | `/api/admin/respond` | session + CSRF | any admin | `RespondToReportHandler` | `main.go:365` |
| 19 | POST | `/api/admin/report/internal-notes` | session + CSRF | any admin | `UpdateInternalNotesHandler` | `main.go:366` |
| 20 | POST | `/api/admin/report/set-priority` | session + CSRF | any admin | `SetReportPriorityHandler` | `main.go:367` |
| 21 | POST | `/api/admin/report/classify` | session + CSRF | any admin | `ClassifyReportHandler` | `main.go:368` |
| 22 | GET | `/api/admin/reports` | session | any admin (row-scoped) | `GetReportsHandler` | `main.go:369` |
| 23 | GET | `/api/admin/report` | session | any admin (row-scoped) | `GetReportDetailsHandler` | `main.go:370` |
| 24 | GET | `/api/admin/download` | session | any admin (row-scoped) | `DownloadAttachmentHandler` | `main.go:371` |
| 25 | GET | `/api/admin/report/export-docx` | session | any admin (row-scoped) | `ExportReportDocxHandler` | `main.go:372` |
| 26 | GET | `/api/admin/forwarding-recipients` | session | any admin | `GetForwardingRecipientsHandler` | `main.go:373` |
| 27 | POST | `/api/admin/report/forward` | session + CSRF | any admin | `ForwardReportHandler` | `main.go:374` |
| 28 | GET | `/api/admin/report/forward-history` | session | any admin (row-scoped) | `GetForwardingHistoryHandler` | `main.go:375` |
| 29 | POST | `/api/admin/report/regional-response` | session + CSRF | any admin | `SubmitRegionalResponseHandler` | `main.go:376` |
| 30 | POST | `/api/admin/report/remove-forward` | session + CSRF | any admin | `RemoveForwardingHandler` | `main.go:377` |
| 31 | GET | `/api/profanity-rules` | session | **superuser** | `GetProfanityRulesHandler` | `main.go:379` |
| 32 | POST | `/api/admin/change-my-password` | session + CSRF | any admin | `ChangeMyPasswordHandler` | `main.go:381` |
| 33 | POST | `/api/admin/report/delete` | session + CSRF | **superuser** | `DeleteReportHandler` | `main.go:383` |
| 34 | POST | `/api/admin/report/redact` | session + CSRF | **superuser** (second approver when two-person is on) | `RedactReportHandler` | `main.go:384` |
| 34a | GET | `/api/admin/report/pending-redactions` | session | **superuser** | `GetPendingRedactionsHandler` | `main.go:385` |
| 35 | GET | `/api/admin/users` | session | **superuser** | `GetUsersHandler` | `main.go:385` |
| 36 | POST | `/api/admin/users/create` | session + CSRF | **superuser** | `CreateUserHandler` | `main.go:386` |
| 37 | POST | `/api/admin/users/update` | session + CSRF | **superuser** | `UpdateUserHandler` | `main.go:387` |
| 38 | POST | `/api/admin/users/toggle-active` | session + CSRF | **superuser** | `ToggleUserActiveHandler` | `main.go:388` |
| 39 | POST | `/api/admin/users/delete` | session + CSRF | **superuser** | `DeleteUserHandler` | `main.go:389` |
| 40 | POST | `/api/admin/users/reset-password` | session + CSRF | **superuser** | `ResetUserPasswordHandler` | `main.go:390` |
| 41 | POST | `/api/admin/users/extend-password` | session + CSRF | **superuser** | `ExtendUserPasswordHandler` | `main.go:391` |
| 42 | POST | `/api/admin/users/expire-password` | session + CSRF | **superuser** | `ExpireUserPasswordHandler` | `main.go:392` |
| 43 | POST | `/api/admin/users/bulk-action` | session + CSRF | **superuser** | `BulkUserActionHandler` | `main.go:393` |
| 44 | POST | `/api/admin/users/lift-lockout` | session + CSRF | **superuser** | `LiftUserLockoutHandler` | `main.go:394` |
| 45 | POST | `/api/admin/users/disable-2fa` | session + CSRF | **superuser** | `DisableUser2FAHandler` | `main.go:395` |
| 46 | GET | `/api/admin/sessions` | session | **superuser** | `GetActiveSessionsHandler` | `main.go:396` |
| 47 | POST | `/api/admin/sessions/terminate` | session + CSRF | **superuser** | `TerminateSessionHandler` | `main.go:397` |
| 48 | GET | `/api/admin/audit-logs` | session | **superuser** | `GetAuditLogsHandler` | `main.go:398` |
| 49 | GET | `/api/admin/audit-logs/verify` | session | **superuser** | `VerifyAuditLogsHandler` | `main.go:399` |
| 50 | GET | `/api/admin/system-status` | session | **superuser** | `GetSystemStatusHandler` | `main.go:400` |
| 51 | GET | `/api/admin/analytics` | session | any admin (row-scoped) | `GetAnalyticsHandler` | `main.go:401` |
| 52 | GET | `/api/admin/notifications` | session | any admin | `GetNotificationsHandler` | `main.go:403` |
| 53 | POST | `/api/admin/notifications/mark-read` | session + CSRF | any admin | `MarkNotificationReadHandler` | `main.go:404` |
| 54 | POST | `/api/admin/notifications/mark-all-read` | session + CSRF | any admin | `MarkAllNotificationsReadHandler` | `main.go:405` |

### Authorization layers

1. `secureHeadersMiddleware` — Host allowlist, CSP, CORS, security headers (`main.go:17-101`).
2. `RequireHTTPSMiddleware` — TLS or trusted-proxy `X-Forwarded-Proto` (`middleware.go:31-66`).
3. `AdminIPWhitelistMiddleware` — source-CIDR gate using `getIP` (`middleware.go:76-90`, `network.go:193-228`).
4. `AdminAuthMiddleware` — session lookup, cookie refresh, forced password/2FA gate (`admin_handlers.go:31-131`).
5. `SuperuserAuthMiddleware` — `IsSuperuser || Role=="superuser"` (`admin_handlers.go:133-142`).
6. `CSRFMiddleware` — Origin/Referer check + double-submit constant-time compare (`csrf.go:87-122`).
7. Per-object gate — `canAdminAccessReport` (`admin_handlers.go:144-162`).
8. `RateLimitMiddleware` — token bucket keyed by normalized client IP (`security.go:871-885`).
9. `LimitBodyMiddleware` — 256 KiB JSON cap (`middleware.go:11-18`); upload route uses its own 20 MiB cap.
10. `RequireJSONMiddleware` — `Content-Type: application/json` (`middleware.go:20-29`).

Routes that bypass layers 3–6 deliberately: 1–8 (public/health), 15 (logout — CIDR+CSRF but
no session), 9–10 (login endpoints — CIDR+rate limit only).

## 2. Non-route entry points

| Entry point | File:line | Notes |
|---|---|---|
| CLI `backup <path>` | `main.go:217-227` | Runs with same env secrets; writes encrypted backup |
| CLI `restore <path>` | `main.go:228-236` | Consumes attacker-supplied file if operator is tricked |
| CLI `reencrypt` | `main.go:237-244` | Key-rotation path |
| Auto-backup ticker | `backup.go` via `StartAutoBackup` (`main.go:331`) | Interval/retention from env |
| Session reaper | `security.go:718-748` | Deletes expired sessions and kicks |
| Captcha reaper | `captcha.go` via `StartedCaptchas` | Purges used captchas |
| SSE broker goroutine | `events.go:47-95` | Per-client buffered channel (32) |
| Audit syslog shipper | `syslog.go` | Outbound UDP/TCP/TLS to `HERASAT_SYSLOG_ADDR` |
| DOCX generator subprocess | `admin_handlers.go:3989+`, `scripts/generate_docx.py` | Python child process |
| ClamAV TCP client | `clamav.go:120-203` | Outbound to `HERASAT_CLAMAV_ADDR` |
| DB connection | `db.go:20-71` | `HERASAT_DB_CONN`, runtime DDL migrations |
| Static file server (public) | `main.go:407`, `middleware.go:170-227` | `./frontend/public` |
| Static file server (admin) | `main.go:408` | `./frontend/admin`, CIDR-gated |
| CSP report sink | `main.go:133-153` | Unauthenticated POST, logged |
| Health probe | `main.go:103-107` | Static JSON |

## 3. Inputs

| Input class | Where | Validated by |
|---|---|---|
| Multipart form (category, description, name, phone, up to 5 files ≤20 MiB) | `public_handlers.go:182-587` | category allowlist, rune limits, phone sanitizer, magic bytes, ClamAV, PDF/OOXML/ZIP inspectors, encryption at rest |
| JSON body `{tracking_code, captcha_*}` | `public_handlers.go:608-698` | tracking-code charset/length, captcha |
| JSON body `{tracking_code, message}` | `public_handlers.go:700-835` | charset, 4000 runes, profanity filter, 30 s idempotency |
| Login JSON (username, password, captcha, takeover token) | `admin_auth.go:33-268` | captcha, lockout, Argon2 verify, HMAC takeover token |
| MFA JSON (mfa_token, totp_code) | `mfa.go:297-...` | HMAC token, single-use nonce, TOTP replay store, lockout |
| Admin JSON bodies (report_id, user_id, notes, response, filters) | `admin_handlers.go` (all POSTs) | `DisallowUnknownFields` on several, per-handler validation |
| Query params (`page`, `page_size`, `q`, `category`, `priority`, `classification`, `read_status`, `id`) | `admin_handlers.go:295-568` | int parsing, cap 100, parameterized SQL |
| Cookies `herasat_admin_session`, `herasat_csrf` | `admin_auth.go`, `csrf.go` | SHA-256 hash lookup, constant-time compare |
| Headers `Origin`, `Referer`, `Host`, `X-Forwarded-For`, `X-Real-IP`, `X-Forwarded-Proto`, `X-CSRF-Token`, `Content-Type`, `Accept-Encoding` | global | allowlist / trusted-proxy logic |
| Uploaded filename | `public_handlers.go:544` | `filepath.Base` + NUL strip; stored name is generated |
| Downloaded attachment id | `admin_handlers.go:1160-1390` | `canAdminAccessReport` then decrypted path |

## 4. Sinks

| Sink | Location | Reached by |
|---|---|---|
| SQL execution | `db.go`, `security.go`, `admin_handlers.go`, `public_handlers.go`, `audit.go`, `backup.go` | all handlers; parameterized `$n` throughout |
| Filesystem write | `public_handlers.go:523`, `backup.go`, `admin_handlers.go` (docx temp) | uploads, backups, exports |
| Filesystem read | `admin_handlers.go:1202,1277,1326`, `middleware.go:170-227` | downloads, static serving |
| HTML/template output | none (no `html/template` use; JSON only) | — |
| HTTP redirect | `middleware.go:60-62` (HTTPS upgrade) | any plaintext request |
| Outbound HTTP | none found (no `http.Client` to user-supplied URLs) | — |
| Subprocess | `admin_handlers.go` docx export → `python3 generate_docx.py` | superuser/admin export |
| Deserialization | `json.Decoder` on request bodies; `archive/zip` on uploads | all JSON routes, upload pipeline |
| Logging | `log.Printf`, `logAudit`, syslog | all handlers |
| Response headers | `main.go:56-67`, `middleware.go` | all responses |

## 5. Frontend

| Element | Location | Notes |
|---|---|---|
| Public forms | `frontend/public/index.html` | report submit, tracking, follow-up; captcha |
| Admin shell | `frontend/admin/index.html` (static markup) | all views pre-rendered; JS toggles |
| Advanced panel tabs | users, audit, sessions, system, pending redactions (`#adv-view-redactions`) | redaction tab lists `pending_redactions` and posts approve/reject |
| JS bundles | `frontend/public/js/app.js` (149 KB), `frontend/admin/js/admin.js` (611 KB), `confirm.js`, `tatweel.js`, `preloader.js` | local only, no CDN, no SRI needed |
| `fetch` calls | `app.js`, `admin.js` | send `X-CSRF-Token`, `credentials: same-origin` |
| Inline scripts | 1 JSON-LD block (`public/index.html:38`); all executable JS is external | compatible with `script-src 'self'` |
| Inline event handlers | none found in admin/public HTML (`on*=` scan) | CSP-safe |
| External links | `https://shekayat.medu.ir` with `rel="noopener noreferrer"` | fine |
| Third-party assets | none | matches "no external dependencies" rule |
| Token storage | cookies only (`HttpOnly` session, readable CSRF) | no localStorage/sessionStorage tokens (verify in audit) |

## 6. Configuration surface

| File | Risk notes |
|---|---|
| `.env.example` | Documents every secret; DB example user is `herasat_user` |
| `Dockerfile` | Multi-stage, non-root uid 10001, no `latest` tag on final image, `--require-hashes` pip |
| `docker-compose.yml` | `read_only: true`, `cap_drop: ALL`, `no-new-privileges`, pids limit, loopback port bind, `sslmode=disable` on the internal network with `HERASAT_DB_ALLOW_INSECURE_LOCAL=true` |
| `docker/init/01_schema.sql`, `03_least_privilege_roles.sh` | Creates `herasat_app` (no audit DML) and `herasat_migrator`; app DSN still points at the superuser `herasat_user` |
| `schema.sql` | WORM triggers on `audit_logs`; least-privilege block |
| `scripts/requirements.txt` | Hash-pinned Python deps |
| `.gitignore` / `.dockerignore` | `.env`, backups, uploads excluded |

## 7. Secrets

- `HERASAT_AES_KEY` (32 bytes / 64 hex), `HERASAT_HMAC_KEY` (must differ), `HERASAT_AES_KEY_PREVIOUS` (key ring), `HERASAT_DB_CONN`, `HERASAT_INITIAL_ADMIN_PASSWORD`.
- Placeholder keys are rejected at startup unless `HERASAT_DEV_MODE=1` (`crypto.go:51-79`, `main.go:296-302`).
- History scan for private keys, cloud tokens, and `KEY=` literals found only documentation examples in `.agents/skills/...` (no live secret). See `security/baseline/env.txt` for the tool gap: `gitleaks` is not installed in this environment.
