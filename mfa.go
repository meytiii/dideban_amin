package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

var (
	ErrInvalidTOTPCode  = errors.New("invalid totp code")
	ErrTOTPReplayed     = errors.New("totp code already used")
	ErrInvalidMFAToken  = errors.New("invalid or expired mfa token")
	ErrMFAScopeMismatch = errors.New("invalid mfa token scope")
)

type MFAPendingPayload struct {
	Username  string `json:"username"`
	Scope     string `json:"scope"`
	Exp       int64  `json:"exp"`
	Iat       int64  `json:"iat"`
	Nonce     string `json:"nonce"`
	IP        string `json:"ip"`
	UserAgent string `json:"user_agent"`
}

type TOTPReplayStore struct {
	mu    sync.Mutex
	used  map[string]time.Time
	reapT *time.Ticker
}

var totpReplays = &TOTPReplayStore{
	used: make(map[string]time.Time),
}

var (
	mfaNoncesMu   sync.Mutex
	mfaUsedNonces = make(map[string]time.Time)
)

func init() {
	go func() {
		ticker := time.NewTicker(2 * time.Minute)
		for range ticker.C {
			now := time.Now()
			totpReplays.mu.Lock()
			for k, exp := range totpReplays.used {
				if now.After(exp) {
					delete(totpReplays.used, k)
				}
			}
			totpReplays.mu.Unlock()

			mfaNoncesMu.Lock()
			for k, exp := range mfaUsedNonces {
				if now.After(exp) {
					delete(mfaUsedNonces, k)
				}
			}
			mfaNoncesMu.Unlock()

			if DB != nil {
				_, _ = DB.Exec("DELETE FROM used_mfa_nonces WHERE expires_at <= NOW()")
			}
		}
	}()
}

func GenerateBase32Secret() (string, error) {
	bytesArr := make([]byte, 20)
	if _, err := rand.Read(bytesArr); err != nil {
		return "", err
	}
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(bytesArr), nil
}

func normalizeTOTPCode(code string) string {
	var sb strings.Builder
	for _, r := range code {
		if r >= '0' && r <= '9' {
			sb.WriteRune(r)
		} else if r >= '۰' && r <= '۹' {
			sb.WriteRune(r - '۰' + '0')
		} else if r >= '٠' && r <= '٩' {
			sb.WriteRune(r - '٠' + '0')
		}
	}
	return sb.String()
}

func GenerateTOTPCode(secretBase32 string, timestep int64) (string, error) {
	cleanSecret := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(secretBase32), " ", ""))
	secretBytes, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(cleanSecret)
	if err != nil {
		secretBytes, err = base32.StdEncoding.DecodeString(cleanSecret)
		if err != nil {
			return "", err
		}
	}

	buf := make([]byte, 8)
	binary.BigEndian.PutUint64(buf, uint64(timestep))

	mac := hmac.New(sha1.New, secretBytes)
	mac.Write(buf)
	h := mac.Sum(nil)

	offset := h[len(h)-1] & 0x0f
	binCode := (int(h[offset])&0x7f)<<24 |
		(int(h[offset+1])&0xff)<<16 |
		(int(h[offset+2])&0xff)<<8 |
		(int(h[offset+3]) & 0xff)

	otp := binCode % 1000000
	return fmt.Sprintf("%06d", otp), nil
}

func VerifyTOTPCode(username, secretBase32, code string) (bool, error) {
	code = normalizeTOTPCode(code)
	if len(code) != 6 {
		return false, ErrInvalidTOTPCode
	}

	cleanSecret := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(secretBase32), " ", ""))

	now := time.Now().Unix()
	currentStep := now / 30

	totpReplays.mu.Lock()
	defer totpReplays.mu.Unlock()

	for stepOffset := int64(-1); stepOffset <= 1; stepOffset++ {
		step := currentStep + stepOffset
		expectedCode, err := GenerateTOTPCode(cleanSecret, step)
		if err != nil {
			continue
		}

		if subtle.ConstantTimeCompare([]byte(expectedCode), []byte(code)) == 1 {
			replayKey := fmt.Sprintf("totp:%s:%d", username, step)
			if exp, exists := totpReplays.used[replayKey]; exists && time.Now().Before(exp) {
				return false, ErrTOTPReplayed
			}
			if DB != nil {
				res, err := DB.Exec("INSERT INTO used_mfa_nonces (nonce, expires_at) VALUES ($1, NOW() + INTERVAL '120 seconds') ON CONFLICT (nonce) DO UPDATE SET expires_at = EXCLUDED.expires_at WHERE used_mfa_nonces.expires_at <= NOW()", replayKey)
				if err != nil {
					return false, err
				}
				affected, _ := res.RowsAffected()
				if affected == 0 {
					return false, ErrTOTPReplayed
				}
			}

			totpReplays.used[replayKey] = time.Now().Add(120 * time.Second)
			return true, nil
		}
	}

	return false, ErrInvalidTOTPCode
}

func GenerateMFAPendingToken(username string, ipAndUA ...string) (string, error) {
	nonceBytes := make([]byte, 16)
	if _, err := rand.Read(nonceBytes); err != nil {
		return "", err
	}

	ip := ""
	ua := ""
	if len(ipAndUA) > 0 {
		ip = ipAndUA[0]
	}
	if len(ipAndUA) > 1 {
		ua = ipAndUA[1]
	}

	now := time.Now()
	payload := MFAPendingPayload{
		Username:  username,
		Scope:     "mfa_pending",
		Iat:       now.Unix(),
		Exp:       now.Add(3 * time.Minute).Unix(),
		Nonce:     base64.RawURLEncoding.EncodeToString(nonceBytes),
		IP:        ip,
		UserAgent: ua,
	}

	rawJSON, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}

	b64Payload := base64.RawURLEncoding.EncodeToString(rawJSON)
	mac := hmac.New(sha256.New, GetMFAPendingHMACKey())
	mac.Write([]byte(b64Payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))

	return b64Payload + "." + sig, nil
}

func ValidateMFAPendingToken(token string, ipAndUA ...string) (*MFAPendingPayload, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return nil, ErrInvalidMFAToken
	}

	clientIP := ""
	clientUA := ""
	if len(ipAndUA) > 0 {
		clientIP = ipAndUA[0]
	}
	if len(ipAndUA) > 1 {
		clientUA = ipAndUA[1]
	}

	b64Payload, sig := parts[0], parts[1]

	mac := hmac.New(sha256.New, GetMFAPendingHMACKey())
	mac.Write([]byte(b64Payload))
	expectedSig := mac.Sum(nil)

	actualSig, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil {
		return nil, ErrInvalidMFAToken
	}

	if subtle.ConstantTimeCompare(expectedSig, actualSig) != 1 {
		macLegacy := hmac.New(sha256.New, GetHMACKey())
		macLegacy.Write([]byte(b64Payload))
		if subtle.ConstantTimeCompare(macLegacy.Sum(nil), actualSig) != 1 {
			return nil, ErrInvalidMFAToken
		}
	}

	rawJSON, err := base64.RawURLEncoding.DecodeString(b64Payload)
	if err != nil {
		return nil, ErrInvalidMFAToken
	}

	var payload MFAPendingPayload
	if err := json.Unmarshal(rawJSON, &payload); err != nil {
		return nil, ErrInvalidMFAToken
	}

	if payload.Scope != "mfa_pending" {
		return nil, ErrMFAScopeMismatch
	}

	if time.Now().Unix() > payload.Exp {
		return nil, ErrInvalidMFAToken
	}

	if payload.IP != "" && clientIP != "" && payload.IP != clientIP {
		return nil, ErrInvalidMFAToken
	}

	if payload.UserAgent != "" && clientUA != "" && payload.UserAgent != clientUA {
		return nil, ErrInvalidMFAToken
	}

	mfaNoncesMu.Lock()
	if exp, ok := mfaUsedNonces[payload.Nonce]; ok && time.Now().Before(exp) {
		mfaNoncesMu.Unlock()
		return nil, errors.New("mfa token already used")
	}
	mfaUsedNonces[payload.Nonce] = time.Unix(payload.Exp, 0)
	mfaNoncesMu.Unlock()

	if DB != nil {
		res, err := DB.Exec("INSERT INTO used_mfa_nonces (nonce, expires_at) VALUES ($1, $2) ON CONFLICT (nonce) DO NOTHING", payload.Nonce, time.Unix(payload.Exp, 0))
		if err != nil {
			return nil, err
		}
		affected, _ := res.RowsAffected()
		if affected == 0 {
			return nil, errors.New("mfa token already used")
		}
	}

	return &payload, nil
}

func VerifyMFAHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		MFAToken      string `json:"mfa_token"`
		TOTPCode      string `json:"totp_code"`
		ForceTakeover bool   `json:"force_takeover"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAuthJSONError(w, http.StatusBadRequest, "bad_request", "درخواست نامعتبر است.")
		return
	}

	clientIP := getIP(r)
	payload, err := ValidateMFAPendingToken(req.MFAToken, clientIP, r.UserAgent())
	if err != nil {
		writeAuthJSONError(w, http.StatusUnauthorized, "mfa_token_expired", "توکن احراز هویت دومرحله‌ای منقضی شده یا نامعتبر است.")
		return
	}

	if isLocked, remaining := Lockouts.IsLocked(payload.Username, clientIP); isLocked {
		logAudit(payload.Username, "UNKNOWN", "LOCKED_MFA_ATTEMPT", nil, clientIP)
		minutes := int(remaining.Minutes()) + 1
		writeAuthJSONError(w, http.StatusTooManyRequests, "account_locked", fmt.Sprintf("حساب کاربری شما به دلیل تلاش‌های ناموفق متعدد به مدت %d دقیقه موقتاً مسدود شده است.", minutes), map[string]any{"lockout_minutes": minutes})
		return
	}

	var userID int64
	var storedHash, fullName, roleTitle, role, encSecret string
	var isSuperuser, totpEnabled, isActive bool
	var passwordChangedAt, dbNow time.Time
	var mustChangePassword bool

	err = DB.QueryRow(`
		SELECT id, password_hash, COALESCE(full_name, ''), role_title, COALESCE(role, 'edare_kol'), is_superuser,
		       COALESCE(password_changed_at, NOW()), COALESCE(must_change_password, false),
		       COALESCE(totp_secret, ''), COALESCE(totp_enabled, false), NOW(), COALESCE(is_active, true)
		FROM admin_users
		WHERE username=$1`, payload.Username).Scan(
		&userID, &storedHash, &fullName, &roleTitle, &role, &isSuperuser, &passwordChangedAt, &mustChangePassword,
		&encSecret, &totpEnabled, &dbNow, &isActive)
	if err != nil {
		writeAuthJSONError(w, http.StatusUnauthorized, "invalid_credentials", "کاربر یافت نشد.")
		return
	}

	if !isActive {
		logAudit(payload.Username, roleTitle, "DEACTIVATED_MFA_ATTEMPT", nil, clientIP)
		greetingName := strings.TrimSpace(fullName)
		if greetingName == "" {
			greetingName = payload.Username
		}
		errMsg := fmt.Sprintf("همکار گرامی %s؛\nحساب شما غیرفعال گردیده است. جهت فعالسازی حساب کاربری با پشتیبان سامانه تماس حاصل فرمایید.", greetingName)
		writeAuthJSONError(w, http.StatusForbidden, "account_deactivated", errMsg)
		return
	}

	if !totpEnabled || encSecret == "" {
		writeAuthJSONError(w, http.StatusBadRequest, "bad_request", "احراز هویت دومرحله‌ای برای این حساب فعال نیست.")
		return
	}

	plainSecret, err := DecryptBoundField("admin_users", "totp_secret", userID, encSecret)
	if err != nil {
		writeAuthJSONError(w, http.StatusInternalServerError, "server_error", "خطای رمزگشایی کلید امنیتی دومرحله‌ای")
		return
	}

	ok, err := VerifyTOTPCode(payload.Username, plainSecret, req.TOTPCode)
	if !ok || err != nil {
		if err == ErrTOTPReplayed {
			failures, justLocked := Lockouts.RecordFailure(payload.Username, clientIP)
			ProgressiveDelay(failures)
			if justLocked {
				logAudit(payload.Username, roleTitle, "ACCOUNT_LOCKED", nil, clientIP)
			}
			logAudit(payload.Username, roleTitle, "REPLAYED_MFA_VERIFICATION", nil, clientIP)
			writeAuthJSONError(w, http.StatusConflict, "invalid_otp", "این کد امنیتی قبلاً استفاده شده است. لطفاً منتظر تولید کد بعدی بمانید.")
			return
		}
		failures, justLocked := Lockouts.RecordFailure(payload.Username, clientIP)
		ProgressiveDelay(failures)
		if justLocked {
			logAudit(payload.Username, roleTitle, "ACCOUNT_LOCKED", nil, clientIP)
		}
		logAudit(payload.Username, roleTitle, "FAILED_MFA_VERIFICATION", nil, clientIP)
		writeAuthJSONError(w, http.StatusUnauthorized, "invalid_otp", "کد ۶ رقمی امنیتی وارد شده اشتباه است یا منقضی شده است.")
		return
	}

	isPasswordExpired := time.Since(passwordChangedAt) > 30*24*time.Hour
	requiresPasswordChange := mustChangePassword || isPasswordExpired

	Lockouts.Reset(payload.Username, clientIP)
	_, _ = DB.Exec("UPDATE admin_users SET last_login_at = NOW() WHERE username = $1", payload.Username)
	if _, hasActive := Sessions.GetActiveSession(payload.Username); hasActive {
		if isCooldown, remaining := Sessions.CheckTakeoverCooldown(payload.Username); isCooldown {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusTooManyRequests)
			json.NewEncoder(w).Encode(map[string]interface{}{
				"error":               "takeover_cooldown",
				"message":             fmt.Sprintf("نشست این حساب به‌تازگی به دستگاه دیگری منتقل شده است. جهت جلوگیری از اختلال، لطفاً %d ثانیه دیگر مجدداً تلاش کنید.", remaining),
				"retry_after_seconds": remaining,
			})
			return
		}
		Sessions.RecordTakeover(payload.Username)
	}

	sessionToken := generateSessionToken()
	now := time.Now()
	sessionExpiry := now.Add(15 * time.Minute)
	Sessions.Set(sessionToken, AdminSession{
		Token:                  sessionToken,
		Username:               payload.Username,
		FullName:               fullName,
		Title:                  roleTitle,
		Role:                   role,
		IsSuperuser:            isSuperuser,
		IP:                     clientIP,
		UserAgent:              r.UserAgent(),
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
		http.Error(w, "Internal server error", http.StatusInternalServerError)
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

	logAudit(payload.Username, roleTitle, "LOGIN_MFA_SUCCESS", nil, clientIP)

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Server-Time", dbNow.Format(time.RFC3339Nano))
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":               "login_successful",
		"username":             payload.Username,
		"full_name":            fullName,
		"role_title":           roleTitle,
		"role":                 role,
		"is_superuser":         isSuperuser,
		"must_change_password": requiresPasswordChange,
		"is_password_expired":  isPasswordExpired,
		"password_changed_at":  passwordChangedAt.Format(time.RFC3339),
		"csrf_token":           csrfToken,
		"server_time":          dbNow.Format(time.RFC3339Nano),
		"server_time_unix_ms":  dbNow.UnixMilli(),
	})
}

type pending2FAEntry struct {
	secret    string
	expiresAt time.Time
}

var (
	pending2FAMu sync.RWMutex
	pending2FA   = make(map[string]pending2FAEntry)
)

func Setup2FAHandler(w http.ResponseWriter, r *http.Request) {
	admin, ok := adminFromContext(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	secret, err := GenerateBase32Secret()
	if err != nil {
		http.Error(w, "خطا در تولید کلید امنیتی", http.StatusInternalServerError)
		return
	}

	pending2FAMu.Lock()
	pending2FA[admin.Username] = pending2FAEntry{
		secret:    secret,
		expiresAt: time.Now().Add(10 * time.Minute),
	}
	pending2FAMu.Unlock()

	otpAuthURL := fmt.Sprintf("otpauth://totp/Herasat-HMD:%s?secret=%s&issuer=Herasat", admin.Username, secret)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"secret":      secret,
		"otpauth_url": otpAuthURL,
		"server_time": time.Now().Format("2006-01-02 15:04:05"),
	})
}

func Enable2FAHandler(w http.ResponseWriter, r *http.Request) {
	admin, ok := adminFromContext(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	var req struct {
		Password string `json:"password"`
		Secret   string `json:"secret"`
		TOTPCode string `json:"totp_code"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Bad request", http.StatusBadRequest)
		return
	}

	req.Password = strings.TrimSpace(req.Password)
	req.Secret = strings.TrimSpace(req.Secret)
	req.TOTPCode = strings.TrimSpace(req.TOTPCode)

	pending2FAMu.Lock()
	now := time.Now()
	for u, entry := range pending2FA {
		if now.After(entry.expiresAt) {
			delete(pending2FA, u)
		}
	}
	pEntry, hasPending := pending2FA[admin.Username]
	pending2FAMu.Unlock()
	if !hasPending || now.After(pEntry.expiresAt) {
		http.Error(w, "نشست راه‌اندازی احراز هویت دومرحله‌ای منقضی شده یا نامعتبر است. لطفاً مجدداً اقدام فرمایید.", http.StatusBadRequest)
		return
	}
	req.Secret = pEntry.secret

	if req.Password == "" || req.Secret == "" || req.TOTPCode == "" {
		http.Error(w, "کلمه عبور جاری، کلید امنیتی و کد تأیید الزامی است.", http.StatusBadRequest)
		return
	}

	rawSecretBytes, decErr := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.ToUpper(strings.ReplaceAll(req.Secret, " ", "")))
	if decErr != nil || len(rawSecretBytes) < 16 {
		http.Error(w, "کلید امنیتی نامعتبر یا دارای انتروپی ناکافی است.", http.StatusBadRequest)
		return
	}

	clientIP := getIP(r)
	if locked, _ := Lockouts.IsLocked(admin.Username, clientIP); locked {
		http.Error(w, "حساب کاربری موقتاً مسدود شده است.", http.StatusTooManyRequests)
		return
	}

	var userID int64
	var storedHash string
	var totpAlreadyEnabled bool
	err := DB.QueryRow(`SELECT id, password_hash, totp_enabled FROM admin_users WHERE username=$1`, admin.Username).Scan(&userID, &storedHash, &totpAlreadyEnabled)
	if err == nil && totpAlreadyEnabled && !admin.Requires2FASetup {
		http.Error(w, "احراز هویت دومرحله‌ای قبلاً برای این حساب فعال شده است.", http.StatusBadRequest)
		return
	}
	if err != nil {
		http.Error(w, "کاربر یافت نشد.", http.StatusUnauthorized)
		return
	}

	if !VerifyPassword(req.Password, storedHash) {
		failures, justLocked := Lockouts.RecordFailure(admin.Username, clientIP)
		ProgressiveDelay(failures)
		if justLocked {
			logAudit(admin.Username, admin.Title, "ACCOUNT_LOCKED", nil, clientIP)
		}
		http.Error(w, "کلمه عبور جاری اشتباه است.", http.StatusUnauthorized)
		return
	}

	valid, err := VerifyTOTPCode(admin.Username, req.Secret, req.TOTPCode)
	if !valid || err != nil {
		failures, justLocked := Lockouts.RecordFailure(admin.Username, clientIP)
		ProgressiveDelay(failures)
		if justLocked {
			logAudit(admin.Username, admin.Title, "ACCOUNT_LOCKED", nil, clientIP)
		}
		http.Error(w, "کد امنیتی تأیید نشد. لطفاً مجدداً امتحان کنید.", http.StatusBadRequest)
		return
	}

	encSecret, err := EncryptBoundField("admin_users", "totp_secret", userID, req.Secret)
	if err != nil {
		http.Error(w, "خطا در ذخیره‌سازی امن کلید", http.StatusInternalServerError)
		return
	}

	_, err = DB.Exec(`UPDATE admin_users SET totp_secret = $1, totp_enabled = true WHERE username = $2`, encSecret, admin.Username)
	if err != nil {
		http.Error(w, "خطای پایگاه داده", http.StatusInternalServerError)
		return
	}

	if admin.Requires2FASetup {
		admin.Requires2FASetup = false
	}

	pending2FAMu.Lock()
	delete(pending2FA, admin.Username)
	pending2FAMu.Unlock()

	oldToken := admin.Token
	newToken := generateSessionToken()
	Sessions.Delete(oldToken)
	admin.Token = newToken
	Sessions.Set(newToken, admin)

	sessionExpiry := time.Now().Add(15 * time.Minute)
	http.SetCookie(w, &http.Cookie{
		Name:     "herasat_admin_session",
		Value:    newToken,
		Path:     "/",
		Expires:  sessionExpiry,
		HttpOnly: true,
		Secure:   isCookieSecure(),
		SameSite: http.SameSiteStrictMode,
	})

	csrfBytes := make([]byte, 32)
	if _, err := rand.Read(csrfBytes); err == nil {
		csrfToken := base64.RawURLEncoding.EncodeToString(csrfBytes)
		w.Header().Set("X-CSRF-Token", csrfToken)
		http.SetCookie(w, &http.Cookie{
			Name:     "herasat_csrf",
			Value:    csrfToken,
			Path:     "/",
			Expires:  sessionExpiry,
			HttpOnly: false,
			Secure:   isCookieSecure(),
			SameSite: http.SameSiteStrictMode,
		})
	}

	logAudit(admin.Username, admin.Title, "ENABLE_2FA", nil, clientIP)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"status":  "success",
		"message": "احراز هویت دومرحله‌ای با موفقیت فعال شد.",
	})
}

func Disable2FAHandler(w http.ResponseWriter, r *http.Request) {
	admin, ok := adminFromContext(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	var req struct {
		Password string `json:"password"`
		TOTPCode string `json:"totp_code"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Bad request", http.StatusBadRequest)
		return
	}

	clientIP := getIP(r)
	if locked, _ := Lockouts.IsLocked(admin.Username, clientIP); locked {
		http.Error(w, "حساب کاربری موقتاً مسدود شده است.", http.StatusTooManyRequests)
		return
	}

	var userID int64
	var storedHash, encSecret string
	var totpEnabled, isSuperuser, totpEnforced bool
	err := DB.QueryRow(`
		SELECT id, password_hash, COALESCE(totp_secret, ''), COALESCE(totp_enabled, false), is_superuser, COALESCE(totp_enforced, false)
		FROM admin_users WHERE username=$1`, admin.Username).Scan(&userID, &storedHash, &encSecret, &totpEnabled, &isSuperuser, &totpEnforced)
	if err != nil || !totpEnabled || encSecret == "" {
		http.Error(w, "تنظیمات احراز هویت دومرحله‌ای نامعتبر است.", http.StatusBadRequest)
		return
	}

	if isSuperuser || totpEnforced || os.Getenv("HERASAT_REQUIRE_2FA") == "1" || os.Getenv("HERASAT_REQUIRE_2FA") == "true" {
		http.Error(w, "امکان غیرفعال‌سازی احراز هویت دومرحله‌ای طبق خط‌مشی امنیتی برای این حساب کاربری وجود ندارد.", http.StatusForbidden)
		return
	}

	if !VerifyPassword(req.Password, storedHash) {
		failures, justLocked := Lockouts.RecordFailure(admin.Username, clientIP)
		ProgressiveDelay(failures)
		if justLocked {
			logAudit(admin.Username, admin.Title, "ACCOUNT_LOCKED", nil, clientIP)
		}
		http.Error(w, "رمز عبور جاری اشتباه است.", http.StatusUnauthorized)
		return
	}

	plainSecret, err := DecryptBoundField("admin_users", "totp_secret", userID, encSecret)
	if err != nil {
		http.Error(w, "خطای رمزگشایی کلید امنیتی", http.StatusInternalServerError)
		return
	}

	valid, err := VerifyTOTPCode(admin.Username, plainSecret, req.TOTPCode)
	if !valid || err != nil {
		failures, justLocked := Lockouts.RecordFailure(admin.Username, clientIP)
		ProgressiveDelay(failures)
		if justLocked {
			logAudit(admin.Username, admin.Title, "ACCOUNT_LOCKED", nil, clientIP)
		}
		http.Error(w, "کد امنیتی اشتباه است.", http.StatusBadRequest)
		return
	}

	_, err = DB.Exec(`UPDATE admin_users SET totp_secret = NULL, totp_enabled = false WHERE username = $1`, admin.Username)
	if err != nil {
		http.Error(w, "خطای پایگاه داده", http.StatusInternalServerError)
		return
	}

	logAudit(admin.Username, admin.Title, "DISABLE_2FA", nil, clientIP)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"status":  "success",
		"message": "احراز هویت دومرحله‌ای با موفقیت غیرفعال شد.",
	})
}
func GenerateTakeoverToken(username, ip, ua string) (string, error) {
	nonceBytes := make([]byte, 16)
	if _, err := rand.Read(nonceBytes); err != nil {
		return "", err
	}
	now := time.Now()
	payload := MFAPendingPayload{
		Username:  username,
		Scope:     "takeover_pending",
		Iat:       now.Unix(),
		Exp:       now.Add(3 * time.Minute).Unix(),
		Nonce:     base64.RawURLEncoding.EncodeToString(nonceBytes),
		IP:        ip,
		UserAgent: ua,
	}
	rawJSON, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	b64Payload := base64.RawURLEncoding.EncodeToString(rawJSON)
	mac := hmac.New(sha256.New, GetMFAPendingHMACKey())
	mac.Write([]byte(b64Payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return b64Payload + "." + sig, nil
}

func ValidateTakeoverToken(token string, ipAndUA ...string) (*MFAPendingPayload, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return nil, ErrInvalidMFAToken
	}
	clientIP := ""
	clientUA := ""
	if len(ipAndUA) > 0 {
		clientIP = ipAndUA[0]
	}
	if len(ipAndUA) > 1 {
		clientUA = ipAndUA[1]
	}
	b64Payload, sig := parts[0], parts[1]
	mac := hmac.New(sha256.New, GetMFAPendingHMACKey())
	mac.Write([]byte(b64Payload))
	expectedSig := mac.Sum(nil)
	actualSig, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil {
		return nil, ErrInvalidMFAToken
	}
	if subtle.ConstantTimeCompare(expectedSig, actualSig) != 1 {
		macLegacy := hmac.New(sha256.New, GetHMACKey())
		macLegacy.Write([]byte(b64Payload))
		if subtle.ConstantTimeCompare(macLegacy.Sum(nil), actualSig) != 1 {
			return nil, ErrInvalidMFAToken
		}
	}
	rawJSON, err := base64.RawURLEncoding.DecodeString(b64Payload)
	if err != nil {
		return nil, ErrInvalidMFAToken
	}
	var payload MFAPendingPayload
	if err := json.Unmarshal(rawJSON, &payload); err != nil {
		return nil, ErrInvalidMFAToken
	}
	if payload.Scope != "takeover_pending" {
		return nil, ErrMFAScopeMismatch
	}
	if time.Now().Unix() > payload.Exp {
		return nil, ErrInvalidMFAToken
	}
	if payload.IP != "" && clientIP != "" && payload.IP != clientIP {
		return nil, ErrInvalidMFAToken
	}
	if payload.UserAgent != "" && clientUA != "" && payload.UserAgent != clientUA {
		return nil, ErrInvalidMFAToken
	}
	mfaNoncesMu.Lock()
	if exp, ok := mfaUsedNonces[payload.Nonce]; ok && time.Now().Before(exp) {
		mfaNoncesMu.Unlock()
		return nil, errors.New("takeover token already used")
	}
	mfaUsedNonces[payload.Nonce] = time.Unix(payload.Exp, 0)
	mfaNoncesMu.Unlock()
	if DB != nil {
		res, err := DB.Exec("INSERT INTO used_mfa_nonces (nonce, expires_at) VALUES ($1, $2) ON CONFLICT (nonce) DO NOTHING", payload.Nonce, time.Unix(payload.Exp, 0))
		if err != nil {
			return nil, err
		}
		affected, _ := res.RowsAffected()
		if affected == 0 {
			return nil, errors.New("takeover token already used")
		}
	}
	return &payload, nil
}
