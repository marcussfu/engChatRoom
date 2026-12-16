package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fakeOllama answers /api/chat with reply, and hands the decoded request to
// inspect.
func fakeOllama(t *testing.T, status int, reply ollamaResponse, inspect func(ollamaRequest)) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/api/chat" {
			t.Errorf("got %s %s, want POST /api/chat", r.Method, r.URL.Path)
		}
		var req ollamaRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Errorf("decode request: %v", err)
		}
		if inspect != nil {
			inspect(req)
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(reply)
	}))
	t.Cleanup(srv.Close)
	return srv
}

var emma = Persona{Name: "Emma", Country: "Canada", Interests: []string{"hiking", "jazz"}}

func TestOllamaReplySendsPersonaAndHistory(t *testing.T) {
	var got ollamaRequest
	srv := fakeOllama(t, http.StatusOK, ollamaResponse{Message: ollamaMessage{Role: "assistant", Content: "  Oh nice!\n What trails? "}}, func(r ollamaRequest) { got = r })
	b := &OllamaBrain{BaseURL: srv.URL + "/", Model: "llama3.2:1b"}

	reply, err := b.Reply(context.Background(), emma, []Turn{
		{Speaker: SpeakerPartner, Text: "Hi, I'm Emma!"},
		{Speaker: SpeakerUser, Text: "I like hiking"},
	})
	if err != nil || reply != "Oh nice! What trails?" {
		t.Fatalf("Reply = %q, %v; want the cleaned-up model text", reply, err)
	}
	if got.Model != "llama3.2:1b" || got.Stream || got.Options.NumPredict != 120 {
		t.Fatalf("request = %+v, want model set, stream off, default token cap", got)
	}
	// The leading partner greeting is dropped so the window starts on the user.
	if len(got.Messages) != 2 || got.Messages[0].Role != "system" || got.Messages[1].Role != "user" {
		t.Fatalf("messages = %+v, want system + the user line", got.Messages)
	}
	if !strings.Contains(got.Messages[0].Content, "Emma") || !strings.Contains(got.Messages[0].Content, "Canada") {
		t.Fatalf("system prompt %q should carry the persona", got.Messages[0].Content)
	}
}

func TestOllamaGreetingCuesTheModel(t *testing.T) {
	var got ollamaRequest
	srv := fakeOllama(t, http.StatusOK, ollamaResponse{Message: ollamaMessage{Content: "Hi there!"}}, func(r ollamaRequest) { got = r })
	b := &OllamaBrain{BaseURL: srv.URL, Model: "m"}
	if g, err := b.Greeting(context.Background(), emma); err != nil || g != "Hi there!" {
		t.Fatalf("Greeting = %q, %v", g, err)
	}
	if len(got.Messages) != 2 || got.Messages[1].Content != greetingCue {
		t.Fatalf("messages = %+v, want system + greeting cue", got.Messages)
	}
}

func TestOllamaErrors(t *testing.T) {
	srv := fakeOllama(t, http.StatusNotFound, ollamaResponse{Error: `model "nope" not found, try pulling it first`}, nil)
	_, err := (&OllamaBrain{BaseURL: srv.URL, Model: "nope"}).Greeting(context.Background(), emma)
	if err == nil || !strings.Contains(err.Error(), "try pulling it first") {
		t.Fatalf("err = %v, want Ollama's message passed through", err)
	}

	empty := fakeOllama(t, http.StatusOK, ollamaResponse{Message: ollamaMessage{Content: "<think>hmm</think>  "}}, nil)
	if _, err := (&OllamaBrain{BaseURL: empty.URL, Model: "m"}).Greeting(context.Background(), emma); err == nil {
		t.Fatal("want an error for a reply that is empty once cleaned")
	}

	if _, err := (&OllamaBrain{BaseURL: "http://127.0.0.1:1", Model: "m"}).Greeting(context.Background(), emma); err == nil || !strings.Contains(err.Error(), "ollama serve") {
		t.Fatalf("err = %v, want a hint to start ollama", err)
	}
}

func TestReplyMessagesWindow(t *testing.T) {
	var h []Turn
	for i := 0; i < 10; i++ {
		h = append(h, Turn{Speaker: SpeakerUser, Text: "u"}, Turn{Speaker: SpeakerPartner, Text: "p"})
	}
	h = append(h, Turn{Speaker: SpeakerUser, Text: "last"})
	msgs := ReplyMessages(emma, h, 4)
	// 4 newest = p,u,p,last → leading partner turn dropped → u,p,last.
	if len(msgs) != 4 || msgs[1].Role != RoleUser || msgs[3].Content != "last" {
		t.Fatalf("msgs = %+v, want system + u,p,last", msgs)
	}
}

func TestCleanReply(t *testing.T) {
	cases := []struct {
		raw       string
		truncated bool
		want      string
	}{
		{"<think>plan\nstuff</think>Hello **there**!", false, "Hello there!"},
		{`"Quoted line."`, false, "Quoted line."},
		{"I love jazz. Do you play an inst", true, "I love jazz."},
		{"no sentence end at all", true, "no sentence end at all"},
	}
	for _, c := range cases {
		if got := CleanReply(c.raw, c.truncated); got != c.want {
			t.Errorf("CleanReply(%q, %v) = %q, want %q", c.raw, c.truncated, got, c.want)
		}
	}
}
