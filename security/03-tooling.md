# Tooling and manual review

## Available in this environment

| Command | Result | Evidence |
|---|---|---|
| `go build ./...` | exit 0 | `security/baseline/build.log` |
| `go vet ./...` | exit 0 | `security/baseline/vet.log` |
| `go test ./... -count=1` | ok, ~2.2 s, 0 failures | `security/baseline/test.log` |
| `go test ./... -race -count=1` | **not runnable** — no C toolchain on the host (`gcc` missing), so cgo/race build fails | `security/baseline/env.txt` |
| `go list -m all` | 6 modules, all pinned in `go.sum` | `security/baseline/env.txt` |

## Not installed (recorded, not simulated)

`gosec`, `govulncheck`, `staticcheck`, `golangci-lint`, `semgrep`, `gitleaks`, `trivy`,
`zap-baseline.py`, `testssl.sh`, `docker`, `psql`.

No scanner output is fabricated and no finding claims scanner provenance. The checks
those tools would perform were done by reading the code:

| Tool would check | Manual substitute performed |
|---|---|
| gosec G101/G102/G107 (secrets, file perms) | `git grep` across all 322 commits for private keys, cloud tokens and `KEY=` literals; only documentation examples under `.agents/skills/` matched |
| gosec G201/G202/G204 (SQL) | every `DB.Query`/`Exec` call site reviewed; all values are `$n` parameters, only placeholder indexes are formatted |
| gosec G304 (file path from input) | download, re-encryption and restore paths traced; containment checks verified |
| gosec G402/G404 (TLS) | `main.go:430-441` — MinVersion TLS 1.2, AEAD cipher suites only; no `InsecureSkipVerify` anywhere |
| govulncheck | `go.mod` has two direct dependencies (`lib/pq v1.12.3`, `x/crypto v0.54.0`) and four indirect; no `replace` directives; run `govulncheck ./...` on a networked host before sign-off |
| gitleaks history scan | `git grep -n -E '(BEGIN … PRIVATE KEY|AKIA…|ghp_…|xox…|HERASAT_AES_KEY=.{20,})' $(git rev-list --all)` — no live secret |
| trivy config scan | Dockerfile and compose reviewed by hand (non-root uid 10001, read-only rootfs, cap_drop ALL, pids limit, loopback port binds, hash-pinned pip) |
| ZAP baseline | no live instance available (no Docker/Postgres); replaced by the self-pentest checklist in `security/07-self-pentest.md`, which states per item whether it was exercised or only traced |
| testssl.sh | TLS configuration read from `main.go:430-441`; live handshake not tested |

## Audit sweep

Nine read-only auditors covered: authentication/session/CSRF, admin handlers (two
halves), public handlers, crypto/audit/backup, DB/schema, infra/deployment, frontend,
and cross-cutting business logic. Their raw findings are in the workflow journal; each
surviving candidate was re-read against the source by the author before entering
`security/FINDINGS.md`. The automated adversarial-verification stage hit an API rate
limit and returned no votes, so its "refuted" list is a harness artifact and was
discarded rather than treated as a result.

The frontend auditor was among those rate-limited, so the frontend was reviewed
manually: every `innerHTML` sink that receives API data was traced to its escaping
helper (`escapeHTML` in admin.js:4450, `escapeHtml` in app.js), the CSP was checked
against the actual markup (one JSON-LD block, all executable JS external), and
`localStorage`/`sessionStorage`/`postMessage`/`eval`/`document.write` were searched for
and not found in either bundle.

## Commands to run before the external pentest

```sh
go build ./... && go vet ./...
go test ./... -race -count=1
gosec -fmt=json -out=security/tools/gosec.json ./...
govulncheck ./... | tee security/tools/govulncheck.txt
gitleaks detect --source . --report-format json --report-path security/tools/gitleaks.json
trivy fs --scanners vuln,secret,misconfig --format json -o security/tools/trivy.json .
```
