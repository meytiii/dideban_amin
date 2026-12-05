# 03 — Access control matrix

Roles: `superuser` (support/security), `raees_herasat` (head of security),
`edare_kol` (general directorate), `navahi_manategh` (regional expert).

All admin routes additionally require: source IP inside `HERASAT_ADMIN_ALLOWED_CIDRS`,
a valid session, and — for state-changing verbs — a CSRF header matching the cookie.
Object access is decided by `canAdminAccessReport` (`admin_handlers.go:144-162`).

| Resource / operation | superuser | raees_herasat | edare_kol | navahi_manategh | Enforced at |
|---|---|---|---|---|---|
| Report list | all | all | forwarded to them | forwarded to them | `GetReportsHandler` SQL scope |
| Report detail | all | all | forwarded only | forwarded only | `canAdminAccessReport` |
| Download attachments | all | all | forwarded only | forwarded only | `DownloadAttachmentHandler` |
| DOCX export | all | all | forwarded only | forwarded only | `ExportReportDocxHandler` |
| Mark read/unread | all | all | forwarded only | forwarded only | `ToggleReadStatusHandler` |
| Respond to reporter | all | all | forwarded only | **denied** | `RespondToReportHandler` |
| Internal notes / priority / classify | all | all | forwarded only | forwarded only | handlers + `canAdminAccessReport` |
| Forward report | all | all | to `navahi_manategh` only | denied | `ForwardReportHandler` role + recipient allowlist |
| Regional response | all | all | own forwarding | own forwarding | `SubmitRegionalResponseHandler` |
| Forwarding history | all | all | all rows of the report | **own row only** | `buildForwardingHistoryQuery` |
| Analytics | global | global | own forwarded set | own forwarded set | `GetAnalyticsHandler` |
| Delete report | yes (two-person if enabled) | no | no | no | `SuperuserAuthMiddleware` + `DeleteReportHandler` |
| Redact report | yes — second superuser approval when `HERASAT_TWO_PERSON_DELETION=true` | no | no | no | `SuperuserAuthMiddleware` + `validatePendingRedaction` |
| List pending redactions | yes | no | no | no | `GetPendingRedactionsHandler` |
| Create/update/delete users | yes | no | no | no | `SuperuserAuthMiddleware` |
| Reset password / disable 2FA / lift lockout | yes | no | no | no | `SuperuserAuthMiddleware` |
| Active sessions / terminate | yes | no | no | no | `SuperuserAuthMiddleware` |
| Audit logs / chain verify | yes | no | no | no | `SuperuserAuthMiddleware` |
| System status | yes | no | no | no | `SuperuserAuthMiddleware` |
| Profanity rules | yes | no | no | no | `SuperuserAuthMiddleware` |
| Own password change | yes | yes | yes | yes | `AdminAuthMiddleware` |
| Own 2FA setup/disable | yes | yes | yes | yes | `AdminAuthMiddleware` |

## Invariants enforced in code

- A superuser cannot deactivate, delete or demote themselves, and the last active
  superuser cannot be deactivated or demoted (`admin_handlers.go:1704-1718`).
- A superuser account cannot be toggled or deleted through the user-management routes
  (`admin_handlers.go:1638-1641, 1770-1773`).
- Any deactivation or role change revokes every session of the affected user.
- A regional user sees other regions' responses nowhere: list, detail and history all
  scope to their own forwarding row.

## Anonymous access

| Operation | Control |
|---|---|
| Submit report | captcha (single-use, ~200 answers), per-IP token bucket, 20 MiB body cap, 5-file cap, magic-byte check, ClamAV, structural inspection |
| Track report | captcha, 80-bit tracking code, per-IP token bucket |
| Follow up | captcha, tracking code, 4000-rune cap, 30 s idempotency window |
| Captcha fetch | per-IP token bucket |
| CSP report | per-IP token bucket, body capped at 64 KiB |
| Health | none (static JSON, no version detail) |
