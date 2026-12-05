# SEC-013 evidence — session re-fetch failure was ignored (fail-open)

## Before

`admin_handlers.go:62-63`:

```go
Sessions.UpdateActivity(cookie.Value)
session, _ = Sessions.Get(cookie.Value)
```

The error/ok result of the second lookup is discarded. `UpdateActivity` deletes the
session itself when the absolute 12-hour cap is passed (`security.go:649-653`), and the
reaper deletes expired rows every five minutes. If the second lookup returns false, the
zero `AdminSession` is placed into the request context and the handler chain continues.

Handlers that only call `adminFromContext` — `GetReportsHandler`
(`admin_handlers.go:295`) and `GetAnalyticsHandler` (`admin_handlers.go:3078`) — scope
rows by `admin.Role`. An empty role matches neither `navahi_manategh` nor `edare_kol`, so
they take the unrestricted branch (`WHERE 1=1`). A regional user would see every report,
including decrypted tracking codes, for that one request.

## Window

The first `GetWithReason` already enforces the 12-hour and idle limits, so the two calls
must straddle the boundary. In practice the window is microseconds wide (or requires a
transient failure of the `UpdateActivity` write combined with a stale cache entry), which
is why this is graded **Low**: it is a defence-in-depth gap, not a practical takeover.
The failure mode is still wrong — an unverifiable session must not become an anonymous
admin context.

## After

```go
Sessions.UpdateActivity(cookie.Value)
refreshed, refreshReason, refreshedOK := Sessions.GetWithReason(cookie.Value)
if !refreshedOK {
    writeAuthJSONError(w, http.StatusUnauthorized, "session_expired", "…", map[string]any{"reason": refreshReason})
    return
}
session = refreshed
```

## Verification

A deterministic unit test would need an injectable clock between the two lookups; the
session store is a concrete type with no seam, so the proof here is the source trace
above plus the full suite (`go test ./... -count=1`, repeated five times, green). The
existing `TestSessionTerminatedParallelPersistence` exercises the same middleware path
with a revoked token and still receives 401 with `session_terminated`.
