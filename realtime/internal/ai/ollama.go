package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// OllamaBrain talks to a local Ollama server (https://ollama.com) — free, no
// API key, nothing leaves the machine. It uses the non-streaming /api/chat
// endpoint: one HTTP request per partner line.
type OllamaBrain struct {
	// BaseURL is the Ollama server, e.g. "http://localhost:11434".
	BaseURL string
	// Model is an Ollama model tag that has been pulled, e.g. "llama3.2:1b".
	Model string
	// MaxTokens caps one reply (Ollama's num_predict). 0 means 120.
	MaxTokens int
	// HistoryTurns is how many recent turns to send per reply. 0 means 12.
	// Fewer turns = less prompt for a CPU to chew through each time.
	HistoryTurns int
	// HTTP is the client to use; nil means http.DefaultClient (the caller's
	// context carries the timeout).
	HTTP *http.Client
}

func (b *OllamaBrain) Greeting(ctx context.Context, p Persona, s Setting) (string, error) {
	return b.chat(ctx, GreetingMessages(p, s))
}

func (b *OllamaBrain) Reply(ctx context.Context, p Persona, s Setting, history []Turn) (string, error) {
	turns := b.HistoryTurns
	if turns <= 0 {
		turns = 12
	}
	return b.chat(ctx, ReplyMessages(p, s, history, turns))
}

// Complete runs any prompt (the AI Host's lines) — see Writer.
func (b *OllamaBrain) Complete(ctx context.Context, msgs []Message) (string, error) {
	return b.chat(ctx, msgs)
}

type ollamaMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type ollamaOptions struct {
	NumPredict  int     `json:"num_predict"`
	Temperature float64 `json:"temperature"`
}

type ollamaRequest struct {
	Model    string          `json:"model"`
	Messages []ollamaMessage `json:"messages"`
	Stream   bool            `json:"stream"`
	Options  ollamaOptions   `json:"options"`
	// Format "json" makes the model answer in JSON (WithJSON).
	Format string `json:"format,omitempty"`
}

type ollamaResponse struct {
	Message    ollamaMessage `json:"message"`
	DoneReason string        `json:"done_reason"`
	Error      string        `json:"error"`
}

func (b *OllamaBrain) chat(ctx context.Context, msgs []Message) (string, error) {
	maxTokens := b.MaxTokens
	if maxTokens <= 0 {
		maxTokens = 120
	}
	longTokens, long := longOutput(ctx)
	if long {
		maxTokens = longTokens
	}
	req := ollamaRequest{
		Model:    b.Model,
		Messages: make([]ollamaMessage, len(msgs)),
		Stream:   false,
		Options:  ollamaOptions{NumPredict: maxTokens, Temperature: 0.8},
	}
	for i, m := range msgs {
		req.Messages[i] = ollamaMessage{Role: string(m.Role), Content: m.Content}
	}
	if wantsJSON(ctx) {
		req.Format = "json"
	}
	body, err := json.Marshal(req)
	if err != nil {
		return "", err
	}

	url := strings.TrimRight(b.BaseURL, "/") + "/api/chat"
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	client := b.HTTP
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(httpReq)
	if err != nil {
		return "", fmt.Errorf("ollama: %w (is `ollama serve` running at %s?)", err, b.BaseURL)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("ollama: reading response: %w", err)
	}
	var out ollamaResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("ollama: HTTP %d, unreadable body: %.200s", resp.StatusCode, raw)
	}
	if resp.StatusCode != http.StatusOK || out.Error != "" {
		// e.g. 404 `model "x" not found, try pulling it first`
		return "", fmt.Errorf("ollama: HTTP %d: %s", resp.StatusCode, out.Error)
	}
	text := CleanReply(out.Message.Content, out.DoneReason == "length")
	if long {
		text = cleanLong(out.Message.Content)
	}
	if text == "" {
		return "", errors.New("ollama: empty reply")
	}
	return text, nil
}
