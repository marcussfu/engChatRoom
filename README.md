# engChatRoom

*[繁體中文](README.zh-TW.md)*

A 3D virtual cafe for English-speaking practice, in the style of **SpotVirtual**. Users control
an avatar walking around a 3D cafe; walking into a "conversation zone" or near another avatar
automatically opens voice/video, simulating real language-exchange practice.

- **Frontend** `web/` — Vite + React + TypeScript + Babylon.js 8
- **Realtime server** `realtime/` — Go (`coder/websocket`), authoritative transform broadcast
- **Media** — LiveKit Cloud (since Phase 1)
- Full design notes and progress log: [`docs/PLAN.md`](docs/PLAN.md) (a living document, in Chinese).

Current status: **Phase 0 and Phase 1 are complete; Phase 2 (productization + language-exchange
session mode + early-stage AI) is well underway** — see the Roadmap below and `docs/PLAN.md` for
details.

---

## Requirements

| Tool | Version |
|---|---|
| Node.js | ≥ 20 (22 used for development) |
| pnpm | 9.12.3 (`corepack enable` is enough) |
| Go | ≥ 1.21 |

## First-time setup

```bash
pnpm install
```

Go dependencies download automatically on the first `go run` / `go test`.

## Running locally

Open two terminals:

```bash
# Terminal 1 — realtime server (default :8787)
cd realtime
go run ./cmd/server
```

```bash
# Terminal 2 — frontend dev server (default :5173, picks another port automatically if taken)
pnpm dev
```

Open `http://localhost:5173` in a browser. **Open two tabs** to see each other's avatars.

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `ADDR` | `:8787` | realtime server listen address |
| `TICK_RATE` | `15` | snapshot broadcasts per second |
| `VITE_REALTIME_URL` | `ws://localhost:8787/ws` | WebSocket URL the frontend connects to (put it in `web/.env.local`) |

### LiveKit (voice/video, Phase 1)

1. Create a project at [cloud.livekit.io](https://cloud.livekit.io) and get the Websocket URL + API
   Key + API Secret.
2. `cp realtime/.env.example realtime/.env` and fill in those three values (`.env` is gitignored,
   never committed).
3. If the realtime server prints `LiveKit token endpoint enabled at /token`, it's wired up; without
   those env vars the server still runs fine, just with `/token` disabled (the startup message
   explains this).

### Language-exchange session mode (host)

The cafe's core activity: a host starts a session split into N rounds, each with a timer and a
topic. **At the end of each round, people sitting in black chairs are prompted that they can move
to the next table** (wrapping from the last table back to table 1; the table count follows
whatever the scene is actually configured with, it isn't hardcoded) to meet someone new — but
it's **only a prompt, never a forced move**; whether and when to move is entirely up to each
participant (they walk over and click a chair themselves). People in white chairs are unaffected.

1. Add a line to `realtime/.env`: `HOST_KEY=some string only you know` (without it, nobody can
   become host), then restart the server.
2. In the browser, **🎓 Host** in the bottom bar → enter that same key → set the round count, minutes
   per round, and topics (one per line; leave blank to use the built-in topics; if there are fewer
   topics than rounds they repeat) → **▶ Start session**. The key is only ever stored in your own
   browser's localStorage.
   Each topic line supports three formats:
   - Type a sentence that **exactly matches** a built-in topic (case-insensitive) → its built-in
     article and 4 follow-up questions are pulled in automatically.
   - Type anything else → used as a custom title with no article/questions.
   - Build a line yourself with `|` → `title | article | link (optional) | question | question…`
     (up to 5 questions), fully custom content; a segment starting with `http://` or `https://` is
     treated as an embeddable link (e.g. a YouTube video) and doesn't count as a question — the
     lightbox embeds it via iframe, though most non-YouTube sites refuse to be embedded for
     security reasons, so display isn't guaranteed.
3. During a session, the top of the screen shows "Round N / M · countdown · topic"; whenever a
   round advances, people sitting in black chairs see a "you can move to table N" notice (entirely
   their own call). The host can **⏭ next round / +1, +5 minutes / ⏹ end session**, and can also
   use **Feature on big screen** to pick one of the TOPIC cards to show on the big screen on the
   north wall (see point 5 below); "Clear" cancels it.
4. Anyone who joins mid-session sees the current progress too (the countdown is driven by server
   time, unaffected by each person's own clock).
5. Besides the HUD at the top, the cafe has a few physical boards: four on the west wall (the short
   wall) — **blackboards 1/2/3** are thumbnails of the host's first three topics (they don't change
   with the round), **blackboard 4** is a pure countdown timer (shows `00:00` when no session is
   running); the north wall has a **big screen** in the middle, where the host can put the content
   of any of blackboards 1/2/3 as the room's current focal topic. If that topic has an embedded
   link (a YouTube video or an embeddable page), it plays/displays directly on the big screen;
   most non-YouTube sites refuse to be embedded, in which case only the "🔍 Content" text view is
   available. All four small boards and the big screen **are clickable**, opening an enlarged
   lightbox.
6. **🎙 AI host** (the "AI 主持人" checkbox in the host panel, on by default): the room itself
   announces, in English, the opening (number of rounds + the first topic), each new round (the
   topic + "black chairs may move to the next table"), a reminder 2 minutes before a round ends
   (only for rounds of 5 minutes or more), and a thank-you at the end. Each line goes into room
   chat as **AI Host** and shows as a caption above the bottom bar. The lines are written by the
   same brain as the AI partners (Gemini → Ollama fallback); if the brain fails or takes longer
   than 20 s, a built-in template is said instead, so the room always hears the announcement.
   With `AI_BRAIN=echo` it's always the template.
7. **✨ AI topics**: under the topics box, pick a level (初級/中級/高級), optionally type a theme
   ("travel", "school life"…), and press **✨ AI 產生 N 個話題** (N = the number of rounds, at most
   8). The AI writes that many cards — title, a short intro, and 4 questions — in the box's own
   `title | intro | question | …` format, added below whatever you've already typed, so you can edit
   or delete lines before starting. Needs the host key and an LLM brain (not `AI_BRAIN=echo`).
   Gemini writes good cards in a few seconds; the small local model (llama3.2:1b) is much weaker
   (often no proper intro, sometimes nothing usable — then just try again).

Until there's an account system, being "host" just means "knowing the `HOST_KEY`"; the same
connection gets locked out after 5 wrong guesses and has to refresh to try again.

### Status / Emotes / Raise hand

Everything is in the bottom bar, needing no LiveKit or setup at all:

- **Status** (click your avatar circle at the right end of the bar): 🟢 Free to chat / 📅 In a meeting / 🍔 Eating / 🎯 Focused — others see the
  matching icon above your head ("Free to chat" is the default and isn't shown specially, so the
  room isn't cluttered with icons over everyone's head).
- **😊 emotes** (👋👏❤️😂): click one and your avatar pops the matching icon above its head, which
  floats up and fades out (~2 seconds), visible to everyone.
- **✋ Raise hand** (in the hand menu, next to a 👋 wave): a toggle, stays shown above your head until you turn it off yourself.

Avatars are still placeholder capsules with no skeleton, so status/emotes are drawn as a small
icon above the head rather than an actual animation.

### AI partner (in progress)

Sit down first (a table chair or a sofa; the button is greyed out while you're standing), then click
**🤖 Summon AI** in the bottom bar and an AI partner with a random persona sits down
across the table from you (or at the nearest free seat within 4m) with a name tag above its
head. Everyone sees it sitting there, but the conversation is private: only you see its conversation (in the right sidebar)
on the right and the speech bubble above its head. **👋 End conversation** sends it away, and it
also leaves if you disconnect. It also **leaves on its own**:

- **You say goodbye**: "bye", "I have to go", or something less direct like "I should get back to
  work". It says goodbye back and leaves about 5 seconds later.
- **You're away too long**: you stand up or sit at another table and don't talk to it for **90
  seconds**. Then it gives up the seat. Chatting through the panel from across the room doesn't
  count as away.
- AI partners can take at most half the seats (24). When that's reached, you're asked to try again
  later.

When it leaves on its own, a notice at the top of the screen says why.

Fitting the partner to you:

- **Your level**: pick **我的程度** (beginner / intermediate / advanced) at the top of the chat
  panel. Beginner gets short, simple (but always correct) sentences and easy questions. Advanced
  gets natural speech with idioms, and tips on sounding more natural. You can change it mid-chat,
  and the browser remembers it for the next partner.
- **The round's topic**: during a session the partner knows the current round's topic and steers
  back to it. When a round brings a new topic, it brings it up by itself.
- **Looks**: each AI partner gets its own colour, a glowing halo, and a name tag in that colour,
  so AIs are easy to tell from people and from each other.

By default the partner just repeats what you say (the echo brain: no model, no API key). For real
conversation, connect a **free local model through Ollama**. It runs on your own machine, needs no
key, and no chat data leaves the machine:

1. Install Ollama from <https://ollama.com/download>. It keeps running in the background at
   `http://localhost:11434`.
2. Pull a model: `ollama pull llama3.2:1b`. That's about 1.3 GB. On a machine without a dedicated
   GPU, stick to 1B-class models. With a GPU, try `llama3.2:3b` or `gemma3:4b`.
3. Set `AI_BRAIN=ollama` in `realtime/.env` (pick the model with `OLLAMA_MODEL`), then **restart the
   Go server**. The startup log prints `AI partner brain: ollama llama3.2:1b ...`.

While the partner is replying, the panel shows "thinking…", and you can't send your next line until
the reply arrives. On a CPU alone a reply can take several seconds or more. The first reply is the
slowest because the model has to load into memory first.

You can also use the **Gemini API free tier**. It runs in the cloud and is smarter and faster than a
small local model, but it has per-minute and per-day limits. Google may also use free-tier chats to
improve its products, so it's fine for development but not for real users' conversations.

1. Create an API key at <https://aistudio.google.com/apikey>. No credit card is needed.
2. In `realtime/.env`, set `AI_BRAIN=gemini` and `GEMINI_API_KEY=<your key>`. The model is
   `gemini-3.5-flash-lite` unless you set `GEMINI_MODEL`. Then **restart the Go server**.
3. When the free quota runs out, the panel says "the AI model is busy (free quota) — wait a
   minute…". Wait a little and send again.

You can switch `AI_BRAIN` back to `ollama` or `echo` at any time. Restart the server after changing
it.

**Automatic fallback.** Add `AI_FALLBACK=ollama` to use Gemini normally and switch to local Ollama
whenever Gemini fails. That covers a used-up quota, a network failure, a bad key, or no reply within
30 seconds. After a quota error, Ollama handles every reply for the next 60 seconds without retrying
Gemini first. The server log prints `ai fallback: ...` whenever it switches.

### Feedback report

In the AI partner conversation, press **📝 回饋報告** (next to 👋, or after the partner has left —
its chat stays in the sidebar until you summon a new one). A "teacher" prompt reads your lines and
returns a report: a short summary, **sentences to fix** (what you said → a better version, why in
Chinese), useful phrases and vocabulary with Chinese meanings, and a tip. Only your own lines are
corrected, only sentences you actually said, and nothing is invented when there's nothing to fix.
Private to you. Gemini answers in a few seconds and is very good; the small local model
(llama3.2:1b) usually can't produce a usable report — you'll see "try again". Gemini's free tier
sometimes answers 503 ("high demand") for a moment: then the fallback tries Ollama, so just retry.

### Member list / conversations / private messages

Two sidebars, both opened from the bottom bar:

- **👥 Members** (left): the room chat at the top, then everyone here — people (with a status dot,
  and ✋ if their hand is up), then AI partners (yours is marked). People who left but whose private
  chat you still have are listed under "left". A red count shows unread messages.
- **💬 Chat** (right): the one conversation you're looking at — the **room chat**, a **private
  chat**, or **your AI partner**. Pick one by clicking a row in the member list, or someone's avatar
  in the 3D view. The ⤢ button at the top grows it over the middle of the screen for a long talk;
  ⤡ shrinks it back. The bar's 💬 badge counts every unread message.

- **A person**: the header shows their status and where they're sitting; below is your **private
  chat** — only the two of you see it. A sent message shows "sending…" until the server confirms it,
  and is marked "⚠ not sent" if no confirmation arrives within 5 seconds.
- **Your AI partner**: the conversation, the **my level** picker and 👋 End conversation.
- **Someone else's AI partner**: its persona and who summoned it; its conversation is only visible
  to that person.

When someone messages you while the right sidebar is closed, it opens on their chat by itself
(without stealing focus from whatever you're typing). Private messages **aren't saved**: a refresh
or reconnect clears them, and once the other person leaves their chat is read-only.

### Entrance / rules guide

Everyone arrives **outside** the cafe, at the far end of a wooden walkway leading to a door in the
east wall. Floor signs on the walkway say how to move and where to sit, and two standing boards
welcome you. The **Guide** (orange, with a blue cap) stands by the door and says hi when you walk
up. Click it for a rules card (moving, sitting, English only, rounds and black-chair rotation, AI
partner, raising hands, the broadcast zone, mic/camera), in Chinese and English, and a box to
**ask it questions** in English or Chinese. It answers from those rules only (they live on the
server, `realtime/internal/game/guide.go`, so the card and the answers always agree), says it's not
sure about anything they don't cover, and remembers your last few questions. One question every
2 s per person; the walk-up greeting is fixed text (no model call). Needs an LLM brain (Gemini or
Ollama) — with `AI_BRAIN=echo` only the card works. The small local model (llama3.2:1b) can't
answer well in Chinese; Gemini can. The walkable area (room + doorway + walkway) is defined
once in `web/src/engine/layout.ts`; the server's spawn point mirrors it.

### Sofas / broadcast zone

- There are a few 3-seat sofas along the west wall (the board wall); click to sit down the same way
  as with table chairs (click again to stand up). There's no special grouping mechanism — voice
  volume is already distance-based, so sitting on the same sofa naturally keeps everyone within
  full-volume range, which amounts to being able to chat together.
- There's a purple floor area (a rectangle) in the open space along the west wall — the
  **broadcast zone**: stepping into it makes your voice heard by everyone in the room **regardless
  of distance or anyone's headphones mode** (handy for a host making an announcement); leaving it
  restores normal distance-based volume. While standing in it, the screen shows a "📢 Broadcasting
  to everyone" indicator.
- The exact position/count of tables, chairs, sofas and the broadcast zone is still being tuned;
  the current constants in `web/src/engine/environment.ts` are the source of truth.

### Chat history persistence (Postgres, optional)

Works fine without it — chat still works live, it just loses history on restart, and anyone
joining later won't see earlier messages.

1. `docker compose -f infra/docker-compose.yml up -d`
2. Add a line to `realtime/.env`:
   ```
   DATABASE_URL=postgres://engchatroom:engchatroom@localhost:5432/engchatroom?sslmode=disable
   ```
3. If the realtime server prints `chat persistence enabled (Postgres)`, it's wired up; the server
   creates its own tables on startup (`Store.Migrate`), no separate migration step needed.

## Deploying (Render, free)

The whole site is one service: the root `Dockerfile` builds the web app and the Go server
into one image, and the server serves the page, `/ws` and `/token` from the same origin
(`STATIC_DIR`). Once deployed, only pages from that site may open a WebSocket.

1. Push the repo to GitHub; in Render choose **New → Blueprint** and pick the repo —
   it reads `render.yaml` (a free Docker web service in Singapore).
2. Fill in the secrets it asks for: `GEMINI_API_KEY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`,
   `LIVEKIT_API_SECRET`, `HOST_KEY` (same values as `realtime/.env`).
3. When the build finishes, the `https://….onrender.com` URL is the guest link.

Free-plan limits: the service sleeps after 15 minutes without traffic and takes about a
minute to wake (open browsers send a keep-alive ping every 4 minutes, so a room in use stays
up); waking starts an empty room. There's no Ollama in the cloud, so the AI uses Gemini only
(one retry on Gemini's "overloaded" 503). Gemini's free tier may use prompts for training —
switch to a paid key before real users.

Try the deployed setup locally (no Docker needed): `pnpm build`, then in `realtime/`
run `STATIC_DIR=../web/dist go run ./cmd/server` and open http://localhost:8787.
Or with Docker: `docker build -t engchatroom .` then
`docker run -p 8787:8787 --env-file realtime/.env engchatroom`.

## Controls

WASD / arrow keys to move · click the floor to walk there (automatically routes around tables via
navmesh pathfinding) · click a chair to sit (click again to stand) · drag to orbit the camera ·
scroll to zoom · `V` to toggle first/third person. A wall between the camera and your avatar fades
to see-through, so you never lose sight of yourself (things mounted on it, like the boards, stay).

The bottom bar, left to right (media buttons work once LiveKit is connected; hover any button for a tooltip):
- the room, connection status, people online and a voice-status dot
- 🎤 microphone toggle (red with a slash while off)
- 📷 camera toggle — once on, others see a video plane above your avatar (a billboard that always
  faces the camera)
- 🖥️ screen share — opens the browser's share picker; also shown above your avatar (sharing the
  same billboard as the camera feed; if both are on, screen share takes priority); stopping via
  the browser's native "stop sharing" bar also updates the button state
- 😊 emotes, ✋ wave / raise hand, 🤖 AI partner, 🎓 host controls
- ⋮ more — switch first/third person (V), pick the microphone/camera source (device names only
  show up after you've granted permission once, a browser privacy restriction), and the controls
- on the right: 👥 **members** (the left sidebar), 💬 **chat** (the conversation sidebar; a red
  count shows messages you missed), and your avatar circle — status, plus 🎧 headphones mode (once on, you can't hear
  anyone regardless of distance, except announcements from the broadcast zone)

Voice runs over LiveKit: it connects automatically on joining the room (it won't auto-enable your
mic/camera, to avoid a permission prompt the moment the page loads); everyone's volume in the same
room is adjusted by avatar distance (full volume within 3m, silent beyond 10m; headphones mode
mutes everyone regardless of distance).
If `realtime/.env` isn't configured, the media buttons stay grey and their tooltip says "Voice not
configured"; everything else still works.

---

## Development commands

### web (from the repo root)

```bash
pnpm dev          # dev server
pnpm build        # tsc -b + vite build
pnpm typecheck    # tsc -b --noEmit
pnpm lint         # eslint
pnpm --filter web test   # vitest run
```

### realtime

```bash
cd realtime
go run ./cmd/server
go test ./...     # internal/store's Postgres tests auto-skip if DATABASE_URL_TEST isn't set
go vet ./...
gofmt -l .        # should print nothing
```

---

## Project structure

```
engChatRoom/
  web/
    src/engine/   # Babylon scene, camera, character control, interpolation, render-on-demand, video billboards
    src/media/    # livekit-client wrapper: connecting, mic/camera/screen-share, proximity volume
    src/net/      # WebSocket client + LiveKit token fetch + types matching the protocol
    src/ui/       # React overlay (HUD, chat, device picker)
  realtime/
    cmd/server/           # main: routing + tick loop startup
    internal/game/        # room manager, client, tick, colors, chat broadcast + persistence
    internal/event/       # language-exchange session round state machine (pure functions, caller passes time in, easy to test)
    internal/livekit/     # LiveKit join token issuing (POST /token)
    internal/store/       # Postgres: chat history persistence
    internal/protocol/    # wire message definitions (kept in sync with web/src/net/types.ts)
  infra/docker-compose.yml  # local Postgres
  docs/PLAN.md    # technical analysis and phased roadmap (a living document, in Chinese)
```

## Roadmap (summary)

- **Phase 0** — 3D skeleton: walking around, seeing others ← done
- **Phase 1** — Proximity media (LiveKit) + sitting down + room text chat ← done
- **Phase 2** — Productization + language-exchange session mode + early-stage AI (AI host / rules
  NPC / summonable AI partner) ← in progress
- **Phase 3** — Scaling (interest management, multiple instances) + advanced AI (voice) + polish

See [`docs/PLAN.md`](docs/PLAN.md) for details (Chinese only — it's the project's working log).
