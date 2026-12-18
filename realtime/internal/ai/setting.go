package ai

import "strings"

// Setting is what can change during one partner's chat (M4, docs/PLAN.md
// §8.2) — unlike Persona, which is who the partner is and never changes.
// Every Brain call gets the current Setting, so a new level or a new round's
// topic takes effect on the very next line.
type Setting struct {
	Level Level
	// Topic is the current round's topic while a language-exchange session
	// runs (internal/event); empty otherwise.
	Topic string
}

// Level is how much English the learner has; it tunes how the partner talks.
type Level string

const (
	LevelBeginner     Level = "beginner"
	LevelIntermediate Level = "intermediate"
	LevelAdvanced     Level = "advanced"
)

// ParseLevel accepts a level name from a client; anything unknown (including
// empty) means intermediate — the prompt's middle ground.
func ParseLevel(s string) Level {
	switch l := Level(strings.ToLower(strings.TrimSpace(s))); l {
	case LevelBeginner, LevelAdvanced:
		return l
	default:
		return LevelIntermediate
	}
}

// levelGuide is the "how to talk" lines that depend on the learner's level.
// The beginner lines insist on correct grammar: asked to "keep it simple",
// llama3.2:1b mirrored the learner's broken English ("Me like cooking too")
// in the 2026-12-18 test.
func levelGuide(l Level) string {
	switch l {
	case LevelBeginner:
		return `- The learner is a beginner. Use very short, simple sentences and only the most common words, as if talking to someone in their first year of English.
- Simple, never broken: your own grammar must always be correct. Never copy the learner's mistakes.
- Ask easy questions they can answer in a few words, like yes/no or "this or that?" questions.
- If they make a mistake, just say the correct version once, kindly. Ignore small mistakes.`
	case LevelAdvanced:
		return `- The learner is advanced. Talk naturally, the way a native speaker would with a friend: phrasal verbs, common idioms and varied sentences are fine.
- Ask open questions that make them explain, compare or give opinions.
- If something they say is correct but sounds unnatural, casually show a more natural way to say it.`
	default:
		return `- Use clear, everyday English. Avoid rare words and idioms.
- If the learner makes a clear mistake, casually repeat their idea the correct way, then carry on. Do not lecture.`
	}
}
