package main

import (
	"strings"
	"testing"
)

func TestForwardingHistoryScopesRegionalUserToOwnRows(t *testing.T) {
	query, args := buildForwardingHistoryQuery("navahi_manategh", "expert_a", 77)

	if !strings.Contains(query, "rf.recipient_username = $2") {
		t.Fatalf("regional user query must be scoped to the caller, got: %s", query)
	}
	if len(args) != 2 || args[0].(int64) != 77 || args[1].(string) != "expert_a" {
		t.Fatalf("unexpected args: %#v", args)
	}
}

func TestForwardingHistoryUnscopedForPrivilegedRoles(t *testing.T) {
	for _, role := range []string{"superuser", "raees_herasat", "edare_kol"} {
		query, args := buildForwardingHistoryQuery(role, "u", 5)
		if strings.Contains(query, "rf.recipient_username = $2") {
			t.Fatalf("role %s should see the full forwarding history, got: %s", role, query)
		}
		if len(args) != 1 {
			t.Fatalf("role %s should pass a single argument, got %#v", role, args)
		}
	}
}

func TestForwardingHistoryUsesParameterizedReportID(t *testing.T) {
	query, _ := buildForwardingHistoryQuery("navahi_manategh", "expert_a", 77)
	if !strings.Contains(query, "WHERE rf.report_id = $1") {
		t.Fatalf("report id must stay parameterized, got: %s", query)
	}
}
