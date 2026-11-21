package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

var (
	dummyArgon2Hash string
)

func init() {
	dummyArgon2Hash, _ = HashPassword("DummyTimingDefensePassword#2026!")
}

func generateSessionToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic("crypto/rand failure")
	}
	return base64.URLEncoding.EncodeToString(b)
}

func LoginHandler(w http.ResponseWriter, r *http.Request) {
	var creds struct {
		Username      string `json:"username"`
		Password      string `json:"password"`
		CaptchaID     string `json:"captcha_id"`
		CaptchaAnswer string `json:"captcha_answer"`
		ForceTakeover bool   `json:"force_takeover"`
		TakeoverToken string `json:"takeover_token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&creds); err != nil {
		writeAuthJSONError(w, http.StatusBadRequest, "bad_request", "درخواست نامعتبر است.")
		return
	}

	creds.Username = strings.ToLower(strings.TrimSpace(creds.Username))
	creds.Password = strings.TrimSpace(creds.Password)
	clientIP := getIP(r)
	safeUsername := truncateRunes(strings.ReplaceAll(strings.ReplaceAll(creds.Username, "\n", ""), "\r", ""), 32)

	isTakeoverFlow := creds.ForceTakeover && creds.TakeoverToken != ""
	if isTakeoverFlow {
		payload, err := ValidateTakeoverToken(creds.TakeoverToken, clientIP, r.UserAgent())
		if err != nil || payload.Username != creds.Username {
			writeAuthJSONError(w, http.StatusBadRequest, "bad_request", "توکن انتقال نشست منقضی شده است. لطفاً مجدداً وارد شوید.")
			return
		}
	} else {
		if !VerifyCaptcha(creds.CaptchaID, creds.CaptchaAnswer) {
			writeAuthJSONError(w, http.StatusBadRequest, "invalid_captcha", "کد امنیتی اشتباه است یا منقضی شده است.")
			return
		}
	}

	if isLocked, remaining := Lockouts.IsLocked(creds.Username, clientIP); isLocked {
		logAudit(safeUsername, "UNKNOWN", "LOCKED_LOGIN_ATTEMPT", nil, clientIP)
		minutes := int(remaining.Minutes()) + 1
		writeAuthJSONError(w, http.StatusTooManyRequests, "account_locked", fmt.Sprintf("حساب کاربری شما به دلیل تلاش‌های ناموفق متعدد به مدت %d دقیقه موقتاً مسدود شده است.", minutes), map[string]any{"lockout_minutes": minutes})
		return
	}

	var storedHash, fullName, roleTitle, role, totpSecret string
	var isSuperuser, totpEnabled, totpEnforced, isActive bool
	var passwordChangedAt, dbNow time.Time
	var mustChangePassword bool
	var lastLoginAt sql.NullTime
	err := DB.QueryRow(`
		SELECT password_hash, COALESCE(full_name, ''), role_title, COALESCE(role, 'edare_kol'), is_superuser,
		       COALESCE(password_changed_at, NOW()), COALESCE(must_change_password, false),
		       COALESCE(totp_secret, ''), COALESCE(totp_enabled, false), COALESCE(totp_enforced, false),
		       last_login_at, NOW(), COALESCE(is_active, true)
		FROM admin_users
		WHERE username=$1`, creds.Username).Scan(
		&storedHash, &fullName, &roleTitle, &role, &isSuperuser, &passwordChangedAt, &mustChangePassword,
		&totpSecret, &totpEnabled, &totpEnforced, &lastLoginAt, &dbNow, &isActive)
	if err != nil {
		_ = VerifyPassword(creds.Password, dummyArgon2Hash)
		failures, justLocked := Lockouts.RecordFailure(creds.Username, clientIP)
		ProgressiveDelay(failures)
		if justLocked {
			logAudit(safeUsername, "UNKNOWN", "ACCOUNT_LOCKED", nil, clientIP)
		}
		logAudit(safeUsername, "UNKNOWN", "FAILED_LOGIN", nil, clientIP)
		writeAuthJSONError(w, http.StatusUnauthorized, "invalid_credentials", "نام کاربری یا رمز عبور اشتباه است.")
		return
	}

	if !isTakeoverFlow {
		ok, needsRehash := VerifyPasswordWithRehash(creds.Password, storedHash)
		if !ok {
		failures, justLocked := Lockouts.RecordFailure(creds.Username, clientIP)
		ProgressiveDelay(failures)
		if justLocked {
			logAudit(safeUsername, "UNKNOWN", "ACCOUNT_LOCKED", nil, clientIP)
		}
		logAudit(safeUsername, "UNKNOWN", "FAILED_LOGIN", nil, clientIP)
		writeAuthJSONError(w, http.StatusUnauthorized, "invalid_credentials", "نام کاربری یا رمز عبور اشتباه است.")
		return
	}
		if needsRehash {
			if newHash, err := HashPassword(creds.Password); err == nil {
				_, _ = DB.Exec(`UPDATE admin_users SET password_hash = $1 WHERE username = $2`, newHash, creds.Username)
				logAudit(safeUsername, roleTitle, "PASSWORD_REHASHED", nil, clientIP)
			}
		}
	}

	if !isActive {
		logAudit(safeUsername, roleTitle, "DEACTIVATED_LOGIN_ATTEMPT", nil, clientIP)
		greetingName := strings.TrimSpace(fullName)
		if greetingName == "" {
			greetingName = safeUsername
		}
		errMsg := fmt.Sprintf("همکار گرامی %s؛\nحساب شما غیرفعال گردیده است. جهت فعالسازی حساب کاربری با پشتیبان سامانه تماس حاصل فرمایید.", greetingName)
		writeAuthJSONError(w, http.StatusForbidden, "account_deactivated", errMsg)
		return
	}

	if lastLoginAt.Valid && time.Since(lastLoginAt.Time) > 90*24*time.Hour {
		_, _ = DB.Exec(`UPDATE admin_users SET is_active = false WHERE username = $1`, creds.Username)
		logAudit(safeUsername, roleTitle, "ACCOUNT_DORMANT_AUTO_LOCKED", nil, clientIP)
		writeAuthJSONError(w, http.StatusForbidden, "account_inactive", "حساب کاربری شما به دلیل عدم فعالیت بیش از ۹۰ روز به صورت خودکار غیرفعال شده است. لطفاً با مدیر ارشد تماس بگیرید.")
		return
	}



	activeSess, hasActive := Sessions.GetActiveSession(creds.Username)
	if hasActive {
		if !creds.ForceTakeover {
			takeoverToken, _ := GenerateTakeoverToken(creds.Username, clientIP, r.UserAgent())
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusConflict)
			json.NewEncoder(w).Encode(map[string]interface{}{
				"status":         "session_active_conflict",
				"message":        "این حساب کاربری هم‌اکنون در دستگاه دیگری فعال است.",
				"takeover_token": takeoverToken,
				"active_session": map[string]interface{}{
					"ip":          activeSess.IP,
					"user_agent":  activeSess.UserAgent,
					"last_active": activeSess.LastActive.Format(time.RFC3339),
				},
			})
			return
		}
		if isCooldown, remaining := Sessions.CheckTakeoverCooldown(creds.Username); isCooldown {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusTooManyRequests)
			json.NewEncoder(w).Encode(map[string]interface{}{
				"error":               "takeover_cooldown",
				"message":             fmt.Sprintf("نشست این حساب به‌تازگی به دستگاه دیگری منتقل شده است. جهت جلوگیری از اختلال، لطفاً %d ثانیه دیگر مجدداً تلاش کنید.", remaining),
				"retry_after_seconds": remaining,
			})
			return
		}
	}

	if totpEnabled && totpSecret != "" {
		mfaToken, err := GenerateMFAPendingToken(creds.Username, clientIP, r.UserAgent())
		if err != nil {
			writeAuthJSONError(w, http.StatusInternalServerError, "server_error", "خطای تولید شناسه ورود دومرحله‌ای")
			return
		}

		logAudit(safeUsername, roleTitle, "MFA_REQUIRED", nil, clientIP)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status":    "mfa_required",
			"mfa_token": mfaToken,
		})
		return
	}

	require2FA := (os.Getenv("HERASAT_REQUIRE_2FA") == "1" || os.Getenv("HERASAT_REQUIRE_2FA") == "true") && totpEnforced && !totpEnabled
	isPasswordExpired := time.Since(passwordChangedAt) > 30*24*time.Hour
	requiresPasswordChange := mustChangePassword || isPasswordExpired

	Lockouts.Reset(creds.Username, clientIP)
	_, _ = DB.Exec(`UPDATE admin_users SET last_login_at = NOW() WHERE username = $1`, creds.Username)
	if hasActive {
		Sessions.RecordTakeover(creds.Username)
	}

	sessionToken := generateSessionToken()
	now := time.Now()
	sessionExpiry := now.Add(15 * time.Minute)
	Sessions.Set(sessionToken, AdminSession{
		Token:                  sessionToken,
		Username:               creds.Username,
		FullName:               fullName,
		Title:                  roleTitle,
		Role:                   role,
		IsSuperuser:            isSuperuser,
		IP:                     clientIP,
		UserAgent:              r.UserAgent(),
		Requires2FASetup:       require2FA,
		RequiresPasswordChange: requiresPasswordChange,
		CreatedAt:              now,
		LastActive:             now,
		Expiry:                 sessionExpiry,
	})

	http.SetCookie(w, &http.Cookie{
		Name:     "herasat_admin_session",
		Value:    sessionToken,
		Path:     "/",
		Expires:  sessionExpiry,
		HttpOnly: true,
		Secure:   isCookieSecure(),
		SameSite: http.SameSiteStrictMode,
	})

	csrfBytes := make([]byte, 32)
	if _, err := rand.Read(csrfBytes); err != nil {
		writeAuthJSONError(w, http.StatusInternalServerError, "crypto_failure", "خطای امنیتی سرور")
		return
	}
	csrfToken := base64.RawURLEncoding.EncodeToString(csrfBytes)

	http.SetCookie(w, &http.Cookie{
		Name:     "herasat_csrf",
		Value:    csrfToken,
		Path:     "/",
		Expires:  sessionExpiry,
		HttpOnly: false,
		Secure:   isCookieSecure(),
		SameSite: http.SameSiteStrictMode,
	})

	logAudit(safeUsername, roleTitle, "LOGIN", nil, clientIP)
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Server-Time", dbNow.Format(time.RFC3339Nano))
	w.WriteHeader(http.StatusOK)

	statusStr := "login_successful"
	if require2FA {
		statusStr = "2fa_setup_required"
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":               statusStr,
		"username":             creds.Username,
		"full_name":            fullName,
		"role_title":           roleTitle,
		"role":                 role,
		"is_superuser":         isSuperuser,
		"requires_2fa_setup":   require2FA,
		"must_change_password": requiresPasswordChange,
		"is_password_expired":  isPasswordExpired,
		"password_changed_at":  passwordChangedAt.Format(time.RFC3339),
		"csrf_token":           csrfToken,
		"server_time":          dbNow.Format(time.RFC3339Nano),
		"server_time_unix_ms":  dbNow.UnixMilli(),
	})
}

func GetCurrentAdminHandler(w http.ResponseWriter, r *http.Request) {
	admin, ok := adminFromContext(r)
	if !ok {
		writeAuthJSONError(w, http.StatusUnauthorized, "session_missing", "نشست کاربری یافت نشد.")
		return
	}

	var passwordChangedAt, dbNow time.Time
	var mustChangePassword bool
	var dbRole string
	var totpEnabled, totpEnforced bool
	var err error = fmt.Errorf("db unavailable")
	if DB != nil {
		err = DB.QueryRow(`
		SELECT COALESCE(password_changed_at, NOW()), COALESCE(must_change_password, false), COALESCE(role, 'edare_kol'), COALESCE(totp_enabled, false), COALESCE(totp_enforced, false), NOW()
		FROM admin_users
		WHERE username = $1`, admin.Username).Scan(&passwordChangedAt, &mustChangePassword, &dbRole, &totpEnabled, &totpEnforced, &dbNow)
	}
	if err != nil {
		dbNow = time.Now()
	}

	if dbRole != "" {
		admin.Role = dbRole
		admin.IsSuperuser = (dbRole == "superuser")
	}

	isPasswordExpired := time.Since(passwordChangedAt) > 30*24*time.Hour
	requiresPasswordChange := mustChangePassword || isPasswordExpired
	require2FA := (os.Getenv("HERASAT_REQUIRE_2FA") == "1" || os.Getenv("HERASAT_REQUIRE_2FA") == "true") && totpEnforced && !totpEnabled
	requires2FASetup := require2FA

	csrfToken := ""
	if csrfCookie, err := r.Cookie("herasat_csrf"); err == nil && csrfCookie.Value != "" {
		csrfToken = csrfCookie.Value
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Server-Time", dbNow.Format(time.RFC3339Nano))
	if csrfToken != "" {
		w.Header().Set("X-CSRF-Token", csrfToken)
	}
	json.NewEncoder(w).Encode(map[string]interface{}{
		"username":             admin.Username,
		"full_name":            admin.FullName,
		"role_title":           admin.Title,
		"role":                 admin.Role,
		"is_superuser":         admin.IsSuperuser,
		"requires_2fa_setup":   requires2FASetup,
		"must_change_password": requiresPasswordChange,
		"is_password_expired":  isPasswordExpired,
		"password_changed_at":  passwordChangedAt.Format(time.RFC3339),
		"totp_enabled":         totpEnabled,
		"server_time":          dbNow.Format(time.RFC3339Nano),
		"server_time_unix_ms":  dbNow.UnixMilli(),
		"csrf_token":           csrfToken,
	})
}

func getIP(r *http.Request) string {
	remoteHost, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		remoteHost = r.RemoteAddr
	}
	remoteIP := net.ParseIP(strings.TrimSpace(remoteHost))

	trustedNets := GetTrustedProxies()
	if len(trustedNets) == 0 || !ipInCIDRs(remoteIP, trustedNets) {
		return remoteHost
	}

	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		hops := strings.Split(xff, ",")
		for i := len(hops) - 1; i >= 0; i-- {
			hop := strings.TrimSpace(hops[i])
			hopIP := net.ParseIP(hop)
			if hopIP != nil && !ipInCIDRs(hopIP, trustedNets) {
				return hop
			}
		}
	}

	if xReal := strings.TrimSpace(r.Header.Get("X-Real-IP")); xReal != "" {
		xRealIP := net.ParseIP(xReal)
		if xRealIP != nil && !ipInCIDRs(xRealIP, trustedNets) {
			return xReal
		}
	}

	return remoteHost
}

func LogoutHandler(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin == "" {
		if ref := r.Header.Get("Referer"); ref != "" {
			if u, err := url.Parse(ref); err == nil {
				origin = u.Scheme + "://" + u.Host
			}
		}
	}
	if origin != "" && !isOriginAllowed(origin, r) {
		clientIP := getIP(r)
		cleanOrigin := truncateRunes(strings.ReplaceAll(strings.ReplaceAll(origin, "\r", ""), "\n", ""), 128)
		logAudit("UNKNOWN", "SECURITY_ALERT", "LOGOUT_INVALID_ORIGIN:"+cleanOrigin, nil, clientIP)
		writeAuthJSONError(w, http.StatusForbidden, "origin_invalid", "درخواست ارسالی از مبدأ شبکه غیرمجاز رد گردید.")
		return
	}

	cookie, err := r.Cookie("herasat_admin_session")
	if err == nil && cookie.Value != "" {
		if session, exists := Sessions.Get(cookie.Value); exists {
			logAudit(session.Username, session.Title, "LOGOUT", nil, getIP(r))
		}
		Sessions.Delete(cookie.Value)
	}

	http.SetCookie(w, &http.Cookie{
		Name:     "herasat_admin_session",
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   isCookieSecure(),
		SameSite: http.SameSiteStrictMode,
	})

	http.SetCookie(w, &http.Cookie{
		Name:     "herasat_csrf",
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
		HttpOnly: false,
		Secure:   isCookieSecure(),
		SameSite: http.SameSiteStrictMode,
	})

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	w.Write([]byte(`{"status": "logged_out"}`))
}
