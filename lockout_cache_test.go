package main

import (
	"strings"
	"testing"
	"time"
)

func TestLockoutCacheIsBounded(t *testing.T) {
	alm := NewAccountLockoutManager(nil)
	now := time.Now()

	alm.mu.Lock()
	for i := 0; i < maxLockoutCacheEntries+5; i++ {
		alm.accounts[strings.Repeat("u", 8)+string(rune('a'+i%26))+time.Unix(int64(i), 0).String()] = &cachedAccountFailure{
			consecutiveFailures: 1,
			cachedAt:            now,
		}
	}
	alm.capCacheLocked(now)
	size := len(alm.accounts)
	alm.mu.Unlock()

	if size > maxLockoutCacheEntries {
		t.Fatalf("lockout cache must stay bounded, got %d entries", size)
	}
}

func TestLockoutCacheDropsStaleEntriesFirst(t *testing.T) {
	alm := NewAccountLockoutManager(nil)
	now := time.Now()

	alm.mu.Lock()
	alm.accounts["stale@198.51.100.1"] = &cachedAccountFailure{cachedAt: now.Add(-time.Hour), consecutiveFailures: 3}
	for i := 0; i < maxLockoutCacheEntries; i++ {
		alm.accounts[strings.Repeat("x", 12)+time.Unix(int64(i), 0).String()] = &cachedAccountFailure{cachedAt: now}
	}
	alm.capCacheLocked(now)
	_, stalePresent := alm.accounts["stale@198.51.100.1"]
	size := len(alm.accounts)
	alm.mu.Unlock()

	if stalePresent {
		t.Fatal("stale lockout entries should be evicted first")
	}
	if size > maxLockoutCacheEntries {
		t.Fatalf("lockout cache must stay bounded, got %d entries", size)
	}
}
