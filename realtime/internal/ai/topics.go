package ai

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// AI topic cards (docs/PLAN.md §8.4): a host asks for a set of conversation
// topics at a level, optionally around a theme, and gets them back as lines
// in the host console's own topic syntax — `title | article | question | …`
// (internal/event.parseTopicLine) — so they drop straight into the topics box,
// where the host can still edit them before starting.

const (
	MaxTopicCards = 8
	topicTitleMax = 100
	topicTextMax  = 300
	topicQMax     = 150
	topicQs       = 4
	maxThemeRunes = 100
	// topicTokensPerCard is roughly what one card takes to write, with room
	// for a thinking model's reasoning.
	topicTokensPerCard = 160
)

// ErrNoWriter means the brain can't run free-form prompts (EchoBrain).
var ErrNoWriter = errors.New("this server's AI can't write free-form text")

// ErrNoTopics means the model's answer had no usable topic line.
var ErrNoTopics = errors.New("the AI didn't write any usable topics")

const topicSystemPrompt = `You write conversation topic cards for an English speaking practice cafe, where learners sit at small tables and chat for about 15 minutes per topic.

Write exactly %d topic cards. %s
%s
Each card is ONE line in exactly this format, with " | " between the parts:
Title | Short intro | Question | Question | Question | Question

- Title: a short, friendly question or prompt (under 12 words).
- Short intro: 1 or 2 sentences that give the learners some ideas to start with.
- Then 4 follow-up questions people can ask each other: open-ended, personal, easy to answer from their own life.
- Everyday, inclusive subjects. Avoid politics, religion, and anything that could make someone uncomfortable.
- Every card must be different from the others.
- Output only the %d lines: no numbering, no headings, no blank lines, no markdown, no extra text.`

// TopicMessages is the prompt for n topic cards at level, about theme ("" =
// any everyday subject).
func TopicMessages(level Level, theme string, n int) []Message {
	about := "Pick a good mix of everyday subjects."
	if theme = strings.TrimSpace(theme); theme != "" {
		if r := []rune(theme); len(r) > maxThemeRunes {
			theme = string(r[:maxThemeRunes])
		}
		about = fmt.Sprintf("All of them are about this theme: %q.", theme)
	}
	return []Message{
		{Role: RoleSystem, Content: fmt.Sprintf(topicSystemPrompt, n, about, topicLevelGuide(level), n)},
		{Role: RoleUser, Content: fmt.Sprintf("Write the %d topic cards now.", n)},
	}
}

func topicLevelGuide(l Level) string {
	switch l {
	case LevelBeginner:
		return "The learners are beginners (CEFR A1-A2): use very common words and short, simple sentences; questions should be answerable in a few words."
	case LevelAdvanced:
		return "The learners are advanced (CEFR C1): the topics can be deeper, with questions that invite opinions, comparisons, and stories."
	default:
		return "The learners are intermediate (CEFR B1-B2): natural everyday English, with questions that invite short stories and reasons."
	}
}

// WriteTopics asks w for n topic cards (capped at MaxTopicCards) and returns
// them as topic-box lines.
func WriteTopics(ctx context.Context, w Writer, level Level, theme string, n int) ([]string, error) {
	if w == nil {
		return nil, ErrNoWriter
	}
	n = max(1, min(n, MaxTopicCards))
	ctx = WithLongOutput(ctx, 200+n*topicTokensPerCard)
	text, err := w.Complete(ctx, TopicMessages(level, theme, n))
	if err != nil {
		return nil, err
	}
	lines := ParseTopicLines(text, n)
	if len(lines) == 0 {
		return nil, ErrNoTopics
	}
	return lines, nil
}

var (
	listMarker = regexp.MustCompile(`^\s*(?:\d+\s*[.):]|[-*•]|card\s*\d+\s*[:.])\s*`)
	markdownCh = strings.NewReplacer("**", "", "__", "", "`", "", "#", "")
)

// ParseTopicLines turns a model's answer into at most n clean topic lines:
// list markers and markdown dropped, each part trimmed and clamped, and any
// line without a title, an intro, and at least one question skipped (it
// isn't a card — e.g. "Here are your topics:").
func ParseTopicLines(text string, n int) []string {
	var out []string
	seen := map[string]bool{}
	for _, raw := range joinContinuations(strings.Split(text, "\n")) {
		line := listMarker.ReplaceAllString(markdownCh.Replace(raw), "")
		parts := strings.Split(line, "|")
		if len(parts) < 3 {
			continue
		}
		for i := range parts {
			parts[i] = strings.Trim(strings.TrimSpace(parts[i]), `"`)
		}
		title := clamp(stripLabel(parts[0], "title"), topicTitleMax)
		intro := clamp(stripLabel(parts[1], "short intro", "intro"), topicTextMax)
		var qs []string
		for _, q := range parts[2:] {
			if q = clamp(stripLabel(q, "question"), topicQMax); q != "" && len(qs) < topicQs {
				qs = append(qs, q)
			}
		}
		if title == "" || intro == "" || len(qs) == 0 || seen[strings.ToLower(title)] {
			continue
		}
		seen[strings.ToLower(title)] = true
		out = append(out, strings.Join(append([]string{title, intro}, qs...), " | "))
		if len(out) == n {
			break
		}
	}
	return out
}

// joinContinuations glues a line that starts with "|" onto the one before it:
// small models sometimes break a card right after its title.
func joinContinuations(lines []string) []string {
	var out []string
	for _, l := range lines {
		if t := strings.TrimSpace(l); strings.HasPrefix(t, "|") && len(out) > 0 {
			out[len(out)-1] += " " + t
			continue
		}
		out = append(out, l)
	}
	return out
}

// stripLabel drops a "Title:"-style label a model sometimes echoes from the format.
func stripLabel(s string, labels ...string) string {
	for _, l := range labels {
		if len(s) > len(l) && strings.EqualFold(s[:len(l)], l) {
			rest := strings.TrimLeft(s[len(l):], " 0123456789")
			if strings.HasPrefix(rest, ":") {
				return strings.TrimSpace(rest[1:])
			}
		}
	}
	return s
}

func clamp(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return s
}
