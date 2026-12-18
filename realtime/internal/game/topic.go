package game

import (
	"context"
	"log"
	"time"

	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/protocol"
)

// AI partners and the language-exchange session (M4, docs/PLAN.md §8.2): a
// partner always knows the current round's topic (it rides every brain call's
// Setting), and when a round brings a new topic it brings it up on its own,
// the way a person at the table would read the new card out loud.

// currentTopic is the running round's topic, or "" when no session runs. It
// takes the session's own lock, so call it without holding r.mu.
func (r *Room) currentTopic() string {
	st := r.session.Snapshot()
	if !st.Active {
		return ""
	}
	return st.Topic
}

// noteSession is told every session state the room broadcasts; when the
// running topic changes (a session starts, or a round moves on to a new
// topic) every partner raises it.
func (r *Room) noteSession(st protocol.SessionState) {
	topic := ""
	if st.Active {
		topic = st.Topic
	}
	r.topicMu.Lock()
	changed := topic != r.lastTopic
	r.lastTopic = topic
	r.topicMu.Unlock()
	if !changed || topic == "" {
		return
	}
	r.mu.RLock()
	ps := make([]*partner, 0, len(r.partners))
	for _, p := range r.partners {
		ps = append(ps, p)
	}
	r.mu.RUnlock()
	for _, p := range ps {
		r.raiseTopic(p, topic)
	}
}

// raiseTopic has p bring up topic, unless it's mid-answer or saying goodbye —
// then it just picks the topic up from its Setting on its next line.
func (r *Room) raiseTopic(p *partner, topic string) {
	p.mu.Lock()
	if p.busy || p.leaving {
		p.mu.Unlock()
		return
	}
	p.busy = true
	// The cue goes to the brain but never into history: nobody said it.
	history := append(append([]ai.Turn(nil), p.history...), ai.Turn{Speaker: ai.SpeakerCue, Text: ai.TopicCue(topic)})
	setting := r.setting(p)
	setting.Topic = topic // the snapshot we were handed, even if a tick moved on
	p.mu.Unlock()

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), r.brainTimeout)
		defer cancel()
		started := time.Now()
		reply, err := r.brain.Reply(ctx, p.persona, setting, history)
		reply, _ = ai.SplitFarewell(reply) // a new topic is no goodbye
		p.mu.Lock()
		p.busy = false
		if err == nil && reply != "" {
			p.remember(ai.SpeakerPartner, reply)
		}
		p.mu.Unlock()
		if err != nil {
			// Unprompted, so the owner isn't told: they asked nothing.
			log.Printf("ai partner %s new topic: %v", p.state.ID, err)
			return
		}
		if reply == "" {
			return
		}
		log.Printf("ai partner %s raised the new topic in %s", p.state.ID, time.Since(started).Round(time.Millisecond))
		r.sendForPartner(p, partnerSays(p, reply))
	}()
}
