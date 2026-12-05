package main

import (
	"os"
	"strings"
	"testing"
)

func TestRequiredMigrationVersionsAreDeclared(t *testing.T) {
	versions := requiredMigrationVersions()
	if len(versions) < 2 {
		t.Fatalf("expected at least two migrations, got %v", versions)
	}
	seen := make(map[int]bool)
	for _, v := range versions {
		if v <= 0 {
			t.Fatalf("invalid migration version %d", v)
		}
		if seen[v] {
			t.Fatalf("duplicate migration version %d", v)
		}
		seen[v] = true
	}
	if !seen[1] || !seen[2] {
		t.Fatalf("versions 1 and 2 must stay declared, got %v", versions)
	}
}

func TestMissingMigrationVersions(t *testing.T) {
	if missing := missingMigrationVersions(map[int]bool{1: true, 2: true}); len(missing) != 0 {
		t.Fatalf("expected no missing versions, got %v", missing)
	}
	missing := missingMigrationVersions(map[int]bool{1: true})
	if len(missing) != 1 || missing[0] != 2 {
		t.Fatalf("expected only version 2 missing, got %v", missing)
	}
	if all := missingMigrationVersions(map[int]bool{}); len(all) != 2 {
		t.Fatalf("expected both versions missing, got %v", all)
	}
}

func TestInitSQLSeedsEveryRequiredMigration(t *testing.T) {
	for _, path := range []string{"schema.sql", "docker/init/01_schema.sql"} {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("read %s: %v", path, err)
		}
		content := string(raw)
		if !strings.Contains(content, "CREATE TABLE IF NOT EXISTS schema_migrations") {
			t.Fatalf("%s must create schema_migrations", path)
		}
		for _, version := range requiredMigrationVersions() {
			marker := "(" + itoaTest(version) + ","
			if !strings.Contains(content, marker) {
				t.Fatalf("%s does not seed migration version %d", path, version)
			}
		}
	}
}

func TestServerStartupDoesNotRunDDL(t *testing.T) {
	raw, err := os.ReadFile("db.go")
	if err != nil {
		t.Fatalf("read db.go: %v", err)
	}
	content := string(raw)

	start := strings.Index(content, "func InitDBServer(")
	if start < 0 {
		t.Fatal("InitDBServer is missing")
	}
	rest := content[start+len("func InitDBServer("):]
	end := strings.Index(rest, "\nfunc ")
	if end < 0 {
		end = len(rest)
	}
	body := rest[:end]
	if strings.Contains(body, "runMigrations(") {
		t.Fatal("InitDBServer must verify the schema instead of running DDL")
	}
	if !strings.Contains(body, "VerifySchemaCurrent(") {
		t.Fatal("InitDBServer must verify the schema is current")
	}

	mainRaw, err := os.ReadFile("main.go")
	if err != nil {
		t.Fatalf("read main.go: %v", err)
	}
	if !strings.Contains(string(mainRaw), "InitDBServer(dbConnStr)") {
		t.Fatal("server must start through InitDBServer")
	}
	if !strings.Contains(string(mainRaw), "InitDBMigrate(") {
		t.Fatal("migrate subcommand must use InitDBMigrate")
	}
}

func itoaTest(v int) string {
	if v == 0 {
		return "0"
	}
	var digits []byte
	for v > 0 {
		digits = append([]byte{byte('0' + v%10)}, digits...)
		v /= 10
	}
	return string(digits)
}
