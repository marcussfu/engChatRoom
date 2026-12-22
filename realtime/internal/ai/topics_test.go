package ai

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestParseTopicLinesCleansModelOutput(t *testing.T) {
	raw := `Here are your topics:

1. **Your favorite season** | Many people love one season more than the others. | Which season do you like best? | What do you do then? | What season do you dislike? | Why?  | One too many?
- Title: Weekend plans | Weekends are for rest or fun. | What did you do last weekend? | What's next?
Your favorite season | duplicate title | Q?
Broken line without enough parts | only two
Pets at home | | Do you have a pet?`
	got := ParseTopicLines(raw, 5)
	want := []string{
		"Your favorite season | Many people love one season more than the others. | Which season do you like best? | What do you do then? | What season do you dislike? | Why?",
		"Weekend plans | Weekends are for rest or fun. | What did you do last weekend? | What's next?",
	}
	if len(got) != len(want) {
		t.Fatalf("got %d lines %q, want %d", len(got), got, len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("line %d = %q\nwant      %q", i, got[i], want[i])
		}
	}
	if got := ParseTopicLines(raw, 1); len(got) != 1 {
		t.Errorf("n=1 gave %d lines", len(got))
	}
}

func TestParseTopicLinesJoinsABrokenCard(t *testing.T) {
	got := ParseTopicLines("Is work changing?\n| Tech is everywhere. | How has your job changed? |", 3)
	if len(got) != 1 || got[0] != "Is work changing? | Tech is everywhere. | How has your job changed?" {
		t.Fatalf("got %q", got)
	}
}

func TestTopicMessagesFollowLevelAndTheme(t *testing.T) {
	sys := TopicMessages(LevelBeginner, "  travel  ", 3)[0].Content
	for _, want := range []string{"exactly 3 topic cards", `"travel"`, "beginners", "Title | Short intro"} {
		if !strings.Contains(sys, want) {
			t.Errorf("prompt lacks %q:\n%s", want, sys)
		}
	}
	if sys := TopicMessages(LevelAdvanced, "", 2)[0].Content; !strings.Contains(sys, "good mix") || !strings.Contains(sys, "advanced") {
		t.Errorf("no-theme advanced prompt: %s", sys)
	}
}

// longWriter records whether the call asked for long output.
type longWriter struct {
	text   string
	tokens int
}

func (w *longWriter) Complete(ctx context.Context, _ []Message) (string, error) {
	w.tokens, _ = longOutput(ctx)
	return w.text, nil
}

func TestWriteTopics(t *testing.T) {
	w := &longWriter{text: "A | intro | q1?\nB | intro | q2?\nC | intro | q3?"}
	got, err := WriteTopics(context.Background(), w, LevelIntermediate, "", 2)
	if err != nil || len(got) != 2 {
		t.Fatalf("WriteTopics = %q, %v; want 2 lines", got, err)
	}
	if w.tokens < 2*topicTokensPerCard {
		t.Errorf("asked for %d tokens, want room for 2 cards", w.tokens)
	}
	if _, err := WriteTopics(context.Background(), &longWriter{text: "Sorry, I can't."}, LevelIntermediate, "", 2); !errors.Is(err, ErrNoTopics) {
		t.Errorf("unusable answer: err = %v, want ErrNoTopics", err)
	}
	if _, err := WriteTopics(context.Background(), nil, LevelIntermediate, "", 2); err == nil {
		t.Error("no writer should fail")
	}
}

func TestCleanLongKeepsLines(t *testing.T) {
	if got := cleanLong("<think>hmm</think>\r\n  a | b  \n\n c "); got != "a | b\nc" {
		t.Errorf("cleanLong = %q", got)
	}
}
