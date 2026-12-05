package main

import (
	"strings"
	"testing"
)

func TestUploadFileNameIsBoundedAndFlattened(t *testing.T) {
	longName := strings.Repeat("a", 4000) + ".pdf"
	got := sanitizeUploadFileName(longName)
	if len([]rune(got)) > 200 {
		t.Fatalf("stored filename must be capped at 200 runes, got %d", len([]rune(got)))
	}
	if strings.ContainsAny(got, "/\\") {
		t.Fatalf("stored filename must not contain path separators: %q", got)
	}

	traversal := sanitizeUploadFileName("../../etc/passwd")
	if traversal != "passwd" {
		t.Fatalf("expected basename only, got %q", traversal)
	}

	nulName := sanitizeUploadFileName("report\x00.pdf")
	if strings.ContainsRune(nulName, 0) {
		t.Fatalf("NUL bytes must be stripped: %q", nulName)
	}

	normal := sanitizeUploadFileName("گزارش مالی.pdf")
	if normal != "گزارش مالی.pdf" {
		t.Fatalf("normal Persian filenames must pass through unchanged, got %q", normal)
	}
}
