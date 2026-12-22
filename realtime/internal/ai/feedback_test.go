package ai

import (
	"context"
	"errors"
	"strings"
	"testing"
)

var fbHistory = []Turn{
	{Speaker: SpeakerPartner, Text: "Hi! What did you do yesterday?"},
	{Speaker: SpeakerUser, Text: "I go to school yesterday. It was fun!"},
	{Speaker: SpeakerCue, Text: "(stage direction)"},
	{Speaker: SpeakerUser, Text: "My teacher is very nice."},
}

func TestFeedbackMessagesLabelSpeakersAndSkipCues(t *testing.T) {
	msgs := FeedbackMessages(LevelBeginner, fbHistory)
	if !strings.Contains(msgs[0].Content, "beginner") {
		t.Error("system prompt lacks the level")
	}
	conv := msgs[1].Content
	for _, want := range []string{"Partner: Hi! What did you do yesterday?", "Learner: I go to school yesterday.", "Learner: My teacher is very nice."} {
		if !strings.Contains(conv, want) {
			t.Errorf("conversation lacks %q:\n%s", want, conv)
		}
	}
	if strings.Contains(conv, "stage direction") {
		t.Error("a cue leaked into the conversation")
	}
}

func TestParseFeedbackCleansTheReport(t *testing.T) {
	raw := "```json\n" + `{
  "summary": " Great job! Watch your past tense. ",
  "corrections": [
    {"said": "I go to school yesterday", "better": "I went to school yesterday.", "why": "過去式"},
    {"said": "My teacher is very nice.", "better": "My teacher is very nice.", "why": "already fine"},
    {"said": "I eated pizza", "better": "I ate pizza", "why": "invented: never said"},
    {"said": "", "better": "x", "why": "empty"}
  ],
  "phrases": [{"text": "It was a lot of fun", "meaning": "很好玩"}, {"text": "it was a LOT of fun", "meaning": "dup"}, {"text": "", "meaning": "x"}],
  "vocabulary": [{"text": "yesterday", "meaning": "昨天"}],
  "tip": "多用過去式"
}` + "\n```"
	f, err := ParseFeedback(raw, fbHistory)
	if err != nil {
		t.Fatal(err)
	}
	if f.Summary != "Great job! Watch your past tense." || f.Tip != "多用過去式" {
		t.Errorf("summary/tip = %q / %q", f.Summary, f.Tip)
	}
	if len(f.Corrections) != 1 || f.Corrections[0].Better != "I went to school yesterday." {
		t.Errorf("corrections = %+v, want only the real past-tense fix", f.Corrections)
	}
	if len(f.Phrases) != 1 || len(f.Vocabulary) != 1 {
		t.Errorf("phrases %+v vocabulary %+v, want 1 each", f.Phrases, f.Vocabulary)
	}
}

func TestParseFeedbackRejectsJunk(t *testing.T) {
	echo := `{"summary":"","phrases":[{"text":"I go to school","meaning":"its meaning in Traditional Chinese (繁體中文)"}],"tip":"one practical tip for next time, in Traditional Chinese"}`
	for _, raw := range []string{"Sorry, I can't.", `{"summary": ""}`, "{not json}", echo} {
		if _, err := ParseFeedback(raw, fbHistory); !errors.Is(err, ErrBadFeedback) {
			t.Errorf("%q: err = %v, want ErrBadFeedback", raw, err)
		}
	}
}

// jsonWriter answers with a fixed report and records the context options.
type jsonWriter struct {
	json, long bool
}

func (w *jsonWriter) Complete(ctx context.Context, _ []Message) (string, error) {
	w.json = wantsJSON(ctx)
	_, w.long = longOutput(ctx)
	return `{"summary":"Nice chat.","corrections":[],"phrases":[],"vocabulary":[],"tip":""}`, nil
}

func TestWriteFeedback(t *testing.T) {
	w := &jsonWriter{}
	f, err := WriteFeedback(context.Background(), w, LevelIntermediate, fbHistory)
	if err != nil || f.Summary != "Nice chat." {
		t.Fatalf("WriteFeedback = %+v, %v", f, err)
	}
	if !w.json || !w.long {
		t.Errorf("call asked json=%v long=%v, want both", w.json, w.long)
	}
	onlyPartner := []Turn{{Speaker: SpeakerPartner, Text: "Hi!"}}
	if _, err := WriteFeedback(context.Background(), w, LevelIntermediate, onlyPartner); !errors.Is(err, ErrNothingToReview) {
		t.Errorf("nothing said: err = %v, want ErrNothingToReview", err)
	}
}
