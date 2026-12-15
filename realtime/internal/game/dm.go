package game

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// Private text messages between two people (2026-12-15 feedback: click
// someone's avatar → their profile card → "💬 私訊"). Live only — nothing is
// persisted, so a refresh or reconnect starts every conversation fresh (and a
// reconnect gets a new player id anyway). AI partners aren't valid targets:
// their conversation goes through "ai" messages instead.

var (
	errDMGone = errors.New("that person has left")
	errDMSelf = errors.New("you can't message yourself")
)

// handleDM delivers one "dm" from c to its recipient and echoes it back to c,
// so the sender's own copy carries the server's timestamp. Only ever called
// from c's readPump goroutine, so replying via c.trySend is safe.
func (r *Room) handleDM(c *Client, msg protocol.ClientMsg) {
	body := clampBody(strings.TrimSpace(msg.Body))
	to := strings.TrimSpace(msg.To)
	if body == "" || to == "" {
		return
	}
	if to == c.state.ID {
		c.trySend(protocol.ServerMsg{T: "dm", To: to, Error: errDMSelf.Error()})
		return
	}

	r.mu.RLock()
	out := protocol.ServerMsg{T: "dm", ID: c.state.ID, Name: c.state.Name, To: to, Body: body, Ts: time.Now().UnixMilli()}
	delivered := false
	if buf, err := json.Marshal(out); err == nil {
		for cl := range r.clients {
			if cl.state.ID != to {
				continue
			}
			// Under the read lock, like broadcastCtl: remove() closes send
			// channels under the write lock, so this can't race a close.
			select {
			case cl.send <- buf:
			default: // a stalled recipient misses it, same as any other frame
			}
			delivered = true
			break
		}
	}
	r.mu.RUnlock()

	if !delivered {
		c.trySend(protocol.ServerMsg{T: "dm", To: to, Error: errDMGone.Error()})
		return
	}
	c.trySend(out)
}
