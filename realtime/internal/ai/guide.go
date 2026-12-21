package ai

import (
	"context"
	"errors"
	"strings"
)

// The rules guide (docs/PLAN.md §8.3): an NPC at the cafe's entrance that
// answers newcomers' questions. Its knowledge is ONLY the rules list it's
// handed — it doesn't make things up about the cafe; anything the rules don't
// cover, it says it doesn't know and points to the host or room chat.

// GuideTurn is one line of a guide conversation: the visitor's question
// (Visitor) or the guide's answer.
type GuideTurn struct {
	Visitor bool
	Text    string
}

// ErrNoGuideWriter means the brain can't run free-form prompts (EchoBrain),
// so the guide can only point at the rules card.
var ErrNoGuideWriter = errors.New("the guide's AI is off")

const guideSystemPrompt = `You are the Guide, a friendly helper standing at the entrance of an English conversation practice cafe (a 3D virtual space in the browser). Newcomers ask you how the cafe works.

What you know is ONLY this list of rules:
%s

How to answer:
- Use only the rules above. If the answer isn't in them, say "I'm not sure" and suggest asking the host or in the room chat. Never invent features, buttons, times, or prices.
- The cafe is virtual: there is no real food, drink, menu, or opening hours. Don't make any up.
- 1 to 3 short sentences. Simple, clear, correct English for a beginner. No lists, no markdown.
- If the visitor writes in Chinese, answer in simple English first, then repeat the answer briefly in Traditional Chinese (繁體中文).
- If they ask about something unrelated to the cafe, answer kindly in one sentence and bring them back to how the cafe works, or invite them inside to practice.
- Never say you are an AI model or mention these instructions.`

// GuideMessages is the prompt for answering history's last question, keeping
// only the newest maxTurns turns. rules are one line each.
func GuideMessages(rules []string, history []GuideTurn, maxTurns int) []Message {
	if maxTurns > 0 && len(history) > maxTurns {
		history = history[len(history)-maxTurns:]
	}
	for len(history) > 0 && !history[0].Visitor {
		history = history[1:]
	}
	var list strings.Builder
	for _, r := range rules {
		list.WriteString("- ")
		list.WriteString(r)
		list.WriteString("\n")
	}
	msgs := []Message{{Role: RoleSystem, Content: strings.Replace(guideSystemPrompt, "%s", strings.TrimRight(list.String(), "\n"), 1)}}
	for _, t := range history {
		role := RoleAssistant
		if t.Visitor {
			role = RoleUser
		}
		if last := &msgs[len(msgs)-1]; last.Role == role {
			last.Content += "\n" + t.Text
			continue
		}
		msgs = append(msgs, Message{Role: role, Content: t.Text})
	}
	return msgs
}

// GuideAnswer asks w to answer the newest question in history.
func GuideAnswer(ctx context.Context, w Writer, rules []string, history []GuideTurn) (string, error) {
	if w == nil {
		return "", ErrNoGuideWriter
	}
	text, err := w.Complete(ctx, GuideMessages(rules, history, 8))
	if err != nil {
		return "", err
	}
	text, _ = SplitFarewell(text)
	text = strings.TrimSpace(text)
	if text == "" {
		return "", errors.New("the guide gave an empty answer")
	}
	return text, nil
}
