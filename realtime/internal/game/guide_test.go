package game

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// guideBrain is EchoBrain plus a Writer that answers with the last question
// and how many messages it was sent, and records every prompt.
type guideBrain struct {
	ai.EchoBrain
	mu    sync.Mutex
	calls [][]ai.Message
}

func (b *guideBrain) Complete(_ context.Context, msgs []ai.Message) (string, error) {
	b.mu.Lock()
	b.calls = append(b.calls, msgs)
	b.mu.Unlock()
	return "Answer to: " + msgs[len(msgs)-1].Content, nil
}

func guideRig(t *testing.T, brain ai.Brain) hostRig {
	t.Helper()
	room := NewRoom(30)
	room.SetBrain(brain, 0)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go room.Run(ctx)
	srv := httptest.NewServer(http.HandlerFunc(room.ServeWS))
	t.Cleanup(srv.Close)
	return hostRig{ctx: ctx, url: "ws" + strings.TrimPrefix(srv.URL, "http"), room: room}
}

func TestGuideSendsTheRulesCard(t *testing.T) {
	h := guideRig(t, ai.EchoBrain{})
	c, _ := h.join(t)
	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "guide", Action: "rules"})
	m := findMsg(t, h.ctx, c, "guide")
	if len(m.Rules) != len(GuideRules) || m.Rules[0].En == "" || m.Rules[0].Zh == "" {
		t.Fatalf("rules = %+v, want the full bilingual list", m.Rules)
	}
}

func TestGuideAnswersFromTheRulesAndRemembersTheChat(t *testing.T) {
	brain := &guideBrain{}
	h := guideRig(t, brain)
	c, _ := h.join(t)

	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "guide", Action: "ask", Body: "  How do I sit?  "})
	if m := findMsg(t, h.ctx, c, "guide"); m.Body != "Answer to: How do I sit?" || m.Error != "" {
		t.Fatalf("first answer = %+v", m)
	}
	brain.mu.Lock()
	sys := brain.calls[0][0].Content
	brain.mu.Unlock()
	if !strings.Contains(sys, GuideRules[1].En) {
		t.Errorf("the guide's prompt lacks the rules: %q", sys)
	}

	// Right away again: too fast.
	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "guide", Action: "ask", Body: "And black chairs?"})
	if m := findMsg(t, h.ctx, c, "guide"); m.Error == "" {
		t.Fatalf("a second question within %s was answered: %+v", guideMinGap, m)
	}
}

func TestGuideIsOffWithoutAWriter(t *testing.T) {
	h := guideRig(t, ai.EchoBrain{})
	c, _ := h.join(t)
	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "guide", Action: "ask", Body: "hi"})
	if m := findMsg(t, h.ctx, c, "guide"); m.Error != errGuideOff.Error() {
		t.Fatalf("got %+v, want the guide-off error", m)
	}
}

func TestGuideHistoryWindow(t *testing.T) {
	var h []ai.GuideTurn
	for i := 0; i < maxGuideTurns+5; i++ {
		h = appendGuideTurn(h, ai.GuideTurn{Visitor: i%2 == 0, Text: "x"})
	}
	if len(h) != maxGuideTurns {
		t.Errorf("history = %d turns, want capped at %d", len(h), maxGuideTurns)
	}
}
