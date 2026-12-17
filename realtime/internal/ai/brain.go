package ai

import (
	"context"
	"fmt"
)

// Speaker says who produced a Turn.
type Speaker int

const (
	SpeakerUser Speaker = iota
	SpeakerPartner
)

// Turn is one line of a partner conversation.
type Turn struct {
	Speaker Speaker
	Text    string
}

// Brain decides what a partner says. History is the whole conversation so
// far, oldest first; Reply's history already ends with the user's newest line.
// Implementations must be safe for concurrent use across different partners.
type Brain interface {
	Greeting(ctx context.Context, p Persona) (string, error)
	Reply(ctx context.Context, p Persona, history []Turn) (string, error)
}

// EchoBrain is the M1 stand-in (docs/PLAN.md 2026-12-02): no LLM, no API key —
// it just repeats the user back, so the summon → seat → talk → leave plumbing
// can be exercised end to end before the real model is wired in (M2).
type EchoBrain struct{}

func (EchoBrain) Greeting(_ context.Context, p Persona) (string, error) {
	return fmt.Sprintf("Hi! I'm %s from %s. What would you like to talk about?", p.Name, p.Country), nil
}

func (EchoBrain) Reply(_ context.Context, _ Persona, history []Turn) (string, error) {
	if len(history) == 0 || history[len(history)-1].Speaker != SpeakerUser {
		return "Sorry, I didn't catch that.", nil
	}
	last := history[len(history)-1].Text
	if SoundsLikeGoodbye(last) {
		return "Bye! It was nice talking to you. " + FarewellMarker, nil
	}
	return fmt.Sprintf("You said: %q", last), nil
}
