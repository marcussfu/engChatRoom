package game

import (
	"testing"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

func TestDMReachesOnlyTheRecipientAndEchoesToSender(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	b := dial(t, ctx, url)
	defer func() { _ = b.CloseNow() }()
	c := dial(t, ctx, url)
	defer func() { _ = c.CloseNow() }()
	aID := readMsg(t, ctx, a).ID // welcome
	bID := readMsg(t, ctx, b).ID // welcome
	readMsg(t, ctx, c)           // welcome

	writeMsg(t, ctx, a, protocol.ClientMsg{T: "join", Name: "alice"})
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "dm", To: bID, Body: "  psst  "})

	got := findMsg(t, ctx, b, "dm")
	if got.ID != aID || got.Name != "alice" || got.To != bID || got.Body != "psst" || got.Ts == 0 {
		t.Fatalf("b got %+v, want a's trimmed message", got)
	}
	if echo := findMsg(t, ctx, a, "dm"); echo.ID != aID || echo.To != bID || echo.Body != "psst" || echo.Error != "" {
		t.Fatalf("a's echo = %+v, want its own message back", echo)
	}

	// c must not see it: c sends a room chat as a marker, and a leaked dm
	// would arrive before it.
	writeMsg(t, ctx, c, protocol.ClientMsg{T: "chat", Body: "marker"})
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		m := readMsg(t, ctx, c)
		switch m.T {
		case "dm":
			t.Fatalf("c received %+v — a private message leaked", m)
		case "chat":
			return
		}
	}
	t.Fatal("c never saw its own marker chat")
}

func TestDMRejections(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	aID := readMsg(t, ctx, a).ID // welcome

	writeMsg(t, ctx, a, protocol.ClientMsg{T: "dm", To: "nobody", Body: "hello?"})
	if m := findMsg(t, ctx, a, "dm"); m.Error != errDMGone.Error() || m.To != "nobody" {
		t.Fatalf("dm to a missing id = %+v, want %q", m, errDMGone)
	}
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "dm", To: aID, Body: "me?"})
	if m := findMsg(t, ctx, a, "dm"); m.Error != errDMSelf.Error() {
		t.Fatalf("dm to self = %+v, want %q", m, errDMSelf)
	}
}
