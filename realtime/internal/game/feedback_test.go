package game

import (
	"context"
	"testing"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// feedbackBrain is EchoBrain that also writes one fixed report.
type feedbackBrain struct{ ai.EchoBrain }

func (feedbackBrain) Complete(context.Context, []ai.Message) (string, error) {
	return `{"summary":"Good job!","corrections":[{"said":"I go to school yesterday","better":"I went to school yesterday.","why":"過去式"}],"phrases":[],"vocabulary":[{"text":"yesterday","meaning":"昨天"}],"tip":"多練習過去式"}`, nil
}

func TestFeedbackOnTheChatThatJustEnded(t *testing.T) {
	ctx, url := startRoomWith(t, func(r *Room) { r.SetBrain(feedbackBrain{}, 0) })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a) // welcome

	// No chat yet.
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "feedback"})
	if m := findMsg(t, ctx, a, "aiFeedback"); m.Error != errFeedbackNoChat.Error() {
		t.Fatalf("before any chat: %+v", m)
	}

	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiPartner")
	findMsg(t, ctx, a, "aiSay") // greeting
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "say", Body: "I go to school yesterday"})
	findMsg(t, ctx, a, "aiSay")
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "dismiss"})
	findMsg(t, ctx, a, "aiPartner") // gone

	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "feedback"})
	m := findMsg(t, ctx, a, "aiFeedback")
	if m.Error != "" || m.Feedback == nil {
		t.Fatalf("feedback after the partner left: %+v", m)
	}
	f := m.Feedback
	if f.Summary != "Good job!" || len(f.Corrections) != 1 || f.Corrections[0].Better != "I went to school yesterday." || len(f.Vocabulary) != 1 {
		t.Errorf("report = %+v", f)
	}
}

func TestFeedbackNeedsSomethingSaid(t *testing.T) {
	ctx, url := startRoomWith(t, func(r *Room) { r.SetBrain(feedbackBrain{}, 0) })
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a)
	sit(t, ctx, a, "3e")
	writeMsg(t, ctx, a, summonMsg("3w"))
	findMsg(t, ctx, a, "aiSay") // only the partner's greeting so far
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "feedback"})
	if m := findMsg(t, ctx, a, "aiFeedback"); m.Error != errFeedbackEmpty.Error() {
		t.Fatalf("nothing said yet: %+v", m)
	}
}

func TestFeedbackIsOffWithEcho(t *testing.T) {
	ctx, url := startRoom(t)
	a := dial(t, ctx, url)
	defer func() { _ = a.CloseNow() }()
	readMsg(t, ctx, a)
	writeMsg(t, ctx, a, protocol.ClientMsg{T: "ai", Action: "feedback"})
	if m := findMsg(t, ctx, a, "aiFeedback"); m.Error != errFeedbackOff.Error() {
		t.Fatalf("echo brain: %+v", m)
	}
}
