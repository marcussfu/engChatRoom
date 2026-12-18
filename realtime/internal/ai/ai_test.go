package ai

import (
	"context"
	"math/rand"
	"strings"
	"testing"
)

func TestRandomPersonaIsDeterministicPerSeed(t *testing.T) {
	a := RandomPersona(rand.New(rand.NewSource(42)))
	b := RandomPersona(rand.New(rand.NewSource(42)))
	if a.Name != b.Name || a.Country != b.Country || strings.Join(a.Interests, ",") != strings.Join(b.Interests, ",") {
		t.Fatalf("same seed gave different personas: %+v vs %+v", a, b)
	}
}

func TestRandomPersonaShape(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	for i := 0; i < 50; i++ {
		p := RandomPersona(rng)
		if p.Name == "" || p.Country == "" {
			t.Fatalf("persona missing name/country: %+v", p)
		}
		if len(p.Interests) != personaInterestCount {
			t.Fatalf("interests = %v, want %d of them", p.Interests, personaInterestCount)
		}
		if p.Interests[0] == p.Interests[1] {
			t.Fatalf("duplicate interest: %v", p.Interests)
		}
	}
}

func TestEchoBrain(t *testing.T) {
	ctx := context.Background()
	p := Persona{Name: "Emma", Country: "Canada"}

	greet, err := EchoBrain{}.Greeting(ctx, p, Setting{})
	if err != nil || !strings.Contains(greet, "Emma") {
		t.Fatalf("Greeting = %q, %v; want it to introduce Emma", greet, err)
	}

	reply, err := EchoBrain{}.Reply(ctx, p, Setting{}, []Turn{
		{Speaker: SpeakerPartner, Text: greet},
		{Speaker: SpeakerUser, Text: "I love hiking"},
	})
	if err != nil || !strings.Contains(reply, "I love hiking") {
		t.Fatalf("Reply = %q, %v; want it to echo the user", reply, err)
	}
}
