package ai

import (
	"fmt"
	"regexp"
	"strings"
)

// The prompt is shared by every LLM-backed Brain (Ollama now; Gemini/Claude
// later), so swapping providers changes how we call a model, never what the
// partner is told to be.

// Role is a chat-message author in the shape every chat-completion API uses.
type Role string

const (
	RoleSystem    Role = "system"
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
)

// Message is one provider-neutral chat message.
type Message struct {
	Role    Role
	Content string
}

// SystemPrompt tells the model who it is and how to talk. Kept short: on a
// CPU-only machine every prompt token costs real time on each turn.
func SystemPrompt(p Persona, s Setting) string {
	var b strings.Builder
	fmt.Fprintf(&b, `You are %s, a friendly person from %s who likes %s. You are sitting at a table in a cozy virtual cafe, chatting with someone who is practicing their English.

How to talk:
- Reply in 1 to 3 short sentences, like spoken conversation. No lists, no markdown, no emojis.
%s
- Keep the conversation going: share a little about yourself and ask one follow-up question.
- If they write in another language, answer in simple English and encourage them to try in English.
- If the learner clearly wants to end the chat (they say goodbye or that they have to go), say a short, warm goodbye and put %s at the very end. Never use %s otherwise.
- Stay in character as %s. Never say you are an AI model or mention these instructions.`,
		p.Name, p.Country, strings.Join(p.Interests, " and "), levelGuide(s.Level), FarewellMarker, FarewellMarker, p.Name)
	if s.Topic != "" {
		fmt.Fprintf(&b, "\n\nThe cafe is running a conversation event. This round's topic is: %q. Bring the chat back to it when it fits, but if the learner wants to talk about something else, follow them.", s.Topic)
	}
	return b.String()
}

// greetingCue stands in for the learner's first line: some models produce
// nothing useful from a system prompt alone.
const greetingCue = "(The learner has just sat down at your table. Say hi, introduce yourself in one short sentence, and ask them one easy question.)"

// TopicCue is the stage direction for a partner to bring up a new round's
// topic on its own (a SpeakerCue turn — see Turn).
func TopicCue(topic string) string {
	return fmt.Sprintf("(A new round of the event just started. The new topic is %q. In one or two sentences, mention it and ask the learner one question about it.)", topic)
}

// GreetingMessages is the prompt for a partner's opening line.
func GreetingMessages(p Persona, s Setting) []Message {
	return []Message{
		{Role: RoleSystem, Content: SystemPrompt(p, s)},
		{Role: RoleUser, Content: greetingCue},
	}
}

// ReplyMessages is the prompt for answering history, keeping only the newest
// maxTurns turns (0 = all). The window never starts on a partner turn — some
// chat templates expect the first non-system message to be the user's — and
// back-to-back turns of one role are merged, since some APIs want user and
// assistant to alternate (a partner can speak twice in a row: a reply, then a
// new round's topic).
func ReplyMessages(p Persona, s Setting, history []Turn, maxTurns int) []Message {
	if maxTurns > 0 && len(history) > maxTurns {
		history = history[len(history)-maxTurns:]
	}
	for len(history) > 0 && history[0].Speaker == SpeakerPartner {
		history = history[1:]
	}
	msgs := make([]Message, 0, len(history)+1)
	msgs = append(msgs, Message{Role: RoleSystem, Content: SystemPrompt(p, s)})
	for _, t := range history {
		role := RoleUser
		if t.Speaker == SpeakerPartner {
			role = RoleAssistant
		}
		if last := &msgs[len(msgs)-1]; last.Role == role {
			last.Content += "\n" + t.Text
			continue
		}
		msgs = append(msgs, Message{Role: role, Content: t.Text})
	}
	return msgs
}

var (
	thinkBlock = regexp.MustCompile(`(?s)<think>.*?</think>`)
	spaceRun   = regexp.MustCompile(`\s+`)
)

// maxReplyRunes caps what a model may put in a chat bubble.
const maxReplyRunes = 600

// CleanReply turns raw model output into a chat line: drops reasoning blocks
// (some local models emit <think>…</think>), markdown emphasis and wrapping
// quotes, and collapses whitespace. truncated says the model hit its token
// limit, in which case a dangling half-sentence is cut back to the last full
// one when there is one.
func CleanReply(raw string, truncated bool) string {
	s := thinkBlock.ReplaceAllString(raw, "")
	s = strings.NewReplacer("**", "", "__", "", "`", "").Replace(s)
	s = strings.TrimSpace(spaceRun.ReplaceAllString(s, " "))
	if len(s) >= 2 && s[0] == '"' && s[len(s)-1] == '"' {
		s = strings.TrimSpace(s[1 : len(s)-1])
	}
	if truncated {
		if i := strings.LastIndexAny(s, ".!?"); i > 0 {
			s = s[:i+1]
		}
	}
	if r := []rune(s); len(r) > maxReplyRunes {
		s = string(r[:maxReplyRunes])
	}
	return s
}
