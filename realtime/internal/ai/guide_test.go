package ai

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestGuideMessagesCarryOnlyTheRulesAndHistory(t *testing.T) {
	rules := []string{"Sit on a chair to talk.", "Black chairs may move each round."}
	history := []GuideTurn{
		{Visitor: false, Text: "orphan answer"}, // dropped: a window never starts on the guide
		{Visitor: true, Text: "How do I talk?"},
		{Visitor: false, Text: "Sit on a chair."},
		{Visitor: true, Text: "What about black chairs?"},
	}
	msgs := GuideMessages(rules, history, 0)
	if msgs[0].Role != RoleSystem || !strings.Contains(msgs[0].Content, "- Black chairs may move each round.") {
		t.Fatalf("system prompt lacks the rules: %q", msgs[0].Content)
	}
	if strings.Contains(msgs[0].Content, "%s") {
		t.Error("placeholder left in the system prompt")
	}
	if len(msgs) != 4 || msgs[1].Content != "How do I talk?" || msgs[3].Role != RoleUser {
		t.Fatalf("messages = %+v, want system + 3 turns ending on the visitor", msgs)
	}
	if got := GuideMessages(rules, history, 1); len(got) != 2 || got[1].Content != "What about black chairs?" {
		t.Errorf("window of 1 = %+v, want just the last question", got)
	}
}

func TestGuideAnswer(t *testing.T) {
	q := []GuideTurn{{Visitor: true, Text: "hi"}}
	if _, err := GuideAnswer(context.Background(), nil, nil, q); !errors.Is(err, ErrNoGuideWriter) {
		t.Errorf("no writer: err = %v, want ErrNoGuideWriter", err)
	}
	if got, err := GuideAnswer(context.Background(), &stubWriter{text: "Welcome!"}, nil, q); err != nil || got != "Welcome!" {
		t.Errorf("answer = %q, %v", got, err)
	}
	if _, err := GuideAnswer(context.Background(), &stubWriter{text: " "}, nil, q); err == nil {
		t.Error("an empty answer should be an error")
	}
}
