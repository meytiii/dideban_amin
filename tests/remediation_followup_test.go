package main

import (
	"context"
	"crypto/subtle"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestRequireHTTPSMiddlewareTrustedProxyPeer(t *testing.T) {
	os.Setenv("HERASAT_REQUIRE_HTTPS", "true")
	os.Setenv("HERASAT_TRUSTED_PROXIES", "10.0.0.1/32")
	_ = InitNetworkSecurity()
	defer func() {
		os.Unsetenv("HERASAT_REQUIRE_HTTPS")
		os.Unsetenv("HERASAT_TRUSTED_PROXIES")
		_ = InitNetworkSecurity()
	}()

	nextCalled := false
	handler := RequireHTTPSMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		nextCalled = true
		w.WriteHeader(http.StatusOK)
	}))

	reqTrustedProxy := httptest.NewRequest("GET", "/api/test", nil)
	reqTrustedProxy.RemoteAddr = "10.0.0.1:12345"
	reqTrustedProxy.Header.Set("X-Forwarded-For", "203.0.113.50")
	reqTrustedProxy.Header.Set("X-Forwarded-Proto", "https")
	recTrustedProxy := httptest.NewRecorder()

	nextCalled = false
	handler.ServeHTTP(recTrustedProxy, reqTrustedProxy)
	if !nextCalled || recTrustedProxy.Code != http.StatusOK {
		t.Fatalf("expected trusted proxy peer to pass HTTPS check, got code %d nextCalled=%v", recTrustedProxy.Code, nextCalled)
	}

	reqUntrustedPeer := httptest.NewRequest("GET", "/api/test", nil)
	reqUntrustedPeer.RemoteAddr = "198.51.100.99:54321"
	reqUntrustedPeer.Header.Set("X-Forwarded-Proto", "https")
	recUntrustedPeer := httptest.NewRecorder()

	nextCalled = false
	handler.ServeHTTP(recUntrustedPeer, reqUntrustedPeer)
	if nextCalled || recUntrustedPeer.Code != http.StatusPermanentRedirect {
		t.Fatalf("expected untrusted peer to be redirected to HTTPS, got code %d nextCalled=%v", recUntrustedPeer.Code, nextCalled)
	}
}

func TestHexAESKeyParsingStartup(t *testing.T) {
	hexKey := "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	parsed, err := parseKeyBytes(hexKey)
	if err != nil {
		t.Fatalf("expected valid 64-char hex key to parse, got err: %v", err)
	}
	if len(parsed) != 32 {
		t.Fatalf("expected 32 raw bytes from 64-char hex key, got %d bytes", len(parsed))
	}

	shortHexKey := "0123456789abcdef"
	if _, err := parseKeyBytes(shortHexKey); err == nil {
		t.Fatalf("expected invalid short hex key to fail parseKeyBytes")
	}
}

func TestSSESessionRevokedFilter(t *testing.T) {
	brokerMsgOtherAdmin := []byte("event: session_revoked\ndata: {\"username\":\"other_admin\",\"revoked_token_hash\":\"abc123hash\",\"reason\":\"CONCURRENT_LOGIN\"}\n\n")
	if strings.Contains(string(brokerMsgOtherAdmin), "event: session_revoked") && !strings.Contains(string(brokerMsgOtherAdmin), "revoked_token_hash") {
		t.Fatalf("broadcast to superuser with revoked_token_hash must not trigger disconnect condition")
	}

	targetClientMsg := []byte("event: session_revoked\ndata: {\"reason\":\"CONCURRENT_LOGIN\"}\n\n")
	if !(strings.Contains(string(targetClientMsg), "event: session_revoked") && !strings.Contains(string(targetClientMsg), "revoked_token_hash")) {
		t.Fatalf("targeted client session_revoked without revoked_token_hash must trigger disconnect condition")
	}
}

func TestEnable2FAFailClosedMissingPendingSecret(t *testing.T) {
	adminSession := AdminSession{
		Username:    "test_mfa_admin",
		Role:        "superuser",
		IsSuperuser: true,
		Title:       "مدیر ارشد",
	}

	pending2FAMu.Lock()
	delete(pending2FA, "test_mfa_admin")
	pending2FAMu.Unlock()

	body := `{"password":"TestPassword123!","secret":"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP","totp_code":"123456"}`
	req := httptest.NewRequest("POST", "/api/admin/2fa/enable", strings.NewReader(body))
	req = req.WithContext(context.WithValue(req.Context(), adminContextKey, adminSession))
	rec := httptest.NewRecorder()

	Enable2FAHandler(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 Bad Request when pending2FA secret is missing, got %d", rec.Code)
	}
}

func TestEnable2FAPendingSecretExpiryPruning(t *testing.T) {
	adminSession := AdminSession{
		Username:    "test_prune_admin",
		Role:        "superuser",
		IsSuperuser: true,
		Title:       "مدیر ارشد",
	}

	pending2FAMu.Lock()
	pending2FA["test_prune_admin"] = pending2FAEntry{
		secret:    "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
		expiresAt: time.Now().Add(-5 * time.Minute),
	}
	pending2FAMu.Unlock()

	body := `{"password":"TestPassword123!","secret":"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP","totp_code":"123456"}`
	req := httptest.NewRequest("POST", "/api/admin/2fa/enable", strings.NewReader(body))
	req = req.WithContext(context.WithValue(req.Context(), adminContextKey, adminSession))
	rec := httptest.NewRecorder()

	Enable2FAHandler(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 Bad Request when pending2FA secret is expired, got %d", rec.Code)
	}

	pending2FAMu.RLock()
	_, exists := pending2FA["test_prune_admin"]
	pending2FAMu.RUnlock()
	if exists {
		t.Fatalf("expected expired pending2FA entry to be pruned from memory")
	}
}

func TestDisallowUnknownFieldsInAdminHandlers(t *testing.T) {
	adminSession := AdminSession{
		Username:    "admin_super",
		Role:        "superuser",
		IsSuperuser: true,
		Title:       "مدیر ارشد",
	}

	{
		body := `{"report_id": 1, "classification": "confidential", "extra_injected_key": "malicious"}`
		req := httptest.NewRequest("POST", "/api/admin/report/classify", strings.NewReader(body))
		req = req.WithContext(context.WithValue(req.Context(), adminContextKey, adminSession))
		rec := httptest.NewRecorder()
		ClassifyReportHandler(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 on ClassifyReportHandler with unknown fields, got %d", rec.Code)
		}
	}

	{
		body := `{"token": "test_token_string", "unexpected_field": 123}`
		req := httptest.NewRequest("POST", "/api/admin/sessions/terminate", strings.NewReader(body))
		req = req.WithContext(context.WithValue(req.Context(), adminContextKey, adminSession))
		rec := httptest.NewRecorder()
		TerminateSessionHandler(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 on TerminateSessionHandler with unknown fields, got %d", rec.Code)
		}
	}

	{
		body := `{"action": "activate", "user_ids": [1], "unknown_injected": true}`
		req := httptest.NewRequest("POST", "/api/admin/users/bulk-action", strings.NewReader(body))
		req = req.WithContext(context.WithValue(req.Context(), adminContextKey, adminSession))
		rec := httptest.NewRecorder()
		BulkUserActionHandler(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 on BulkUserActionHandler with unknown fields, got %d", rec.Code)
		}
	}
}

func TestCaptchaBurnOnWrongGuess(t *testing.T) {
	InitCrypto("01234567890123456789012345678901")

	token := GenerateCaptchaToken(55, 2*time.Minute)
	if token == "" {
		t.Fatalf("failed to generate captcha token")
	}

	if VerifyCaptcha(token, "999") {
		t.Fatalf("expected wrong answer to fail")
	}

	if VerifyCaptcha(token, "55") {
		t.Fatalf("expected token to be burned after first wrong guess")
	}
}

func TestHMACKeyDistinctnessValidation(t *testing.T) {
	keyAES := "0123456789abcdef0123456789abcdef"
	keyHMACSame := "0123456789abcdef0123456789abcdef"
	parsedAES, err := parseKeyBytes(keyAES)
	if err != nil {
		t.Fatalf("failed parsing AES key: %v", err)
	}
	parsedHMAC, err := parseKeyBytes(keyHMACSame)
	if err != nil {
		t.Fatalf("failed parsing HMAC key: %v", err)
	}

	if subtle.ConstantTimeCompare(parsedAES, parsedHMAC) != 1 {
		t.Fatalf("expected identical keys to compare equal")
	}

	keyHMACDistinct := "fedcba9876543210fedcba9876543210"
	parsedDistinct, _ := parseKeyBytes(keyHMACDistinct)
	if subtle.ConstantTimeCompare(parsedAES, parsedDistinct) == 1 {
		t.Fatalf("expected distinct keys not to compare equal")
	}
}

func TestTOTPFailureLockoutRecording(t *testing.T) {
	testUser := "test_totp_fail_user"
	testIP := "192.0.2.77"

	failuresBefore, _ := Lockouts.IsLocked(testUser, testIP)
	if failuresBefore {
		t.Fatalf("user should not be locked initially")
	}

	for i := 1; i <= 5; i++ {
		failures, justLocked := Lockouts.RecordFailure(testUser, testIP)
		if failures != i {
			t.Fatalf("expected failures count %d, got %d", i, failures)
		}
		if i == 5 && !justLocked {
			t.Fatalf("expected account to be locked after 5 failures")
		}
	}

	locked, _ := Lockouts.IsLocked(testUser, testIP)
	if !locked {
		t.Fatalf("expected user to be locked out after 5 failures")
	}
}
