# 00 — Scope

| Item | Value |
|---|---|
| Product | Dideban-e Amin (سامانه دیده‌بان امین) — confidential reporting portal for the Hamedan education security office |
| Version | source at commit `36d859b`, remediated through the commits listed in `security/PROGRESS.md` |
| Module | `herasat.local/backend`, Go 1.26.5 |
| Environment assessed | local source tree + `docker-compose.yml` topology; no live staging instance was available in this engagement |
| Standards | OWASP ASVS 5.0 L2 (L3 for auth, crypto, logging), OWASP Top 10:2025, OWASP WSTG |
| Compliance target | AFTA licence to operate, then an independent penetration test |

## Boundaries

In scope: all Go source, `schema.sql`, `docker/init/*`, `migrations/`,
`frontend/public`, `frontend/admin`, `scripts/generate_docx.py`, `Dockerfile`,
`docker-compose.yml`, `.env.example`, `.gitignore`, `.dockerignore`.

Out of scope: the hosting OS and hypervisor, the Hamedan education network and its
firewall, the reverse proxy in front of the app (configuration template only), the
ClamAV daemon internals, the PostgreSQL server internals, the syslog collector, physical
security, and personnel processes.

## Exclusions and their reason

| Excluded | Reason |
|---|---|
| Live TLS handshake and cipher testing | no test host with certificates in this engagement |
| Database-level privilege testing | no PostgreSQL available on the assessment host |
| ZAP/DAST | no running instance |
| `-race` build | no C toolchain on the assessment host |
| Third-party code review | only two direct dependencies; versions pinned |

## Method

1. Baseline: build, vet, test, behaviour contract (`security/baseline/`).
2. Attack-surface inventory (`security/01-attack-surface.md`).
3. Threat model (`security/02-threat-model.md`).
4. Source audit: nine parallel read-only auditors plus author re-verification of every
   candidate; tooling gaps recorded in `security/03-tooling.md`.
5. Remediation: one commit per finding, each with a test or a captured proof.
6. Self-pentest checklist (`security/07-self-pentest.md`).

## Known limitations of this engagement

- The audit-chain verifier, session store and upload pipeline were tested through unit
  and `httptest` harnesses; DB-backed integration tests skip when `HERASAT_DB_CONN` is
  unset, which was the case here.
- The automated adversarial-verification stage of the audit sweep failed on an API rate
  limit; its output was discarded, not interpreted.
- The frontend auditor was rate-limited; the frontend was reviewed manually instead.
