package game

import (
	"context"
	"testing"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// topicBrain writes the same three cards for any prompt.
type topicBrain struct{ ai.EchoBrain }

func (topicBrain) Complete(context.Context, []ai.Message) (string, error) {
	return "1. Food | We all eat. | What do you like? | Why?\nTravel | Trips are fun. | Where did you go?\nPets | Animals are cute. | Do you have one?", nil
}

func TestHostGetsAITopicLines(t *testing.T) {
	h := guideRig(t, topicBrain{})
	c, _ := h.join(t)

	// Without the key: refused like every host command.
	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "host", Action: "topics", Key: "nope", Rounds: 2})
	if m := findMsg(t, h.ctx, c, "hostTopics"); m.Error != errHostDisabled.Error() {
		t.Fatalf("topics without the host key: %+v", m)
	}
}

func TestHostTopicsWithKey(t *testing.T) {
	h := guideRig(t, topicBrain{})
	h.room.SetHostKey(testHostKey)
	c, _ := h.join(t)
	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "host", Action: "topics", Key: testHostKey, Rounds: 2, Level: "beginner", Body: "daily life"})
	m := findMsg(t, h.ctx, c, "hostTopics")
	if m.Error != "" || len(m.Lines) != 2 || m.Lines[0] != "Food | We all eat. | What do you like? | Why?" {
		t.Fatalf("hostTopics = %+v, want the first two cards, cleaned", m)
	}
}

func TestHostTopicsNeedAWriter(t *testing.T) {
	h := guideRig(t, ai.EchoBrain{})
	h.room.SetHostKey(testHostKey)
	c, _ := h.join(t)
	writeMsg(t, h.ctx, c, protocol.ClientMsg{T: "host", Action: "topics", Key: testHostKey, Rounds: 2})
	if m := findMsg(t, h.ctx, c, "hostTopics"); m.Error != errTopicsOff.Error() {
		t.Fatalf("echo brain: %+v, want the topics-off error", m)
	}
}
