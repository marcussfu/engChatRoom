package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// ErrRateLimited means the provider refused the call for quota reasons (HTTP
// 429) — on a free tier that's routine, so callers can tell the user to wait
// rather than report a failure.
var ErrRateLimited = errors.New("rate limited by the model provider")

// GeminiBrain talks to Google's Gemini API (https://aistudio.google.com) via
// the stateless generateContent endpoint: every call sends the whole prompt,
// same as OllamaBrain, so the two differ only in wire format.
//
// Free-tier note: Google may use free-tier prompts to improve its products —
// fine for development, not for real users' conversations.
type GeminiBrain struct {
	// APIKey is a Gemini API key from Google AI Studio. Sent as a header,
	// never in the URL, so it can't leak into logs.
	APIKey string
	// Model is a Gemini model id, e.g. "gemini-3.5-flash-lite".
	Model string
	// ThinkingLevel, if set ("minimal", "low", …), is passed through as
	// thinkingConfig.thinkingLevel. Leave empty for the model's default — and
	// for Gemini 2.x models, which reject the field.
	ThinkingLevel string
	// MaxTokens caps one reply. 0 means 256 (thinking tokens count against
	// it, so this is roomier than OllamaBrain's).
	MaxTokens int
	// HistoryTurns is how many recent turns to send per reply. 0 means 20.
	HistoryTurns int
	// BaseURL overrides the API host (tests). Empty means Google's.
	BaseURL string
	// HTTP is the client to use; nil means http.DefaultClient.
	HTTP *http.Client
	// RetryDelay is the pause before the one retry of an overloaded (503)
	// call. 0 means 1.5s.
	RetryDelay time.Duration
}

const geminiBaseURL = "https://generativelanguage.googleapis.com"

func (b *GeminiBrain) Greeting(ctx context.Context, p Persona, s Setting) (string, error) {
	return b.generate(ctx, GreetingMessages(p, s))
}

func (b *GeminiBrain) Reply(ctx context.Context, p Persona, s Setting, history []Turn) (string, error) {
	turns := b.HistoryTurns
	if turns <= 0 {
		turns = 20
	}
	return b.generate(ctx, ReplyMessages(p, s, history, turns))
}

// Complete runs any prompt (the AI Host's lines) — see Writer.
func (b *GeminiBrain) Complete(ctx context.Context, msgs []Message) (string, error) {
	return b.generate(ctx, msgs)
}

type geminiPart struct {
	Text    string `json:"text"`
	Thought bool   `json:"thought,omitempty"`
}

type geminiContent struct {
	Role  string       `json:"role,omitempty"`
	Parts []geminiPart `json:"parts"`
}

type geminiThinkingConfig struct {
	ThinkingLevel string `json:"thinkingLevel,omitempty"`
}

type geminiGenerationConfig struct {
	MaxOutputTokens int                   `json:"maxOutputTokens"`
	ThinkingConfig  *geminiThinkingConfig `json:"thinkingConfig,omitempty"`
	// ResponseMimeType "application/json" makes the model answer in JSON (WithJSON).
	ResponseMimeType string `json:"responseMimeType,omitempty"`
}

type geminiRequest struct {
	SystemInstruction *geminiContent         `json:"systemInstruction,omitempty"`
	Contents          []geminiContent        `json:"contents"`
	GenerationConfig  geminiGenerationConfig `json:"generationConfig"`
}

type geminiResponse struct {
	Candidates []struct {
		Content      geminiContent `json:"content"`
		FinishReason string        `json:"finishReason"`
	} `json:"candidates"`
	PromptFeedback struct {
		BlockReason string `json:"blockReason"`
	} `json:"promptFeedback"`
	Error *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Status  string `json:"status"`
	} `json:"error"`
}

// geminiRequestFor maps provider-neutral messages onto Gemini's shape: the
// system message becomes systemInstruction, and the assistant role is
// called "model".
func (b *GeminiBrain) geminiRequestFor(msgs []Message, longTokens int) geminiRequest {
	maxTokens := b.MaxTokens
	if maxTokens <= 0 {
		maxTokens = 256
	}
	if longTokens > 0 {
		maxTokens = longTokens
	}
	req := geminiRequest{GenerationConfig: geminiGenerationConfig{MaxOutputTokens: maxTokens}}
	if b.ThinkingLevel != "" {
		req.GenerationConfig.ThinkingConfig = &geminiThinkingConfig{ThinkingLevel: strings.ToUpper(b.ThinkingLevel)}
	}
	for _, m := range msgs {
		switch m.Role {
		case RoleSystem:
			req.SystemInstruction = &geminiContent{Parts: []geminiPart{{Text: m.Content}}}
		case RoleAssistant:
			req.Contents = append(req.Contents, geminiContent{Role: "model", Parts: []geminiPart{{Text: m.Content}}})
		default:
			req.Contents = append(req.Contents, geminiContent{Role: "user", Parts: []geminiPart{{Text: m.Content}}})
		}
	}
	return req
}

// errOverloaded marks Gemini's "try again later" answers (HTTP 503 "model is
// overloaded / high demand", 500): worth one retry before giving up, since
// the free tier hits these often and they usually pass in a second or two.
var errOverloaded = errors.New("model overloaded")

// defaultGeminiRetryDelay is the pause before retrying an overloaded call.
const defaultGeminiRetryDelay = 1500 * time.Millisecond

func (b *GeminiBrain) generate(ctx context.Context, msgs []Message) (string, error) {
	text, err := b.generateOnce(ctx, msgs)
	if !errors.Is(err, errOverloaded) {
		return text, err
	}
	delay := b.RetryDelay
	if delay <= 0 {
		delay = defaultGeminiRetryDelay
	}
	t := time.NewTimer(delay)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return "", err
	case <-t.C:
	}
	return b.generateOnce(ctx, msgs)
}

func (b *GeminiBrain) generateOnce(ctx context.Context, msgs []Message) (string, error) {
	longTokens, long := longOutput(ctx)
	greq := b.geminiRequestFor(msgs, longTokens)
	if wantsJSON(ctx) {
		greq.GenerationConfig.ResponseMimeType = "application/json"
	}
	body, err := json.Marshal(greq)
	if err != nil {
		return "", err
	}
	base := b.BaseURL
	if base == "" {
		base = geminiBaseURL
	}
	endpoint := strings.TrimRight(base, "/") + "/v1beta/models/" + url.PathEscape(b.Model) + ":generateContent"
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-goog-api-key", b.APIKey)
	client := b.HTTP
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(httpReq)
	if err != nil {
		return "", fmt.Errorf("gemini: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("gemini: reading response: %w", err)
	}
	var out geminiResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("gemini: HTTP %d, unreadable body: %.200s", resp.StatusCode, raw)
	}
	if resp.StatusCode == http.StatusTooManyRequests {
		msg := ""
		if out.Error != nil {
			msg = out.Error.Message
		}
		return "", fmt.Errorf("gemini: %w: %s", ErrRateLimited, msg)
	}
	if resp.StatusCode == http.StatusServiceUnavailable || resp.StatusCode == http.StatusInternalServerError {
		msg := ""
		if out.Error != nil {
			msg = out.Error.Message
		}
		return "", fmt.Errorf("gemini: HTTP %d: %w: %s", resp.StatusCode, errOverloaded, msg)
	}
	if resp.StatusCode != http.StatusOK || out.Error != nil {
		// e.g. 400 API_KEY_INVALID, 404 model not found
		if out.Error != nil {
			return "", fmt.Errorf("gemini: HTTP %d %s: %s", resp.StatusCode, out.Error.Status, out.Error.Message)
		}
		return "", fmt.Errorf("gemini: HTTP %d", resp.StatusCode)
	}
	if out.PromptFeedback.BlockReason != "" {
		return "", fmt.Errorf("gemini: prompt blocked (%s)", out.PromptFeedback.BlockReason)
	}
	if len(out.Candidates) == 0 {
		return "", errors.New("gemini: no candidates")
	}
	cand := out.Candidates[0]
	var sb strings.Builder
	for _, part := range cand.Content.Parts {
		if !part.Thought { // thought summaries aren't part of the reply
			sb.WriteString(part.Text)
		}
	}
	text := CleanReply(sb.String(), cand.FinishReason == "MAX_TOKENS")
	if long {
		text = cleanLong(sb.String())
	}
	if text == "" {
		return "", fmt.Errorf("gemini: empty reply (finishReason %s)", cand.FinishReason)
	}
	return text, nil
}
