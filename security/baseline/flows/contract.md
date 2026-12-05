# Behaviour contract — captured flows

Captured by `httptest` against the real handlers (no database; DB-dependent steps are
marked). This file is the reference for the end-of-engagement diff.

## 1. Public report submission — `POST /api/report`

```
Content-Type: multipart/form-data
fields: captcha_id, captcha_answer, category, description (>=50 runes), reporter_name?, reporter_phone?, evidence[] (<=5)

bad captcha                    -> 400 text/plain  "کد امنیتی اشتباه است یا منقضی شده است."
missing category/description   -> 400 text/plain  "Missing required fields"
category not in allowlist      -> 400 text/plain  Persian message
description < 50 / > 5000      -> 400 text/plain  Persian message
> 5 files                      -> 400 text/plain  "حداکثر ۵ فایل پیوست مجاز است."
file > 20 MiB total            -> 400 text/plain  Persian message
magic-byte mismatch            -> 415 text/plain  Persian message
ClamAV infected                -> 400 text/plain  Persian message
upload slots busy              -> 503 text/plain  "سامانه در حال حاضر تحت بار کاری بالا است…"
success                        -> 200 application/json {"status":"success","message":…,"tracking_code":"<16 chars>"}
```

Verified by `TestUploadSlotIsNotTakenByInvalidRequests`, `TestUploadSlotRejectsWhenSaturated`.

## 2. Track a report — `POST /api/report/track`

```
application/json {"tracking_code","captcha_id","captcha_answer"}
bad JSON                -> 400 text/plain "Bad request"
bad captcha             -> 400 text/plain Persian
invalid code shape      -> 400 text/plain "کد پیگیری نامعتبر است."
unknown code            -> 404 text/plain "گزارشی با این کد پیگیری یافت نشد."
success                 -> 200 application/json PublicReportStatus
```

## 3. Follow-up — `POST /api/report/follow-up`

```
application/json {"tracking_code","message","captcha_id","captcha_answer"}
missing fields -> 400 text/plain
> 4000 runes   -> 400 text/plain
unknown code   -> 404 text/plain
success        -> 200 application/json {"status":"success",…}
duplicate within 30 s -> 200 same body, no new row
```

## 4. Admin login — `POST /api/admin/login`

```
application/json {"username","password","captcha_id","captcha_answer"[,"force_takeover","takeover_token"]}
bad JSON            -> 400 application/json {"error":"bad_request"}
bad captcha         -> 400 {"error":"invalid_captcha"}
locked              -> 429 {"error":"account_locked","lockout_minutes":N}
unknown user / bad pw -> 401 {"error":"invalid_credentials"}   (Argon2 dummy verify, progressive delay)
inactive            -> 403 {"error":"account_deactivated"}
2FA enabled         -> 200 {"status":"mfa_required","mfa_token":"<b64>.<sig>"}
active session      -> 409 {"status":"session_active_conflict","takeover_token":…}
success             -> 200 {"status":"login_successful",…,"csrf_token":…}
cookies on success:
  herasat_admin_session  HttpOnly  SameSite=Strict  Path=/  Expires=+15m  Secure=<config>
  herasat_csrf           readable  SameSite=Strict  Path=/  Expires=+15m  Secure=<config>
```

## 5. MFA verify — `POST /api/admin/login/verify-mfa`

```
{"mfa_token","totp_code"}
bad/expired/reused token -> 401 {"error":"mfa_token_expired"}
locked                   -> 429 {"error":"account_locked"}
wrong code               -> 401 {"error":"invalid_otp"}
replayed code            -> 409 {"error":"invalid_otp"}
success                  -> 200 same session cookies as login
```

## 6. Session-protected admin call — `GET /api/admin/me`

```
no cookie            -> 401 {"error":"session_missing"}
invalid/expired      -> 401 {"error":"session_invalid"|"session_expired"}
concurrent login     -> 401 {"error":"concurrent_login"}
terminated           -> 401 {"error":"session_terminated"}
success              -> 200 profile JSON + X-CSRF-Token header + refreshed cookies
```

## 7. State-changing admin call (e.g. `POST /api/admin/toggle-read`)

```
missing CSRF header  -> 403 {"error":"csrf_missing"}
header != cookie     -> 403 {"error":"csrf_invalid"}
foreign Origin       -> 403 {"error":"origin_invalid"}
not authorised       -> 403 text/plain or {"error":"forbidden"}
success              -> 200 {"status":"success"}
```

## 8. Logout — `POST /api/admin/logout`

```
success -> 200 {"status":"logged_out"} and both cookies cleared (Max-Age=-1)
flood   -> 429 after the login limiter is exhausted (SEC-005 change)
```

## 9. Static serving

```
GET /                 -> 200 text/html frontend/public/index.html, Cache-Control: no-cache
GET /js/app.js        -> 200 application/javascript
GET /admin/           -> 200 only from an allowed admin CIDR, else 403 text/html
GET /nonexistent.html -> 404 with frontend/public/404.html body
GET /health           -> 200 {"status":"secure_system_active"} (HTTPS gate bypassed)
```

## 10. Headers on every response

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; …; frame-ancestors 'none'
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=()
Strict-Transport-Security: max-age=31536000; includeSubDomains   (only when cookie-secure)
```

## End-of-engagement diff

To be filled after the last remediation commit: re-run the flows above and record every
difference. Changes made so far that touch a captured flow:

| Flow | Change | Reason |
|---|---|---|
| 1 | upload-slot refusal now happens after captcha/field validation | SEC-004 |
| 8 | logout can now return 429 under flood | SEC-005 |
| 1 | captcha challenge shows two-digit operands | SEC-006 |
| 6 | a session that vanishes mid-request now returns 401 instead of continuing | SEC-013 |
| 6 | revoked sessions now consistently report `session_terminated` | SEC-014 |
| 7 | redaction returns `202 pending_approval` when `HERASAT_TWO_PERSON_DELETION=true`, and a new `GET /api/admin/report/pending-redactions` exists | SEC-018 |
| 4-9 | migrations now run only via `herasat migrate`; the server refuses to start on an out-of-date schema | SEC-017 |
