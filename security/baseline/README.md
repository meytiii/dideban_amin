# Baseline (Phase 0)

Captured at commit `36d859b` (repository state) / `8d40e3d` (test relocation commit).
Host: Windows 10, Go 1.26.5 windows/amd64. No Docker, no PostgreSQL client, no gcc
in this environment, so `-race` and live-instance checks could not be run here —
see "Environment limits" below.

## Files

| File | Content |
|---|---|
| `env.txt` | commit, branch, Go version, `go list -m all`, tool availability |
| `build.log` | `go build ./...` → exit 0 |
| `vet.log` | `go vet ./...` → exit 0 |
| `test.log` | `go test ./... -count=1` → `ok herasat.local/backend 2.19s` |
| `flows/` | behaviour contract for critical flows (request shape, status, body, cookies) |

## What was found at baseline

1. `go build ./...` passed.
2. `go test ./...` **failed to compile**: all 47 test files lived in `tests/` as
   `package main`, a directory that cannot see root-package identifiers. Error set:
   `undefined: AdminAuthMiddleware`, `undefined: Sessions`, `undefined: RegionalResponseItem`, …
3. Moving the files into the repository root (same package, same imports) makes the
   suite compile and pass. Done in commit `8d40e3d` with `git mv`, no content change.

## How to re-run

```sh
go build ./...
go vet ./...
go test ./... -count=1
```

On a host with a C toolchain, add `-race`:

```sh
go test ./... -race -count=1
```

## Environment limits (recorded, not worked around)

| Tool | Status | Consequence |
|---|---|---|
| `gcc` / CGO | missing | `-race` cannot build on this host |
| `docker` | missing | cannot start the compose stack |
| `psql` | missing | cannot run DB-backed flows |
| `gosec`, `govulncheck`, `staticcheck`, `gitleaks`, `trivy`, `semgrep`, `zap-baseline.py`, `testssl.sh` | missing | replaced with manual review, `go vet`, `go build`, and targeted `httptest` proofs |

Live-flow capture therefore uses `httptest` harnesses against the real handlers
(no database), plus source-level reading of the SQL paths. This is stated plainly in
`security/REPORT.md` rather than presented as a live-instance test.
