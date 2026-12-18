package game

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

func startRoom(t *testing.T) (context.Context, string) {
	t.Helper()
	return startRoomWith(t, nil)
}

// startRoomWith is startRoom with a hook to configure the room first.
func startRoomWith(t *testing.T, setup func(*Room)) (context.Context, string) {
	t.Helper()
	room := NewRoom(30)
	if setup != nil {
		setup(room)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go room.Run(ctx)

	srv := httptest.NewServer(http.HandlerFunc(room.ServeWS))
	t.Cleanup(srv.Close)
	return ctx, "ws" + strings.TrimPrefix(srv.URL, "http")
}

// sit puts c in seatID. A connection's messages are handled in order, so a
// summon written right after this already sees the owner seated.
func sit(t *testing.T, ctx context.Context, c *websocket.Conn, seatID string) {
	t.Helper()
	writeMsg(t, ctx, c, protocol.ClientMsg{T: "input", X: -4.6, Z: -2, SeatID: seatID})
}

func summonMsg(seatID string) protocol.ClientMsg {
	return protocol.ClientMsg{T: "ai", Action: "summon", SeatID: seatID, X: -6.05, Z: -2, Yaw: -1.57}
}

// findPartnerInSnapshot waits for a snapshot holding an AI player and returns it.
func findPartnerInSnapshot(t *testing.T, ctx context.Context, c *websocket.Conn) protocol.PlayerState {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		m := readMsg(t, ctx, c)
		if m.T != "snapshot" {
			continue
		}
		for _, p := range m.Players {
			if p.AI {
				return p
			}
		}
	}
	t.Fatal("never saw an AI partner in a snapshot")
	return protocol.PlayerState{}
}

func TestSummonSeatsAPartnerEveryoneSees(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))

	created := findMsg(t, ctx, a, "aiPartner")
	if created.Error != "" || created.ID == "" || created.Name == "" || created.Body == "" {
		t.Fatalf("aiPartner = %+v, want id/name/blurb and no error", created)
	}
	greet := findMsg(t, ctx, a, "aiSay")
	if greet.ID != created.ID || !strings.Contains(greet.Body, created.Name) {
		t.Fatalf("greeting = %+v, want it from %s introducing themselves", greet, created.ID)
	}

	seen := findPartnerInSnapshot(t, ctx, b)
	if seen.ID != created.ID || seen.SeatID != "3w" || seen.Name != created.Name || seen.X != -6.05 {
		t.Fatalf("b saw partner %+v, want id=%s seat=3w at the requested pose", seen, created.ID)
	}
	// Everyone can read who it belongs to and who it is (the profile card).
	if seen.Owner == "" || seen.Blurb != created.Body {
		t.Fatalf("b saw partner %+v, want owner set and blurb %q", seen, created.Body)
	}
}

func TestPartnerConversationIsPrivateToOwner(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiSay") // greeting
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "I love hiking"})
	if m := findMsg(t, ctx, a, "aiSay"); !strings.Contains(m.Body, "I love hiking") {
		t.Fatalf("reply = %+v, want the echo brain to repeat the user", m)
	}

	// Nothing to wait for an absence of, so b sends a room chat afterwards: if
	// any partner message had leaked to b it would arrive before that chat.
	writeMsg(t, ctx, b, protocol.ClientMsg{T: "chat", Body: "marker"})
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		m := readMsg(t, ctx, b)
		switch m.T {
		case "aiSay", "aiPartner":
			t.Fatalf("b received %+v — partner messages must go to the owner only", m)
		case "chat":
			return
		}
	}
	t.Fatal("b never saw its own marker chat")
}

func TestSummonRejections(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

	// b sits in 5b; a summons into it.
	writeMsg(t, ctx, b, protocol.ClientMsg{T: "input", X: 1, Z: 1, SeatID: "5b"})
	findPartnerOrSeat(t, ctx, a, "5b")

	// a is still standing.
	writeMsg(t, ctx, a, summonMsg("3w"))
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errNotSeated.Error() {
		t.Fatalf("standing summon = %+v, want %q", m, errNotSeated)
	}
	sit(t, ctx, a, "3e")

	cases := []struct {
		name string
		msg  protocol.ClientMsg
		want error
	}{
		{"no seat", summonMsg(""), errNeedSeat},
		{"outside room", protocol.ClientMsg{T: "ai", Action: "summon", SeatID: "1w", X: 99}, errOutsideRoom},
		{"seat taken by a person", summonMsg("5b"), errSeatTaken},
	}
	for _, tc := range cases {
		writeMsg(t, ctx, a, tc.msg)
		if m := findMsg(t, ctx, a, "aiPartner"); m.Error != tc.want.Error() {
			t.Fatalf("%s: aiPartner = %+v, want error %q", tc.name, m, tc.want)
		}
	}

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != "" {
		t.Fatalf("valid summon failed: %+v", m)
	}
	writeMsg(t, ctx, a, summonMsg("4w"))
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errHasPartner.Error() {
		t.Fatalf("second summon = %+v, want %q", m, errHasPartner)
	}
	writeMsg(t, ctx, b, summonMsg("3w"))
	if m := findMsg(t, ctx, b, "aiPartner"); m.Error != errSeatTaken.Error() {
		t.Fatalf("summon into a partner's seat = %+v, want %q", m, errSeatTaken)
	}
}

// findPartnerOrSeat waits until c sees some player holding seatID.
func findPartnerOrSeat(t *testing.T, ctx context.Context, c *websocket.Conn, seatID string) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		m := readMsg(t, ctx, c)
		if m.T != "snapshot" {
			continue
		}
		for _, p := range m.Players {
			if p.SeatID == seatID {
				return
			}
		}
	}
	t.Fatalf("never saw anyone in seat %s", seatID)
}

func TestSayWithoutPartnerErrors(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "hello?"})
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errNoPartner.Error() {
		t.Fatalf("aiPartner = %+v, want %q", m, errNoPartner)
	}
}

func TestDismissRemovesPartner(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	created := findMsg(t, ctx, a, "aiPartner")
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "dismiss"})

	if m := findMsg(t, ctx, b, "leave"); m.ID != created.ID {
		t.Fatalf("b saw leave %+v, want the partner %s", m, created.ID)
	}
	if m := findMsg(t, ctx, a, "aiPartner"); m.ID != "" || m.Error != "" {
		t.Fatalf("owner got %+v, want an empty aiPartner (partner gone)", m)
	}
	// The seat is free again.
	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != "" {
		t.Fatalf("re-summon after dismiss failed: %+v", m)
	}
}

// gatedBrain holds every call until the test sends on release — a stand-in
// for a slow real model.
type gatedBrain struct{ release chan struct{} }

func (g gatedBrain) Greeting(ctx context.Context, p ai.Persona, _ ai.Setting) (string, error) {
	select {
	case <-g.release:
		return "Hi, I'm " + p.Name, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func (g gatedBrain) Reply(ctx context.Context, _ ai.Persona, _ ai.Setting, _ []ai.Turn) (string, error) {
	select {
	case <-g.release:
		return "gated reply", nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func TestSlowBrainDoesNotBlockTheOwner(t *testing.T) {
	brain := gatedBrain{release: make(chan struct{})}
	ctx, url := startRoomWith(t, func(r *Room) { r.SetBrain(brain, 5*time.Second) })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiPartner")

	// While the greeting is pending: a "say" is refused, and room chat still
	// flows — readPump isn't stuck inside the brain.
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "hello?"})
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errPartnerBusy.Error() {
		t.Fatalf("say while thinking = %+v, want %q", m, errPartnerBusy)
	}
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "chat", Body: "still here"})
	if m := findMsg(t, ctx, a, "chat"); m.Body != "still here" {
		t.Fatalf("chat = %+v", m)
	}

	brain.release <- struct{}{}
	if m := findMsg(t, ctx, a, "aiSay"); !strings.HasPrefix(m.Body, "Hi, I'm") {
		t.Fatalf("greeting = %+v", m)
	}
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "hello"})
	brain.release <- struct{}{}
	if m := findMsg(t, ctx, a, "aiSay"); m.Body != "gated reply" {
		t.Fatalf("reply = %+v", m)
	}
}

func TestDismissWhileThinkingDropsTheLateLine(t *testing.T) {
	brain := gatedBrain{release: make(chan struct{})}
	ctx, url := startRoomWith(t, func(r *Room) { r.SetBrain(brain, 5*time.Second) })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiPartner")
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "dismiss"})
	if m := findMsg(t, ctx, a, "aiPartner"); m.ID != "" {
		t.Fatalf("dismiss ack = %+v", m)
	}
	brain.release <- struct{}{}       // the greeting finishes after the partner left
	time.Sleep(50 * time.Millisecond) // let its goroutine try to deliver

	// The marker chat goes through the same channel after the greeting
	// would have, so a leaked greeting would show up before it.
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "chat", Body: "marker"})
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		switch m := readMsg(t, ctx, a); m.T {
		case "aiSay":
			t.Fatalf("got %+v from a dismissed partner", m)
		case "chat":
			return
		}
	}
	t.Fatal("never saw the marker chat")
}

// quotaBrain always fails the way a free tier does when it's used up.
type quotaBrain struct{}

func (quotaBrain) Greeting(context.Context, ai.Persona, ai.Setting) (string, error) {
	return "", fmt.Errorf("test: %w", ai.ErrRateLimited)
}

func (quotaBrain) Reply(context.Context, ai.Persona, ai.Setting, []ai.Turn) (string, error) {
	return "", fmt.Errorf("test: %w", ai.ErrRateLimited)
}

func TestRateLimitedBrainTellsTheOwnerToWait(t *testing.T) {
	ctx, url := startRoomWith(t, func(r *Room) { r.SetBrain(quotaBrain{}, 0) })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiPartner") // created
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errRateLimited.Error() {
		t.Fatalf("greeting failure = %+v, want %q", m, errRateLimited)
	}
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "hello"})
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != errRateLimited.Error() {
		t.Fatalf("reply failure = %+v, want %q", m, errRateLimited)
	}
}

func TestPartnerLeavesWithOwner(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	created := findMsg(t, ctx, a, "aiPartner")
	_ = a.Close(websocket.StatusNormalClosure, "")

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if m := findMsg(t, ctx, b, "leave"); m.ID == created.ID {
			return
		}
	}
	t.Fatalf("b never saw the partner %s leave after its owner disconnected", created.ID)
}
