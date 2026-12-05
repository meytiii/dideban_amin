# SEC-DECISION-01 — Database least privilege vs. runtime DDL

Status: **Awaiting owner decision**
Raised: 2026-12-05
Affects: `docker-compose.yml`, `docker/init/03_least_privilege_roles.sh`, `.env.example`, `db.go`

## What the code does today

- `InitDB` (`db.go:20-71`) connects with `HERASAT_DB_CONN`, then at every boot:
  1. `runMigrations()` — `CREATE TABLE IF NOT EXISTS schema_migrations`, `ALTER TABLE`
     blocks, `CREATE UNIQUE INDEX` (`db.go:77-200`).
  2. `enforceImmutableAuditLogs()` — `CREATE OR REPLACE FUNCTION` + `CREATE TRIGGER`
     (`db.go:593-645`).
  3. `VerifyAppRolePrivileges()` — **fails startup** if the connection user is a
     PostgreSQL superuser, or holds `DELETE`/`TRUNCATE` on `audit_logs`
     (`db.go:648-681`), unless `HERASAT_DEV_MODE=1`.
- `docker-compose.yml` sets
  `HERASAT_DB_CONN: postgres://herasat_user:${HERASAT_DB_PASSWORD}@postgres:5432/herasat_db`.
- The official `postgres` image creates `POSTGRES_USER` (`herasat_user`) as a
  **superuser**. `docker/init/03_least_privilege_roles.sh` creates a separate
  `herasat_app` role with DML only, but nothing uses it.

## Consequence

With the shipped compose file and `HERASAT_DEV_MODE` unset (the default), the
application refuses to start:

```
security violation: application connected to database as superuser "herasat_user";
least privilege role required in production
```

The only ways an operator gets the stack running are:
1. set `HERASAT_DEV_MODE=1`, which also disables Host-header validation
   (`main.go:279-285`), the admin CIDR requirement (`network.go:169-180`), the
   TLS/cookie gate (`main.go:257-261`) and the audit strictness default
   (`audit.go:166-175`); or
2. edit the DSN to `herasat_app`, which then fails because `runMigrations` and
   `enforceImmutableAuditLogs` need DDL/ownership.

Either path weakens a production deployment.

## Options

**A. Separate migration step, app runs as `herasat_app` (recommended).**
- Add a `migrate` CLI subcommand that uses `HERASAT_MIGRATOR_DB_CONN` and runs
  `runMigrations` + `enforceImmutableAuditLogs`.
- Server startup: skip DDL when `schema_migrations` already contains the required
  versions; fail closed with a clear message when it does not.
- `docker/init/01_schema.sql` seeds `schema_migrations` with versions 1 and 2.
- compose: `HERASAT_DB_CONN` uses `herasat_app` with its own password.
- Behaviour change: one extra deploy step on schema upgrades. No API change.

**B. Grant `herasat_app` DDL rights (fastest, weakest).**
- `GRANT CREATE ON SCHEMA public` and make the role own the tables.
- A table owner can disable the WORM triggers, so `audit_logs` immutability then
  rests on the application honouring it. Not recommended for AFTA evidence.

**C. Keep superuser, accept the risk.**
- Document in `security/12-residual-risk.md`; the startup gate must be relaxed,
  which removes a real control. Not recommended.

## Recommendation

Option A. It keeps the current startup verification intact, keeps the WORM
guarantee outside the app role, and changes deployment configuration only.
It needs an owner decision because it changes the deployment contract (new env
var, new init step) and because a production database must be checked for whether
`schema_migrations` is already populated before switching the DSN.

## Owner decision needed

- [ ] Approve option A (add `migrate` subcommand + `HERASAT_MIGRATOR_DB_CONN`,
      switch compose to `herasat_app`).
- [ ] Or state that the deployment will set `HERASAT_DEV_MODE=1` deliberately and
      accept the weakened gates (then this becomes an accepted risk entry).
- [ ] Or keep the superuser DSN and accept the audit-immutability risk (option C).

Until decided, the finding stays open in `security/FINDINGS.md` as
`SEC-005` with status **Open (decision required)**.
