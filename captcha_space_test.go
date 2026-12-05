package main

import (
	"strings"
	"testing"
)

func TestCaptchaChallengeHasWideAnswerSpace(t *testing.T) {
	distinct := make(map[int]struct{})
	ones := 0
	const iterations = 2000

	for i := 0; i < iterations; i++ {
		text, answer := newCaptchaChallenge()
		if answer < 1 || answer > 198 {
			t.Fatalf("answer out of expected range: %d (%s)", answer, text)
		}
		if !strings.Contains(text, " + ") && !strings.Contains(text, " - ") {
			t.Fatalf("unexpected challenge text: %s", text)
		}
		if len(text) > 7 {
			t.Fatalf("challenge text must fit the 180px canvas: %s", text)
		}
		distinct[answer] = struct{}{}
		if answer == 1 {
			ones++
		}
	}

	if len(distinct) < 50 {
		t.Fatalf("answer space too small: only %d distinct answers in %d draws", len(distinct), iterations)
	}
	if float64(ones)/float64(iterations) > 0.05 {
		t.Fatalf("blind guessing the lowest answer must not succeed more than 5%% of the time, got %d/%d", ones, iterations)
	}
}

func TestCaptchaTokenStillVerifiesGeneratedAnswer(t *testing.T) {
	_, answer := newCaptchaChallenge()
	token := GenerateCaptchaToken(answer, 120000000000)
	if token == "" {
		t.Fatal("expected a captcha token")
	}
	if !VerifyCaptcha(token, itoa(answer)) {
		t.Fatalf("generated answer %d must verify against its own token", answer)
	}
}

func itoa(v int) string {
	if v == 0 {
		return "0"
	}
	digits := make([]byte, 0, 4)
	for v > 0 {
		digits = append([]byte{byte('0' + v%10)}, digits...)
		v /= 10
	}
	return string(digits)
}
