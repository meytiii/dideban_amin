package main

import (
	"strings"
	"testing"
)

func TestImmutableAuditLogsSQLNeverReplacesFunction(t *testing.T) {
	upper := strings.ToUpper(immutableAuditLogsSQL)
	if strings.Contains(upper, "CREATE OR REPLACE FUNCTION") {
		t.Fatal("startup must not rewrite an existing WORM trigger function")
	}
	if !strings.Contains(upper, "IF NOT EXISTS") {
		t.Fatal("function and trigger creation must be guarded")
	}
}

func TestImmutableAuditLogsSQLScopesTriggerLookupsToAuditLogs(t *testing.T) {
	lookups := strings.Count(immutableAuditLogsSQL, "FROM pg_trigger")
	scoped := strings.Count(immutableAuditLogsSQL, "tgrelid = 'audit_logs'::regclass")
	if lookups != 2 || scoped != 2 {
		t.Fatalf("both trigger lookups must be scoped to audit_logs (lookups=%d scoped=%d)", lookups, scoped)
	}
}

func TestImmutableAuditLogsSQLKeepsExceptionBody(t *testing.T) {
	if !strings.Contains(immutableAuditLogsSQL, "RAISE EXCEPTION") {
		t.Fatal("trigger function must still raise on modification")
	}
}
