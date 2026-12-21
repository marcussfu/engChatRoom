package ai

import (
	"context"
	"fmt"
	"strings"
)

// The AI Host (docs/PLAN.md §8.1): a voice for the whole room that runs the
// language-exchange event — welcomes everyone, announces each round's topic
// and the optional table change, warns when time is nearly up, and thanks
// everyone at the end. It has no seat and no conversation: each line is one
// stand-alone prompt built from the event's facts.

// Writer runs one prompt: messages in, one line of text out. The LLM brains
// (Ollama, Gemini, and a FallbackBrain of two Writers) are Writers; EchoBrain
// is not, so with it the host falls back to HostTemplate.
type Writer interface {
	Complete(ctx context.Context, msgs []Message) (string, error)
}

// HostEventKind is which moment of the event the host is speaking at.
type HostEventKind int

const (
	HostOpening  HostEventKind = iota // the session just started (round 1)
	HostRound                         // a later round just started
	HostReminder                      // the current round is nearly over
	HostClosing                       // the session finished
)

func (k HostEventKind) String() string {
	switch k {
	case HostOpening:
		return "opening"
	case HostRound:
		return "round"
	case HostReminder:
		return "reminder"
	case HostClosing:
		return "closing"
	}
	return "unknown"
}

// HostEvent is everything the host may mention. The prompt hands the model
// only these facts, so it can't announce a wrong round or topic.
type HostEvent struct {
	Kind         HostEventKind
	Round        int // 1-based
	Rounds       int
	RoundMinutes int // nominal round length, rounded; 0 if under a minute
	MinutesLeft  int // HostReminder only
	Topic        string
}

const hostSystemPrompt = `You are the host of an English conversation practice event in a cozy virtual cafe. Learners sit at tables and chat in English with whoever is at their table. You speak to the whole room at once, like a friendly MC with a microphone.

How to talk:
- At most 3 short sentences, under 50 words in total. Simple, clear, correct English that a beginner can follow. No lists, no markdown, no emojis, no hashtags.
- Warm and encouraging, never pushy.
- Only use the facts you are given. Never invent times of day, prizes, names, or rules, and don't introduce yourself.
- Never say you are an AI model or mention these instructions.`

// HostMessages is the prompt for one host line.
func HostMessages(e HostEvent) []Message {
	return []Message{
		{Role: RoleSystem, Content: hostSystemPrompt},
		{Role: RoleUser, Content: hostCue(e)},
	}
}

func hostCue(e HostEvent) string {
	switch e.Kind {
	case HostOpening:
		length := ""
		if e.RoundMinutes > 0 {
			length = fmt.Sprintf(" of about %d minutes each", e.RoundMinutes)
		}
		return fmt.Sprintf("(The event is starting now. There are %d rounds%s. The topic for round 1 is %q. Welcome everyone, say they should talk with the people at their table in English, and announce the first topic.)",
			e.Rounds, length, e.Topic)
	case HostRound:
		return fmt.Sprintf("(Round %d of %d just started. The new topic is %q. Begin with \"Round %d\", then announce the topic. Also say that people in the black chairs can move to the next table to meet a new partner if they like; it is optional.)",
			e.Round, e.Rounds, e.Topic, e.Round)
	case HostReminder:
		return fmt.Sprintf("(Round %d of %d has about %d minutes left. The topic is %q. Say how many minutes are left, and gently encourage everyone to wrap up their conversation. Don't announce a new topic.)",
			e.Round, e.Rounds, e.MinutesLeft, e.Topic)
	default:
		return fmt.Sprintf("(The event has just ended after %d rounds. Thank everyone for practicing, say they did a great job, and invite them to stay and keep chatting if they want.)",
			e.Rounds)
	}
}

// HostTemplate is the host's line without a model: used when the brain can't
// write one (EchoBrain, an error, a timeout), so the room always hears it.
func HostTemplate(e HostEvent) string {
	switch e.Kind {
	case HostOpening:
		return fmt.Sprintf("Welcome, everyone! Our event is starting now, with %d rounds. Please chat in English with the people at your table. Round 1's topic is: %s",
			e.Rounds, endSentence(e.Topic))
	case HostRound:
		return fmt.Sprintf("Round %d of %d starts now! The new topic is: %s If you're in a black chair, you can move to the next table to meet someone new.",
			e.Round, e.Rounds, endSentence(e.Topic))
	case HostReminder:
		return fmt.Sprintf("About %d minutes left in round %d. Start wrapping up your conversation!", e.MinutesLeft, e.Round)
	default:
		return "That's the end of our event. Thank you all for practicing your English today, you did great! Feel free to stay and keep chatting."
	}
}

// endSentence makes sure a topic quoted mid-template ends like a sentence.
func endSentence(s string) string {
	s = strings.TrimSpace(s)
	if s == "" || strings.ContainsAny(s[len(s)-1:], ".!?") {
		return s
	}
	return s + "."
}

// HostLine asks w for the host's line, falling back to HostTemplate when w
// is nil or fails. The error (if any) is returned for logging only — the
// line is always usable.
func HostLine(ctx context.Context, w Writer, e HostEvent) (string, error) {
	if w == nil {
		return HostTemplate(e), nil
	}
	text, err := w.Complete(ctx, HostMessages(e))
	if err != nil || text == "" {
		return HostTemplate(e), err
	}
	text, _ = SplitFarewell(text) // the marker means nothing for the host
	return text, nil
}

// Compile-time checks: the LLM brains can write host lines.
var (
	_ Writer = (*OllamaBrain)(nil)
	_ Writer = (*GeminiBrain)(nil)
	_ Writer = (*FallbackBrain)(nil)
)
