# 08 — Secure SDLC

## Repository controls in place

| Control | Implementation |
|---|---|
| No third-party frontend assets | all CSS, JS, fonts and images are local; CSP `default-src 'self'` |
| Dependency policy | two direct modules (`lib/pq`, `x/crypto`), `go.sum` committed, no `replace` directives; Python pinned by hash in `scripts/requirements.txt` |
| Secrets | environment only; `.env` git-ignored; placeholder keys rejected at startup; no secret in history (history scan performed) |
| Build | `CGO_ENABLED=0`, `-trimpath -ldflags="-s -w"`, multi-stage Dockerfile, non-root uid 10001 |
| Container | read-only rootfs, `cap_drop: ALL`, `no-new-privileges`, pids limit, tmpfs `noexec,nosuid` |
| Code hygiene | no comments in code (project rule), `go vet` clean, suite green |
| Security tests | one regression test per fixed finding, named for the property |

## Review gates recommended

1. **PR gate**: `go build ./... && go vet ./... && go test ./... -race -count=1`,
   `gosec`, `gitleaks`.
2. **Release gate**: `govulncheck ./...` zero reachable, `trivy image` zero
   High/Critical, container runs as non-root with a read-only rootfs.
3. **Change gate for auth/crypto/schema**: second reviewer required; any change to
   `crypto.go`, `audit.go`, `admin_auth.go`, `mfa.go`, `schema.sql` or `docker/init/*`
   gets a written threat note in the PR.
4. **Migration gate**: schema changes ship with a reversible migration and a rollback
   note; the running server performs no DDL. Apply migrations with `herasat migrate`
   (migrator role) before rolling the app.

## Secret handling

- `HERASAT_AES_KEY`, `HERASAT_HMAC_KEY` (distinct), `HERASAT_AES_KEY_PREVIOUS`,
  `HERASAT_DB_CONN`, `HERASAT_INITIAL_ADMIN_PASSWORD`.
- Bootstrap password must be set explicitly on first boot and removed afterwards
  (SEC-011).
- Rotation: new key id + `HERASAT_AES_KEY_PREVIOUS`, run `herasat reencrypt`, then drop
  the previous key. The HMAC key cannot be rotated without archiving the audit chain.

## Build integrity

- Base images: `golang:1.26-alpine` (builder), `alpine:3.20` (runtime), `postgres:16-alpine`,
  `clamav/clamav:1.4`. Tags are not digest-pinned — pin by digest before release.
- No `curl | sh` in the Dockerfile.
- pip installs use `--require-hashes`.

## Known gaps

- No CI configuration is present in the repository; the gates above are recommended, not
  automated.
- Base images are tag-pinned, not digest-pinned.
- No dependency-update automation.
