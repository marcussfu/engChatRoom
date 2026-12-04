// Package ai holds the conversation side of the summonable AI partner
// (docs/PLAN.md §8.2): who the partner is (Persona) and what it says (Brain).
// Its presence in the world — seat, position, leaving — is owned by
// internal/game, which treats a partner as a server-side player entity.
package ai

import (
	"fmt"
	"math/rand"
	"strings"
)

// Persona is one partner's randomly generated identity. It is fixed for the
// partner's lifetime and (from M2 on) feeds the LLM's system prompt.
type Persona struct {
	Name      string
	Country   string
	Interests []string
}

// Blurb is the one-line introduction shown in the owner's chat panel.
func (p Persona) Blurb() string {
	return fmt.Sprintf("From %s · likes %s", p.Country, strings.Join(p.Interests, ", "))
}

var (
	personaNames = []string{
		"Emma", "Liam", "Olivia", "Noah", "Ava", "Lucas", "Mia", "Ethan",
		"Chloe", "Jack", "Grace", "Leo", "Ruby", "Oscar", "Zoe", "Sam",
	}
	personaCountries = []string{
		"Canada", "the UK", "Australia", "New Zealand", "Ireland",
		"the United States", "South Africa", "Scotland",
	}
	personaInterests = []string{
		"hiking", "cooking", "photography", "board games", "travel",
		"jazz", "football", "gardening", "films", "coffee", "cycling",
		"reading", "baking", "camping", "music festivals", "video games",
	}
)

// personaInterestCount is how many interests each persona gets — enough to
// give a conversation somewhere to go, few enough to stay a one-liner.
const personaInterestCount = 2

// RandomPersona draws a persona from rng. Pass a seeded *rand.Rand for
// deterministic tests.
func RandomPersona(rng *rand.Rand) Persona {
	idx := rng.Perm(len(personaInterests))[:personaInterestCount]
	interests := make([]string, len(idx))
	for i, j := range idx {
		interests[i] = personaInterests[j]
	}
	return Persona{
		Name:      personaNames[rng.Intn(len(personaNames))],
		Country:   personaCountries[rng.Intn(len(personaCountries))],
		Interests: interests,
	}
}
