# 04 — Control mapping

**PROVISIONAL.** The official AFTA requirements package for this product category is not
in the repository. No requirement ID below is invented: the left column names the
control by subject, and the mapping to AFTA clause numbers must be completed once the
owner supplies the official package. Until then this document maps each control to
ASVS 5.0 and to the code that implements it, which is what an AFTA reviewer will need
regardless of clause numbering.

| Control (subject) | ASVS 5.0 | Implementation | Evidence |
|---|---|---|---|
| Unique user identity | 2.1.1 | `admin_users.username` unique, normalised to `[a-z0-9_.-]{3,32}` (`security.go:37-49`) | `admin_auth.go:78-86` |
| Password strength | 2.1.1-2.1.7 | Argon2id m=64 MiB t=3 p=4, 16-byte salt, policy check, reuse history | `crypto.go:608-693`, `ValidatePasswordPolicy` |
| Password change and expiry | 2.1.9-2.1.12 | 30-day expiry, forced change flag, history table | `admin_auth.go:188-189`, `admin_handlers.go:2537+` |
| Brute-force resistance | 2.2.1 | per-IP 5-failure lockout, aggregate counter, progressive delay, captcha | `security.go:937-1145` |
| Credential recovery | 2.5.1-2.5.5 | superuser-initiated reset with audit; no self-service email reset | `admin_handlers.go:1809+` |
| 2FA for privileged accounts | 2.8.1-2.8.7 | TOTP, encrypted secret, single-use pending token, replay store | `mfa.go:104-295` |
| Session binding and timeout | 3.2.1, 3.3.1 | opaque 256-bit token, SHA-256 at rest, 15 min idle, 12 h absolute | `security.go:284-371` |
| Session revocation | 3.3.1 | DB row delete + kick record, SSE push, reaper | `security.go:450-535, 718-748` |
| Cookie attributes | 3.4.1-3.4.5 | HttpOnly, SameSite=Strict, Secure when configured, Path=/ | `admin_auth.go:216-241` |
| CSRF protection | 3.5.1 | Origin/Referer allowlist + double-submit constant-time compare | `csrf.go:87-122` |
| Authorisation per object | 4.1.1-4.2.1 | `canAdminAccessReport` + role-scoped SQL | `admin_handlers.go:144-162` |
| Input validation | 5.1.1-5.1.4 | allowlists, rune caps, magic bytes, structural inspection | `public_handlers.go`, `metadata.go` |
| Output encoding | 5.3.1-5.3.3 | JSON only; frontend escapes before DOM insertion | `admin.js:4498-4506`, `app.js:2490-2500` |
| Cryptography at rest | 6.1.1-6.2.1 | AES-256-GCM, AAD row binding, key ring | `crypto.go:261-356` |
| Key management | 6.4.1 | env-provided master key, HKDF subkeys, previous-key ring, rotation CLI | `crypto.go:81-192`, `main.go:237-244` |
| Error handling | 7.4.1-7.4.3 | generic Persian messages, details only in logs | handlers |
| Logging of security events | 16.2.1 | HMAC-chained `audit_logs`, WORM triggers | `audit.go`, `db.go:592-670` |
| Log integrity | 16.3.3 | chain verification at boot and on demand; legacy latch (SEC-001) | `audit.go:171-290` |
| Log injection | 16.4.1 | syslog field sanitisation (SEC-009) | `syslog.go:207-241` |
| TLS | 9.1.1-9.1.3 | TLS 1.2 minimum, AEAD suites, HSTS when cookie-secure | `main.go:430-441, 63-65` |
| File upload | 12.1.1-12.3.1 | type allowlist, magic bytes, ClamAV, encrypted storage, containment | `public_handlers.go:362-562` |
| Malicious content | 12.3.1 | PDF active-content scan, OOXML macro inspection, zip bomb caps | `metadata.go` |
| Resource limits | 4.4.1, 5.2.2 | body caps, slot pools, rate limits, lockout caps | SEC-004/007/008/015 |
| Anti-automation | 2.2.1 | captcha with ~200-answer space (SEC-006) | `captcha.go` |
| Secure defaults | 14.1.1 | startup refuses missing keys, placeholder keys, missing Host allowlist, superuser DB role, missing admin CIDR | `main.go:252-307`, `db.go:648-681` |
| Dependency integrity | 15.1.1 | two direct deps, `go.sum` committed, pip hash-pinned | `go.mod`, `scripts/requirements.txt` |

## Open items that block a full mapping

| Item | Blocked on |
|---|---|
| Clause-by-clause AFTA requirement IDs | owner must supply the official package |
| National cryptography requirement (if AFTA mandates approved algorithms) | owner must supply the specification; no deviation is claimed or hidden |
| Row-level security as an AFTA expectation | decision on SEC-017 (least-privilege DB role) |
| Two-person approval for redaction | decision on SEC-018 |

## Statement

No clause is claimed as met on the basis of this table alone. Each row names code and a
test or evidence path; rows whose evidence is a code trace rather than a test say so in
`security/FINDINGS.md`.
