# 12 — Test evidence index

All paths are relative to the repository root. Dates are the commit dates of this
engagement (2026-12-05).

## Build and suite

| Evidence | Path | Result |
|---|---|---|
| Baseline environment, commit, deps, tool availability | `security/baseline/env.txt` | recorded |
| Build | `security/baseline/build.log` | exit 0 |
| Vet | `security/baseline/vet.log` | exit 0 |
| Test suite | `security/baseline/test.log` | ok, 0 failures |
| Baseline explanation and limits | `security/baseline/README.md` | — |
| Behaviour contract | `security/baseline/flows/contract.md` | — |

## Regression tests added by this engagement

| Test | File | Finding |
|---|---|---|
| `TestAuditLegacyHashRejectedAfterKeyedEntry` | `audit_legacy_latch_test.go` | SEC-001 |
| `TestAuditLegacyPrefixAcceptedWithoutCutover` | `audit_legacy_latch_test.go` | SEC-001 |
| `TestAuditLegacyPrefixAcceptedForStartupCompatibility` | `audit_legacy_latch_test.go` | SEC-001 |
| `TestAuditLegacyRejectedBeyondCutover` | `audit_legacy_latch_test.go` | SEC-001 |
| `TestAuditKeyedEntryAcceptedAndTamperRejected` | `audit_legacy_latch_test.go` | SEC-001 |
| `TestForwardingHistoryScopesRegionalUserToOwnRows` | `forwarding_scope_test.go` | SEC-002 |
| `TestForwardingHistoryUnscopedForPrivilegedRoles` | `forwarding_scope_test.go` | SEC-002 |
| `TestForwardingHistoryUsesParameterizedReportID` | `forwarding_scope_test.go` | SEC-002 |
| `TestImmutableAuditLogsSQLNeverReplacesFunction` | `worm_trigger_test.go` | SEC-003 |
| `TestImmutableAuditLogsSQLScopesTriggerLookupsToAuditLogs` | `worm_trigger_test.go` | SEC-003 |
| `TestImmutableAuditLogsSQLKeepsExceptionBody` | `worm_trigger_test.go` | SEC-003 |
| `TestUploadSlotIsNotTakenByInvalidRequests` | `upload_slot_test.go` | SEC-004 |
| `TestUploadSlotRejectsWhenSaturated` | `upload_slot_test.go` | SEC-004 |
| `TestCSRFThrottleKeyIgnoresAttackerCookie` | `csrf_throttle_test.go` | SEC-005 |
| `TestCSRFThrottleIsBounded` | `csrf_throttle_test.go` | SEC-005 |
| `TestCaptchaChallengeHasWideAnswerSpace` | `captcha_space_test.go` | SEC-006 |
| `TestCaptchaTokenStillVerifiesGeneratedAnswer` | `captcha_space_test.go` | SEC-006 |
| `TestAdminIPBlockAuditIsThrottledPerIP` | `admin_ip_audit_test.go` | SEC-007 |
| `TestAdminIPBlockAuditStaysBounded` | `admin_ip_audit_test.go` | SEC-007 |
| `TestLockoutCacheIsBounded` | `lockout_cache_test.go` | SEC-008 |
| `TestLockoutCacheDropsStaleEntriesFirst` | `lockout_cache_test.go` | SEC-008 |
| `TestSyslogMsgIDRejectsInjection` | `syslog_msgid_test.go` | SEC-009 |
| `TestSyslogMsgIDFallbackAndTruncation` | `syslog_msgid_test.go` | SEC-009 |
| `TestInitialAdminPasswordRequiresExplicitValue` | `auth_hardening_test.go` | SEC-011 |
| `TestUploadFileNameIsBoundedAndFlattened` | `upload_filename_test.go` | SEC-012 |
| `TestSessionTerminatedParallelPersistence` (existing, now stable) | `admin_auth_handling_test.go` | SEC-014 |
| `TestDocxExportConcurrencyIsBounded` | `docx_limiter_test.go` | SEC-015 |
| `TestRequiredMigrationVersionsAreDeclared` | `migration_schema_test.go` | SEC-017 |
| `TestMissingMigrationVersions` | `migration_schema_test.go` | SEC-017 |
| `TestInitSQLSeedsEveryRequiredMigration` | `migration_schema_test.go` | SEC-017 |
| `TestServerStartupDoesNotRunDDL` | `migration_schema_test.go` | SEC-017 |
| `TestRedactionModeRequiresApprovalWhenEnabled` | `redaction_approval_test.go` | SEC-018 |
| `TestRedactionModeDirectWhenDisabled` | `redaction_approval_test.go` | SEC-018 |
| `TestValidatePendingRedaction` | `redaction_approval_test.go` | SEC-018 |
| `TestRedactionFlagsAreCarriedThrough` | `redaction_approval_test.go` | SEC-018 |

## Frontend change (no automated harness)

The redaction approval screen (`337b804`) has no JS test runner in this repository. It was
checked with `node --check frontend/admin/js/admin.js`, an HTML tag-balance parse of
`frontend/admin/index.html`, and a manual contract check that the endpoint path, request
body (`action`, `pending_id`) and response keys match `GetPendingRedactionsHandler` and
`PendingRedactionItem`. Exercise it on staging with two superuser accounts.

## Captured proofs (no unit test possible)

| Finding | Path |
|---|---|
| SEC-001 before/after trace | `security/evidence/SEC-001/before-after.md` |
| SEC-013 fail-open trace | `security/evidence/SEC-013/before-after.md` |

## Documents

| Document | Path |
|---|---|
| Attack surface | `security/01-attack-surface.md` |
| Threat model | `security/02-threat-model.md` |
| Tooling and manual review | `security/03-tooling.md` |
| Findings register | `security/FINDINGS.md` |
| Self-pentest checklist | `security/07-self-pentest.md` |
| Pentest readiness | `security/PENTEST-READINESS.md` |
| Progress log | `security/PROGRESS.md` |
| Final report | `security/REPORT.md` |
| Owner decisions | `security/decisions/` |
| AFTA pack | `security/afta/` |

## Commands

```
go build ./...
go vet ./...
go test ./... -count=1
go test . -run 'TestAudit|TestForwarding|TestUploadSlot|TestCSRFThrottle|TestAdminIPBlockAudit|TestLockoutCache|TestSyslogMsgID|TestCaptchaChallenge|TestInitialAdminPassword|TestUploadFileName|TestDocxExport|TestImmutableAuditLogs|TestRequiredMigration|TestMissingMigration|TestInitSQL|TestServerStartup|TestRedaction|TestValidatePendingRedaction' -count=1
```

Not run here and required on staging: `-race`, `gosec`, `govulncheck`, `gitleaks`,
`trivy`, ZAP baseline, `testssl.sh`, live restore. See `security/03-tooling.md`.
