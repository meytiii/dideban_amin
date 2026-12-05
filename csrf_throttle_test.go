package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func resetCSRFAuditThrottle() {
	csrfAuditMu.Lock()
	csrfAuditThrottle = make(map[string]time.Time)
	csrfAuditMu.Unlock()
}

func csrfThrottleSnapshot() map[string]time.Time {
	csrfAuditMu.Lock()
	defer csrfAuditMu.Unlock()
	copied := make(map[string]time.Time, len(csrfAuditThrottle))
	for k, v := range csrfAuditThrottle {
		copied[k] = v
	}
	return copied
}

func TestCSRFThrottleKeyIgnoresAttackerCookie(t *testing.T) {
	resetCSRFAuditThrottle()
	defer resetCSRFAuditThrottle()

	for _, cookieValue := range []string{"random-one", "random-two", "random-three"} {
		req := httptest.NewRequest(http.MethodPost, "/api/admin/logout", nil)
		req.RemoteAddr = "203.0.113.9:4444"
		req.AddCookie(&http.Cookie{Name: "herasat_admin_session", Value: cookieValue})
		logThrottledCSRFAudit(req, "CSRF_MISSING")
	}

	keys := csrfThrottleSnapshot()
	if len(keys) != 1 {
		t.Fatalf("random cookies must not create new throttle entries, got %d: %v", len(keys), keys)
	}
	for k := range keys {
		if strings.Contains(k, "random-one") || strings.Contains(k, "random-two") || strings.Contains(k, "random-three") {
			t.Fatalf("throttle key leaked attacker-controlled cookie material: %s", k)
		}
		if !strings.Contains(k, "203.0.113.9") {
			t.Fatalf("throttle key must be bound to the client IP, got %s", k)
		}
	}
}

func TestCSRFThrottleIsBounded(t *testing.T) {
	resetCSRFAuditThrottle()
	defer resetCSRFAuditThrottle()

	csrfAuditMu.Lock()
	for i := 0; i < maxCSRFAuditThrottleEntries; i++ {
		csrfAuditThrottle[string(rune('a'+i%26))+strings.Repeat("x", 40)+string(rune(i))] = time.Now()
	}
	csrfAuditMu.Unlock()

	req := httptest.NewRequest(http.MethodPost, "/api/admin/logout", nil)
	req.RemoteAddr = "203.0.113.10:4444"
	logThrottledCSRFAudit(req, "CSRF_MISSING")

	csrfAuditMu.Lock()
	size := len(csrfAuditThrottle)
	csrfAuditMu.Unlock()
	if size > maxCSRFAuditThrottleEntries {
		t.Fatalf("throttle map must stay bounded, got %d entries", size)
	}
}
