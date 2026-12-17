package game

import (
	"log"
	"math"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// AI partner leave rules and caps (docs/PLAN.md §8.2, M3). Besides the
// owner dismissing it or disconnecting (partner.go), a partner leaves on its
// own when:
//
//   - it said goodbye (the learner ended the chat — see ai/farewell.go):
//     it lingers farewellDelay so the bubble can be read, then goes;
//   - its owner has been away from it — standing, or seated more than
//     partnerAwayDistance off — for partnerIdle without talking to it.
//     Talking from across the room keeps it around: the chat panel works
//     from anywhere, and walking to the counter mid-chat isn't leaving.

const (
	// defaultPartnerIdle is how long an owner may be away before the partner
	// leaves. PLAN §8.2 says 1–2 minutes.
	defaultPartnerIdle = 90 * time.Second
	// defaultFarewellDelay is how long a partner stays after its goodbye.
	defaultFarewellDelay = 5 * time.Second
	// partnerAwayDistance (metres) separates "at the same table" from "moved
	// to another one". Partners sit across a table (1.9m) or at most ~4m off
	// (web/src/engine/aiSeat.ts), and tables are further apart than that.
	partnerAwayDistance = 4.5
	// partnerSweepEvery is how often Run checks for idle partners.
	partnerSweepEvery = time.Second

	// roomSeatCount mirrors web/src/engine/environment.ts: 20 tables × 2
	// chairs + 3 sofas × 3. The server has no seat map — keep in sync.
	roomSeatCount = 20*2 + 3*3
	// maxRoomPartners: AI partners take at most half the seats (PLAN §8.2).
	maxRoomPartners = roomSeatCount / 2
)

// Why a partner left on its own; sent to its owner as the aiPartner body.
const (
	leaveFarewell = "farewell"
	leaveIdle     = "idle"
)

// partnerLeaves removes p (if it's still there) and tells its owner why.
func (r *Room) partnerLeaves(p *partner, reason string) {
	if !r.removePartner(p.ownerID, p) {
		return
	}
	log.Printf("ai partner %s left on its own (%s)", p.state.ID, reason)
	r.sendToPlayer(p.ownerID, protocol.ServerMsg{T: "aiPartner", Name: p.persona.Name, Body: reason}, nil)
}

// ownerAway reports whether the owner has left the partner: standing up, or
// sitting somewhere else.
func ownerAway(owner, p protocol.PlayerState) bool {
	if owner.SeatID == "" {
		return true
	}
	return math.Hypot(owner.X-p.X, owner.Z-p.Z) > partnerAwayDistance
}

// sweepPartners sends off partners whose owners have been away too long.
// Run calls it every partnerSweepEvery; tests call it with a chosen now.
func (r *Room) sweepPartners(now time.Time) {
	var gone []*partner
	r.mu.Lock()
	if len(r.partners) > 0 {
		owners := make(map[string]protocol.PlayerState, len(r.clients))
		for c := range r.clients {
			owners[c.state.ID] = c.state
		}
		for ownerID, p := range r.partners {
			owner, ok := owners[ownerID]
			if !ok {
				continue // disconnecting; ServeWS removes it
			}
			if !ownerAway(owner, p.state) {
				if !p.awaySince.IsZero() {
					log.Printf("ai partner %s: owner %s is back", p.state.ID, ownerID)
				}
				p.awaySince = time.Time{}
				continue
			}
			if p.awaySince.IsZero() {
				p.awaySince = now
				log.Printf("ai partner %s: owner %s went away (seat %q) — leaves after %s without talk",
					p.state.ID, ownerID, owner.SeatID, r.partnerIdle)
			}
			// The clock runs from whichever is later: leaving, or last line.
			since := p.awaySince
			if p.lastTalk.After(since) {
				since = p.lastTalk
			}
			if now.Sub(since) >= r.partnerIdle {
				gone = append(gone, p)
			}
		}
	}
	r.mu.Unlock()
	for _, p := range gone {
		r.partnerLeaves(p, leaveIdle)
	}
}
