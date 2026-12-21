package game

import (
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// hostChat reads until the AI host's next room chat line.
func hostChat(t *testing.T, h hostRig, c *websocket.Conn) string {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		m := findMsg(t, h.ctx, c, "chat")
		if m.ID == HostID {
			if m.Name != HostName {
				t.Errorf("host line from name %q, want %q", m.Name, HostName)
			}
			return m.Body
		}
	}
	t.Fatal("the AI host never spoke")
	return ""
}

func TestAIHostAnnouncesOpeningRoundsAndClosing(t *testing.T) {
	h := newHostRig(t, testHostKey) // EchoBrain is no Writer: lines are the templates
	c, _ := h.join(t)
	send := func(m protocol.ClientMsg) {
		t.Helper()
		m.Key = testHostKey
		if r := host(t, h, c, m); !r.OK {
			t.Fatalf("%s: %+v", m.Action, r)
		}
	}

	send(protocol.ClientMsg{Action: "start", Rounds: 2, RoundSeconds: 60, Topics: []string{"Food", "Travel"}, AIHost: true})
	if got := hostChat(t, h, c); !strings.Contains(got, "Welcome") || !strings.Contains(got, "Food") {
		t.Errorf("opening = %q, want a welcome naming Food", got)
	}
	send(protocol.ClientMsg{Action: "next"})
	if got := hostChat(t, h, c); !strings.Contains(got, "Round 2 of 2") || !strings.Contains(got, "Travel") || !strings.Contains(got, "black chair") {
		t.Errorf("round line = %q, want round 2/2, Travel, and the table change", got)
	}
	send(protocol.ClientMsg{Action: "end"})
	if got := hostChat(t, h, c); !strings.Contains(got, "Thank you") {
		t.Errorf("closing = %q, want a thank-you", got)
	}
}

func TestAIHostStaysQuietWhenOff(t *testing.T) {
	h := newHostRig(t, testHostKey)
	c, _ := h.join(t)
	if r := host(t, h, c, protocol.ClientMsg{Action: "start", Key: testHostKey, Rounds: 2, RoundSeconds: 60}); !r.OK {
		t.Fatalf("start: %+v", r)
	}
	if r := host(t, h, c, protocol.ClientMsg{Action: "next", Key: testHostKey}); !r.OK {
		t.Fatalf("next: %+v", r)
	}
	// Our own line is the first chat we see: nothing from the host came before it.
	time.Sleep(100 * time.Millisecond)
	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "chat", Body: "marker"})
	if m := findMsg(t, h.ctx, c, "chat"); m.ID == HostID {
		t.Fatalf("AI host spoke while off: %q", m.Body)
	}
}

func TestAIHostRemindsOncePerRound(t *testing.T) {
	r := NewRoom(15)
	r.setAIHost(true)
	now := time.Now()
	st := protocol.SessionState{Active: true, Round: 1, Rounds: 2, RoundMs: (10 * time.Minute).Milliseconds(),
		RoundEndsAt: now.Add(5 * time.Minute).UnixMilli(), Topic: "Food"}
	r.noteHost(st) // opening: seq 1

	r.hostTick(st, now) // 5 min left: too early
	if r.host.reminded != 0 {
		t.Fatal("reminded with 5 minutes left")
	}
	later := now.Add(3*time.Minute + 30*time.Second) // 90s left
	r.hostTick(st, later)
	r.hostTick(st, later.Add(time.Second))
	if r.host.reminded != 1 || r.host.seq != 2 {
		t.Fatalf("after two ticks in the window: reminded=%d seq=%d, want 1 and 2 (one reminder)", r.host.reminded, r.host.seq)
	}

	short := st
	short.Round, short.RoundMs = 2, (3 * time.Minute).Milliseconds()
	r.noteHost(short)
	r.hostTick(short, time.UnixMilli(short.RoundEndsAt).Add(-time.Minute))
	if r.host.reminded != 1 {
		t.Error("a 3-minute round got a reminder")
	}
}
