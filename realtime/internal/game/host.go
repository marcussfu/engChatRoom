package game

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/event"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// maxHostKeyFailures caps wrong-key guesses per connection. It's a speed bump
// for anyone poking at a public deployment, not real rate limiting (a client
// can reconnect to reset it) — proper host accounts arrive with auth (Phase 2).
const maxHostKeyFailures = 5

var (
	errHostDisabled = errors.New("host controls are disabled on this server (HOST_KEY is not set)")
	errBadHostKey   = errors.New("wrong host key")
	errTooManyTries = errors.New("too many wrong host keys on this connection — reconnect to try again")
)

// handleHost runs one host command (start / next / extend / end) from c and
// answers c with a hostResult. On success the new session state is broadcast
// to everyone.
//
// Called only from c's readPump goroutine, so c.hostFailures needs no lock and
// replying via c.trySend can't race the channel being closed (remove runs
// after readPump returns, on the same goroutine).
func (r *Room) handleHost(c *Client, msg protocol.ClientMsg) {
	if err := r.authorizeHost(c, msg.Key); err != nil {
		reply := "hostResult"
		if msg.Action == "topics" {
			reply = "hostTopics" // its answer type, so the console waiting for it hears no
		}
		c.trySend(protocol.ServerMsg{T: reply, Error: err.Error()})
		return
	}

	if msg.Action == "topics" {
		r.writeTopics(c, msg)
		return
	}

	now := time.Now()
	var err error
	switch msg.Action {
	case "start":
		err = r.session.Start(event.Config{
			Rounds:       msg.Rounds,
			RoundSeconds: msg.RoundSeconds,
			Topics:       msg.Topics,
		}, now)
	case "next":
		err = r.session.Next(now)
	case "extend":
		err = r.session.Extend(time.Duration(msg.Seconds)*time.Second, now)
	case "end":
		err = r.session.End(now)
	case "feature":
		err = r.session.FeatureTopic(msg.Index)
	default:
		err = fmt.Errorf("unknown host action %q", msg.Action)
	}
	if err != nil {
		c.trySend(protocol.ServerMsg{T: "hostResult", Error: err.Error()})
		return
	}
	if msg.Action == "start" {
		r.setAIHost(msg.AIHost) // only now: a refused start must not reset a running session's host
	}

	log.Printf("host %s by %s", msg.Action, c.state.ID)
	// Answer the host first, then announce the new state to everyone (the host
	// included) — so a client sees "your command worked" before the state change.
	c.trySend(protocol.ServerMsg{T: "hostResult", OK: true})
	r.broadcastSession(r.session.Snapshot())
}

func (r *Room) authorizeHost(c *Client, key string) error {
	if r.hostKey == "" {
		return errHostDisabled
	}
	if c.hostFailures >= maxHostKeyFailures {
		return errTooManyTries
	}
	if subtle.ConstantTimeCompare([]byte(key), []byte(r.hostKey)) != 1 {
		c.hostFailures++
		return errBadHostKey
	}
	c.hostFailures = 0
	return nil
}

// minTopicTimeout is the least time given to writing a set of topic cards:
// several cards are far longer than one chat line.
const minTopicTimeout = 60 * time.Second

var (
	errTopicsOff  = errors.New("AI topics need an AI brain (AI_BRAIN=gemini or ollama) — this server uses echo")
	errTopicsBusy = errors.New("the AI is already writing topics — wait for them")
	errTopicsFail = errors.New("the AI couldn't write topics — try again")
)

// writeTopics answers a host's "topics" request ({level, body: theme,
// rounds: how many}) with a hostTopics message of topic-box lines, off the
// readPump goroutine (it takes seconds). One request per room at a time.
func (r *Room) writeTopics(c *Client, msg protocol.ClientMsg) {
	w, _ := r.brain.(ai.Writer)
	if w == nil {
		c.trySend(protocol.ServerMsg{T: "hostTopics", Error: errTopicsOff.Error()})
		return
	}
	if !r.writingTopics.CompareAndSwap(false, true) {
		c.trySend(protocol.ServerMsg{T: "hostTopics", Error: errTopicsBusy.Error()})
		return
	}
	level, theme, n := ai.ParseLevel(msg.Level), msg.Body, msg.Rounds
	timeout := max(minTopicTimeout, r.brainTimeout)
	id := c.state.ID
	go func() {
		defer r.writingTopics.Store(false)
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		started := time.Now()
		lines, err := ai.WriteTopics(ctx, w, level, theme, n)
		if err != nil {
			log.Printf("ai topics for %s: %v", id, err)
			e := errTopicsFail
			if errors.Is(err, ai.ErrRateLimited) {
				e = errRateLimited
			}
			r.sendToPlayer(id, protocol.ServerMsg{T: "hostTopics", Error: e.Error()}, nil)
			return
		}
		log.Printf("ai topics for %s: %d cards (%s, theme %q) in %s", id, len(lines), level, theme, time.Since(started).Round(time.Millisecond))
		r.sendToPlayer(id, protocol.ServerMsg{T: "hostTopics", Lines: lines}, nil)
	}()
}
