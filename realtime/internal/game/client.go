package game

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"time"

	"github.com/coder/websocket"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

const (
	readLimitBytes = 1 << 15 // 32 KiB, plenty for a small JSON input message
	sendQueue      = 16      // dropped-frame tolerant: snapshots are idempotent
	writeTimeout   = 5 * time.Second

	// spawnX/spawnZ mirror the web client's spawn (web/src/engine/layout.ts
	// SPAWN — the far end of the entrance walkway outside the east door). The client also sends its
	// real position on connect, so this only covers the one tick between join
	// and that first input — and any future non-web client. Replace with
	// server-assigned spawn points when scene definitions land (docs/PLAN.md
	// §一.A "spawn points").
	spawnX = 23.5
	spawnZ = 0

	// roomHalfX/roomHalfZ mirror web/src/engine/layout.ts's ROOM_HALF_X/Z —
	// the room itself (not the walkway outside), used to check where a client
	// wants its AI partner to sit.
	roomHalfX = 14
	roomHalfZ = 10
)

// Client is one connected browser. Its state is owned by the Room; the Room's
// mutex guards every field touched from more than one goroutine.
type Client struct {
	conn *websocket.Conn
	room *Room
	send chan []byte

	// Guarded by room.mu.
	state protocol.PlayerState

	// Wrong host keys this connection has tried. Touched only by this
	// client's readPump goroutine, so it needs no lock.
	hostFailures int

	// This visitor's private chat with the entrance guide (guide.go); its own lock.
	guide guideChat
}

// trySend queues a message for this client only, dropping it if the queue is
// full. Only safe to call from this client's own readPump goroutine: the send
// channel is closed by Room.remove, which ServeWS calls only after readPump has
// returned, so the two can never overlap. (Everything else reaches a client's
// channel via the room's broadcast helpers, which hold the lock remove takes.)
func (c *Client) trySend(m protocol.ServerMsg) {
	buf, err := json.Marshal(m)
	if err != nil {
		return
	}
	select {
	case c.send <- buf:
	default:
	}
}

func newClient(conn *websocket.Conn, room *Room, id, color string) *Client {
	return &Client{
		conn: conn,
		room: room,
		send: make(chan []byte, sendQueue),
		state: protocol.PlayerState{
			ID:    id,
			Name:  "guest",
			Anim:  protocol.AnimIdle,
			Color: color,
			X:     spawnX,
			Z:     spawnZ,
		},
	}
}

// readPump parses inbound messages and updates this client's state. It returns
// when the connection closes or errors.
func (c *Client) readPump(ctx context.Context) {
	c.conn.SetReadLimit(readLimitBytes)
	for {
		_, data, err := c.conn.Read(ctx)
		if err != nil {
			if !errors.Is(err, context.Canceled) && websocket.CloseStatus(err) == -1 {
				log.Printf("client %s read: %v", c.state.ID, err)
			}
			return
		}

		var msg protocol.ClientMsg
		if err := json.Unmarshal(data, &msg); err != nil {
			log.Printf("client %s bad json: %v", c.state.ID, err)
			continue
		}

		switch msg.T {
		case "join":
			c.room.mu.Lock()
			if msg.Name != "" {
				c.state.Name = clampName(msg.Name)
			}
			c.room.dirty = true
			c.room.mu.Unlock()
		case "input":
			c.room.mu.Lock()
			c.state.X = msg.X
			c.state.Z = msg.Z
			c.state.Yaw = msg.Yaw
			if msg.Anim == protocol.AnimWalk {
				c.state.Anim = protocol.AnimWalk
			} else {
				c.state.Anim = protocol.AnimIdle
			}
			c.state.ZoneID = msg.ZoneID
			c.state.SeatID = msg.SeatID
			c.state.Status = clampStatus(msg.Status)
			c.state.RaisedHand = msg.RaisedHand
			c.room.dirty = true
			c.room.mu.Unlock()
		case "chat":
			body := clampBody(msg.Body)
			if body == "" {
				continue
			}
			c.room.mu.RLock()
			name := c.state.Name
			c.room.mu.RUnlock()
			c.room.broadcastChat(c.state.ID, name, body)
		case "emote":
			emote := clampEmote(msg.Emote)
			if emote == "" {
				continue
			}
			c.room.broadcastCtl(protocol.ServerMsg{
				T: "emote", ID: c.state.ID, Emote: emote, Ts: time.Now().UnixMilli(),
			})
		case "host":
			c.room.handleHost(c, msg)
		case "ai":
			c.room.handleAI(c, msg)
		case "dm":
			c.room.handleDM(c, msg)
		case "guide":
			c.room.handleGuide(c, msg)
		case "ping":
			// keep-alive so a free host doesn't sleep under an idle table
		default:
			// ignore unknown message types for forward-compat
		}
	}
}

// writePump drains the send channel to the socket. It is the only goroutine
// that writes to c.conn.
func (c *Client) writePump(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case buf, ok := <-c.send:
			if !ok {
				return
			}
			wctx, cancel := context.WithTimeout(ctx, writeTimeout)
			err := c.conn.Write(wctx, websocket.MessageText, buf)
			cancel()
			if err != nil {
				return
			}
		}
	}
}

func clampName(s string) string {
	const max = 24
	r := []rune(s)
	if len(r) > max {
		r = r[:max]
	}
	return string(r)
}

func clampBody(s string) string {
	const max = 500
	r := []rune(s)
	if len(r) > max {
		r = r[:max]
	}
	return string(r)
}

// clampStatus maps anything that isn't a known status to StatusPresent —
// treated the same as "the client didn't set one" rather than an error, since
// a browser's local PlayerStatus type could in principle drift from the
// server's before both sides redeploy.
func clampStatus(s string) string {
	switch s {
	case protocol.StatusMeeting, protocol.StatusLunch, protocol.StatusFocus:
		return s
	default:
		return protocol.StatusPresent
	}
}

// clampEmote returns "" for anything that isn't a known emote — the caller
// treats that as "ignore this message" (see readPump's "emote" case).
func clampEmote(e string) string {
	switch e {
	case protocol.EmoteWave, protocol.EmoteClap, protocol.EmoteHeart, protocol.EmoteLaugh:
		return e
	default:
		return ""
	}
}
