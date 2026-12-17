package game

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// settle waits until the server has handled everything c sent so far: a
// connection's messages are processed in order, so once c's own marker chat
// comes back, earlier inputs have landed.
func settle(t *testing.T, ctx context.Context, c *websocket.Conn) {
	t.Helper()
	writeMsg(t, ctx, c, protocol.ClientMsg{T: "chat", Body: "settle"})
	for {
		if m := findMsg(t, ctx, c, "chat"); m.Body == "settle" {
			return
		}
	}
}

func TestGoodbyeMakesThePartnerLeave(t *testing.T) {
	ctx, url := startRoomWith(t, func(r *Room) { r.farewellDelay = 50 * time.Millisecond })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	created := findMsg(t, ctx, a, "aiPartner")
	findMsg(t, ctx, a, "aiSay") // greeting

	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "OK, I have to go now. Bye!"})
	bye := findMsg(t, ctx, a, "aiSay")
	if strings.Contains(bye.Body, "[") || !strings.Contains(bye.Body, "Bye") {
		t.Fatalf("goodbye = %q, want a farewell with the marker stripped", bye.Body)
	}
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "wait!"})
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errPartnerLeaving.Error() {
		t.Fatalf("say after goodbye = %+v, want %q", m, errPartnerLeaving)
	}
	if m := findMsg(t, ctx, a, "aiPartner"); m.ID != "" || m.Body != leaveFarewell || m.Name != created.Name {
		t.Fatalf("owner got %+v, want it told %s left (%s)", m, created.Name, leaveFarewell)
	}
	if m := findMsg(t, ctx, b, "leave"); m.ID != created.ID {
		t.Fatalf("b saw leave %+v, want the partner", m)
	}
}

func TestPartnerLeavesWhenOwnerIsAwayTooLong(t *testing.T) {
	var room *Room
	ctx, url := startRoomWith(t, func(r *Room) { room = r })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiSay") // greeting

	stillThere := func(step string) {
		t.Helper()
		room.mu.RLock()
		n := len(room.partners)
		room.mu.RUnlock()
		if n != 1 {
			t.Fatalf("%s: partner left early", step)
		}
	}

	// Seated with it: never idle, however long.
	settle(t, ctx, a)
	room.sweepPartners(time.Now())
	room.sweepPartners(time.Now().Add(time.Hour))
	stillThere("seated together")

	// Stand up: away from a minute ago…
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "input", X: -4.6, Z: -2})
	settle(t, ctx, a)
	room.sweepPartners(time.Now().Add(-time.Minute))
	// …but talking from across the room keeps it.
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "brb"})
	findMsg(t, ctx, a, "aiSay")
	room.sweepPartners(time.Now().Add(time.Minute))
	stillThere("away but talking")

	// Coming back resets the clock entirely.
	sit(t, ctx, a, "3e")
	settle(t, ctx, a)
	room.sweepPartners(time.Now().Add(time.Hour))
	stillThere("came back")

	// Walk off for good: gone once partnerIdle passes without a word.
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "input", X: 8, Z: 6, SeatID: "9w"}) // another table
	settle(t, ctx, a)
	now := time.Now()
	room.sweepPartners(now)
	room.sweepPartners(now.Add(defaultPartnerIdle - time.Second))
	stillThere("just under the limit")
	room.sweepPartners(now.Add(defaultPartnerIdle))
	if m := findMsg(t, ctx, a, "aiPartner"); m.ID != "" || m.Body != leaveIdle {
		t.Fatalf("owner got %+v, want the partner gone for %s", m, leaveIdle)
	}
}

func TestSummonRefusedWhenRoomHasEnoughPartners(t *testing.T) {
	ctx, url := startRoomWith(t, func(r *Room) {
		// Partners whose owners aren't connected: the sweep ignores them.
		for i := 0; i < maxRoomPartners; i++ {
			id := fmt.Sprintf("ghost%d", i)
			r.partners[id] = &partner{ownerID: id, state: protocol.PlayerState{ID: "p" + id, SeatID: fmt.Sprintf("%dw", i+100), AI: true}}
		}
	})
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errRoomFull.Error() {
		t.Fatalf("summon at the cap = %+v, want %q", m, errRoomFull)
	}
}
