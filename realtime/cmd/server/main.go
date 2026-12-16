// Command server is the Phase 0 realtime backend: one hard-coded room, a
// WebSocket endpoint, and a fixed-tick authoritative snapshot broadcast.
package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/joho/godotenv"
	"github.com/marcussfu/engchatroom/realtime/internal/ai"
	"github.com/marcussfu/engchatroom/realtime/internal/game"
	"github.com/marcussfu/engchatroom/realtime/internal/livekit"
	"github.com/marcussfu/engchatroom/realtime/internal/store"
)

func main() {
	// Optional: fill in LIVEKIT_* from realtime/.env for local dev (see
	// .env.example). Real environment variables always win — Load() never
	// overrides a var that's already set — so this is a no-op in CI/prod.
	if err := godotenv.Load(); err != nil && !os.IsNotExist(err) {
		log.Printf(".env: %v", err)
	}

	addr := envOr("ADDR", ":8787")
	tickRate := envIntOr("TICK_RATE", 15)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	room := game.NewRoom(tickRate)

	// Chat persistence is optional: no DATABASE_URL (or a Postgres that's
	// unreachable) just means chat still works live but history doesn't
	// survive a restart or reach a client that joins later — see
	// game.ChatStore's doc comment.
	if dsn := os.Getenv("DATABASE_URL"); dsn != "" {
		if st, err := store.Open(ctx, dsn); err != nil {
			log.Printf("postgres: %v — chat history disabled", err)
		} else if err := st.Migrate(ctx); err != nil {
			log.Printf("postgres migrate: %v — chat history disabled", err)
			st.Close()
		} else {
			defer st.Close()
			room.SetChatStore(st)
			log.Println("chat persistence enabled (Postgres)")
		}
	} else {
		log.Println("DATABASE_URL not set — chat history is in-memory only for this run")
	}

	// The host console (start/next/extend/end a language-exchange session)
	// needs a shared secret — there are no accounts yet to hang a "host" role
	// on. Unset means nobody can host, which is the safe default for a public
	// deployment.
	if key := os.Getenv("HOST_KEY"); key != "" {
		room.SetHostKey(key)
		log.Println("host controls enabled (HOST_KEY set)")
	} else {
		log.Println("HOST_KEY not set — the host console is disabled")
	}

	brain, brainTimeout, brainDesc := brainFromEnv()
	room.SetBrain(brain, brainTimeout)
	log.Printf("AI partner brain: %s", brainDesc)

	go room.Run(ctx)

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", room.ServeWS)
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	// /token is always routed — see TokenHandler's doc comment for why an
	// unconfigured server still needs the route to exist (CORS on the
	// preflight, specifically).
	lkCfg, lkOK := livekit.ConfigFromEnv()
	mux.HandleFunc("/token", livekit.TokenHandler(lkCfg, lkOK))
	if lkOK {
		log.Println("LiveKit token endpoint enabled at /token")
	} else {
		log.Println("LIVEKIT_URL/LIVEKIT_API_KEY/LIVEKIT_API_SECRET not set — /token will respond 503")
	}

	srv := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	log.Printf("realtime server listening on %s (tick %d Hz)", addr, tickRate)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server: %v", err)
	}
	log.Println("shut down cleanly")
}

// brainFromEnv picks the AI partners' brain from AI_BRAIN (docs/PLAN.md §8).
// Unset or unknown falls back to the echo brain, so a fresh checkout runs
// with no model and no key.
func brainFromEnv() (ai.Brain, time.Duration, string) {
	timeout := time.Duration(envIntOr("AI_TIMEOUT_SEC", 0)) * time.Second
	switch v := os.Getenv("AI_BRAIN"); v {
	case "ollama":
		b := &ai.OllamaBrain{
			BaseURL:   envOr("OLLAMA_URL", "http://localhost:11434"),
			Model:     envOr("OLLAMA_MODEL", "llama3.2:1b"),
			MaxTokens: envIntOr("OLLAMA_MAX_TOKENS", 0),
		}
		if timeout == 0 {
			// CPU-only machines: the first call also loads the model.
			timeout = 120 * time.Second
		}
		return b, timeout, "ollama " + b.Model + " at " + b.BaseURL
	case "", "echo":
		return ai.EchoBrain{}, timeout, "echo (set AI_BRAIN=ollama for a real model)"
	default:
		log.Printf("AI_BRAIN=%q is not known — using echo", v)
		return ai.EchoBrain{}, timeout, "echo"
	}
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func envIntOr(key string, def int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return def
}
