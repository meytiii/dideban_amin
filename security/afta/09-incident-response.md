# 09 — Incident response

## Detect

| Signal | Source |
|---|---|
| Audit chain verification failure | boot log `[AUDIT ALERT]`, `GET /api/admin/audit-logs/verify` |
| Repeated failed logins / lockouts | `FAILED_LOGIN`, `ACCOUNT_LOCKED` actions; superuser system-status |
| Requests blocked by the admin CIDR gate | `ADMIN_IP_WHITELIST_BLOCKED` |
| CSRF failures | `CSRF_MISSING`, `CSRF_INVALID`, `CSRF_INVALID_ORIGIN` |
| Malware in uploads | `REJECTED_MALICIOUS_FILE`, ClamAV availability alerts |
| Session takeover | `CONCURRENT_LOGIN` kick records, SSE `session_revoked` |
| Illegal file access | `ILLEGAL_FILE_ACCESS_ATTEMPT` |
| Application errors | container stderr |

## Triage

1. Identify the account, source IP and report ids from the audit rows for the event.
2. Confirm whether the actor was authorised (compare `admin_username` and role with the
   action).
3. If credentials are suspected: terminate sessions
   (`POST /api/admin/sessions/terminate`), reset the password, disable 2FA for that
   account, and check `admin_password_history`.

## Contain

| Scenario | Action |
|---|---|
| Compromised admin account | terminate all sessions for the user (role change or deactivation revokes them automatically), reset password, rotate TOTP |
| Compromised application host | stop the container, rotate `HERASAT_AES_KEY`/`HERASAT_HMAC_KEY` (HMAC rotation requires archiving the chain), restore from the last verified backup |
| Compromised database role | revoke the role, rotate the DSN password, verify the audit chain and WORM triggers |
| Malware upload | the file is rejected before storage; if stored before a scanner update, locate by hash in `evidence_files.file_hash` and redact |
| Report content leak | identify the tracking code, notify the affected reporter per policy, record the incident in the audit trail |

## Notify

Escalation path is organisational and not encoded in the application. The technical
contact for this engagement is the repository owner. AFTA notification obligations and
the regulator's timeline must be supplied by the owner; they are not invented here.

## Recover

1. Restore the database and uploads from the most recent encrypted backup
   (`herasat restore <file>`), then re-run `GET /api/admin/audit-logs/verify`.
2. Re-encrypt with the new key (`herasat reencrypt`).
3. Confirm the WORM triggers and app-role privileges at boot (the server refuses to start
   otherwise).

## Post-mortem

Record: timeline from audit rows, the control that failed, the control that detected it,
and a finding ID if the cause is a code defect. Add a regression test before closing.

## Gaps

- No automated alerting pipeline; the operator must wire the log lines above into their
  SIEM/monitoring.
- No built-in incident register; keep it with the AFTA evidence pack.
