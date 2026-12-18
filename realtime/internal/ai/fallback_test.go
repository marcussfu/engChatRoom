package ai

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"
)

// scriptBrain answers with text, or err if set, and counts its calls. If hang
// is set it blocks until its context is done.
type scriptBrain struct {
	text  string
	err   error
	hang  bool
	calls int
}

func (s *scriptBrain) answer(ctx context.Context) (string, error) {
	s.calls++
	if s.hang {
		<-ctx.Done()
		return "", ctx.Err()
	}
	if s.err != nil {
		return "", s.err
	}
	return s.text, nil
}

func (s *scriptBrain) Greeting(ctx context.Context, _ Persona, _ Setting) (string, error) {
	return s.answer(ctx)
}
func (s *scriptBrain) Reply(ctx context.Context, _ Persona, _ Setting, _ []Turn) (string, error) {
	return s.answer(ctx)
}

func TestFallbackPrefersPrimary(t *testing.T) {
	p, s := &scriptBrain{text: "primary"}, &scriptBrain{text: "secondary"}
	b := &FallbackBrain{Primary: p, Secondary: s}
	if got, err := b.Greeting(context.Background(), emma, Setting{}); err != nil || got != "primary" || s.calls != 0 {
		t.Fatalf("got %q, %v (secondary calls %d); want primary only", got, err, s.calls)
	}
}

func TestFallbackOnError(t *testing.T) {
	p, s := &scriptBrain{err: errors.New("boom")}, &scriptBrain{text: "secondary"}
	b := &FallbackBrain{Primary: p, Secondary: s}
	for i := 0; i < 2; i++ {
		if got, err := b.Reply(context.Background(), emma, Setting{}, nil); err != nil || got != "secondary" {
			t.Fatalf("got %q, %v; want secondary", got, err)
		}
	}
	// A plain error doesn't start a cooldown: primary is retried each time.
	if p.calls != 2 {
		t.Fatalf("primary calls = %d, want 2", p.calls)
	}
}

func TestFallbackCooldownAfterRateLimit(t *testing.T) {
	now := time.Unix(1000, 0)
	p := &scriptBrain{err: fmt.Errorf("gemini: %w", ErrRateLimited)}
	s := &scriptBrain{text: "secondary"}
	b := &FallbackBrain{Primary: p, Secondary: s, Cooldown: time.Minute, now: func() time.Time { return now }}

	b.Greeting(context.Background(), emma, Setting{})
	b.Greeting(context.Background(), emma, Setting{}) // within the cooldown: primary skipped
	if p.calls != 1 || s.calls != 2 {
		t.Fatalf("calls primary=%d secondary=%d, want 1 and 2", p.calls, s.calls)
	}

	now = now.Add(61 * time.Second)
	p.err, p.text = nil, "primary again"
	if got, _ := b.Greeting(context.Background(), emma, Setting{}); got != "primary again" {
		t.Fatalf("after cooldown got %q, want primary back", got)
	}
}

func TestFallbackPrimaryTimeoutLeavesTimeForSecondary(t *testing.T) {
	p, s := &scriptBrain{hang: true}, &scriptBrain{text: "secondary"}
	b := &FallbackBrain{Primary: p, Secondary: s, PrimaryTimeout: 20 * time.Millisecond}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if got, err := b.Greeting(ctx, emma, Setting{}); err != nil || got != "secondary" {
		t.Fatalf("got %q, %v; want secondary after primary timed out", got, err)
	}
}

func TestFallbackStopsWhenCallerGivesUp(t *testing.T) {
	p, s := &scriptBrain{hang: true}, &scriptBrain{text: "secondary"}
	b := &FallbackBrain{Primary: p, Secondary: s, PrimaryTimeout: time.Second}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if _, err := b.Greeting(ctx, emma, Setting{}); err == nil || s.calls != 0 {
		t.Fatalf("err = %v, secondary calls = %d; want an error and no fallback", err, s.calls)
	}
}
