package main

import (
	"testing"
	"time"
)

func resetAdminIPBlockAudit() {
	adminIPBlockAuditMu.Lock()
	adminIPBlockAuditSeen = make(map[string]time.Time)
	adminIPBlockAuditMu.Unlock()
}

func TestAdminIPBlockAuditIsThrottledPerIP(t *testing.T) {
	resetAdminIPBlockAudit()
	defer resetAdminIPBlockAudit()

	now := time.Now()
	if !shouldAuditAdminIPBlock("198.51.100.7", now) {
		t.Fatal("first blocked request from an IP must be audited")
	}
	if shouldAuditAdminIPBlock("198.51.100.7", now.Add(30*time.Second)) {
		t.Fatal("repeat blocked requests within a minute must not write audit rows")
	}
	if !shouldAuditAdminIPBlock("198.51.100.7", now.Add(61*time.Second)) {
		t.Fatal("a later blocked request must be audited again")
	}
	if !shouldAuditAdminIPBlock("198.51.100.8", now) {
		t.Fatal("a different IP must be audited independently")
	}
}

func TestAdminIPBlockAuditStaysBounded(t *testing.T) {
	resetAdminIPBlockAudit()
	defer resetAdminIPBlockAudit()

	now := time.Now()
	for i := 0; i < maxAdminIPBlockAuditEntries+10; i++ {
		shouldAuditAdminIPBlock(time.Unix(int64(i), 0).String(), now)
	}

	adminIPBlockAuditMu.Lock()
	size := len(adminIPBlockAuditSeen)
	adminIPBlockAuditMu.Unlock()
	if size > maxAdminIPBlockAuditEntries {
		t.Fatalf("audit throttle map must stay bounded, got %d entries", size)
	}
}
