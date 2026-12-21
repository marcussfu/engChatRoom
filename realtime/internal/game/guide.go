package game

import (
	"context"
	"errors"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// The rules guide at the entrance (docs/PLAN.md §8.3). The rules live here,
// on the server, so the card a visitor reads and what the guide's AI answers
// from are the same list. Each visitor's chat with the guide is private and
// short-lived: it's kept per connection, and forgotten when they leave.

// GuideRules is what the guide knows — and all it knows.
var GuideRules = []protocol.GuideRule{
	{Icon: "🚶", Zh: "用 WASD／方向鍵走路，或點地板走過去；按 V 切換第一人稱。", En: "Walk with WASD or the arrow keys, or click the floor to walk there. Press V for first-person view."},
	{Icon: "🪑", Zh: "進門後點一張椅子坐下。同一桌的人聲音最清楚，離越遠越小聲。", En: "Go inside and click a chair to sit down. You hear the people at your table best; people farther away sound quieter."},
	{Icon: "🗣️", Zh: "這裡只講英文。說錯沒關係、慢慢說，也幫別人一起練習。", En: "Please speak English only. Mistakes are fine. Take your time, and help others practice too."},
	{Icon: "🎓", Zh: "活動分好幾輪，每輪有一個話題（看西牆的黑板和計時器）。主持人會宣布開始和換輪。", En: "Events run in rounds, and each round has a topic (see the boards and the timer on the west wall). The host announces the start and each new round."},
	{Icon: "🔄", Zh: "換輪時，坐黑椅的人可以移到下一桌認識新夥伴（自行決定）；坐白椅的人不用動。", En: "When a new round starts, people in black chairs may move to the next table to meet a new partner. It's optional. People in white chairs stay."},
	{Icon: "🤖", Zh: "沒人可以聊？先坐下，再按底部工具列的 🤖 呼叫 AI 對話夥伴，可以選程度。說 bye 它就會離開。", En: "No one to talk to? Sit down, then press the robot button on the bottom bar to call an AI partner at your level. Say bye when you're done and it leaves."},
	{Icon: "✋", Zh: "想發言可以舉手；😊 送表情；💬 房間聊天和私訊在右側欄，左側是成員名單。", En: "Raise your hand to ask to speak, and use the smiley button for emotes. Room chat and private messages are in the right sidebar; the member list is on the left."},
	{Icon: "📢", Zh: "站進紫色的廣播區，全場都聽得到你（主持人宣布事情用）。", En: "Stand in the purple broadcast area and everyone in the room can hear you. It's for announcements."},
	{Icon: "🎙", Zh: "麥克風、鏡頭、分享螢幕的按鈕在底部工具列；第一次用瀏覽器會問你要不要允許。", En: "The microphone, camera, and screen share buttons are on the bottom bar. The first time, your browser asks for permission."},
}

const (
	// maxGuideTurns bounds one visitor's chat with the guide.
	maxGuideTurns = 12
	// guideMinGap is the least time between two questions from one visitor —
	// each is a model call against a shared (free) quota.
	guideMinGap = 2 * time.Second
	// guideMaxQuestion caps a question, well under a chat message.
	guideMaxQuestion = 300
)

var (
	errGuideBusy  = errors.New("the Guide is still answering — wait a moment")
	errGuideFast  = errors.New("one question at a time, please — wait a second and ask again")
	errGuideEmpty = errors.New("type a question first")
	errGuideOff   = errors.New("the Guide can't answer questions right now (AI is off on this server) — the rules card has everything")
	errGuideFail  = errors.New("the Guide couldn't answer — try asking again")
)

// guideChat is one visitor's conversation with the guide.
type guideChat struct {
	mu      sync.Mutex
	history []ai.GuideTurn
	busy    bool
	last    time.Time
}

// guideRuleLines is the rules as the AI sees them: English only (it answers
// in English, adding Chinese itself when asked in Chinese).
func guideRuleLines() []string {
	lines := make([]string, len(GuideRules))
	for i, r := range GuideRules {
		lines[i] = r.En
	}
	return lines
}

// handleGuide runs one "guide" message from c: "rules" sends the card's
// content; "ask" answers body (asynchronously — a model takes seconds).
// Called from c's readPump only.
func (r *Room) handleGuide(c *Client, msg protocol.ClientMsg) {
	switch msg.Action {
	case "rules":
		c.trySend(protocol.ServerMsg{T: "guide", Rules: GuideRules})
	case "ask":
		if err := r.askGuide(c, msg.Body); err != nil {
			c.trySend(protocol.ServerMsg{T: "guide", Error: err.Error()})
		}
	}
}

func (r *Room) askGuide(c *Client, raw string) error {
	q := strings.TrimSpace(raw)
	if q == "" {
		return errGuideEmpty
	}
	if rs := []rune(q); len(rs) > guideMaxQuestion {
		q = string(rs[:guideMaxQuestion])
	}
	w, _ := r.brain.(ai.Writer)
	if w == nil {
		return errGuideOff
	}

	g := &c.guide
	g.mu.Lock()
	now := time.Now()
	switch {
	case g.busy:
		g.mu.Unlock()
		return errGuideBusy
	case now.Sub(g.last) < guideMinGap:
		g.mu.Unlock()
		return errGuideFast
	}
	g.busy = true
	g.last = now
	g.history = appendGuideTurn(g.history, ai.GuideTurn{Visitor: true, Text: q})
	history := append([]ai.GuideTurn(nil), g.history...)
	g.mu.Unlock()

	id := c.state.ID // set at creation, never changes
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), r.brainTimeout)
		defer cancel()
		started := time.Now()
		answer, err := ai.GuideAnswer(ctx, w, guideRuleLines(), history)
		g.mu.Lock()
		g.busy = false
		if err == nil {
			g.history = appendGuideTurn(g.history, ai.GuideTurn{Text: answer})
		} else if n := len(g.history); n > 0 && g.history[n-1].Visitor {
			g.history = g.history[:n-1] // unanswered: as if never asked, so a retry doesn't repeat it
		}
		g.mu.Unlock()
		if err != nil {
			log.Printf("guide for %s: %v", id, err)
			e := errGuideFail
			if errors.Is(err, ai.ErrRateLimited) {
				e = errRateLimited
			}
			r.sendToPlayer(id, protocol.ServerMsg{T: "guide", Error: e.Error()}, nil)
			return
		}
		log.Printf("guide answered %s in %s", id, time.Since(started).Round(time.Millisecond))
		r.sendToPlayer(id, protocol.ServerMsg{T: "guide", Body: answer, Ts: time.Now().UnixMilli()}, nil)
	}()
	return nil
}

func appendGuideTurn(h []ai.GuideTurn, t ai.GuideTurn) []ai.GuideTurn {
	h = append(h, t)
	if len(h) > maxGuideTurns {
		h = h[len(h)-maxGuideTurns:]
	}
	return h
}
