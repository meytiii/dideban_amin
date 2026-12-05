package main

import (
	"testing"
)

func TestDocxExportConcurrencyIsBounded(t *testing.T) {
	for len(docxExportLimiter) > 0 {
		<-docxExportLimiter
	}

	var releases []func()
	for i := 0; i < cap(docxExportLimiter); i++ {
		release, ok := tryAcquireDocxExport()
		if !ok {
			t.Fatalf("slot %d of %d should be available", i, cap(docxExportLimiter))
		}
		releases = append(releases, release)
	}

	if _, ok := tryAcquireDocxExport(); ok {
		t.Fatal("export must be refused once every slot is busy")
	}

	releases[0]()
	if _, ok := tryAcquireDocxExport(); !ok {
		t.Fatal("a released slot must become available again")
	}

	for len(docxExportLimiter) > 0 {
		<-docxExportLimiter
	}
}
