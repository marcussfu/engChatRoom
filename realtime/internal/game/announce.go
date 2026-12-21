package game

import (
	"context"
	"log"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// The AI Host (docs/PLAN.md §8.1): when a host starts a session with the AI
// host on, the room itself speaks at the event's moments — opening, each new
// round, a reminder near the end of a round, and closing. Lines go into room
// chat under HostID, so everyone (and the chat history) has them; the web
// client also shows them as a caption banner.

const (
	// HostID / HostName are the room chat sender for the AI host's lines. Not
	// a player: player ids are 12 hex characters, so this can't collide.
	HostID   = "ai-host"
	HostName = "AI Host"

	// hostReminderBefore is when the "time's nearly up" line comes; rounds
	// shorter than hostReminderMinRound get no reminder (it would land right
	// after the round's own announcement).
	hostReminderBefore   = 2 * time.Minute
	hostReminderMinRound = 5 * time.Minute
	// hostLineTimeout caps the brain's attempt at one line; after that the
	// template is said instead — a late announcement is worse than a plain one.
	hostLineTimeout = 20 * time.Second
)

// hostTracker remembers what the AI host has already announced, so each
// moment is said once. Guarded by Room.topicMu.
type hostTracker struct {
	on       bool // this session runs with the AI host
	active   bool // last state seen was a running session
	round    int  // round of that state
	finished bool
	reminded int    // the round the reminder was said for
	seq      uint64 // bumps with every line; a slower, older line is dropped
}

// setAIHost turns the AI host on or off for the session being started.
func (r *Room) setAIHost(on bool) {
	r.topicMu.Lock()
	r.host = hostTracker{on: on}
	r.topicMu.Unlock()
}

// noteHost is told every session state the room broadcasts and announces
// the start of the session, a new round, or the end.
func (r *Room) noteHost(st protocol.SessionState) {
	r.topicMu.Lock()
	h := &r.host
	var e *ai.HostEvent
	switch {
	case st.Active && (!h.active || st.Round != h.round):
		kind := ai.HostRound
		if !h.active && st.Round == 1 {
			kind = ai.HostOpening
		}
		e = &ai.HostEvent{Kind: kind, Round: st.Round, Rounds: st.Rounds,
			RoundMinutes: int((time.Duration(st.RoundMs)*time.Millisecond + 30*time.Second) / time.Minute), Topic: st.Topic}
	case st.Finished && !h.finished && h.active:
		e = &ai.HostEvent{Kind: ai.HostClosing, Round: st.Round, Rounds: st.Rounds}
	}
	h.active, h.round, h.finished = st.Active, st.Round, st.Finished
	seq, on := uint64(0), h.on
	if e != nil {
		h.seq++
		seq = h.seq
	}
	r.topicMu.Unlock()
	if e != nil && on {
		r.announce(*e, seq)
	}
}

// hostTick runs every room tick with the session's state and says the
// reminder once per round when its time comes.
func (r *Room) hostTick(st protocol.SessionState, now time.Time) {
	if !st.Active || time.Duration(st.RoundMs)*time.Millisecond < hostReminderMinRound {
		return
	}
	left := time.UnixMilli(st.RoundEndsAt).Sub(now)
	if left > hostReminderBefore || left <= 0 {
		return
	}
	r.topicMu.Lock()
	h := &r.host
	if !h.on || h.reminded == st.Round {
		r.topicMu.Unlock()
		return
	}
	h.reminded = st.Round
	h.seq++
	seq := h.seq
	r.topicMu.Unlock()
	r.announce(ai.HostEvent{Kind: ai.HostReminder, Round: st.Round, Rounds: st.Rounds,
		MinutesLeft: int((left + 30*time.Second) / time.Minute), Topic: st.Topic}, seq)
}

// announce writes the host's line (off the caller's goroutine — a model takes
// seconds) and says it in room chat, unless a newer line was started
// meanwhile (e.g. the host skipped a round while this one was being written).
func (r *Room) announce(e ai.HostEvent, seq uint64) {
	w, _ := r.brain.(ai.Writer)
	timeout := hostLineTimeout
	if r.brainTimeout < timeout {
		timeout = r.brainTimeout
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		started := time.Now()
		line, err := ai.HostLine(ctx, w, e)
		if err != nil {
			log.Printf("ai host %s: %v — saying the template instead", e.Kind, err)
		}
		r.topicMu.Lock()
		stale := r.host.seq != seq
		r.topicMu.Unlock()
		if stale {
			log.Printf("ai host %s dropped: a newer announcement came first", e.Kind)
			return
		}
		log.Printf("ai host %s in %s", e.Kind, time.Since(started).Round(time.Millisecond))
		r.broadcastChat(HostID, HostName, line)
	}()
}
