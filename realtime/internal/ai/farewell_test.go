package ai

import "testing"

func TestSplitFarewell(t *testing.T) {
	cases := []struct {
		in   string
		want string
		bye  bool
	}{
		{"Bye! Nice talking to you. [BYE]", "Bye! Nice talking to you.", true},
		{"See you! [ bye ]", "See you!", true},
		{"[BYE] Take care.", "Take care.", true},
		{"What else do you like?", "What else do you like?", false},
	}
	for _, c := range cases {
		got, bye := SplitFarewell(c.in)
		if got != c.want || bye != c.bye {
			t.Errorf("SplitFarewell(%q) = %q, %v; want %q, %v", c.in, got, bye, c.want, c.bye)
		}
	}
}

func TestSoundsLikeGoodbye(t *testing.T) {
	yes := []string{
		"bye", "Goodbye!", "ok bye bye", "I gotta go", "I have to go now, sorry",
		"see you later", "See you!", "talk to you later", "good night", "我先走了，再見",
	}
	no := []string{
		"Nice to see you", "Maybe later we can play", "I'm off work today",
		"I want to go hiking", "Do you have to go to work?", "hello",
	}
	for _, s := range yes {
		if !SoundsLikeGoodbye(s) {
			t.Errorf("SoundsLikeGoodbye(%q) = false, want true", s)
		}
	}
	for _, s := range no {
		if SoundsLikeGoodbye(s) {
			t.Errorf("SoundsLikeGoodbye(%q) = true, want false", s)
		}
	}
}
