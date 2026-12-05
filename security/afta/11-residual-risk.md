# 11 — Residual risk

| ID | Risk | Severity | Owner | Why accepted / compensating control | Review date |
|---|---|---|---|---|---|
| SEC-017 | Application connects to PostgreSQL as superuser; least-privilege role unused | High | repository owner | **Not yet accepted — decision required.** Compensating today: WORM triggers plus audit-chain verification detect modification of the audit trail; the app role cannot be exploited without an SQL primitive or process compromise. Option A in `security/decisions/SEC-DECISION-01.md` removes the risk. | on decision |
| SEC-018 | A single superuser can redact a case irreversibly | Medium | repository owner | **Not yet accepted — decision required.** Compensating: every redaction is audited with fields and reason; encrypted backups taken before the action may still hold the content. `HERASAT_TWO_PERSON_DELETION=true` at least dual-controls deletion. | on decision |
| SEC-019 | Cross-IP aggregate lockout allows targeted lockout of any account, including the only superuser | Low | repository owner | Per-IP lockout at 5, captcha on every attempt, progressive delay, 15-minute automatic unlock. Raising the aggregate threshold is a posture trade-off the owner must choose. | 2026-06-05 |
| SEC-020 | `sslmode=disable` on the app→DB hop in compose | Low | infrastructure owner | DB port bound to 127.0.0.1; private compose network; `InitDB` refuses `sslmode=disable` outside the explicit `HERASAT_DB_ALLOW_INSECURE_LOCAL=true` escape hatch. Use `sslmode=require` if the database leaves the compose network. | 2026-06-05 |
| SEC-021 | Syslog export defaults to plaintext UDP | Info | infrastructure owner | Exporter disabled by default; audit data also persists in the WORM table. Enable TCP/TLS before shipping to a SIEM. | 2026-06-05 |
| SEC-022 | No row-level security; app role holds DML on all tables | Info | repository owner | Handler-level authorisation (`canAdminAccessReport`) plus role-gated routes. Folds into SEC-017. | on SEC-017 |
| SEC-023 | Key-ring decryptor ignores the kid label and tries every key | Info | repository owner | Each attempt requires a valid GCM tag and the correct AAD; a retired key cannot forge data. | 2026-06-05 |
| SEC-024 | MFA/takeover UA binding skipped when the client sends no User-Agent | Info | repository owner | IP binding, 3-minute expiry, single-use nonce still apply. | 2026-06-05 |
| SEC-025 | Per-user `totp_enforced` needs the global env flag | Info | repository owner | Set `HERASAT_REQUIRE_2FA=true` in production. | 2026-06-05 |
| SEC-026 | Bulk report listing not audited as a read | Info | repository owner | Data the caller is already authorised to see; add a read event if AFTA requires it. | 2026-06-05 |
| SEC-027 | Zip inspection validates inner extensions only | Info | repository owner | Stored encrypted outside the web root, served as attachment with `nosniff`, ClamAV scans first. | 2026-06-05 |
| SEC-028 | Report-list preview cannot decrypt bound ciphertext | Info | product owner | Functional defect, not security: the detail view and DOCX export decrypt correctly. | 2026-06-05 |
| SEC-029 | CSV export does not escape formula prefixes | Info | product owner | Exported columns are an allowlisted category, an alphanumeric tracking code and fixed labels. | 2026-06-05 |

## Operational risks (not code)

| Risk | Note |
|---|---|
| No automated alerting | Operator must alert on `[AUDIT ALERT]`, `CRITICAL AUDIT LOG FAILURE`, lockout bursts and CIDR blocks. |
| No CI pipeline | Gates are documented in `08-secure-sdlc.md` but not automated. |
| Base images tag-pinned, not digest-pinned | Pin digests before release. |
| Restore never tested | Required before AFTA sign-off (`10-backup-dr.md`). |
| Key escrow | Backups are useless without the AES key; escrow is an operator obligation. |

## Sign-off

Residual risk acceptance requires the owner to initial each row above. Until then, the
two "decision required" rows keep their findings Open in `security/FINDINGS.md`.
