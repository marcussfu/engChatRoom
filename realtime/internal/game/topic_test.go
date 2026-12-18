package game

import (
	"context"
	"strings"
	"sync"
	"testing"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// settingBrain is EchoBrain that also records the Setting of every call.
type settingBrain struct {
	mu   sync.Mutex
	seen []ai.Setting
}

func (b *settingBrain) record(s ai.Setting) {
	b.mu.Lock()
	b.seen = append(b.seen, s)
	b.mu.Unlock()
}

func (b *settingBrain) last() ai.Setting {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.seen[len(b.seen)-1]
}

func (b *settingBrain) Greeting(ctx context.Context, p ai.Persona, s ai.Setting) (string, error) {
	b.record(s)
	return ai.EchoBrain{}.Greeting(ctx, p, s)
}

func (b *settingBrain) Reply(ctx context.Context, p ai.Persona, s ai.Setting, h []ai.Turn) (string, error) {
	b.record(s)
	return ai.EchoBrain{}.Reply(ctx, p, s, h)
}

func TestLevelReachesTheBrainAndCanChange(t *testing.T) {
	brain := &settingBrain{}
	ctx, url := startRoomWith(t, func(r *Room) { r.SetBrain(brain, 0) })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	sit(t, ctx, a, "3e")
	m := summonMsg("3w")
	m.Level = "beginner"
	writeMsg(t, ctx, a, m)
	findMsg(t, ctx, a, "aiSay") // greeting
	if got := brain.last().Level; got != ai.LevelBeginner {
		t.Fatalf("greeting level = %q, want beginner", got)
	}

	// Messages on one connection are handled in order, so the change lands
	// before the next line.
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "level", Level: "advanced"})
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "hello"})
	findMsg(t, ctx, a, "aiSay")
	if got := brain.last().Level; got != ai.LevelAdvanced {
		t.Fatalf("reply level = %q, want advanced", got)
	}
}

func TestPartnerRaisesEachNewRoundTopic(t *testing.T) {
	brain := &settingBrain{}
	ctx, url := startRoomWith(t, func(r *Room) {
		r.SetBrain(brain, 0)
		r.SetHostKey(testHostKey)
	})
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiSay") // greeting, before any session
	if got := brain.last().Topic; got != "" {
		t.Fatalf("greeting topic = %q, want none (no session)", got)
	}

	writeMsg(t, ctx, a, protocol.ClientMsg{T: "host", Action: "start", Key: testHostKey, Rounds: 2, RoundSeconds: 60, Topics: []string{"Food", "Travel"}})
	if m := findMsg(t, ctx, a, "aiSay"); !strings.Contains(m.Body, "Food") {
		t.Fatalf("on start the partner said %q, want it to raise Food", m.Body)
	}

	// Its own line and the topic it knows both follow the round.
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "host", Action: "next", Key: testHostKey})
	if m := findMsg(t, ctx, a, "aiSay"); !strings.Contains(m.Body, "Travel") {
		t.Fatalf("on next the partner said %q, want it to raise Travel", m.Body)
	}
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "I went to Japan"})
	if m := findMsg(t, ctx, a, "aiSay"); !strings.Contains(m.Body, "Japan") {
		t.Fatalf("reply = %q, want the echo of the user's line", m.Body)
	}
	if got := brain.last().Topic; got != "Travel" {
		t.Fatalf("reply topic = %q, want Travel", got)
	}
}

func TestPartnerColorsSpreadOut(t *testing.T) {
	r := NewRoom(30)
	seen := map[string]bool{}
	for i := range partnerColors {
		r.mu.Lock()
		c := r.partnerColorLocked()
		r.partners[string(rune('a'+i))] = &partner{state: protocol.PlayerState{Color: c}}
		r.mu.Unlock()
		if seen[c] {
			t.Fatalf("partner %d got %s again before every colour was used", i, c)
		}
		seen[c] = true
	}
}
