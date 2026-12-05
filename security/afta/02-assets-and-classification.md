# 02 — Assets and classification

| Asset | Store | Protection | Classification | Retention |
|---|---|---|---|---|
| Reporter name | `reports.reporter_name` | AES-256-GCM, AAD `reports:reporter_name:id` | Confidential — personal data | until case closure + legal hold |
| Reporter phone | `reports.reporter_phone` | AES-256-GCM, AAD-bound | Confidential — personal data | same |
| Report description | `reports.description` | AES-256-GCM, AAD-bound | Confidential | same |
| Internal notes | `reports.internal_notes` | AES-256-GCM, AAD-bound | Confidential — staff only | same |
| Admin response | `reports.admin_response` | AES-256-GCM, AAD-bound | Confidential | same |
| Message thread | `report_messages.message` | AES-256-GCM, AAD-bound | Confidential | same |
| Forwarding responses | `report_forwardings.response_text` | AES-256-GCM, AAD-bound | Confidential | same |
| Evidence files | `secure_uploads/*` | AES-256-GCM blob, 0600, outside web root, generated filename | Confidential | same |
| Evidence metadata | `evidence_files.*` | path/name encrypted, hash plaintext | Internal | same |
| Tracking code | `reports.tracking_code` (AES) + `tracking_code_hash` (HMAC) | possession = access | Secret | case lifetime |
| Admin password hashes | `admin_users.password_hash` | Argon2id (m=64 MiB, t=3, p=4) | Restricted | account lifetime |
| Password history | `admin_password_history` | Argon2id, no UPDATE/DELETE for app role | Restricted | as configured |
| TOTP secrets | `admin_users.totp_secret` | AES-256-GCM, AAD-bound | Restricted | while 2FA enabled |
| Sessions | `admin_sessions` (hash only), cookie | SHA-256 hash at rest, HttpOnly/Strict/Secure cookie | Restricted | 15 min idle, 12 h absolute |
| Audit trail | `audit_logs` | HMAC chain, WORM triggers, no DELETE/TRUNCATE grant | Restricted — evidence | indefinite |
| Backups | `backups/*` | AES-256-GCM archive with per-chunk AAD | Restricted | 14 days (default) |
| Encryption keys | environment (`HERASAT_AES_KEY`, `HERASAT_HMAC_KEY`) | 32-byte secrets, distinct, placeholder-rejected | Restricted | rotated via key ring |

## Data residency

All data stays on the Hamedan education office infrastructure: the PostgreSQL volume,
the `secure_uploads` volume and the `backups` volume are local Docker volumes. The only
outbound data path is the optional syslog exporter to an operator-configured collector.

## Personal data inventory

Collected: optional reporter name, optional phone, free-text narrative, optional
evidence. Not collected: national ID, address, IP of the reporter (the anonymous intake
path does not store a client IP; audit rows for anonymous actions record the literal
string `anonymous`), cookies beyond the admin session.

## Minimisation and redaction

- Reporter identity is optional; anonymous reports store no name or phone.
- Superusers can redact name, phone, description and individual attachments; every
  redaction is audited with the field list and the stated reason.
- Deletion is hard delete of the row plus attachment files, optionally gated by a second
  superuser (`HERASAT_TWO_PERSON_DELETION`).

## Known gaps

- Redaction does not itself require a second approver (SEC-018, decision pending).
- Retention periods are policy values not enforced by the application; the operator must
  schedule deletion/archival.
