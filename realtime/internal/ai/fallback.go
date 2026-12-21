package ai

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"
)

// FallbackBrain asks Primary first and, when that fails, Secondary — e.g.
// Gemini's free tier backed by a local Ollama model, so a used-up quota or a
// network blip doesn't leave the learner talking to a wall. It is itself a
// Brain, so internal/game never knows there are two.
type FallbackBrain struct {
	Primary, Secondary Brain
	// PrimaryTimeout caps one Primary attempt, so a hung Primary can't use up
	// the whole call's deadline and leave Secondary no time. 0 means 20s.
	PrimaryTimeout time.Duration
	// Cooldown is how long to skip Primary after it reports ErrRateLimited —
	// hammering a used-up quota only burns time. 0 means 60s.
	Cooldown time.Duration
	// Names label the two in logs.
	PrimaryName, SecondaryName string

	// now is the clock; nil means time.Now (tests override it).
	now func() time.Time

	mu        sync.Mutex
	skipUntil time.Time
}

func (b *FallbackBrain) Greeting(ctx context.Context, p Persona, s Setting) (string, error) {
	return b.try(ctx, func(ctx context.Context, br Brain) (string, error) { return br.Greeting(ctx, p, s) })
}

func (b *FallbackBrain) Reply(ctx context.Context, p Persona, s Setting, history []Turn) (string, error) {
	return b.try(ctx, func(ctx context.Context, br Brain) (string, error) { return br.Reply(ctx, p, s, history) })
}

// Complete is Writer.Complete with the same fallback. A side that isn't a
// Writer counts as a failure, so the other one (or the caller's template)
// takes over.
func (b *FallbackBrain) Complete(ctx context.Context, msgs []Message) (string, error) {
	return b.try(ctx, func(ctx context.Context, br Brain) (string, error) {
		w, ok := br.(Writer)
		if !ok {
			return "", errNotWriter
		}
		return w.Complete(ctx, msgs)
	})
}

var errNotWriter = errors.New("this brain can't run free-form prompts")

func (b *FallbackBrain) clock() time.Time {
	if b.now != nil {
		return b.now()
	}
	return time.Now()
}

func (b *FallbackBrain) try(ctx context.Context, call func(context.Context, Brain) (string, error)) (string, error) {
	b.mu.Lock()
	cooling := b.clock().Before(b.skipUntil)
	b.mu.Unlock()

	if !cooling {
		timeout := b.PrimaryTimeout
		if timeout <= 0 {
			timeout = 20 * time.Second
		}
		pctx, cancel := context.WithTimeout(ctx, timeout)
		text, err := call(pctx, b.Primary)
		cancel()
		if err == nil {
			return text, nil
		}
		if ctx.Err() != nil {
			// The caller gave up (owner left, overall deadline) — no point
			// asking Secondary.
			return "", err
		}
		if errors.Is(err, ErrRateLimited) {
			cooldown := b.Cooldown
			if cooldown <= 0 {
				cooldown = 60 * time.Second
			}
			b.mu.Lock()
			b.skipUntil = b.clock().Add(cooldown)
			b.mu.Unlock()
			log.Printf("ai fallback: %s rate limited — using %s for %s", b.PrimaryName, b.SecondaryName, cooldown)
		} else {
			log.Printf("ai fallback: %s failed (%v) — trying %s", b.PrimaryName, err, b.SecondaryName)
		}
	}
	return call(ctx, b.Secondary)
}
