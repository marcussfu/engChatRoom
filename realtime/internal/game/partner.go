package game

import (
	"context"
	"errors"
	"log"
	"math"
	"strings"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// The summonable AI partner (docs/PLAN.md §8.2), M1 slice: a partner is a
// server-side player entity — it appears in every snapshot like a person, so
// everyone sees it sitting there — but its conversation is private to the one
// player who summoned it (its owner). Leave rules beyond "owner dismissed it
// or disconnected", and the room-wide caps, arrive in M3.

const (
	// partnerColor sets AI partners apart from the round-robin player colours.
	partnerColor = "#6e56cf"
	// maxPartnerTurns bounds a conversation's memory; the oldest turns drop
	// first. Generous for M1's echo brain — M2 tunes it against token cost.
	maxPartnerTurns = 40
	// brainTimeout caps one Greeting/Reply call.
	brainTimeout = 15 * time.Second
	// maxSeatIDLen rejects junk seat ids; real ones look like "3w" or "sofa1-0".
	maxSeatIDLen = 16
)

var (
	errNotSeated      = errors.New("sit down first, then summon an AI partner")
	errNeedSeat       = errors.New("pick a seat for your AI partner first")
	errHasPartner     = errors.New("you already have an AI partner — say bye first")
	errSeatTaken      = errors.New("that seat is taken")
	errOutsideRoom    = errors.New("that seat is outside the room")
	errNoPartner      = errors.New("you don't have an AI partner right now")
	errPartnerSilence = errors.New("your AI partner couldn't reply — try again")
)

// partner is one summoned AI. state is guarded by room.mu like a Client's.
// persona and history are touched only from the owner's readPump goroutine
// (summon, say and dismiss all arrive there, and removal on disconnect runs on
// that same goroutine after readPump returns), so they need no lock.
type partner struct {
	ownerID string
	state   protocol.PlayerState
	persona ai.Persona
	history []ai.Turn
}

func (p *partner) remember(s ai.Speaker, text string) {
	p.history = append(p.history, ai.Turn{Speaker: s, Text: text})
	if over := len(p.history) - maxPartnerTurns; over > 0 {
		p.history = append(p.history[:0], p.history[over:]...)
	}
}

// handleAI runs one "ai" message from c. Only ever called from c's readPump
// goroutine, so replying via c.trySend is safe (see trySend).
func (r *Room) handleAI(c *Client, msg protocol.ClientMsg) {
	switch msg.Action {
	case "summon":
		r.summonPartner(c, msg)
	case "say":
		r.partnerSay(c, msg.Body)
	case "dismiss":
		if r.removePartner(c.state.ID) {
			c.trySend(protocol.ServerMsg{T: "aiPartner"})
		}
	default:
		// ignore unknown actions for forward-compat
	}
}

func (r *Room) summonPartner(c *Client, msg protocol.ClientMsg) {
	p, err := r.addPartner(c, msg)
	if err != nil {
		c.trySend(protocol.ServerMsg{T: "aiPartner", Error: err.Error()})
		return
	}
	log.Printf("ai partner %s (%s) summoned by %s at %s", p.state.ID, p.persona.Name, c.state.ID, p.state.SeatID)
	c.trySend(protocol.ServerMsg{T: "aiPartner", ID: p.state.ID, Name: p.persona.Name, Body: p.persona.Blurb()})

	ctx, cancel := context.WithTimeout(context.Background(), brainTimeout)
	defer cancel()
	greeting, err := r.brain.Greeting(ctx, p.persona)
	if err != nil {
		log.Printf("ai partner %s greeting: %v", p.state.ID, err)
		return // the partner still sits there; the owner can just start talking
	}
	p.remember(ai.SpeakerPartner, greeting)
	c.trySend(partnerSays(p, greeting))
}

func (r *Room) partnerSay(c *Client, raw string) {
	body := clampBody(strings.TrimSpace(raw))
	if body == "" {
		return
	}
	r.mu.RLock()
	p := r.partners[c.state.ID]
	r.mu.RUnlock()
	if p == nil {
		c.trySend(protocol.ServerMsg{T: "aiPartner", Error: errNoPartner.Error()})
		return
	}

	p.remember(ai.SpeakerUser, body)
	ctx, cancel := context.WithTimeout(context.Background(), brainTimeout)
	defer cancel()
	reply, err := r.brain.Reply(ctx, p.persona, p.history)
	if err != nil {
		log.Printf("ai partner %s reply: %v", p.state.ID, err)
		c.trySend(protocol.ServerMsg{T: "aiPartner", Error: errPartnerSilence.Error()})
		return
	}
	p.remember(ai.SpeakerPartner, reply)
	c.trySend(partnerSays(p, reply))
}

func partnerSays(p *partner, body string) protocol.ServerMsg {
	return protocol.ServerMsg{T: "aiSay", ID: p.state.ID, Name: p.persona.Name, Body: body, Ts: time.Now().UnixMilli()}
}

// addPartner validates a summon request and seats a new partner. The server
// has no seat map (seats live in web/src/engine/environment.ts), so the client
// chooses the seat and its pose; the server only checks it is free and inside
// the room. The owner must already be sitting somewhere (2026-12-15 feedback):
// a partner is someone to sit and talk with, not a follower.
func (r *Room) addPartner(owner *Client, msg protocol.ClientMsg) (*partner, error) {
	seatID := strings.TrimSpace(msg.SeatID)
	if seatID == "" || len(seatID) > maxSeatIDLen {
		return nil, errNeedSeat
	}
	if !finite(msg.X, msg.Z, msg.Yaw) || math.Abs(msg.X) > roomHalfX || math.Abs(msg.Z) > roomHalfZ {
		return nil, errOutsideRoom
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	ownerID := owner.state.ID
	if owner.state.SeatID == "" {
		return nil, errNotSeated
	}
	if r.partners[ownerID] != nil {
		return nil, errHasPartner
	}
	if r.seatTakenLocked(seatID) {
		return nil, errSeatTaken
	}
	persona := ai.RandomPersona(r.rng)
	p := &partner{
		ownerID: ownerID,
		persona: persona,
		state: protocol.PlayerState{
			ID:     newID(),
			Name:   persona.Name,
			X:      msg.X,
			Z:      msg.Z,
			Yaw:    msg.Yaw,
			Anim:   protocol.AnimIdle,
			Color:  partnerColor,
			SeatID: seatID,
			AI:     true,
			Owner:  ownerID,
			Blurb:  persona.Blurb(),
		},
	}
	r.partners[ownerID] = p
	r.dirty = true
	return p, nil
}

// removePartner drops ownerID's partner, if any, and tells everyone its avatar
// left. Reports whether there was one. It never messages the owner — on the
// disconnect path the owner's send channel is already closed.
func (r *Room) removePartner(ownerID string) bool {
	r.mu.Lock()
	p := r.partners[ownerID]
	if p != nil {
		delete(r.partners, ownerID)
		r.dirty = true
	}
	r.mu.Unlock()
	if p == nil {
		return false
	}
	log.Printf("ai partner %s left (owner %s)", p.state.ID, ownerID)
	r.broadcastCtl(protocol.ServerMsg{T: "leave", ID: p.state.ID})
	return true
}

// seatTakenLocked reports whether any player or partner holds seatID. Caller
// holds r.mu.
func (r *Room) seatTakenLocked(seatID string) bool {
	for c := range r.clients {
		if c.state.SeatID == seatID {
			return true
		}
	}
	for _, p := range r.partners {
		if p.state.SeatID == seatID {
			return true
		}
	}
	return false
}

func finite(vs ...float64) bool {
	for _, v := range vs {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return false
		}
	}
	return true
}
