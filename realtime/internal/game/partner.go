package game

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// The summonable AI partner (docs/PLAN.md §8.2), M1 slice: a partner is a
// server-side player entity — it appears in every snapshot like a person, so
// everyone sees it sitting there — but its conversation is private to the one
// player who summoned it (its owner). It leaves when the owner dismisses it
// or disconnects, or on its own (M3, see leave.go) after saying goodbye or
// once the owner has been away from it too long.

// partnerColors tint AI partners (M4): each new partner takes the colour
// fewest partners are wearing, so two AIs in view rarely match. Softer tones
// than the players' avatarColors; the halo and name tag (web) mark them as AI.
var partnerColors = []string{
	"#6e56cf", "#12a594", "#d6409f", "#3e63dd",
	"#978365", "#46a758", "#e54666", "#0d74ce",
}

const (
	// maxPartnerTurns bounds a conversation's memory; the oldest turns drop
	// first. (What a brain actually sends per call can be a shorter window —
	// see ai.OllamaBrain.HistoryTurns.)
	maxPartnerTurns = 40
	// defaultBrainTimeout caps one Greeting/Reply call unless SetBrain says
	// otherwise. A CPU-only local model needs much longer (see main.go).
	defaultBrainTimeout = 15 * time.Second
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
	errNoGreeting     = errors.New("your AI partner couldn't say hi — try saying hello first")
	errPartnerBusy    = errors.New("your AI partner is still thinking — wait for its reply")
	errRateLimited    = errors.New("the AI model is busy (free quota) — wait a minute, then try again")
	errRoomFull       = errors.New("there are already lots of AI partners here — try again later")
	errPartnerLeaving = errors.New("your AI partner is saying goodbye")
)

// brainErr picks what to tell the owner when a brain call fails.
func brainErr(err, fallback error) error {
	if errors.Is(err, ai.ErrRateLimited) {
		return errRateLimited
	}
	return fallback
}

// partner is one summoned AI. state is guarded by room.mu like a Client's;
// persona never changes after creation.
//
// Brain calls (M2: a real model, seconds per line) run on their own goroutine
// so the owner's readPump keeps handling movement and chat meanwhile. At most
// one call is in flight per partner (busy); a "say" during it is refused
// rather than queued — a person can't answer two lines at once either.
type partner struct {
	ownerID string
	state   protocol.PlayerState
	persona ai.Persona

	// Guarded by room.mu, like state: when the owner was last seen away from
	// the partner (zero while they're together), and when the owner last
	// spoke to it — see sweepPartners.
	awaySince time.Time
	lastTalk  time.Time

	mu      sync.Mutex // guards busy, leaving, level and history
	busy    bool
	leaving bool     // said goodbye; about to go
	level   ai.Level // the owner's English level (M4); they can change it
	history []ai.Turn
}

// setting is what p's next brain call should know: the owner's level and the
// current round's topic. Caller holds p.mu (not r.mu — see currentTopic).
func (r *Room) setting(p *partner) ai.Setting {
	return ai.Setting{Level: p.level, Topic: r.currentTopic()}
}

// remember appends to history. Caller holds p.mu.
func (p *partner) remember(s ai.Speaker, text string) {
	p.history = append(p.history, ai.Turn{Speaker: s, Text: text})
	if over := len(p.history) - maxPartnerTurns; over > 0 {
		p.history = append(p.history[:0], p.history[over:]...)
	}
}

// handleAI runs one "ai" message from c. Only ever called from c's readPump
// goroutine, so replying via c.trySend is safe (see trySend); brain results
// arrive later from other goroutines via sendForPartner.
func (r *Room) handleAI(c *Client, msg protocol.ClientMsg) {
	switch msg.Action {
	case "summon":
		r.summonPartner(c, msg)
	case "say":
		r.partnerSay(c, msg.Body)
	case "level":
		r.mu.RLock()
		p := r.partners[c.state.ID]
		r.mu.RUnlock()
		if p != nil {
			p.mu.Lock()
			p.level = ai.ParseLevel(msg.Level)
			p.mu.Unlock()
		}
	case "feedback":
		r.writeFeedback(c)
	case "dismiss":
		if r.removePartner(c.state.ID, nil) {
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
	// Queued before the greeting goroutine starts, so it always arrives first.
	c.trySend(protocol.ServerMsg{T: "aiPartner", ID: p.state.ID, Name: p.persona.Name, Body: p.persona.Blurb()})

	// addPartner created p already busy, so no "say" slips in before the
	// greeting.
	p.mu.Lock()
	setting := r.setting(p)
	p.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), r.brainTimeout)
		defer cancel()
		started := time.Now()
		greeting, err := r.brain.Greeting(ctx, p.persona, setting)
		greeting, _ = ai.SplitFarewell(greeting) // a goodbye marker here would be a model slip
		p.mu.Lock()
		p.busy = false
		if err == nil {
			p.remember(ai.SpeakerPartner, greeting)
		}
		p.mu.Unlock()
		if err != nil {
			// The partner still sits there; the owner can just start talking.
			log.Printf("ai partner %s greeting: %v", p.state.ID, err)
			r.sendForPartner(p, protocol.ServerMsg{T: "aiPartner", Error: brainErr(err, errNoGreeting).Error()})
			return
		}
		log.Printf("ai partner %s greeted in %s", p.state.ID, time.Since(started).Round(time.Millisecond))
		r.sendForPartner(p, partnerSays(p, greeting))
	}()
}

func (r *Room) partnerSay(c *Client, raw string) {
	body := clampBody(strings.TrimSpace(raw))
	if body == "" {
		return
	}
	r.mu.Lock()
	p := r.partners[c.state.ID]
	if p != nil {
		p.lastTalk = time.Now() // talking keeps it around even if you wander off
	}
	r.mu.Unlock()
	if p == nil {
		c.trySend(protocol.ServerMsg{T: "aiPartner", Error: errNoPartner.Error()})
		return
	}

	p.mu.Lock()
	if p.leaving {
		p.mu.Unlock()
		c.trySend(protocol.ServerMsg{T: "aiPartner", Error: errPartnerLeaving.Error()})
		return
	}
	if p.busy {
		p.mu.Unlock()
		c.trySend(protocol.ServerMsg{T: "aiPartner", Error: errPartnerBusy.Error()})
		return
	}
	p.busy = true
	p.remember(ai.SpeakerUser, body)
	// The brain gets its own copy: history may be trimmed in place later.
	history := append([]ai.Turn(nil), p.history...)
	setting := r.setting(p)
	p.mu.Unlock()

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), r.brainTimeout)
		defer cancel()
		started := time.Now()
		reply, err := r.brain.Reply(ctx, p.persona, setting, history)
		// Any signal ends the chat — see ai/farewell.go. The partner's own
		// words count too: a small model that misses an indirect goodbye
		// ("I should get back to work") still tends to answer "goodbye!".
		reply, marked := ai.SplitFarewell(reply)
		leaving := err == nil && (marked || ai.SoundsLikeGoodbye(body) || ai.SoundsLikeGoodbye(reply))
		p.mu.Lock()
		p.busy = false
		if err != nil {
			// Forget the unanswered line so a retry doesn't send it twice.
			// Nothing else touched history meanwhile: busy kept "say" out.
			if n := len(p.history); n > 0 {
				p.history = p.history[:n-1]
			}
		} else {
			p.remember(ai.SpeakerPartner, reply)
			p.leaving = leaving
		}
		p.mu.Unlock()
		if err != nil {
			log.Printf("ai partner %s reply: %v", p.state.ID, err)
			r.sendForPartner(p, protocol.ServerMsg{T: "aiPartner", Error: brainErr(err, errPartnerSilence).Error()})
			return
		}
		log.Printf("ai partner %s replied in %s", p.state.ID, time.Since(started).Round(time.Millisecond))
		r.sendForPartner(p, partnerSays(p, reply))
		if leaving {
			// Linger long enough for the goodbye bubble to be read.
			time.AfterFunc(r.farewellDelay, func() { r.partnerLeaves(p, leaveFarewell) })
		}
	}()
}

// sendForPartner delivers a brain result to p's owner — unless p was
// dismissed (or its owner left) while the brain was thinking, in which case
// the line is dropped.
func (r *Room) sendForPartner(p *partner, m protocol.ServerMsg) {
	r.sendToPlayer(p.ownerID, m, p)
}

// sendToPlayer queues m for the player with id, if connected — and, when
// onlyIf is non-nil, only while onlyIf is still that player's partner. Safe
// from any goroutine (unlike c.trySend): it sends under r.mu like the
// broadcast helpers do, which is what keeps it from racing remove()'s close
// of the channel.
func (r *Room) sendToPlayer(id string, m protocol.ServerMsg, onlyIf *partner) {
	buf, err := json.Marshal(m)
	if err != nil {
		return
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	if onlyIf != nil && r.partners[id] != onlyIf {
		return
	}
	for c := range r.clients {
		if c.state.ID == id {
			select {
			case c.send <- buf:
			default:
			}
			return
		}
	}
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
	// PLAN §8.2 caps: AI partners ≤ half the seats, and people ≥ partners.
	// The second holds by construction — one partner per connected person,
	// and partners leave with their owners — so only the first needs a check.
	if len(r.partners) >= maxRoomPartners {
		return nil, errRoomFull
	}
	if r.seatTakenLocked(seatID) {
		return nil, errSeatTaken
	}
	persona := ai.RandomPersona(r.rng)
	p := &partner{
		ownerID: ownerID,
		persona: persona,
		busy:    true, // until its greeting is done
		level:   ai.ParseLevel(msg.Level),

		state: protocol.PlayerState{
			ID:     newID(),
			Name:   persona.Name,
			X:      msg.X,
			Z:      msg.Z,
			Yaw:    msg.Yaw,
			Anim:   protocol.AnimIdle,
			Color:  r.partnerColorLocked(),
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

// partnerColorLocked picks the partner colour fewest current partners wear,
// first in partnerColors on a tie. Caller holds r.mu.
func (r *Room) partnerColorLocked() string {
	used := make(map[string]int, len(r.partners))
	for _, p := range r.partners {
		used[p.state.Color]++
	}
	best := partnerColors[0]
	for _, c := range partnerColors[1:] {
		if used[c] < used[best] {
			best = c
		}
	}
	return best
}

// removePartner drops ownerID's partner — any, or only `want` if non-nil (so
// a timer set for one partner can't remove a newer one) — and tells everyone
// its avatar left. Reports whether it removed one. It never messages the
// owner — on the disconnect path the owner's send channel is already closed.
func (r *Room) removePartner(ownerID string, want *partner) bool {
	r.mu.Lock()
	p := r.partners[ownerID]
	if p != nil && want != nil && p != want {
		p = nil
	}
	if p != nil {
		delete(r.partners, ownerID)
		r.lastPartner[ownerID] = p // its chat can still get feedback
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
