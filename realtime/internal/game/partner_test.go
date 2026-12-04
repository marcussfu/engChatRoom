package game

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

func startRoom(t *testing.T) (context.Context, string) {
	t.Helper()
	room := NewRoom(30)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go room.Run(ctx)

	srv := httptest.NewServer(http.HandlerFunc(room.ServeWS))
	t.Cleanup(srv.Close)
	return ctx, "ws" + strings.TrimPrefix(srv.URL, "http")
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
}

func TestPartnerConversationIsPrivateToOwner(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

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
	writeMsg(t, ctx, a, summonMsg("3w"))
	if m := findMsg(t, ctx, a, "aiPartner"); m.Error != "" {
		t.Fatalf("re-summon after dismiss failed: %+v", m)
	}
}

func TestPartnerLeavesWithOwner(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	readMsg(t, ctx, a) // welcome
	readMsg(t, ctx, b) // welcome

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
