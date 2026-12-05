# Security Report — Dideban-e Amin

Date: 2026-12-05 · Baseline `36d859b` · Remediation through `853a581`
Standards: OWASP ASVS 5.0 L2 (+L3 for auth, crypto, logging), OWASP Top 10:2025.

---

## خلاصه اجرایی (Persian executive summary)

این ارزیابی با هدف آماده‌سازی سامانه «دیده‌بان امین» برای ممیزی AFTA و تست نفوذ
مستقل انجام شد. در مجموع **۲۸ یافته** شناسایی شد: **۰ بحرانی**، **۳ پرخطر**،
**۶ متوسط**، **۱۲ کم‌خطر** و **۹ مورد اطلاعاتی**.

هر سه یافته پرخطر **اصلاح و با آزمون اثبات شدند**:

1. **زنجیره لاگ حسابرسی قابل جعل بود.** هر کسی که فقط امکان درج (INSERT) در جدول
   لاگ را داشت می‌توانست رکورد جعلی اضافه کند و سامانه آن را «معتبر» گزارش می‌کرد.
   اکنون پس از نخستین رکورد امضاشده، هیچ رکورد بدون کلید پذیرفته نمی‌شود.
2. **تاریخچه ارجاع، اطلاعات سایر مناطق را افشا می‌کرد.** کارشناس یک منطقه می‌توانست
   ببیند کدام مناطق دیگر پرونده را در اختیار دارند و پاسخ آن‌ها چیست. اکنون فقط ردیف
   خودش را می‌بیند.

یافته پرخطر سوم نیز پس از تأیید مالک محصول **اصلاح شد**: برنامه اکنون با نقش
کم‌دسترسی `herasat_app` (فقط DML، بدون DDL) به پایگاه‌داده وصل می‌شود و مهاجرت‌های
ساختاری تنها یک‌بار و با نقش `herasat_migrator` اجرا می‌شوند. پیش از این، سامانه با
کاربر سوپر‌یوزر وصل می‌شد و در حالت عملیاتی اصلاً بالا نمی‌آمد.

شش یافته متوسط: چهار مورد حملات انکار سرویس روی سامانه ثبت گزارش و لاگ حسابرسی
(اصلاح شد)، یک مورد بازنویسی تابع محافظت WORM توسط خود برنامه (اصلاح شد)، و یک مورد
**پاک‌سازی پرونده بدون تأیید شخص دوم** که پس از تأیید مالک، اکنون با تأیید مدیر ارشد
دوم و در بازه ۲۴ ساعته اجرا می‌شود.

موارد کم‌خطر (کپچا با ۱۸ حالت پاسخ، تزریق در پیام syslog، نشت نام فایل، و …) اصلاح
شدند. دو ریسک باقی‌مانده (قفل حساب با درخواست‌های توزیع‌شده، و `sslmode=disable` در
شبکه داخلی داکر) مستند و پذیرفته شده‌اند.

**آنچه تأیید نشده است:** اجرای تست‌های همزمانی (`-race`)، ابزارهای اسکن (gosec،
govulncheck، gitleaks، trivy، ZAP) و آزمون بازیابی پشتیبان، به دلیل نبود ابزار یا
محیط اجرایی، انجام نشده و ادعا نمی‌شود. هیچ یافته‌ای «کاملاً برطرف» بدون آزمون یا
شاهد ثبت‌شده بسته نشده است.

---

## 1. Executive summary (English)

The portal's core controls — Argon2id passwords, AES-256-GCM with row-bound AAD, opaque
hashed sessions, single-use captcha and MFA tokens, WORM audit table — are genuinely
implemented, not decorative. The engagement found 28 issues: **0 Critical, 3 High,
6 Medium, 12 Low, 9 Info**. Eighteen are fixed with a regression test or captured
proof. No Critical, High or Medium finding remains open. Two Low risks are accepted with
compensating controls, and nine informational observations are recorded.

Not fixed, and stated plainly: a distributed attacker can lock an admin account for 15
minutes (SEC-019, accepted), and the app→DB hop inside the compose network uses
`sslmode=disable` (SEC-020, accepted). Nothing in this report claims the product is
"fully secure" or "100 % compliant".

## 2. Scope and method

Reviewed: all Go source (20 files, ~14 000 lines), SQL schema and init scripts, Docker
and compose configuration, both frontend bundles, the DOCX subprocess script, git
history for secrets. Not reviewed: hosting OS, network, reverse proxy internals,
PostgreSQL internals, third-party daemons.

Method: baseline capture → attack-surface inventory (54 routes, 16 non-route entry
points) → threat model → source audit (nine parallel read-only auditors, author
re-verification of every candidate) → one-commit-per-finding remediation with tests →
self-pentest checklist. Tooling gaps and their manual substitutes are in
`security/03-tooling.md`.

## 3. Findings summary

| Severity | Count | Fixed | Open | Accepted |
|---|---|---|---|---|
| Critical | 0 | 0 | 0 | 0 |
| High | 3 | 3 | 0 | 0 |
| Medium | 6 | 6 | 0 | 0 |
| Low | 12 | 10 | 0 | 2 |
| Info | 9 | 0 | 0 | 9 (recorded) |

Full register with CWE, ASVS, CVSS, path, evidence and status: `security/FINDINGS.md`.

## 4. Remediation log

| ID | Change | Verification |
|---|---|---|
| SEC-001 | Legacy unkeyed audit hashes rejected after the first keyed entry; cutover bound unconditional; unparsable cutover aborts verification | 5 unit cases; `evidence/SEC-001` |
| SEC-002 | Forwarding history scoped to the caller for `navahi_manategh`; response text decrypted with the AAD-bound helper | 3 unit cases |
| SEC-003 | WORM function and triggers created only when absent; trigger lookups scoped to `audit_logs`; startup checks the function still raises | 3 unit cases |
| SEC-004 | Upload slot acquired after parsing and validation instead of before the 5-minute body read | 2 handler tests |
| SEC-005 | CSRF audit throttle keyed on IP + alert, hard cap, logout route rate-limited | 2 unit cases |
| SEC-006 | Captcha operands widened to two digits (~200 answers) | distribution test |
| SEC-007 | Blocked-IP audit deduplicated per IP per minute with a bounded map | 2 unit cases |
| SEC-008 | Lockout cache capped at 20k, stale-first eviction, 24-hour DB reaper | 2 unit cases |
| SEC-009 | Syslog MSGID restricted to 1-32 printable non-space ASCII | 2 unit cases |
| SEC-010 | `admin_password_history` UPDATE/DELETE revoked in both schema files | file diff |
| SEC-011 | Bootstrap refuses to create a superuser without an explicit password | unit case |
| SEC-012 | Stored upload filename capped at 200 runes | unit case |
| SEC-013 | Session re-fetch failure returns 401 instead of an empty admin context | trace + suite |
| SEC-014 | Revocation reason kept for its validity window; flaky parallel test now stable | test ×15 |
| SEC-015 | DOCX export limited to four concurrent subprocesses | unit case |
| SEC-016 | Re-encryption skips paths outside `./secure_uploads` | build/vet + shared predicate |
| SEC-017 | Server runs no DDL and verifies `schema_migrations`; `herasat migrate` uses the migrator role; compose runs migrations once and connects the app as `herasat_app`; migrator owns the tables | 4 unit cases (`TestRequiredMigration*`, `TestInitSQL*`, `TestServerStartup*`) |
| SEC-018 | `pending_redactions` (migration 3) plus request/approve/reject flow; a different superuser must approve within 24 hours; listing endpoint and admin approval screen added | 4 unit cases (`TestRedaction*`, `TestValidatePendingRedaction`); frontend checked by syntax, tag-balance and contract checks |

Each commit message carries the vulnerability, root cause, fix, behaviour statement,
verification and references.

## 5. Residual risk

See `security/afta/11-residual-risk.md`. Both owner decisions are approved and
implemented: database privilege as Option A (`734bd0d`) and redaction approval as
Option B (`853a581`). No decision is outstanding; the remaining items are the two
accepted Low risks and the informational observations.

## 6. AFTA readiness

- Pack present under `security/afta/` (12 documents).
- **Provisional**: the official AFTA requirements package was not in the repository, so
  `04-control-mapping.md` maps by subject to ASVS 5.0 and code, and marks AFTA clause
  IDs as pending. No clause is claimed as met.
- If AFTA mandates national cryptographic algorithms or an approved module, the current
  AES-GCM/Argon2id stack does not satisfy it; no such requirement has been supplied.
- Outstanding inputs from the owner: the AFTA package, the retention policy, the
  recovery objectives, and the residual-risk sign-off.
- Deployment contract changed by SEC-017: two role passwords (`HERASAT_APP_DB_PASSWORD`,
  `HERASAT_MIGRATOR_DB_PASSWORD`), `HERASAT_MIGRATOR_DB_CONN`, and one `migrate` step
  before the app starts.

## 7. Pentest readiness

See `security/PENTEST-READINESS.md`: scope, staging requirements, accounts per role,
known issues (including the two open decisions), retest plan, and the pre-empted list of
issues pentesters report most often.

## 8. Appendices

- Attack surface: `security/01-attack-surface.md`
- Threat model: `security/02-threat-model.md`
- Tooling and manual substitutes: `security/03-tooling.md`
- Self-pentest checklist: `security/07-self-pentest.md`
- Behaviour contract: `security/baseline/flows/contract.md`
- Test index: `security/afta/12-test-evidence.md`
- Progress and commit sequence: `security/PROGRESS.md`
