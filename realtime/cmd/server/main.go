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
	"strings"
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
	// Cloud hosts (Fly.io, Render, …) say which port to listen on via PORT.
	if port := os.Getenv("PORT"); port != "" && os.Getenv("ADDR") == "" {
		addr = ":" + port
	}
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

	// STATIC_DIR (the deployed image sets it) makes this server also serve
	// the built web app (web/dist), so the whole site is one origin: the page,
	// /ws and /token. Then only pages from this site may open a WebSocket.
	// Unset (local dev) the Vite dev server serves the page on another port,
	// so any origin is allowed.
	staticDir := os.Getenv("STATIC_DIR")
	room.SetSameOriginOnly(staticDir != "")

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

	if staticDir != "" {
		mux.Handle("/", staticHandler(staticDir))
		log.Printf("serving the web app from %s", staticDir)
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

// brainFromEnv picks the AI partners' brain from AI_BRAIN (docs/PLAN.md §8),
// optionally backed by AI_FALLBACK (e.g. gemini, falling back to ollama when
// the free quota runs out). Unset or unusable falls back to the echo brain,
// so a fresh checkout runs with no model and no key. AI_TIMEOUT_SEC, if set,
// overrides the per-call cap.
func brainFromEnv() (ai.Brain, time.Duration, string) {
	primaryName := os.Getenv("AI_BRAIN")
	brain, timeout, desc, ok := namedBrain(primaryName)
	if !ok {
		primaryName = "echo"
	}

	if fbName := os.Getenv("AI_FALLBACK"); fbName != "" && fbName != primaryName && primaryName != "echo" {
		if fb, fbTimeout, fbDesc, fbOK := namedBrain(fbName); fbOK {
			// Primary gets its usual cap; the overall call allows that plus
			// the fallback's whole cap, so a slow primary can't starve it.
			brain = &ai.FallbackBrain{
				Primary: brain, Secondary: fb,
				PrimaryTimeout: timeout,
				PrimaryName:    primaryName, SecondaryName: fbName,
			}
			timeout += fbTimeout
			desc += ", falling back to " + fbDesc
		} else {
			log.Printf("AI_FALLBACK=%q is not usable — no fallback", fbName)
		}
	}

	if override := time.Duration(envIntOr("AI_TIMEOUT_SEC", 0)) * time.Second; override > 0 {
		timeout = override
	}
	return brain, timeout, desc
}

// namedBrain builds one brain by name with its default per-call timeout. ok
// is false when the name is unknown or its configuration is missing, in
// which case the echo brain is returned.
func namedBrain(name string) (b ai.Brain, timeout time.Duration, desc string, ok bool) {
	switch name {
	case "ollama":
		ob := &ai.OllamaBrain{
			BaseURL:   envOr("OLLAMA_URL", "http://localhost:11434"),
			Model:     envOr("OLLAMA_MODEL", "llama3.2:1b"),
			MaxTokens: envIntOr("OLLAMA_MAX_TOKENS", 0),
		}
		// CPU-only machines: the first call also loads the model.
		return ob, 120 * time.Second, "ollama " + ob.Model + " at " + ob.BaseURL, true
	case "gemini":
		key := os.Getenv("GEMINI_API_KEY")
		if key == "" {
			log.Println("gemini brain needs GEMINI_API_KEY")
			break
		}
		gb := &ai.GeminiBrain{
			APIKey:        key,
			Model:         envOr("GEMINI_MODEL", "gemini-3.5-flash-lite"),
			ThinkingLevel: os.Getenv("GEMINI_THINKING_LEVEL"),
			MaxTokens:     envIntOr("GEMINI_MAX_TOKENS", 0),
		}
		return gb, 30 * time.Second, "gemini " + gb.Model + " (free tier: Google may use these chats to improve its products)", true
	case "", "echo":
		return ai.EchoBrain{}, 15 * time.Second, "echo (set AI_BRAIN=ollama or gemini for a real model)", name == "echo"
	default:
		log.Printf("AI brain %q is not known", name)
	}
	return ai.EchoBrain{}, 15 * time.Second, "echo", false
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

// staticHandler serves the built web app. index.html is never cached (so a
// new deploy shows up on reload); Vite's hashed files under /assets are
// cached for good.
func staticHandler(dir string) http.Handler {
	files := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})
}
