package main

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func saturateUploadLimiter(t *testing.T) func() {
	t.Helper()
	filled := 0
	for filled < cap(uploadLimiter) {
		select {
		case uploadLimiter <- struct{}{}:
			filled++
		default:
			t.Fatalf("could not fill upload limiter at %d/%d", filled, cap(uploadLimiter))
		}
	}
	return func() {
		for i := 0; i < filled; i++ {
			<-uploadLimiter
		}
	}
}

func buildReportMultipart(t *testing.T, captchaID, captchaAnswer, description string) (*bytes.Buffer, string) {
	t.Helper()
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)
	fields := map[string]string{
		"captcha_id":     captchaID,
		"captcha_answer": captchaAnswer,
		"category":       "تخلفات مالی",
		"description":    description,
	}
	for k, v := range fields {
		if err := writer.WriteField(k, v); err != nil {
			t.Fatalf("write field %s: %v", k, err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	return body, writer.FormDataContentType()
}

func TestUploadSlotIsNotTakenByInvalidRequests(t *testing.T) {
	release := saturateUploadLimiter(t)
	defer release()

	body, contentType := buildReportMultipart(t, "not-a-token", "1", strings.Repeat("x", 60))
	req := httptest.NewRequest(http.MethodPost, "/api/report", body)
	req.Header.Set("Content-Type", contentType)
	rec := httptest.NewRecorder()

	SubmitReportHandler(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid captcha must be rejected on its own merits while the upload slot pool is full, got %d: %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "بار کاری بالا") {
		t.Fatal("request was turned away by the upload semaphore before validation")
	}
}

func TestUploadSlotRejectsWhenSaturated(t *testing.T) {
	release := saturateUploadLimiter(t)
	defer release()

	token := GenerateCaptchaToken(7, 2*time.Minute)
	if token == "" {
		t.Fatal("could not generate captcha token")
	}

	body, contentType := buildReportMultipart(t, token, "7", strings.Repeat("x", 60))
	req := httptest.NewRequest(http.MethodPost, "/api/report", body)
	req.Header.Set("Content-Type", contentType)
	rec := httptest.NewRecorder()

	SubmitReportHandler(rec, req)

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when every upload slot is busy, got %d: %s", rec.Code, rec.Body.String())
	}
}
