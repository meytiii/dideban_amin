# 10 — Backup and disaster recovery

## What is backed up

| Item | Method | Encrypted | Where |
|---|---|---|---|
| Database (all tables) | `pg_dump` streamed into the archive | AES-256-GCM per chunk with AAD `CHUNK:n` | `./backups` volume |
| Evidence files | tar entries under `uploads/` | each file is already an AES-GCM blob | `./backups` volume |
| Manifest | JSON (schema version, counts, timestamps) | AES-256-GCM with AAD `MANIFEST` | archive header |
| Keys | **not** in the backup | operator must hold `HERASAT_AES_KEY` separately | env / secret store |

## Schedule and retention (defaults)

| Setting | Default | Where |
|---|---|---|
| Enabled | `HERASAT_BACKUP_ENABLED=true` | `.env.example` |
| Interval | 24 h | `HERASAT_BACKUP_INTERVAL_HOURS` |
| Retention | 14 days | `HERASAT_BACKUP_RETENTION_DAYS` |
| Directory | `./backups` (0700) | `HERASAT_BACKUP_DIR` |

`StartAutoBackup` runs in-process; `herasat backup [path]` runs on demand.

## Restore

```
herasat restore /path/to/backup.herasat
```

Steps performed by `RestoreBackup` (`backup.go:401-580`):
1. Header magic check (v2, or legacy v1 path).
2. Manifest length cap (10 MiB), nonce, GCM open with `MANIFEST` AAD.
3. Chunked stream: 10 MiB cap per chunk, GCM open with `CHUNK:n` AAD, ordered.
4. Tar extraction: `uploads/` entries contained under `./secure_uploads` with
   `isWithinDirectory`, existing symlinks removed, 0600 files; `database.sql.gz` capped
   at 500 MiB.
5. SQL replay via `psql` when available, else a 50 MiB in-memory `db.Exec` fallback.

## Recovery objectives (proposed, owner must confirm)

| Objective | Value | Basis |
|---|---|---|
| RPO | 24 hours (default interval) | backup cadence |
| RTO | 2 hours | restore + boot verification on the same host class |

These are proposals, not measured values. Measure them on staging before quoting them
to AFTA.

## Restore testing

Not performed in this engagement (no PostgreSQL or Docker on the assessment host).
Required before sign-off:

1. Take a backup from a staging database with at least one report and one attachment.
2. Restore into an empty database with the same key ring.
3. Verify: report count matches, an attachment downloads and decrypts, the audit chain
   verifies (`/api/admin/audit-logs/verify`), and the WORM triggers are present.
4. Record the elapsed time as the measured RTO.

## Risks

- A backup without the AES key is unrecoverable; key escrow is an operator obligation.
- The legacy v1 restore path is kept for compatibility and is capped at 100 MiB.
- Backups are stored on a local volume; off-host replication is not implemented.
