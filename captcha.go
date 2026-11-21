package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"math/big"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

type CaptchaPayload struct {
	Answer    int   `json:"a"`
	ExpiresAt int64 `json:"e"`
}

type CaptchaResponse struct {
	CaptchaID   string `json:"captcha_id"`
	ImageBase64 string `json:"image_base64"`
}

type UsedCaptchaStore struct {
	mu       sync.Mutex
	db       *sql.DB
	initOnce sync.Once
	tokens   map[string]int64
	attempts map[string]int
}

func NewUsedCaptchaStore(db *sql.DB) *UsedCaptchaStore {
	return &UsedCaptchaStore{
		db:       db,
		tokens:   make(map[string]int64),
		attempts: make(map[string]int),
	}
}

var UsedCaptchas = NewUsedCaptchaStore(nil)

func (s *UsedCaptchaStore) init(db *sql.DB) {
	s.initOnce.Do(func() {
		s.mu.Lock()
		s.db = db
		s.mu.Unlock()
	})
}

func (s *UsedCaptchaStore) getDB() *sql.DB {
	s.mu.Lock()
	db := s.db
	s.mu.Unlock()
	if db != nil {
		return db
	}
	if s != UsedCaptchas {
		panic("FATAL: UsedCaptchaStore called before database initialization")
	}
	if DB != nil {
		s.init(DB)
		return DB
	}
	if os.Getenv("HERASAT_DEV_MODE") == "1" || flag.Lookup("test.v") != nil {
		return nil
	}
	panic("FATAL: UsedCaptchaStore called before database initialization")
}

func (s *UsedCaptchaStore) RecordFailure(signature string, expiresAt int64) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.attempts) > 10000 {
		s.attempts = make(map[string]int)
	}
	s.attempts[signature]++
	if s.attempts[signature] >= 2 {
		delete(s.attempts, signature)
		s.tokens[signature] = expiresAt
		if db := s.db; db != nil {
			_, _ = db.Exec(`
				INSERT INTO used_captcha_tokens (signature_b64, expires_at)
				VALUES ($1, TO_TIMESTAMP($2))
				ON CONFLICT (signature_b64) DO NOTHING`, signature, expiresAt)
		}
		return true
	}
	return false
}

func (s *UsedCaptchaStore) TryRedeem(signature string, expiresAt int64) bool {
	now := time.Now().Unix()
	if now > expiresAt {
		return false
	}

	s.mu.Lock()
	delete(s.attempts, signature)
	if exp, exists := s.tokens[signature]; exists {
		s.mu.Unlock()
		if now <= exp {
			return false
		}
	}
	s.mu.Unlock()

	if db := s.getDB(); db != nil {
		var returned int
		err := db.QueryRow(`
			INSERT INTO used_captcha_tokens (signature_b64, expires_at)
			VALUES ($1, TO_TIMESTAMP($2))
			ON CONFLICT (signature_b64) DO NOTHING
			RETURNING 1`, signature, expiresAt).Scan(&returned)
		if err != nil || returned != 1 {
			s.mu.Lock()
			s.tokens[signature] = expiresAt
			s.mu.Unlock()
			return false
		}

		s.mu.Lock()
		s.tokens[signature] = expiresAt
		s.mu.Unlock()
		return true
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if _, exists := s.tokens[signature]; exists {
		return false
	}

	s.tokens[signature] = expiresAt
	return true
}

func (s *UsedCaptchaStore) StartReaper(interval time.Duration) {
	go func() {
		ticker := time.NewTicker(interval)
		for range ticker.C {
			now := time.Now()

			if db := s.getDB(); db != nil {
				_, _ = db.Exec(`DELETE FROM used_captcha_tokens WHERE expires_at < NOW()`)
			}

			s.mu.Lock()
			for sig, exp := range s.tokens {
				if now.Unix() > exp {
					delete(s.tokens, sig)
					delete(s.attempts, sig)
				}
			}
			s.mu.Unlock()
		}
	}()
}

func GenerateCaptchaToken(answer int, ttl time.Duration) string {
	payload := CaptchaPayload{
		Answer:    answer,
		ExpiresAt: time.Now().Add(ttl).Unix(),
	}

	payloadBytes, _ := json.Marshal(payload)
	encPayload, err := EncryptCaptchaPayload(string(payloadBytes))
	if err != nil {
		return ""
	}

	mac := hmac.New(sha256.New, GetHMACKey())
	mac.Write([]byte(encPayload))
	signature := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))

	return fmt.Sprintf("%s.%s", encPayload, signature)
}

func VerifyCaptcha(token, userAnswerStr string) bool {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return false
	}

	encPayload, sigB64 := parts[0], parts[1]

	mac := hmac.New(sha256.New, GetHMACKey())
	mac.Write([]byte(encPayload))
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))

	if !hmac.Equal([]byte(sigB64), []byte(expectedSig)) {
		macLegacy := hmac.New(sha256.New, GetLegacyHMACKey())
		macLegacy.Write([]byte(encPayload))
		legacyExpectedSig := base64.RawURLEncoding.EncodeToString(macLegacy.Sum(nil))
		if !hmac.Equal([]byte(sigB64), []byte(legacyExpectedSig)) {
			return false
		}
	}

	decrypted, err := DecryptCaptchaPayload(encPayload)
	if err != nil {
		return false
	}

	var payload CaptchaPayload
	if err := json.Unmarshal([]byte(decrypted), &payload); err != nil {
		return false
	}

	if time.Now().Unix() > payload.ExpiresAt {
		return false
	}

	userAnswer, err := strconv.Atoi(strings.TrimSpace(userAnswerStr))
	if err != nil {
		UsedCaptchas.RecordFailure(sigB64, payload.ExpiresAt)
		return false
	}

	if userAnswer != payload.Answer {
		UsedCaptchas.RecordFailure(sigB64, payload.ExpiresAt)
		return false
	}

	return UsedCaptchas.TryRedeem(sigB64, payload.ExpiresAt)
}

func cryptoRandInt(min, max int) int {
	nBig, err := rand.Int(rand.Reader, big.NewInt(int64(max-min+1)))
	if err != nil {
		return min
	}
	return int(nBig.Int64()) + min
}

var bitmapGlyphs = map[rune][]string{
	'0': {
		" 1111 ",
		"11  11",
		"11  11",
		"11  11",
		"11  11",
		"11  11",
		"11  11",
		" 1111 ",
	},
	'1': {
		"  11  ",
		" 111  ",
		"  11  ",
		"  11  ",
		"  11  ",
		"  11  ",
		"  11  ",
		"111111",
	},
	'2': {
		" 1111 ",
		"11  11",
		"    11",
		"   11 ",
		"  11  ",
		" 11   ",
		"11    ",
		"111111",
	},
	'3': {
		"11111 ",
		"    11",
		"    11",
		" 1111 ",
		"    11",
		"    11",
		"    11",
		"11111 ",
	},
	'4': {
		"11  11",
		"11  11",
		"11  11",
		"111111",
		"    11",
		"    11",
		"    11",
		"    11",
	},
	'5': {
		"111111",
		"11    ",
		"11    ",
		"11111 ",
		"    11",
		"    11",
		"11  11",
		" 1111 ",
	},
	'6': {
		" 1111 ",
		"11    ",
		"11    ",
		"11111 ",
		"11  11",
		"11  11",
		"11  11",
		" 1111 ",
	},
	'7': {
		"111111",
		"    11",
		"   11 ",
		"  11  ",
		"  11  ",
		" 11   ",
		" 11   ",
		" 11   ",
	},
	'8': {
		" 1111 ",
		"11  11",
		"11  11",
		" 1111 ",
		"11  11",
		"11  11",
		"11  11",
		" 1111 ",
	},
	'9': {
		" 1111 ",
		"11  11",
		"11  11",
		" 11111",
		"    11",
		"    11",
		"    11",
		" 1111 ",
	},
	'+': {
		"      ",
		"  11  ",
		"  11  ",
		"111111",
		"  11  ",
		"  11  ",
		"      ",
		"      ",
	},
	'-': {
		"      ",
		"      ",
		"      ",
		"111111",
		"      ",
		"      ",
		"      ",
		"      ",
	},
	'=': {
		"      ",
		"      ",
		"111111",
		"      ",
		"111111",
		"      ",
		"      ",
		"      ",
	},
	'?': {
		" 1111 ",
		"11  11",
		"    11",
		"   11 ",
		"  11  ",
		"      ",
		"  11  ",
		"  11  ",
	},
}

func GenerateMathCaptchaSVG() (string, string) {
	isAddition := cryptoRandInt(0, 1) == 1

	var text string
	var answer int

	if isAddition {
		num1 := cryptoRandInt(1, 9)
		num2 := cryptoRandInt(1, 9)
		answer = num1 + num2
		text = fmt.Sprintf("%d + %d = ?", num1, num2)
	} else {
		num1 := cryptoRandInt(2, 9)
		num2 := cryptoRandInt(1, num1-1)
		answer = num1 - num2
		text = fmt.Sprintf("%d - %d = ?", num1, num2)
	}

	token := GenerateCaptchaToken(answer, 2*time.Minute)

	const width = 180
	const height = 60
	img := image.NewRGBA(image.Rect(0, 0, width, height))

	bgColor := color.RGBA{11, 19, 41, 255}
	draw.Draw(img, img.Bounds(), &image.Uniform{bgColor}, image.Point{}, draw.Src)

	for i := 0; i < 40; i++ {
		x := cryptoRandInt(0, width-1)
		y := cryptoRandInt(0, height-1)
		r := uint8(cryptoRandInt(40, 180))
		g := uint8(cryptoRandInt(40, 180))
		b := uint8(cryptoRandInt(80, 240))
		img.Set(x, y, color.RGBA{r, g, b, 120})
	}

	for i := 0; i < 3; i++ {
		freq := float64(cryptoRandInt(15, 30))
		amp := float64(cryptoRandInt(4, 12))
		phase := float64(cryptoRandInt(0, 314)) / 100.0
		baseY := float64(cryptoRandInt(15, 45))
		lineColor := color.RGBA{
			R: uint8(cryptoRandInt(60, 200)),
			G: uint8(cryptoRandInt(60, 200)),
			B: uint8(cryptoRandInt(120, 255)),
			A: 150,
		}
		for x := 0; x < width; x++ {
			y := int(baseY + amp*math.Sin(float64(x)/freq+phase))
			if y >= 0 && y < height {
				img.Set(x, y, lineColor)
				if y+1 < height {
					img.Set(x, y+1, lineColor)
				}
			}
		}
	}

	palette := []color.RGBA{
		{56, 189, 248, 255},
		{96, 165, 250, 255},
		{147, 197, 253, 255},
		{224, 242, 254, 255},
		{125, 211, 252, 255},
	}

	startX := 24
	scale := 2
	for _, ch := range text {
		if ch == ' ' {
			startX += 10
			continue
		}
		glyph, exists := bitmapGlyphs[ch]
		if !exists {
			startX += 14
			continue
		}
		yOffset := cryptoRandInt(16, 22)
		col := palette[cryptoRandInt(0, len(palette)-1)]
		for rowIdx, rowStr := range glyph {
			for colIdx, bit := range rowStr {
				if bit == '1' {
					for dx := 0; dx < scale; dx++ {
						for dy := 0; dy < scale; dy++ {
							px := startX + colIdx*scale + dx
							py := yOffset + rowIdx*scale + dy
							if px < width && py < height {
								img.Set(px, py, col)
							}
						}
					}
				}
			}
		}
		startX += len(glyph[0])*scale + cryptoRandInt(4, 8)
	}

	warped := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(warped, warped.Bounds(), &image.Uniform{bgColor}, image.Point{}, draw.Src)
	waveFreq := float64(cryptoRandInt(8, 14))
	waveAmp := float64(cryptoRandInt(1, 3))
	for y := 0; y < height; y++ {
		shift := int(waveAmp * math.Sin(float64(y)/waveFreq))
		for x := 0; x < width; x++ {
			srcX := x + shift
			if srcX >= 0 && srcX < width {
				warped.Set(x, y, img.At(srcX, y))
			} else {
				warped.Set(x, y, bgColor)
			}
		}
	}

	var buf bytes.Buffer
	_ = png.Encode(&buf, warped)
	base64URI := "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
	return token, base64URI
}

func GetCaptchaHandler(w http.ResponseWriter, r *http.Request) {
	token, svgDataURI := GenerateMathCaptchaSVG()

	resp := CaptchaResponse{
		CaptchaID:   token,
		ImageBase64: svgDataURI,
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate")
	json.NewEncoder(w).Encode(resp)
}
