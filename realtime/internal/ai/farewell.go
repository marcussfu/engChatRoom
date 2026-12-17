package ai

import (
	"regexp"
	"strings"
)

// Ending a conversation (docs/PLAN.md §8.2 leave rules, M3). Any one signal
// is enough:
//
//   - the model's own judgement: the system prompt asks it to end its
//     goodbye with FarewellMarker, which catches indirect endings ("I should
//     get back to work") that no keyword list would;
//   - a keyword check on the learner's line, and on the partner's reply —
//     small local models often forget the marker but still say "goodbye"
//     (seen with llama3.2:1b, 2026-12-17).

// FarewellMarker is what the model appends to a goodbye.
const FarewellMarker = "[BYE]"

var markerRe = regexp.MustCompile(`(?i)\[\s*bye\s*\]`)

// SplitFarewell removes the marker from a model reply and reports whether
// it was there.
func SplitFarewell(reply string) (string, bool) {
	if !markerRe.MatchString(reply) {
		return reply, false
	}
	return strings.TrimSpace(markerRe.ReplaceAllString(reply, "")), true
}

// Deliberately narrow: a false "goodbye" makes the partner walk off in the
// middle of a chat, which is worse than missing one (the model's marker and
// the 👋 button cover the rest). "see you" only counts with a time word or
// on its own — "nice to see you" is a greeting.
var goodbyeRe = regexp.MustCompile(`(?i)\b(good ?bye|bye(-bye)?|got(ta| to) go|(have|need) to go now|i (have|need) to go|see (you|ya) (later|soon|next time|tomorrow|around)|talk (to you )?later|catch you later|good ?night)\b|^\s*see (you|ya)\W*$`)

// goodbyeZH covers learners who slip into Chinese to say goodbye.
var goodbyeZH = []string{"再見", "掰掰", "拜拜", "先走了", "下次聊"}

// SoundsLikeGoodbye reports whether the learner's line clearly ends the
// conversation.
func SoundsLikeGoodbye(line string) bool {
	if goodbyeRe.MatchString(line) {
		return true
	}
	for _, w := range goodbyeZH {
		if strings.Contains(line, w) {
			return true
		}
	}
	return false
}
