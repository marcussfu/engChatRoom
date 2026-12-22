package ai

import (
	"context"
	"strings"
)

// Long output (e.g. a set of topic cards): a caller that needs more than a
// chat line asks for it on the context, so every brain — and FallbackBrain,
// which just passes ctx through — honours it without a new interface.

type longKey struct{}

// WithLongOutput lets one call write up to maxTokens and keeps the text's
// line breaks (a chat reply is otherwise capped and flattened to one line —
// see CleanReply).
func WithLongOutput(ctx context.Context, maxTokens int) context.Context {
	return context.WithValue(ctx, longKey{}, maxTokens)
}

type jsonKey struct{}

// WithJSON asks the model to answer with one JSON object (Gemini's
// responseMimeType, Ollama's format) — use with WithLongOutput.
func WithJSON(ctx context.Context) context.Context {
	return context.WithValue(ctx, jsonKey{}, true)
}

func wantsJSON(ctx context.Context) bool {
	v, _ := ctx.Value(jsonKey{}).(bool)
	return v
}

// longOutput reports the long-output token cap set on ctx, if any.
func longOutput(ctx context.Context) (int, bool) {
	n, ok := ctx.Value(longKey{}).(int)
	return n, ok && n > 0
}

// cleanLong is CleanReply for long output: reasoning blocks dropped and each
// line trimmed, but line breaks kept and no length cap.
func cleanLong(raw string) string {
	s := thinkBlock.ReplaceAllString(raw, "")
	lines := strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\n")
	out := lines[:0]
	for _, l := range lines {
		if l = strings.TrimSpace(l); l != "" {
			out = append(out, l)
		}
	}
	return strings.Join(out, "\n")
}
