# Progress log

Updated after every commit. Head of remediation: see `git log --oneline`.

| ID | Sev | Status | Commit | Blocker |
|---|---|---|---|---|
| SEC-001 | High | Fixed | `97c9507` | — |
| SEC-002 | High | Fixed | `d7c9dc4` | — |
| SEC-003 | Medium | Fixed | `a0d5625` | — |
| SEC-004 | Medium | Fixed | `4473b00` | — |
| SEC-005 | Medium | Fixed | `324ce3a` | — |
| SEC-006 | Low | Fixed | `75ace24` | — |
| SEC-007 | Medium | Fixed | `83d7361` | — |
| SEC-008 | Medium | Fixed | `661c051` | — |
| SEC-009 | Low | Fixed | `4359b63` | — |
| SEC-010 | Low | Fixed | `f9bada4` | — |
| SEC-011 | Low | Fixed | `8dd833c` | — |
| SEC-012 | Low | Fixed | `ed7e226` | — |
| SEC-013 | Low | Fixed | `3f050cb` | — |
| SEC-014 | Low | Fixed | `54c276e` | — |
| SEC-015 | Low | Fixed | `6b862fd` | — |
| SEC-016 | Low | Fixed | `cf83ac4` | — |
| SEC-017 | High | Fixed | `734bd0d` | — |
| SEC-018 | Medium | Fixed | `853a581`, `337b804` | — |
| SEC-019 | Low | Accepted risk | — | owner acknowledgement |
| SEC-020 | Low | Accepted risk | — | owner acknowledgement |
| SEC-021–029 | Info | Recorded | — | product/ops backlog |

## Commit sequence

```
8d40e3d test(build): move suite into root package
97c9507 fix(sec): SEC-001 latch audit legacy hash
d7c9dc4 fix(sec): SEC-002 scope forwarding history
a0d5625 fix(sec): SEC-003 stop rewriting WORM function
4473b00 fix(sec): SEC-004 free upload slots early
324ce3a fix(sec): SEC-005 bound CSRF audit throttle
75ace24 fix(sec): SEC-006 widen captcha answer space
83d7361 fix(sec): SEC-007 throttle blocked-IP audit writes
661c051 fix(sec): SEC-008 bound lockout state
4359b63 fix(sec): SEC-009 sanitize syslog MSGID
f9bada4 fix(sec): SEC-010 revoke password history DML
8dd833c fix(sec): SEC-011 require bootstrap password
ed7e226 fix(sec): SEC-012 cap stored upload filename
3f050cb fix(sec): SEC-013 reject vanished session
54c276e fix(sec): SEC-014 keep revocation reason readable
6b862fd fix(sec): SEC-015 bound DOCX export workers
cf83ac4 fix(sec): SEC-016 contain re-encryption paths
734bd0d fix(sec): SEC-017 split migration from app role
853a581 fix(sec): SEC-018 require second approver for redaction
337b804 feat(sec): SEC-018 add redaction approval screen
```

## Gate status

| Gate | Status |
|---|---|
| `go build ./...` | pass |
| `go vet ./...` | pass |
| `go test ./... -count=1` | pass (repeated 5×) |
| `-race` | not runnable on this host (no C toolchain) |
| gosec / govulncheck / gitleaks / trivy / ZAP | tools not installed; manual substitutes in `03-tooling.md` |
| Live DB privilege test | requires a PostgreSQL host; SQL reviewed and guarded by tests |
| Restore drill | not performed (no PostgreSQL) |
