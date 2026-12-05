# 01 — Architecture

## Components

| Component | Technology | Role |
|---|---|---|
| Web application | Go 1.26, `net/http` mux | routes, auth, business logic, static files |
| Database | PostgreSQL 16 | reports, sessions, audit chain, lockouts, captcha/MFA nonces |
| Antivirus | ClamAV daemon | streams every uploaded file before storage |
| DOCX generator | Python 3 + `python-docx` | renders a report into a Word template on demand |
| Syslog exporter | optional RFC 5424 client | ships audit events to a SIEM |
| Browser clients | vanilla HTML/CSS/JS | public portal (`/`), admin console (`/admin/`) |

## Deployment topology (as shipped)

```
client ──TLS──> [reverse proxy] ──> app:8080 (compose, 127.0.0.1:8080)
                                     │
                                     ├── postgres:5432 (private compose network, 127.0.0.1:5432)
                                     ├── clamav:3310   (private compose network, 127.0.0.1:3310)
                                     └── volumes: secure_uploads, backups
```

Container controls: non-root uid 10001, `read_only` rootfs, `cap_drop: ALL`,
`no-new-privileges`, `pids_limit: 128`, tmpfs `/tmp` with `noexec,nosuid`.

## Request pipeline

```
secureHeadersMiddleware            headers, Host allowlist, CORS, OPTIONS
  └ RequireHTTPSMiddleware         TLS or trusted-proxy X-Forwarded-Proto
      └ mux route
          ├ AdminIPWhitelistMiddleware   source CIDR
          ├ AdminAuthMiddleware          session, cookie refresh, forced password/2FA
          │   └ SuperuserAuthMiddleware  role gate
          ├ CSRFMiddleware               Origin/Referer + double-submit compare
          ├ RateLimitMiddleware          token bucket per normalised IP
          ├ LimitBodyMiddleware          256 KiB JSON cap
          └ RequireJSONMiddleware        Content-Type gate
```

## Data flow

```mermaid
flowchart LR
  R[Reporter] -->|multipart + captcha| S[Go app]
  S -->|magic bytes, PDF/OOXML/ZIP inspection| S
  S -->|stream scan| AV[ClamAV]
  S -->|AES-256-GCM, AAD row binding| DB[(PostgreSQL)]
  S -->|encrypted blob 0600| FS[(secure_uploads)]
  S -->|HMAC-SHA256 tracking hash| DB
  A[Admin] -->|session cookie + CSRF header| S
  S -->|row-scope check| DB
  S -->|decrypt on read| A
  S -->|HMAC chain| AUD[(audit_logs, WORM)]
  AUD -->|optional| SIEM[Syslog/SIEM]
  DB -->|pg_dump, AES-GCM archive| BK[(backups)]
```

## Trust boundaries

1. Browser ↔ app (TLS; HSTS when cookie-secure).
2. Reverse proxy ↔ app (`HERASAT_TRUSTED_PROXIES` gates `X-Forwarded-*`).
3. Admin network ↔ admin routes (`HERASAT_ADMIN_ALLOWED_CIDRS`).
4. App ↔ PostgreSQL (role privileges; see SEC-017).
5. App ↔ filesystem (`./secure_uploads`, `./backups`).
6. App ↔ ClamAV (plain TCP, fail-closed when enabled and required).
7. App ↔ Python subprocess (fixed argv, JSON stdin, restricted env, temp cwd).
8. App ↔ SIEM (optional outbound).
9. Container ↔ host.

## Key invariants

- Every sensitive column is encrypted with AES-256-GCM and an AAD of
  `table:column:rowid`, so a ciphertext moved to another row fails authentication.
- Audit entries form an HMAC chain with a PostgreSQL advisory lock around the tail.
- Sessions are opaque 256-bit tokens; only their SHA-256 hash is stored.
- Public tracking codes are 80-bit random values stored as HMAC-SHA256.
