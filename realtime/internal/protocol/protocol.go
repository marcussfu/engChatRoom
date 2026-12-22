// Package protocol defines the wire messages shared between the Go realtime
// server and the TypeScript web client. Keep this in sync with
// web/src/net/types.ts.
package protocol

// Animation states an avatar can be in.
const (
	AnimIdle = "idle"
	AnimWalk = "walk"
)

// Status values a player can set (docs/PLAN.md §一.B.8). The empty string
// means "present" (the default) and is never sent over the wire — see
// PlayerState.Status's omitempty.
const (
	StatusPresent = ""
	StatusMeeting = "meeting"
	StatusLunch   = "lunch"
	StatusFocus   = "focus"
)

// Emote is a transient action broadcast to everyone — unlike Status, it is
// NOT part of PlayerState; it fires once and is gone (see Room.broadcastCtl).
const (
	EmoteWave  = "wave"
	EmoteClap  = "clap"
	EmoteHeart = "heart"
	EmoteLaugh = "laugh"
)

// ClientMsg is anything the browser sends to the server.
//
//	{"t":"join","name":"marcus"}
//	{"t":"input","x":1.5,"z":-2.0,"yaw":0.78,"anim":"walk","zoneId":"table3","seatId":"3w"}
//	{"t":"chat","body":"hi!"}
//	{"t":"emote","emote":"wave"}
//	{"t":"host","action":"start","key":"...","rounds":4,"roundSeconds":900,"topics":["Food"]}
//	{"t":"host","action":"next"|"end","key":"..."}
//	{"t":"host","action":"extend","key":"...","seconds":120}
//	{"t":"ai","action":"summon","seatId":"3w","x":-6.05,"z":-2,"yaw":-1.57,"level":"beginner"}
//	{"t":"ai","action":"say","body":"I love hiking"}
//	{"t":"ai","action":"level","level":"advanced"}
//	{"t":"ai","action":"dismiss"}
//	{"t":"dm","to":"ab12","body":"hi!"}
type ClientMsg struct {
	T      string  `json:"t"`
	Name   string  `json:"name"`
	X      float64 `json:"x"`
	Z      float64 `json:"z"`
	Yaw    float64 `json:"yaw"`
	Anim   string  `json:"anim"`
	ZoneID string  `json:"zoneId"`
	SeatID string  `json:"seatId"`
	Body   string  `json:"body"`

	// Status/RaisedHand ride the "input" message like ZoneID/SeatID — continuous
	// state, broadcast on the next snapshot. Emote is its own message: a
	// transient one-shot action, not continuous state (see the Emote consts).
	Status     string `json:"status"`
	RaisedHand bool   `json:"raisedHand"`
	Emote      string `json:"emote"`

	// Host console (language-exchange session control). Every host message
	// carries the shared secret in Key; see internal/game/host.go.
	Action       string   `json:"action"`
	Key          string   `json:"key"`
	Rounds       int      `json:"rounds"`
	RoundSeconds int      `json:"roundSeconds"`
	Topics       []string `json:"topics"`
	Seconds      int      `json:"seconds"`
	// Index is action "feature"'s argument: 1-3 picks which of
	// SessionState.Topics to feature on the wall's big board, 0 clears it.
	Index int `json:"index"`
	// AIHost is action "start"'s switch for the AI host (docs/PLAN.md §8.1):
	// it announces the opening, each round, a reminder, and the closing in
	// room chat, as sender "ai-host".
	AIHost bool `json:"aiHost"`
	// Action "topics" asks the AI for topic cards: Level, Body = an optional
	// theme, Rounds = how many (capped at ai.MaxTopicCards). Answered with
	//	{"t":"hostTopics","lines":["Title | intro | Q | Q", …]}  /  {"t":"hostTopics","error":"…"}
	// The lines go into the host's topics box; nothing starts until "start".

	// AI partner ("ai" messages) reuse Action, plus SeatID/X/Z/Yaw for
	// "summon" (where the partner should sit — the server has no seat map, so
	// the client picks the seat; see internal/game/partner.go) and Body for
	// "say". The owner must be seated to summon one. Level is the learner's
	// English level ("beginner"|"intermediate"|"advanced"), sent with
	// "summon" and with "level" to change it mid-chat.
	Level string `json:"level"`

	// To is a private message's recipient ("dm"); the text rides Body.
	To string `json:"to"`

	// The entrance guide ("guide"): Action "rules" asks for the rules card,
	// "ask" asks a question (in Body). See internal/game/guide.go.
}

// SessionState is the language-exchange session as every client sees it.
// Exactly one of three shapes: idle (all zero), running (Active), or just
// finished (Finished — lingers briefly so late joiners still see the
// wrap-up, then the server flips back to idle).
type SessionState struct {
	Active   bool `json:"active"`
	Finished bool `json:"finished"`
	// Round is 1-based; Rounds is the total for this session.
	Round  int `json:"round"`
	Rounds int `json:"rounds"`
	// RoundEndsAt is unix ms on the SERVER's clock — clients correct for skew
	// using ServerMsg.Now from the same message. RoundMs is the nominal round
	// length (a host extension moves RoundEndsAt but not RoundMs).
	RoundEndsAt int64  `json:"roundEndsAt"`
	RoundMs     int64  `json:"roundMs"`
	Topic       string `json:"topic"`
	// Topics is the host's own topic list (pre-cycling), capped to a handful —
	// for a *fixed* "today's topics" display (the wall TOPIC 1/2/3 boards),
	// separate from Topic's per-round rotation which drives the HUD instead.
	Topics []TopicCard `json:"topics,omitempty"`
	// FeaturedTopic is which of Topics the host has put up on the wall's big
	// board (1-based; 0 means none featured) — see ClientMsg's "feature"
	// host action. Always sent (no omitempty) so 0 is distinguishable from
	// "field absent", since Go's int zero value already means "none".
	FeaturedTopic int `json:"featuredTopic"`
}

// TopicCard is one topic's full content: the short prompt (also used as
// SessionState.Topic for whichever round it's active in), an optional
// article giving conversational context, a handful of follow-up discussion
// questions, and an optional embeddable link (e.g. a YouTube video related
// to the topic — docs/PLAN.md 2026-10-01 feedback, item 2). Article/
// Questions/EmbedURL are empty for a bare custom topic a host typed without
// the "|"-delimited rich-content syntax (see internal/event.parseTopicLine)
// — the wall board's lightbox just shows the title alone in that case.
type TopicCard struct {
	Title     string   `json:"title"`
	Article   string   `json:"article,omitempty"`
	Questions []string `json:"questions,omitempty"`
	EmbedURL  string   `json:"embedUrl,omitempty"`
}

// Feedback is the after-chat report on a learner's AI partner conversation
// (docs/PLAN.md §8.4). Explanations and meanings are in Traditional Chinese.
type Feedback struct {
	Summary     string       `json:"summary"`
	Corrections []Correction `json:"corrections"`
	Phrases     []Gloss      `json:"phrases"`
	Vocabulary  []Gloss      `json:"vocabulary"`
	Tip         string       `json:"tip"`
}

// Correction is one of the learner's sentences, a better version, and why.
type Correction struct {
	Said   string `json:"said"`
	Better string `json:"better"`
	Why    string `json:"why"`
}

// Gloss is an English phrase or word with its meaning.
type Gloss struct {
	Text    string `json:"text"`
	Meaning string `json:"meaning"`
}

// GuideRule is one line of the entrance guide's rules card: Chinese for a
// beginner who needs it, English alongside (and what the guide's AI knows).
type GuideRule struct {
	Icon string `json:"icon"`
	Zh   string `json:"zh"`
	En   string `json:"en"`
}

// PlayerState is one avatar's authoritative state as fanned out to clients.
type PlayerState struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	X          float64 `json:"x"`
	Z          float64 `json:"z"`
	Yaw        float64 `json:"yaw"`
	Anim       string  `json:"anim"`
	Color      string  `json:"color"`
	ZoneID     string  `json:"zoneId,omitempty"`
	SeatID     string  `json:"seatId,omitempty"`
	Status     string  `json:"status,omitempty"`
	RaisedHand bool    `json:"raisedHand,omitempty"`
	// AI marks a summoned AI partner (docs/PLAN.md §8.2) rather than a person.
	AI bool `json:"ai,omitempty"`
	// Owner and Blurb are set on AI partners only: who summoned it, and its
	// persona ("From Canada · likes hiking, jazz") for anyone's profile card.
	Owner string `json:"owner,omitempty"`
	Blurb string `json:"blurb,omitempty"`
}

// ServerMsg is anything the server sends to the browser.
//
//	{"t":"welcome","id":"ab12","tickRate":15,"color":"#0090ff"}
//	{"t":"snapshot","players":[...]}
//	{"t":"leave","id":"ab12"}
//	{"t":"chat","id":"ab12","name":"marcus","body":"hi!","ts":1234567890123}
//	{"t":"emote","id":"ab12","emote":"wave","ts":1234567890123}
//	{"t":"session","session":{...},"now":1234567890123}
//	{"t":"hostResult","ok":true}  /  {"t":"hostResult","error":"wrong host key"}
//
// AI partner messages go to the partner's owner only — the conversation is
// private to them (docs/PLAN.md 2026-12-02, display option A):
//
//	{"t":"aiPartner","id":"cd34","name":"Emma","body":"From Canada · likes hiking, jazz"}
//	{"t":"aiPartner"}                          (the partner is gone — you dismissed it)
//	{"t":"aiPartner","name":"Emma","body":"farewell"|"idle"}
//	                                           (it left on its own: it said goodbye,
//	                                            or you were away from it too long)
//	{"t":"aiPartner","error":"that seat is taken"}
//	{"t":"aiSay","id":"cd34","name":"Emma","body":"Hi! I'm Emma…","ts":1234567890123}
//	{"t":"aiFeedback","feedback":{"summary":"…","corrections":[…],…}}  /  {"t":"aiFeedback","error":"…"}
//	                                           (answer to {"t":"ai","action":"feedback"}: a report on
//	                                            the chat with your current or just-departed partner)
//
// A private message goes to its recipient and is echoed back to its sender
// (id/name = sender, to = recipient); a failed send tells the sender only:
//
//	{"t":"dm","id":"ab12","name":"marcus","to":"ef56","body":"hi!","ts":1234567890123}
//	{"t":"dm","to":"ef56","error":"that person has left"}
//
// The entrance guide answers only whoever asked:
//
//	{"t":"guide","rules":[{"icon":"🪑","zh":"…","en":"…"},…]}
//	{"t":"guide","body":"Click a chair to sit down!","ts":1234567890123}
//	{"t":"guide","error":"the Guide is still answering — wait a moment"}
type ServerMsg struct {
	T        string        `json:"t"`
	ID       string        `json:"id,omitempty"`
	TickRate int           `json:"tickRate,omitempty"`
	Color    string        `json:"color,omitempty"`
	Players  []PlayerState `json:"players,omitempty"`
	Name     string        `json:"name,omitempty"`
	Body     string        `json:"body,omitempty"`
	Ts       int64         `json:"ts,omitempty"`
	Emote    string        `json:"emote,omitempty"`
	// To is a private message's recipient ("dm" only).
	To string `json:"to,omitempty"`

	Session *SessionState `json:"session,omitempty"`
	// Now is the server's unix-ms clock when the message was built, so a client
	// can work out its own offset from it (see SessionState.RoundEndsAt).
	Now int64 `json:"now,omitempty"`
	// OK / Error answer a host command (only the sender gets these). OK is
	// omitted when false — clients treat "no ok" as failure and read Error.
	OK    bool   `json:"ok,omitempty"`
	Error string `json:"error,omitempty"`

	// Rules is the entrance guide's rules card ("guide" only).
	Rules []GuideRule `json:"rules,omitempty"`
	// Feedback is the after-chat report ("aiFeedback" only, to the owner who asked).
	Feedback *Feedback `json:"feedback,omitempty"`
	// Lines are AI-written topic cards in the host console's topic syntax
	// ("hostTopics" only, to the host who asked).
	Lines []string `json:"lines,omitempty"`
}
