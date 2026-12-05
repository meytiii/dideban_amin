# SEC-DECISION-01 — Database least privilege vs. runtime DDL

Status: **Approved — Option A implemented in `734bd0d`**
Raised: 2026-12-05
Affects: `docker-compose.yml`, `docker/init/03_least_privilege_roles.sh`, `.env.example`, `db.go`

## What the code did before the fix

- The old `InitDB` connected with `HERASAT_DB_CONN` and at every boot:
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

## Owner decision

- [x] **Option A approved** (2026-12-05).

## What was implemented

- `InitDBServer` opens the pool, verifies `schema_migrations` against the required
  versions, and runs **no DDL**. Missing versions abort startup with a message telling
  the operator to run `herasat migrate`.
- `herasat migrate` applies migrations using `HERASAT_MIGRATOR_DB_CONN` (falls back to
  `HERASAT_DB_CONN` when unset).
- `docker-compose.yml` runs a one-shot `migrate` service before `app`
  (`condition: service_completed_successfully`) and connects the app as `herasat_app`
  with `HERASAT_APP_DB_PASSWORD`.
- `docker/init/03_least_privilege_roles.sh` makes `herasat_migrator` the owner of every
  table and sequence; `herasat_app` keeps DML only, with no audit DELETE/TRUNCATE.
- `schema.sql` and `docker/init/01_schema.sql` seed `schema_migrations` with versions 1
  and 2 so a freshly initialised database is already current.
- The WORM self-heal now skips creation when both triggers already verify, so a
  non-owner role does not need DDL.
- `backup` and `reencrypt` use the app role; `restore` uses the migrator role because
  replaying a dump needs DDL.

## Operational note for an existing database

A database created before this change already has `schema_migrations` populated by the
running server, so the app role switch needs no extra SQL. If the database was created
from `schema.sql` manually and `schema_migrations` is empty, run `herasat migrate` with a
role that owns the tables (the migrator, after the ownership step above).

## Verification

`go test . -run 'TestRequiredMigration|TestMissingMigration|TestInitSQL|TestServerStartup' -count=1`
plus a live check on staging: start the app as `herasat_app` and confirm
`ALTER TABLE audit_logs DISABLE TRIGGER ALL` is rejected.
