# SEC-001 evidence — audit chain accepted unkeyed legacy hashes anywhere in the chain

## Before

`audit.go:238-246` (pre-fix):

```go
legacySHA := computeLegacyAuditHash(prevHash, username, title, action, tidPtr, ip, createdAt)
if legacySHA == entryHash {
    if isAuditStrict() && cutoverID > 0 && id > cutoverID {
        ...reject...
    }
    res.FallbackRows = append(res.FallbackRows, id)
}
```

`computeLegacyAuditHash` is plain SHA-256 with no key (`audit.go:42-49`), and it does not
cover `detail`. The rejection branch needs both `HERASAT_AUDIT_STRICT` truthy **and**
`HERASAT_AUDIT_LEGACY_CUTOVER_ID` set. `.env.example` ships `HERASAT_AUDIT_STRICT=0` and
never defines a cutover id, so in the shipped configuration a row hashed with unkeyed
SHA-256 is counted as verified anywhere in the table.

## Attack (INSERT-only attacker)

The WORM triggers (`db.go:607-618`) block UPDATE/DELETE/TRUNCATE on `audit_logs` but
allow INSERT. An attacker holding only INSERT (SQL injection elsewhere, leaked app DB
credential, or a restored backup) can append:

```
prev_hash = last entry_hash          (readable)
entry_hash = hex(SHA256(prev|user|title|action|target|ip|created_at))   (no key)
```

and `GET /api/admin/audit-logs/verify` reports `valid: true`, while
`GET /api/admin/audit-logs` renders the forged row next to genuine ones.

## After

`classifyAuditEntry` (`audit.go:171-202`) enforces a one-way latch: once a keyed (HMAC)
entry has been verified, any later legacy-hashed entry is rejected. A legacy prefix that
starts at genesis is still accepted, so existing deployments keep starting; the optional
`HERASAT_AUDIT_LEGACY_CUTOVER_ID` now bounds the prefix unconditionally, and an
unparsable cutover id aborts verification instead of silently becoming 0.

## Proof

```
go test . -run TestAudit -count=1
```

| Test | Asserts |
|---|---|
| `TestAuditLegacyHashRejectedAfterKeyedEntry` | forged legacy row appended after a keyed row → error |
| `TestAuditLegacyPrefixAcceptedWithoutCutover` | pre-migration prefix still verifies |
| `TestAuditLegacyPrefixAcceptedForStartupCompatibility` | startup compatibility preserved |
| `TestAuditLegacyRejectedBeyondCutover` | legacy row past configured cutover → error |
| `TestAuditKeyedEntryAcceptedAndTamperRejected` | keyed row verifies; tampered `detail` fails |

## Residual

Legacy rows are unkeyed and their `detail` column was never covered by the hash. Existing
rows cannot be re-hashed in place (WORM). Operators should set
`HERASAT_AUDIT_LEGACY_CUTOVER_ID` to the last pre-migration row id and archive the prefix
if AFTA requires keyed provenance for all history.
