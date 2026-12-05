package main

import (
	"testing"
	"time"
)

func auditTestTime() time.Time {
	return time.Date(2026, 12, 5, 10, 0, 0, 123456000, time.UTC)
}

func TestAuditLegacyHashRejectedAfterKeyedEntry(t *testing.T) {
	tgt := int64(42)
	ts := auditTestTime()
	prev := genesisAuditHash

	keyedHash := computeAuditHash(prev, "admin", "manager", "DELETE_ADMIN_USER:victim", &tgt, "10.0.0.9", "detail", ts)
	forgedLegacy := computeLegacyAuditHash(keyedHash, "admin", "manager", "DELETE_ADMIN_USER:victim", &tgt, "10.0.0.9", ts)

	verdict, err := classifyAuditEntry(keyedHash, "admin", "manager", "DELETE_ADMIN_USER:victim", "10.0.0.9", "detail", forgedLegacy, &tgt, ts, true, 0, 2)
	if err == nil {
		t.Fatalf("expected forged legacy entry after a keyed entry to be rejected, got verdict %+v", verdict)
	}
}

func TestAuditLegacyPrefixAcceptedWithoutCutover(t *testing.T) {
	tgt := int64(7)
	ts := auditTestTime()
	prev := genesisAuditHash
	legacy := computeLegacyAuditHash(prev, "legacy", "title", "LOGIN", &tgt, "127.0.0.1", ts)

	verdict, err := classifyAuditEntry(prev, "legacy", "title", "LOGIN", "127.0.0.1", "", legacy, &tgt, ts, false, 0, 1)
	if err != nil {
		t.Fatalf("legacy prefix entry should be accepted when no keyed entry was seen: %v", err)
	}
	if !verdict.Legacy || verdict.Keyed {
		t.Fatalf("expected legacy verdict, got %+v", verdict)
	}
}

func TestAuditLegacyRejectedBeyondCutover(t *testing.T) {
	tgt := int64(9)
	ts := auditTestTime()
	prev := genesisAuditHash
	legacy := computeLegacyAuditHash(prev, "legacy", "title", "LOGIN", &tgt, "127.0.0.1", ts)

	if _, err := classifyAuditEntry(prev, "legacy", "title", "LOGIN", "127.0.0.1", "", legacy, &tgt, ts, false, 5, 6); err == nil {
		t.Fatal("expected legacy entry beyond cutover to be rejected")
	}
}

func TestAuditLegacyPrefixAcceptedForStartupCompatibility(t *testing.T) {
	tgt := int64(3)
	ts := auditTestTime()
	prev := genesisAuditHash
	legacy := computeLegacyAuditHash(prev, "legacy", "title", "LOGIN", &tgt, "127.0.0.1", ts)

	verdict, err := classifyAuditEntry(prev, "legacy", "title", "LOGIN", "127.0.0.1", "", legacy, &tgt, ts, false, 0, 1)
	if err != nil {
		t.Fatalf("pre-migration legacy prefix must remain verifiable so existing deployments still start: %v", err)
	}
	if !verdict.Legacy {
		t.Fatalf("expected legacy verdict, got %+v", verdict)
	}
}

func TestAuditKeyedEntryAcceptedAndTamperRejected(t *testing.T) {
	tgt := int64(11)
	ts := auditTestTime()
	prev := genesisAuditHash
	keyed := computeAuditHash(prev, "admin", "title", "LOGIN", &tgt, "10.0.0.1", "detail", ts)

	verdict, err := classifyAuditEntry(prev, "admin", "title", "LOGIN", "10.0.0.1", "detail", keyed, &tgt, ts, false, 0, 1)
	if err != nil || !verdict.Keyed {
		t.Fatalf("expected keyed entry to verify: verdict=%+v err=%v", verdict, err)
	}

	if _, err := classifyAuditEntry(prev, "admin", "title", "LOGIN", "10.0.0.1", "tampered", keyed, &tgt, ts, false, 0, 1); err == nil {
		t.Fatal("expected tampered detail to fail verification")
	}
}
