package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// The after-chat feedback report (docs/PLAN.md §8.4): when a learner asks,
// the conversation with their AI partner is read back by a "teacher" prompt
// that returns structured JSON — what they did well, sentences to fix, useful
// phrases from the chat, and words worth learning (with Traditional Chinese
// glosses for the learner). Only the learner's own lines are corrected; the
// partner's are there for context.

// Feedback is one report. Every list may be empty (a learner with nothing to
// fix gets no corrections, not invented ones).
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

// Gloss is an English phrase or word with its meaning in Traditional Chinese.
type Gloss struct {
	Text    string `json:"text"`
	Meaning string `json:"meaning"`
}

const (
	maxCorrections = 6
	maxPhrases     = 4
	maxVocabulary  = 6
	// feedbackTokens leaves room for a full report plus a thinking model's reasoning.
	feedbackTokens = 1800
	fbShort        = 200 // a gloss, a "why", a phrase
	fbLong         = 400 // a sentence, the summary, the tip
)

var (
	// ErrNothingToReview means the learner hasn't said enough to review.
	ErrNothingToReview = errors.New("the learner hasn't said anything yet")
	// ErrBadFeedback means the model's answer wasn't a usable report.
	ErrBadFeedback = errors.New("the AI's feedback couldn't be read")
)

const feedbackSystemPrompt = `You are a kind, encouraging English teacher. A learner just practiced English by chatting with a conversation partner. Review ONLY the learner's lines (marked "Learner:"); the partner's lines are context.

The learner's level: %s

Answer with ONE JSON object and nothing else, in exactly this shape:
{
  "summary": "2 short sentences in simple English: what they did well and one thing to work on",
  "corrections": [{"said": "the learner's sentence, copied exactly", "better": "a natural, correct version", "why": "a short reason, in Traditional Chinese (繁體中文)"}],
  "phrases": [{"text": "a useful English phrase for this kind of conversation", "meaning": "its meaning in Traditional Chinese"}],
  "vocabulary": [{"text": "a useful word from or for this conversation", "meaning": "its meaning in Traditional Chinese"}],
  "tip": "one practical tip for next time, in Traditional Chinese"
}

Rules:
- corrections: up to %d, only for real mistakes or clearly unnatural English. Copy "said" exactly from the learner. If a sentence is already fine, don't include it. If there are no mistakes, use an empty list.
- phrases: up to %d. vocabulary: up to %d. Pick ones that fit the learner's level.
- Be warm and specific. Never invent things the learner didn't say.`

func feedbackLevelGuide(l Level) string {
	switch l {
	case LevelBeginner:
		return "beginner (CEFR A1-A2). Focus on the most important mistakes only, and keep every English explanation very simple."
	case LevelAdvanced:
		return "advanced (CEFR C1). Also point out phrasing that is correct but could sound more natural or precise."
	default:
		return "intermediate (CEFR B1-B2). Focus on grammar mistakes and more natural ways to say things."
	}
}

// FeedbackMessages is the prompt for reviewing history (partner turns stay
// for context; cues — stage directions — are left out).
func FeedbackMessages(level Level, history []Turn) []Message {
	var b strings.Builder
	for _, t := range history {
		switch t.Speaker {
		case SpeakerUser:
			b.WriteString("Learner: ")
		case SpeakerPartner:
			b.WriteString("Partner: ")
		default:
			continue
		}
		b.WriteString(t.Text)
		b.WriteString("\n")
	}
	return []Message{
		{Role: RoleSystem, Content: fmt.Sprintf(feedbackSystemPrompt, feedbackLevelGuide(level), maxCorrections, maxPhrases, maxVocabulary)},
		{Role: RoleUser, Content: "Here is the conversation:\n\n" + b.String()},
	}
}

// WriteFeedback asks w to review history and returns the cleaned report.
func WriteFeedback(ctx context.Context, w Writer, level Level, history []Turn) (Feedback, error) {
	if w == nil {
		return Feedback{}, ErrNoWriter
	}
	said := 0
	for _, t := range history {
		if t.Speaker == SpeakerUser && strings.TrimSpace(t.Text) != "" {
			said++
		}
	}
	if said == 0 {
		return Feedback{}, ErrNothingToReview
	}
	ctx = WithJSON(WithLongOutput(ctx, feedbackTokens))
	text, err := w.Complete(ctx, FeedbackMessages(level, history))
	if err != nil {
		return Feedback{}, err
	}
	return ParseFeedback(text, history)
}

// ParseFeedback reads a model's JSON report (tolerating a code fence or text
// around the object), trims and caps everything, and drops entries that say
// nothing: empty ones, and corrections whose "better" is just "said" again.
// A correction of a sentence the learner never said is kept only if it's
// close to one they did (models sometimes fix the punctuation while copying).
func ParseFeedback(text string, history []Turn) (Feedback, error) {
	start, end := strings.Index(text, "{"), strings.LastIndex(text, "}")
	if start < 0 || end <= start {
		return Feedback{}, ErrBadFeedback
	}
	var f Feedback
	if err := json.Unmarshal([]byte(text[start:end+1]), &f); err != nil {
		return Feedback{}, fmt.Errorf("%w: %v", ErrBadFeedback, err)
	}

	var learner []string
	for _, t := range history {
		if t.Speaker == SpeakerUser {
			learner = append(learner, normalize(t.Text))
		}
	}
	out := Feedback{Summary: clean(f.Summary, fbLong), Tip: clean(f.Tip, fbLong)}
	for _, c := range f.Corrections {
		c = Correction{Said: clean(c.Said, fbLong), Better: clean(c.Better, fbLong), Why: clean(c.Why, fbShort)}
		if c.Said == "" || c.Better == "" || normalize(c.Said) == normalize(c.Better) || !saidByLearner(c.Said, learner) {
			continue
		}
		if len(out.Corrections) < maxCorrections {
			out.Corrections = append(out.Corrections, c)
		}
	}
	out.Phrases = cleanGlosses(f.Phrases, maxPhrases)
	out.Vocabulary = cleanGlosses(f.Vocabulary, maxVocabulary)
	if out.Summary == "" && len(out.Corrections) == 0 && len(out.Phrases) == 0 && len(out.Vocabulary) == 0 {
		return Feedback{}, ErrBadFeedback
	}
	return out, nil
}

func cleanGlosses(in []Gloss, n int) []Gloss {
	var out []Gloss
	seen := map[string]bool{}
	for _, g := range in {
		g = Gloss{Text: clean(g.Text, fbShort), Meaning: clean(g.Meaning, fbShort)}
		if g.Text == "" || g.Meaning == "" || seen[strings.ToLower(g.Text)] {
			continue
		}
		seen[strings.ToLower(g.Text)] = true
		if out = append(out, g); len(out) == n {
			break
		}
	}
	return out
}

// templateEcho catches a value copied from the prompt's JSON shape instead
// of written (small models do this): it then counts as empty.
var templateEcho = []string{"in traditional chinese", "its meaning", "one practical tip", "2 short sentences", "a short reason", "copied exactly", "a natural, correct version", "a useful english phrase", "a useful word"}

// clean trims and caps s, and blanks it if it's an echo of the template.
func clean(s string, n int) string {
	s = strings.TrimSpace(s)
	low := strings.ToLower(s)
	for _, e := range templateEcho {
		if strings.Contains(low, e) {
			return ""
		}
	}
	return clamp(s, n)
}

// normalize lowercases and keeps only letters, digits and single spaces, so
// "I go to school yesterday." matches "i go to school yesterday".
func normalize(s string) string {
	var b strings.Builder
	space := false
	for _, r := range strings.ToLower(s) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r > 127:
			if space && b.Len() > 0 {
				b.WriteByte(' ')
			}
			space = false
			b.WriteRune(r)
		default:
			space = true
		}
	}
	return b.String()
}

// saidByLearner: the (normalized) sentence appears within one of the
// learner's (normalized) lines — a line can hold several sentences.
func saidByLearner(said string, learner []string) bool {
	n := normalize(said)
	if n == "" {
		return false
	}
	for _, l := range learner {
		if strings.Contains(l, n) {
			return true
		}
	}
	return false
}
