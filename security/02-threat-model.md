# Threat Model

Product: Dideban-e Amin — confidential whistleblowing portal for Hamedan education
security office. Anonymous citizens submit reports with evidence; a small set of
administrators triage, forward, respond, and archive them.

## 1. Assets

| Asset | Where it lives | Sensitivity |
|---|---|---|
| Reporter identity (name, phone) | `reports.reporter_name`, `reports.reporter_phone`, AES-256-GCM, AAD-bound | Critical — disclosure can endanger a person |
| Report body, internal notes, admin responses | `reports.*`, `report_messages.message`, `report_forwardings.response_text`, encrypted | Critical |
| Evidence files | `./secure_uploads/*` encrypted blobs + `evidence_files` metadata | Critical |
| Tracking codes | `reports.tracking_code` (AES) + `tracking_code_hash` (HMAC) | High — possession authorises access |
| Admin credentials | `admin_users.password_hash` (Argon2id), `totp_secret` (AES, AAD-bound) | Critical |
| Sessions | `admin_sessions` (SHA-256 token hash), cookie value | High |
| Audit trail | `audit_logs` HMAC chain, WORM triggers, syslog export | High — integrity evidence |
| Encryption keys | `HERASAT_AES_KEY`, `HERASAT_HMAC_KEY`, derived subkeys | Critical |
| Backups | `./backups` encrypted archives | Critical |

## 2. Actors

| Actor | Capability |
|---|---|
| Anonymous internet user | Public routes only; can submit, track with a valid code, follow up |
| Authenticated admin (`edare_kol`, `navahi_manategh`) | Sees only reports forwarded to them |
| `raees_herasat` | Sees all reports, cannot manage users |
| Superuser (`superuser`) | User management, sessions, audit, delete/redact |
| Compromised dependency | Build/runtime supply chain |
| Insider / malicious admin | Legitimate credentials, over-broad curiosity |
| Automated scanner | Blind probing of paths, headers, parameters |
| Operator | Holds env secrets and DB access |

## 3. Trust boundaries

1. Browser ↔ server (TLS or trusted reverse proxy with `X-Forwarded-Proto`).
2. Reverse proxy ↔ app (`HERASAT_TRUSTED_PROXIES` decides whether `X-Forwarded-For` is believed).
3. Admin network ↔ app (`HERASAT_ADMIN_ALLOWED_CIDRS`).
4. Server ↔ PostgreSQL (network + role privileges).
5. Server ↔ filesystem (`./secure_uploads`, `./backups`, `frontend/`).
6. Server ↔ ClamAV daemon (plain TCP, fail-closed by default).
7. Server ↔ syslog/SIEM collector (optional, off by default).
8. Server ↔ Python DOCX subprocess (env inheritance, temp files).
9. Container ↔ host (non-root, read-only rootfs, dropped caps).
10. CI/build ↔ registry (base images, pip hashes).

## 4. Data flow

```mermaid
flowchart LR
  A[Citizen browser] -->|HTTPS multipart + captcha| B[Go server]
  B -->|ClamAV scan| C[clamav]
  B -->|magic bytes, PDF/OOXML/ZIP inspect| B
  B -->|AES-256-GCM + AAD, random nonce| D[(PostgreSQL)]
  B -->|encrypted blob 0600| E[(secure_uploads)]
  B -->|tracking code HMAC| D
  F[Admin browser] -->|session cookie + CSRF| B
  B -->|row-scope check| D
  B -->|decrypt on demand| F
  B -->|HMAC chain| G[(audit_logs WORM)]
  G -->|optional| H[SIEM syslog]
  B -->|AES-GCM archive| I[(backups)]
  B -->|python subprocess| J[docx export]
```

## 5. Abuse cases per entry point

| Entry point | Abuse |
|---|---|
| `POST /api/report` | Flood with junk (rate limit + captcha), upload malware (ClamAV + magic bytes), zip bomb (entry/size caps), stored XSS payload in description later rendered by admin UI (must be escaped client-side or rejected), oversize body |
| `POST /api/report/track` | Brute-force tracking codes (80-bit space, captcha, rate limit), use response to learn report state, enumeration by error text |
| `POST /api/report/follow-up` | Spam a report whose code leaked; inject markup into admin thread |
| `GET /api/captcha` | Harvest and solve offline; captcha prediction/reuse |
| `POST /api/admin/login` | Credential stuffing (lockout + captcha + delay), user enumeration via error code/timing, session fixation, takeover-token replay |
| `POST /api/admin/login/verify-mfa` | OTP brute force (5 attempts → 15 min lockout), replay of a used TOTP, MFA token replay |
| `GET /api/admin/reports` | IDOR to other regions' reports, SQLi via sort/filter, mass export via `page_size=all` |
| `GET /api/admin/report` | IDOR by incrementing `id` |
| `GET /api/admin/download` | IDOR to another report's evidence, path traversal via decrypted path |
| `POST /api/admin/respond` | Cross-region response, spoofed responder identity |
| `POST /api/admin/report/forward` | Forward to arbitrary recipient, escalate visibility |
| `POST /api/admin/report/delete` | Superuser-only; two-person rule bypass |
| User management routes | Privilege escalation, mass assignment of `role`/`is_superuser`, self-deletion, disabling 2FA of others |
| `GET /api/admin/sessions` | Session token material leakage |
| `GET /api/admin/audit-logs` | Tamper evidence bypass, PII over-exposure |
| `GET /api/admin/export-docx` | Command/argument injection into Python, XML entity expansion, temp-file disclosure |
| Static `/admin/` | Forced browsing from outside the admin CIDR, source disclosure |
| `/health`, `/api/server-time` | Version/banner leakage, clock oracle |
| CSP report | Log injection/flood |

## 6. What a pentester will try first

1. `/.git/config`, `/.env`, `/*.bak`, `/backups/`, directory listing.
2. `GET /health`, `/debug/pprof/*`, `/metrics` (not registered — expect 404).
3. Default creds on `/api/admin/login`; user enumeration via `invalid_credentials` vs `account_deactivated`.
4. Captcha bypass: reuse a solved captcha id, submit with empty captcha, race two submissions.
5. IDOR: log in as a low-privilege regional user, iterate `GET /api/admin/report?id=N`.
6. `X-Forwarded-For` spoofing to defeat lockout and the admin CIDR gate (depends on `HERASAT_TRUSTED_PROXIES`).
7. Tracking-code brute force and timing.
8. Upload: SVG with script, `.php.jpg`, double extension, zip-slip, 100 MB file.
9. SSRF to `169.254.169.254` — expected: no user-controlled outbound fetch exists.
10. CSP bypass: inline handlers, `javascript:` in `href` built from API data, DOM XSS through report text.
11. CSRF: cross-site form post to `/api/admin/respond` with a session cookie (SameSite=Strict + header token should block).
12. Clickjacking (frame-ancestors none), HSTS presence, TLS 1.0/1.1, weak ciphers.
13. Error verbosity: SQL errors, stack traces, Persian-only generic messages expected.
14. Session: logout invalidation, concurrent-login kick, cookie flags, token in URL.
15. Business logic: forward a report to yourself to gain visibility; remove another admin's forwarding; delete with one person.
