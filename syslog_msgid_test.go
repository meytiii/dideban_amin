package main

import (
	"strings"
	"testing"
)

func TestSyslogMsgIDRejectsInjection(t *testing.T) {
	cases := []string{
		"CSRF_INVALID_ORIGIN:http://evil example",
		"ADMIN_IP_WHITELIST_BLOCKED:1.2.3.4] [x user=\"y\"",
		"LOGIN\r\nFAKE ENTRY",
		"ACTION WITH SPACES",
	}
	for _, in := range cases {
		out := sanitizeSyslogMsgID(in)
		if strings.ContainsAny(out, " \r\n\t]\"") {
			t.Fatalf("MSGID still contains unsafe characters for %q: %q", in, out)
		}
		if len(out) > 32 {
			t.Fatalf("MSGID exceeds the RFC 5424 limit of 32 characters: %q", out)
		}
		if out == "" {
			t.Fatalf("MSGID must not be empty for %q", in)
		}
	}
}

func TestSyslogMsgIDFallbackAndTruncation(t *testing.T) {
	if got := sanitizeSyslogMsgID(""); got != "-" {
		t.Fatalf("empty action must map to NILVALUE, got %q", got)
	}
	long := strings.Repeat("A", 100)
	if got := sanitizeSyslogMsgID(long); len(got) != 32 {
		t.Fatalf("long action must be truncated to 32 characters, got %d", len(got))
	}
}
