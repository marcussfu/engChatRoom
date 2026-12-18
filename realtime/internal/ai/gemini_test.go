package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fakeGemini answers generateContent with status/body, and hands the request
// to inspect.
func fakeGemini(t *testing.T, status int, body string, inspect func(*http.Request, geminiRequest)) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req geminiRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Errorf("decode request: %v", err)
		}
		if inspect != nil {
			inspect(r, req)
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return srv
}

const geminiOK = `{"candidates":[{"content":{"role":"model","parts":[
	{"text":"let me think","thought":true},
	{"text":"Oh, hiking! Where do you go?"}]},"finishReason":"STOP"}]}`

func TestGeminiReplyRequestShape(t *testing.T) {
	var gotReq geminiRequest
	var gotPath, gotKey, gotQuery string
	srv := fakeGemini(t, http.StatusOK, geminiOK, func(r *http.Request, req geminiRequest) {
		gotReq, gotPath, gotKey, gotQuery = req, r.URL.Path, r.Header.Get("x-goog-api-key"), r.URL.RawQuery
	})
	b := &GeminiBrain{APIKey: "secret", Model: "gemini-test", BaseURL: srv.URL}

	reply, err := b.Reply(context.Background(), emma, Setting{}, []Turn{
		{Speaker: SpeakerUser, Text: "hi"},
		{Speaker: SpeakerPartner, Text: "Hi! I'm Emma."},
		{Speaker: SpeakerUser, Text: "I like hiking"},
	})
	if err != nil || reply != "Oh, hiking! Where do you go?" {
		t.Fatalf("Reply = %q, %v; want the non-thought text only", reply, err)
	}
	if gotPath != "/v1beta/models/gemini-test:generateContent" {
		t.Fatalf("path = %q", gotPath)
	}
	if gotKey != "secret" || strings.Contains(gotQuery, "secret") {
		t.Fatalf("key header = %q, query = %q; want the key in the header only", gotKey, gotQuery)
	}
	if gotReq.SystemInstruction == nil || !strings.Contains(gotReq.SystemInstruction.Parts[0].Text, "Emma") {
		t.Fatalf("systemInstruction = %+v, want the persona prompt", gotReq.SystemInstruction)
	}
	roles := []string{}
	for _, c := range gotReq.Contents {
		roles = append(roles, c.Role)
	}
	if strings.Join(roles, ",") != "user,model,user" {
		t.Fatalf("roles = %v, want user,model,user", roles)
	}
	if gotReq.GenerationConfig.MaxOutputTokens != 256 || gotReq.GenerationConfig.ThinkingConfig != nil {
		t.Fatalf("generationConfig = %+v, want default cap and no thinkingConfig", gotReq.GenerationConfig)
	}
}

func TestGeminiThinkingLevelPassesThrough(t *testing.T) {
	var got geminiRequest
	srv := fakeGemini(t, http.StatusOK, geminiOK, func(_ *http.Request, req geminiRequest) { got = req })
	b := &GeminiBrain{APIKey: "k", Model: "m", BaseURL: srv.URL, ThinkingLevel: "minimal"}
	if _, err := b.Greeting(context.Background(), emma, Setting{}); err != nil {
		t.Fatal(err)
	}
	if got.GenerationConfig.ThinkingConfig == nil || got.GenerationConfig.ThinkingConfig.ThinkingLevel != "MINIMAL" {
		t.Fatalf("thinkingConfig = %+v, want MINIMAL", got.GenerationConfig.ThinkingConfig)
	}
}

func TestGeminiErrors(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
		want   string
	}{
		{"bad key", 400, `{"error":{"code":400,"message":"API key not valid.","status":"INVALID_ARGUMENT"}}`, "API key not valid"},
		{"blocked", 200, `{"promptFeedback":{"blockReason":"SAFETY"}}`, "blocked"},
		{"truncated thought only", 200, `{"candidates":[{"content":{"parts":[{"text":"hmm","thought":true}]},"finishReason":"MAX_TOKENS"}]}`, "MAX_TOKENS"},
	}
	for _, c := range cases {
		srv := fakeGemini(t, c.status, c.body, nil)
		_, err := (&GeminiBrain{APIKey: "k", Model: "m", BaseURL: srv.URL}).Greeting(context.Background(), emma, Setting{})
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: err = %v, want it to mention %q", c.name, err, c.want)
		}
	}

	limited := fakeGemini(t, 429, `{"error":{"code":429,"message":"Quota exceeded","status":"RESOURCE_EXHAUSTED"}}`, nil)
	_, err := (&GeminiBrain{APIKey: "k", Model: "m", BaseURL: limited.URL}).Greeting(context.Background(), emma, Setting{})
	if !errors.Is(err, ErrRateLimited) {
		t.Fatalf("429 err = %v, want ErrRateLimited", err)
	}
}
