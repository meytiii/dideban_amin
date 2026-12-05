# SEC-DECISION-02 — Two-person approval for redaction

Status: **Approved — Option B implemented in `853a581`; approval screen in `337b804`**
Raised: 2026-12-05
Affects: `admin_handlers.go` (`RedactReportHandler`), `schema.sql`, admin frontend

## What the code did before the fix

- `POST /api/admin/report/delete` is gated by `HERASAT_TWO_PERSON_DELETION`
  (`admin_handlers.go:2723-2790`): when enabled, a deletion request is written to
  `pending_deletions` and a *different* superuser must approve it within 24 hours.
- `POST /api/admin/report/redact` (old `admin_handlers.go:2917-3033`) checked only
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

## Owner decision

- [x] **Option B approved** (2026-12-05).

## What was implemented

- Migration 3 adds `pending_redactions` (report, requester, reason, three field flags,
  file-id array, status, approver, timestamps), seeded in `schema.sql` and
  `docker/init/01_schema.sql`. Reversible: `DROP TABLE pending_redactions;` and delete
  version 3 from `schema_migrations`.
- `RedactReportHandler` now resolves a mode: with `HERASAT_TWO_PERSON_DELETION=true` an
  empty or `request` action files a request and returns `202` with `pending_id`;
  `approve` and `reject` act on a pending row. With the flag off, the original
  single-request behaviour is unchanged.
- Approval requires: status `pending`, a different superuser, and less than 24 hours
  since the request. The redaction itself runs in the approving superuser's transaction
  and is audited as `REPORT_REDACTION`; request and reject are audited separately.
- `GET /api/admin/report/pending-redactions` (superuser) lists open requests, so an
  approver can find the `pending_id` without out-of-band coordination.
- The redaction body was extracted into `executeRedaction` so direct and approved paths
  cannot drift.

## Deviation from the written option

The option text said "JSONB column for the flags". Explicit boolean columns plus a
`BIGINT[]` were used instead: they are queryable, typed, and avoid a JSON parser in the
approval path. The behaviour is the same.

## UI

The approval screen ships in `337b804`: a fifth tab in the advanced panel ("صف تأیید
پاک‌سازی") lists pending requests with requester, scope chips, reason and request time.
Approve and reject both confirm first; the requester's own row shows a waiting badge
instead of buttons, mirroring the server rule. The screen is reachable only inside the
advanced panel, which the panel already hides for non-superusers.

Approval failures now return JSON (`redaction_self_approval`, `redaction_expired`,
`redaction_not_pending`, `redaction_not_found`) with Persian messages, so the toast shows
the actual reason rather than a generic error.
