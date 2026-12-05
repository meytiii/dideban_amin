package main

import (
	"testing"
	"time"
)

func TestRedactionModeRequiresApprovalWhenEnabled(t *testing.T) {
	for _, action := range []string{"", "request", "REQUEST", " request "} {
		mode, err := redactionMode(true, action)
		if err != nil {
			t.Fatalf("action %q should be accepted: %v", action, err)
		}
		if mode != "request" {
			t.Fatalf("with two-person enabled, action %q must become a request, got %q", action, mode)
		}
	}

	if mode, err := redactionMode(true, "approve"); err != nil || mode != "approve" {
		t.Fatalf("approve must map to approve, got %q err=%v", mode, err)
	}
	if mode, err := redactionMode(true, "reject"); err != nil || mode != "reject" {
		t.Fatalf("reject must map to reject, got %q err=%v", mode, err)
	}
	if _, err := redactionMode(true, "delete-now"); err == nil {
		t.Fatal("unknown action must be rejected when two-person is enabled")
	}
}

func TestRedactionModeDirectWhenDisabled(t *testing.T) {
	for _, action := range []string{"", "request", "approve", "reject"} {
		mode, err := redactionMode(false, action)
		if err != nil {
			t.Fatalf("action %q should be accepted: %v", action, err)
		}
		if mode != "direct" {
			t.Fatalf("with two-person disabled the handler must run directly, got %q", mode)
		}
	}
}

func TestValidatePendingRedaction(t *testing.T) {
	now := time.Now()

	if err := validatePendingRedaction("pending", "requester", "approver", now.Add(-time.Minute), now); err != nil {
		t.Fatalf("a fresh request by another superuser must be approvable: %v", err)
	}
	if err := validatePendingRedaction("pending", "same_user", "same_user", now.Add(-time.Minute), now); err == nil {
		t.Fatal("the requester must not approve their own redaction")
	}
	if err := validatePendingRedaction("pending", "requester", "approver", now.Add(-25*time.Hour), now); err == nil {
		t.Fatal("a request older than 24 hours must be rejected")
	}
	for _, status := range []string{"approved", "rejected", "expired", ""} {
		if err := validatePendingRedaction(status, "requester", "approver", now, now); err == nil {
			t.Fatalf("status %q must not be approvable", status)
		}
	}
}

func TestRedactionFlagsAreCarriedThrough(t *testing.T) {
	flags := redactionFlags{Name: true, Phone: false, Description: true, FileIDs: []int64{4, 9}}
	if !flags.Name || flags.Phone || !flags.Description {
		t.Fatalf("unexpected flag state: %+v", flags)
	}
	if len(flags.FileIDs) != 2 || flags.FileIDs[0] != 4 || flags.FileIDs[1] != 9 {
		t.Fatalf("file ids must survive the request struct: %+v", flags.FileIDs)
	}
}
