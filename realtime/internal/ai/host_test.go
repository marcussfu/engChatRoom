package ai

import (
	"context"
	"errors"
	"strings"
	"testing"
)

type stubWriter struct {
	text string
	err  error
	got  []Message
}

func (w *stubWriter) Complete(_ context.Context, msgs []Message) (string, error) {
	w.got = msgs
	return w.text, w.err
}

func TestHostLineUsesTheWriterAndItsFacts(t *testing.T) {
	w := &stubWriter{text: "Round 3 is here! " + FarewellMarker}
	e := HostEvent{Kind: HostRound, Round: 3, Rounds: 4, Topic: "Hobbies"}
	got, err := HostLine(context.Background(), w, e)
	if err != nil || got != "Round 3 is here!" {
		t.Fatalf("HostLine = %q, %v; want the writer's line without the marker", got, err)
	}
	cue := w.got[len(w.got)-1].Content
	for _, want := range []string{"Round 3 of 4", `"Hobbies"`, "black chairs"} {
		if !strings.Contains(cue, want) {
			t.Errorf("cue %q lacks %q", cue, want)
		}
	}
	if w.got[0].Role != RoleSystem {
		t.Error("first message isn't the system prompt")
	}
}

func TestHostLineFallsBackToTheTemplate(t *testing.T) {
	e := HostEvent{Kind: HostReminder, Round: 2, Rounds: 3, MinutesLeft: 2, Topic: "Food"}
	got, err := HostLine(context.Background(), &stubWriter{err: errors.New("boom")}, e)
	if err == nil || got != HostTemplate(e) {
		t.Fatalf("on error: %q, %v; want the template and the error", got, err)
	}
	if got, _ := HostLine(context.Background(), nil, e); got != HostTemplate(e) {
		t.Errorf("no writer: %q, want the template", got)
	}
}

func TestHostTemplatesEndTopicsLikeSentences(t *testing.T) {
	got := HostTemplate(HostEvent{Kind: HostRound, Round: 2, Rounds: 3, Topic: "Your hometown"})
	if !strings.Contains(got, "Your hometown. If") {
		t.Errorf("round template = %q, want the topic closed with a period", got)
	}
	got = HostTemplate(HostEvent{Kind: HostOpening, Rounds: 3, Topic: "Describe your perfect weekend."})
	if strings.Contains(got, "..") {
		t.Errorf("opening template = %q, doubled the period", got)
	}
}
