package main

import (
	"compress/gzip"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

func LimitBodyMiddleware(maxBytes int64, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
		}
		next.ServeHTTP(w, r)
	}
}

func RequireJSONMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ct := r.Header.Get("Content-Type")
		if !strings.HasPrefix(ct, "application/json") {
			http.Error(w, "Content-Type must be application/json", http.StatusUnsupportedMediaType)
			return
		}
		next.ServeHTTP(w, r)
	}
}

func RequireHTTPSMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" {
			next.ServeHTTP(w, r)
			return
		}
		requireHTTPS := os.Getenv("HERASAT_REQUIRE_HTTPS") == "true" || (os.Getenv("HERASAT_DEV_MODE") != "1" && os.Getenv("HERASAT_INSECURE_HTTP") != "true")
		if !requireHTTPS {
			next.ServeHTTP(w, r)
			return
		}
		if r.TLS != nil {
			next.ServeHTTP(w, r)
			return
		}
		peerHost := r.RemoteAddr
		if h, _, err := net.SplitHostPort(peerHost); err == nil {
			peerHost = h
		}
		peerIP := net.ParseIP(peerHost)
		if peerIP != nil && ipInCIDRs(peerIP, GetTrustedProxies()) && strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
			next.ServeHTTP(w, r)
			return
		}
		if r.Method == http.MethodGet || r.Method == http.MethodHead {
			host := r.Host
			if h, _, err := net.SplitHostPort(host); err == nil {
				host = h
			}
			target := "https://" + host + r.URL.RequestURI()
			http.Redirect(w, r, target, http.StatusPermanentRedirect)
			return
		}
		http.Error(w, "HTTPS Required", http.StatusUpgradeRequired)
	})
}

func NoStoreMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
		w.Header().Set("Pragma", "no-cache")
		next.ServeHTTP(w, r)
	}
}

var (
	adminIPBlockAuditMu   sync.Mutex
	adminIPBlockAuditSeen = make(map[string]time.Time)
)

const maxAdminIPBlockAuditEntries = 5000

func shouldAuditAdminIPBlock(clientIP string, now time.Time) bool {
	adminIPBlockAuditMu.Lock()
	defer adminIPBlockAuditMu.Unlock()

	if last, ok := adminIPBlockAuditSeen[clientIP]; ok && now.Sub(last) < time.Minute {
		return false
	}
	if len(adminIPBlockAuditSeen) >= maxAdminIPBlockAuditEntries {
		for k, t := range adminIPBlockAuditSeen {
			if now.Sub(t) >= time.Minute {
				delete(adminIPBlockAuditSeen, k)
			}
		}
		if len(adminIPBlockAuditSeen) >= maxAdminIPBlockAuditEntries {
			adminIPBlockAuditSeen = make(map[string]time.Time)
		}
	}
	adminIPBlockAuditSeen[clientIP] = now
	return true
}

func AdminIPWhitelistMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !isAdminAccessAllowed(r) {
			clientIPStr := getIP(r)
			if shouldAuditAdminIPBlock(clientIPStr, time.Now()) {
				logAudit("UNKNOWN", "SECURITY_ALERT", "ADMIN_IP_WHITELIST_BLOCKED:"+clientIPStr, nil, clientIPStr)
			}
			if strings.HasPrefix(r.URL.Path, "/api/") {
				writeAuthJSONError(w, http.StatusForbidden, "ip_not_allowed", "دسترسی به بخش مدیریت از این آدرس شبکه مجاز نمی‌باشد.")
				return
			}
			http.Error(w, "دسترسی به بخش مدیریت از این آدرس شبکه مجاز نمی‌باشد.", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	}
}

type gzipResponseWriter struct {
	http.ResponseWriter
	writer      *gzip.Writer
	wroteHeader bool
}

func (w *gzipResponseWriter) WriteHeader(status int) {
	if w.wroteHeader {
		return
	}
	w.wroteHeader = true
	if status == http.StatusNotModified || status == http.StatusNoContent {
		w.ResponseWriter.WriteHeader(status)
		return
	}
	w.Header().Set("Content-Encoding", "gzip")
	w.Header().Del("Content-Length")
	w.Header().Add("Vary", "Accept-Encoding")
	w.writer = gzip.NewWriter(w.ResponseWriter)
	w.ResponseWriter.WriteHeader(status)
}

func (w *gzipResponseWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	if w.writer != nil {
		return w.writer.Write(b)
	}
	return w.ResponseWriter.Write(b)
}

func (w *gzipResponseWriter) Close() error {
	if w.writer != nil {
		return w.writer.Close()
	}
	return nil
}

func GzipMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		path := r.URL.Path
		if strings.HasSuffix(path, ".woff2") || strings.HasSuffix(path, ".png") || strings.HasSuffix(path, ".jpg") || strings.HasSuffix(path, ".jpeg") || strings.HasSuffix(path, ".webp") || strings.HasSuffix(path, "/events") {
			next.ServeHTTP(w, r)
			return
		}
		gzw := &gzipResponseWriter{ResponseWriter: w}
		defer gzw.Close()
		next.ServeHTTP(gzw, r)
	})
}

func StaticCacheMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if strings.HasPrefix(path, "/fonts/") || strings.HasSuffix(path, ".woff2") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else if strings.HasSuffix(path, ".png") || strings.HasSuffix(path, ".webp") || strings.HasSuffix(path, ".jpg") || strings.HasSuffix(path, ".jpeg") || strings.HasSuffix(path, ".ico") {
			w.Header().Set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800")
		} else if strings.HasSuffix(path, ".css") || strings.HasSuffix(path, ".js") {
			if r.URL.RawQuery != "" {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "public, max-age=86400")
			}
		} else if strings.HasSuffix(path, ".xml") || strings.HasSuffix(path, ".webmanifest") || strings.HasSuffix(path, "robots.txt") {
			w.Header().Set("Cache-Control", "public, max-age=86400")
		} else if path == "/" || strings.HasSuffix(path, ".html") {
			w.Header().Set("Cache-Control", "no-cache")
		}
		next.ServeHTTP(w, r)
	})
}

func Custom404FileServer(dir string, fallback404Path string) http.Handler {
	fs := http.Dir(dir)
	fileServer := http.FileServer(fs)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cleanPath := strings.TrimPrefix(r.URL.Path, "/")
		if cleanPath == "404" || cleanPath == "404.html" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusNotFound)
			if content, err := os.ReadFile(fallback404Path); err == nil {
				_, _ = w.Write(content)
				return
			}
		}

		f, err := fs.Open(cleanPath)
		if err != nil {
			if strings.Contains(r.Header.Get("Accept"), "text/html") || !strings.Contains(cleanPath, ".") {
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				w.WriteHeader(http.StatusNotFound)
				if content, err := os.ReadFile(fallback404Path); err == nil {
					_, _ = w.Write(content)
					return
				}
			}
			http.NotFound(w, r)
			return
		}
		defer f.Close()

		stat, err := f.Stat()
		if err != nil {
			http.NotFound(w, r)
			return
		}

		if stat.IsDir() {
			indexPath := strings.TrimSuffix(cleanPath, "/") + "/index.html"
			if cleanPath == "" {
				indexPath = "index.html"
			}
			if idx, err := fs.Open(indexPath); err != nil {
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				w.WriteHeader(http.StatusNotFound)
				if content, err := os.ReadFile(fallback404Path); err == nil {
					_, _ = w.Write(content)
					return
				}
				http.NotFound(w, r)
				return
			} else {
				_ = idx.Close()
			}
		}

		fileServer.ServeHTTP(w, r)
	})
}
