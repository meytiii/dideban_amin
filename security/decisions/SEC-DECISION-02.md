# SEC-DECISION-02 — Two-person approval for redaction

Status: **Awaiting owner decision**
Raised: 2026-12-05
Affects: `admin_handlers.go` (`RedactReportHandler`), `schema.sql`, admin frontend

## What the code does today

- `POST /api/admin/report/delete` is gated by `HERASAT_TWO_PERSON_DELETION`
  (`admin_handlers.go:2723-2790`): when enabled, a deletion request is written to
  `pending_deletions` and a *different* superuser must approve it within 24 hours.
- `POST /api/admin/report/redact` (`admin_handlers.go:2917-3033`) checks only
  `admin.IsSuperuser`, then overwrites `reporter_name`, `reporter_phone`,
  `description`, deletes attachment files from disk and blanks their metadata.
  It is fully audited (`REPORT_REDACTION` with `FIELDS` and `REASON`) but needs no
  second approver.

So with the control enabled, one compromised superuser can still destroy the
investigative content of a case in one request; the two-person control then protects
an empty shell.

## Why this needs an owner decision

The control is a business rule, not a code defect with one correct fix:

1. **Is redaction ever legitimate alone?** Removing a reporter's identity on request,
   or redacting a personal-data leak, may need to be fast (data-subject request).
   Requiring a second approver adds latency and a second person's availability.
2. **What is the approval unit?** Whole request, or per field? The handler takes a
   set of flags and file ids.
3. **Does the deployment even use the control?** `HERASAT_TWO_PERSON_DELETION` defaults
   to `false`; if it stays off, both flows are single-actor by policy.

## Options

**A. Reuse `pending_deletions` with a JSON payload in `reason` (no schema change).**
- When the flag is on, redact writes a pending row and returns `202`; approval runs
  the redaction. Cheap, but overloads a table whose name says "deletion" and makes
  the payload opaque to SQL reporting.

**B. Add `pending_redactions` (additive migration, reversible).**
- New table mirroring `pending_deletions` plus a JSONB column for the flags.
- Requires a new approve/reject action in `DeleteReportHandler` or a sibling handler,
  and an admin-panel screen to approve. Cleanest; most work; needs frontend copy.

**C. Gate redaction on the same flag but refuse it while a deletion is pending.**
- Smallest change: when the flag is on, redaction requires `reason` and is blocked if
  a `pending_deletions` row for the report is `pending`; still single-actor otherwise.
- Does not actually deliver two-person approval for redaction.

**D. Accept the risk.**
- Record in `security/afta/11-residual-risk.md`: redaction is audited, superuser-only,
  and the two-person control remains opt-in. Compensating control: audit chain plus
  offline backups (the content may still be recoverable from an encrypted backup taken
  before the redaction).

## Recommendation

**B**, scheduled after the pentest; **D** in the meantime with the risk recorded and
`HERASAT_TWO_PERSON_DELETION=true` recommended for production so deletion at least is
dual-controlled. Option A is tempting but the opaque payload will hurt the AFTA
evidence review.

## Owner decision needed

- [ ] Approve B (schema addition + approval flow + admin UI), and confirm whether
      redaction must be blocked entirely while the flag is on until B ships.
- [ ] Or approve D and state the accepted residual risk.
- [ ] Or state that `HERASAT_TWO_PERSON_DELETION` is intentionally off and the control
      is not part of the AFTA scope for this deployment.

Until decided, `SEC-006` stays **Open (decision required)** in `security/FINDINGS.md`.
