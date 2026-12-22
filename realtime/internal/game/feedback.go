package game

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// The after-chat feedback report (docs/PLAN.md §8.4): an owner asks for
// feedback on the chat with their AI partner — the current one, or the one
// that just left — and gets a report only they see.

// minFeedbackTimeout is the least time a report gets: it's much longer than
// a chat line.
const minFeedbackTimeout = 60 * time.Second

var (
	errFeedbackNoChat = errors.New("talk with an AI partner first, then ask for feedback")
	errFeedbackEmpty  = errors.New("say a few things to your AI partner first — there's nothing to review yet")
	errFeedbackBusy   = errors.New("your feedback is still being written")
	errFeedbackOff    = errors.New("feedback needs an AI brain (AI_BRAIN=gemini or ollama) — this server uses echo")
	errFeedbackFailed = errors.New("the AI couldn't write your feedback — try again")
)

// writeFeedback answers c's "feedback" request with an aiFeedback message,
// off the readPump goroutine (a report takes seconds).
func (r *Room) writeFeedback(c *Client) {
	w, _ := r.brain.(ai.Writer)
	if w == nil {
		c.trySend(protocol.ServerMsg{T: "aiFeedback", Error: errFeedbackOff.Error()})
		return
	}
	id := c.state.ID
	r.mu.Lock()
	p := r.partners[id]
	if p == nil {
		p = r.lastPartner[id]
	}
	busy := r.feedbackBusy[id]
	if p != nil && !busy {
		r.feedbackBusy[id] = true
	}
	r.mu.Unlock()
	switch {
	case p == nil:
		c.trySend(protocol.ServerMsg{T: "aiFeedback", Error: errFeedbackNoChat.Error()})
		return
	case busy:
		c.trySend(protocol.ServerMsg{T: "aiFeedback", Error: errFeedbackBusy.Error()})
		return
	}

	p.mu.Lock()
	history := append([]ai.Turn(nil), p.history...)
	level := p.level
	p.mu.Unlock()

	timeout := max(minFeedbackTimeout, r.brainTimeout)
	go func() {
		defer func() {
			r.mu.Lock()
			delete(r.feedbackBusy, id)
			r.mu.Unlock()
		}()
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		started := time.Now()
		f, err := ai.WriteFeedback(ctx, w, level, history)
		if err != nil {
			log.Printf("ai feedback for %s: %v", id, err)
			e := errFeedbackFailed
			switch {
			case errors.Is(err, ai.ErrNothingToReview):
				e = errFeedbackEmpty
			case errors.Is(err, ai.ErrRateLimited):
				e = errRateLimited
			}
			r.sendToPlayer(id, protocol.ServerMsg{T: "aiFeedback", Error: e.Error()}, nil)
			return
		}
		log.Printf("ai feedback for %s: %d corrections, %d phrases, %d words in %s", id, len(f.Corrections), len(f.Phrases), len(f.Vocabulary), time.Since(started).Round(time.Millisecond))
		r.sendToPlayer(id, protocol.ServerMsg{T: "aiFeedback", Feedback: toProtocolFeedback(f)}, nil)
	}()
}

func toProtocolFeedback(f ai.Feedback) *protocol.Feedback {
	out := &protocol.Feedback{Summary: f.Summary, Tip: f.Tip}
	for _, c := range f.Corrections {
		out.Corrections = append(out.Corrections, protocol.Correction{Said: c.Said, Better: c.Better, Why: c.Why})
	}
	for _, g := range f.Phrases {
		out.Phrases = append(out.Phrases, protocol.Gloss{Text: g.Text, Meaning: g.Meaning})
	}
	for _, g := range f.Vocabulary {
		out.Vocabulary = append(out.Vocabulary, protocol.Gloss{Text: g.Text, Meaning: g.Meaning})
	}
	return out
}
