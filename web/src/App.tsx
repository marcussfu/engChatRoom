import { useCallback, useEffect, useRef, useState } from "react";
import { Game } from "./engine/Game";
import type { PlayerProfile } from "./engine/profile";
import type { MediaStatus } from "./media/livekit";
import type { ConnStatus } from "./net/socket";
import { AI_HOST_ID, type AiLevel, type Feedback, type GuideRule, type PlayerStatus, type SessionState, type TopicCard } from "./net/types";
import { loadAiLevel, saveAiLevel } from "./ui/aiLevel";
import { BottomBar } from "./ui/BottomBar";
import { Conversation, type AiLine, type AiPartnerInfo, type ChatEntry } from "./ui/Conversation";
import { sameView, viewedPerson, type ConvView } from "./ui/convView";
import { Hud } from "./ui/Hud";
import { MemberList } from "./ui/MemberList";
import {
  addPending,
  DM_ACK_TIMEOUT_MS,
  failPending,
  markAllGone,
  markGone,
  openTab,
  receiveDm,
  totalUnread,
  type PersonTab,
} from "./ui/peopleTabs";
import { HostCaption, RoundNotice, type Notice } from "./ui/RoundNotice";
import { SessionPanel } from "./ui/SessionPanel";
import { TopicLightbox, toEmbeddableUrl } from "./ui/TopicLightbox";
import { GuideCard, type GuideLine } from "./ui/GuideCard";
import { FeedbackCard } from "./ui/FeedbackCard";

function guestName(): string {
  const key = "engchatroom.name";
  let n = localStorage.getItem(key);
  if (!n) {
    n = `guest-${Math.floor(1000 + Math.random() * 9000)}`;
    localStorage.setItem(key, n);
  }
  return n;
}

/** "table3" -> "桌 3 對話區" */
function zoneLabel(zoneId: string): string {
  const n = zoneId.replace(/^table/, "");
  return `桌 ${n} 對話區`;
}

const MAX_CHAT_HISTORY = 100;
const MAX_AI_LINES = 100;
const NOTICE_MS = 8000;
/** How long an AI host caption stays up: enough to read it, longer for long lines. */
const captionMs = (text: string) => Math.min(25_000, Math.max(10_000, text.length * 70));
// Sidebars start open where there's room for them beside the 3D view.
const CHAT_OPEN_MIN_WIDTH = 1100;
const MEMBERS_OPEN_MIN_WIDTH = 1300;

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const selfIdRef = useRef("");
  const sessionActiveRef = useRef(false);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const captionTimerRef = useRef<number | undefined>(undefined);
  const screenOverlayRef = useRef<HTMLDivElement>(null);

  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [online, setOnline] = useState(1);
  const [firstPerson, setFirstPerson] = useState(false);
  const [zone, setZone] = useState<string | null>(null);
  const [broadcasting, setBroadcasting] = useState(false);
  const [myName] = useState(guestName);
  const [myStatus, setMyStatus] = useState<PlayerStatus>("present");
  const [mediaStatus, setMediaStatus] = useState<MediaStatus>("idle");
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [screenShareEnabled, setScreenShareEnabled] = useState(false);
  const [headphonesMode, setHeadphonesMode] = useState(false);
  const [session, setSession] = useState<SessionState | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [hostResult, setHostResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [topicCard, setTopicCard] = useState<TopicCard | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideRules, setGuideRules] = useState<GuideRule[] | null>(null);
  const [guideLines, setGuideLines] = useState<GuideLine[]>([]);
  const [guideWaiting, setGuideWaiting] = useState(false);
  const [guideError, setGuideError] = useState<string | null>(null);
  const [screenEmbed, setScreenEmbed] = useState<string | null>(null);
  const [seated, setSeated] = useState(false);

  // Layout (2026-12-18 feedback, SpotVirtual-style): a member list on the
  // left, and on the right the one conversation you're looking at — `view`,
  // null while that sidebar is closed. `expanded` grows it over the middle.
  const [membersOpen, setMembersOpen] = useState(() => window.innerWidth >= MEMBERS_OPEN_MIN_WIDTH);
  const [view, setView] = useState<ConvView | null>(() =>
    window.innerWidth >= CHAT_OPEN_MIN_WIDTH ? { kind: "room" } : null,
  );
  const [lastView, setLastView] = useState<ConvView>({ kind: "room" });
  const [expanded, setExpanded] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  // Game callbacks are created once, so they read the view through a ref.
  const viewRef = useRef(view);

  // Everyone else here, and the conversations.
  const [roster, setRoster] = useState<PlayerProfile[]>([]);
  const [room, setRoom] = useState<ChatEntry[]>([]);
  const [roomUnread, setRoomUnread] = useState(0);
  const [threads, setThreads] = useState<PersonTab[]>([]);
  const [dmError, setDmError] = useState<string | null>(null);
  const [aiPartner, setAiPartner] = useState<AiPartnerInfo | null>(null);
  const [aiLines, setAiLines] = useState<AiLine[]>([]);
  const [aiUnread, setAiUnread] = useState(0);
  const [aiError, setAiError] = useState<string | null>(null);
  // Waiting on the partner's next line (a real model takes seconds — M2).
  const [aiThinking, setAiThinking] = useState(false);
  // The most recent partner (kept after it leaves, so its chat can still get feedback).
  const [lastAi, setLastAi] = useState<AiPartnerInfo | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [feedbackWaiting, setFeedbackWaiting] = useState(false);
  // Gives up on a report that never arrives (an old server ignores the
  // request; a dropped connection loses the reply). The server's own limit is 60s+.
  const feedbackTimer = useRef<number | undefined>(undefined);
  // The learner's English level for AI partners (M4), remembered across visits.
  const [aiLevel, setAiLevel] = useState<AiLevel>(loadAiLevel);

  useEffect(() => {
    viewRef.current = view;
    if (view) setLastView(view);
    if (view?.kind === "room") setRoomUnread(0);
    if (view?.kind === "ai") setAiUnread(0);
    if (!view) setExpanded(false);
  }, [view]);

  /** Show conversation `v` in the right sidebar. `focus` puts the cursor in
   * its input — only for something the user chose, never for an incoming
   * message. */
  const openView = useCallback((v: ConvView, focus = true) => {
    if (v.kind === "person") {
      const profile = gameRef.current?.profileOf(v.id);
      setThreads((prev) => {
        const t = prev.find((x) => x.id === v.id);
        const p = profile ?? t?.profile;
        return p ? openTab(prev, p) : prev;
      });
      setDmError(null);
    }
    setView(v);
    viewRef.current = v;
    if (focus) setFocusKey((k) => k + 1);
  }, []);

  /** An avatar was clicked in the 3D view. */
  const onProfile = useCallback(
    (p: PlayerProfile) => openView(p.ai && p.ownedByMe ? { kind: "ai" } : { kind: "person", id: p.id }),
    [openView],
  );

  const toggleView = (v: ConvView): void => {
    if (sameView(view, v)) setView(null);
    else openView(v);
  };

  const sendDm = (to: string, body: string): void => {
    const ts = Date.now();
    setThreads((prev) => addPending(prev, to, body, ts));
    gameRef.current?.sendDm(to, body);
    // No echo in time means it didn't arrive — the person left, or the server
    // is an older build that doesn't know "dm" yet (it ignores unknown types).
    window.setTimeout(() => setThreads((prev) => failPending(prev, to, ts)), DM_ACK_TIMEOUT_MS);
  };

  const addAiLine = useCallback((line: AiLine) => {
    setAiLines((prev) => [...prev, line].slice(-MAX_AI_LINES));
  }, []);

  const onAiClick = (): void => {
    if (aiPartner) {
      toggleView({ kind: "ai" });
      return;
    }
    setAiError(gameRef.current?.summonAiPartner(aiLevel) ?? null);
    openView({ kind: "ai" });
  };

  const changeStatus = (s: PlayerStatus): void => {
    setMyStatus(s);
    gameRef.current?.setStatus(s);
  };

  // The server drops a partner when its owner disconnects, so a reconnect
  // always starts without one.
  useEffect(() => {
    if (status === "closed") {
      setAiPartner(null);
      setAiThinking(false);
      setRoster([]);
      // Player ids don't survive a reconnect, so neither can these.
      setThreads(markAllGone);
    }
  }, [status]);

  const showNotice = useCallback((n: Notice) => {
    setNotice(n);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const mountedAt = Date.now();
    const game = new Game(canvas, {
      name: myName,
      onStatus: setStatus,
      onOnlineCount: setOnline,
      onFirstPerson: setFirstPerson,
      onSelfId: (id) => {
        selfIdRef.current = id;
      },
      onZone: (zoneId) => setZone(zoneId ? zoneLabel(zoneId) : null),
      onBroadcastZone: setBroadcasting,
      onMediaStatus: setMediaStatus,
      onMicEnabled: setMicEnabled,
      onCameraEnabled: setCameraEnabled,
      onScreenShareEnabled: setScreenShareEnabled,
      onHeadphonesMode: setHeadphonesMode,
      onSession: (s, offset) => {
        setSession(s);
        setClockOffset(offset);
        // Announce a session *starting* — but not to someone who joins partway
        // through (round > 1), who'd just see a stale "started" banner.
        if (s.active && !sessionActiveRef.current && s.round === 1) {
          showNotice({ title: "活動開始！", body: `第 1 / ${s.rounds} 輪 · 話題：${s.topic}` });
        }
        sessionActiveRef.current = s.active;
      },
      onRoundChange: (info) => {
        showNotice({
          title: `第 ${info.round} / ${info.rounds} 輪開始`,
          body:
            info.rotateToTable !== null
              ? `想認識新夥伴？可以移到桌 ${info.rotateToTable}（自行決定）· 話題：${info.topic}`
              : `話題：${info.topic}`,
        });
      },
      onHostResult: (ok, error) => setHostResult({ ok, error }),
      onAiPartner: (m) => {
        if (m.error) {
          setAiError(m.error);
          // Every error ends the wait — including "still thinking", which
          // refused our line while the earlier one is still being answered.
          if (!m.error.includes("still thinking")) setAiThinking(false);
          return;
        }
        setAiError(null);
        if (m.id) {
          const info = { id: m.id, name: m.name ?? "AI", blurb: m.body ?? "" };
          setAiPartner(info);
          setLastAi(info);
          setAiLines([]);
          setAiUnread(0);
          setAiThinking(true); // its greeting is on the way
          openView({ kind: "ai" });
        } else {
          setAiPartner(null);
          setAiThinking(false);
          // It left on its own (M3) — say why; a dismissal needs no notice.
          const who = m.name ?? "AI 夥伴";
          if (m.body === "farewell") {
            showNotice({ title: `👋 ${who} 離開了`, body: "你們互相道別了。想知道哪裡能說得更好，打開 AI 對話按 📝 回饋報告。" });
          } else if (m.body === "idle") {
            showNotice({ title: `👋 ${who} 先走了`, body: "你離開座位一段時間沒跟它說話，它就把位子讓出來了。" });
          }
        }
      },
      onAiFeedback: (m) => {
        window.clearTimeout(feedbackTimer.current);
        setFeedbackWaiting(false);
        if (m.feedback) {
          setAiError(null);
          setFeedback(m.feedback);
        } else {
          setAiError(m.error ?? "回饋報告失敗，請再試一次");
        }
      },
      onAiSay: (m) => {
        setAiThinking(false);
        if (viewRef.current?.kind !== "ai") setAiUnread((n) => n + 1);
        addAiLine({ fromMe: false, text: m.body, ts: m.ts });
      },
      onSeated: setSeated,
      onProfile,
      onRoster: (others) => {
        setRoster(others);
        // Keep each open private chat's header current (status, seat).
        const byId = new Map(others.map((p) => [p.id, p]));
        setThreads((prev) =>
          prev.some((t) => byId.has(t.id)) ? prev.map((t) => (byId.has(t.id) ? { ...t, profile: byId.get(t.id)! } : t)) : prev,
        );
      },
      onDm: (m) => {
        if (m.error) {
          setDmError(m.error);
          setThreads((prev) => failPending(prev, m.to));
          return;
        }
        const self = selfIdRef.current;
        if (m.id === self) {
          setDmError(null);
        } else if (m.id && viewRef.current === null) {
          // Someone messaged us while the sidebar was closed: show their chat,
          // without taking keyboard focus.
          const v: ConvView = { kind: "person", id: m.id };
          viewRef.current = v;
          setView(v);
        }
        const viewing = viewedPerson(viewRef.current);
        setThreads((prev) => receiveDm(prev, m, self, viewing, (id) => game.profileOf(id)));
      },
      onPlayerLeave: (id) => setThreads((prev) => markGone(prev, id)),
      onTopicBoardClick: setTopicCard,
      onGuideClick: () => {
        setGuideOpen(true);
        game.guideRules(); // small, and always current — no need to cache
      },
      onGuide: (m) => {
        if (m.rules) {
          setGuideRules(m.rules);
          return;
        }
        if (m.error) {
          setGuideError(m.error);
          // "still answering" refused this question while the earlier one is pending.
          if (!m.error.includes("still answering")) setGuideWaiting(false);
          return;
        }
        if (m.body) {
          const text = m.body;
          setGuideWaiting(false);
          setGuideError(null);
          setGuideLines((prev) => [...prev, { fromMe: false, text }].slice(-40));
        }
      },
      onFeaturedEmbed: setScreenEmbed,
      onChat: (msg) => {
        // The history replayed on join is old news, not unread (a little slack for clock skew).
        const fresh = msg.ts >= mountedAt - 10_000;
        if (fresh && msg.id !== selfIdRef.current && viewRef.current?.kind !== "room") setRoomUnread((n) => n + 1);
        if (fresh && msg.id === AI_HOST_ID) {
          setCaption(msg.body);
          window.clearTimeout(captionTimerRef.current);
          captionTimerRef.current = window.setTimeout(() => setCaption(null), captionMs(msg.body));
        }
        setRoom((prev) =>
          [
            ...prev,
            { id: msg.id, name: msg.name, body: msg.body, ts: msg.ts, self: msg.id === selfIdRef.current },
          ].slice(-MAX_CHAT_HISTORY),
        );
      },
    });
    gameRef.current = game;
    game.bindScreenOverlay(screenOverlayRef.current);

    return () => {
      window.clearTimeout(noticeTimerRef.current);
      window.clearTimeout(captionTimerRef.current);
      game.dispose();
      gameRef.current = null;
    };
  }, [showNotice, addAiLine, onProfile, openView, myName]);

  const here = new Set(roster.map((p) => p.id));
  const gone = threads.filter((t) => !here.has(t.id) && t.lines.length > 0).map((t) => ({ id: t.id, name: t.profile.name }));
  const thread = view?.kind === "person" ? (threads.find((t) => t.id === view.id) ?? null) : null;
  const aiColor = aiPartner ? roster.find((p) => p.id === aiPartner.id)?.color : undefined;
  const unreadOf = (id: string) => threads.find((t) => t.id === id)?.unread ?? 0;
  const anyFailed = thread?.lines.some((l) => l.state === "failed") ?? false;

  const cls = ["app", membersOpen ? "app--members" : "", view ? "app--conv" : ""].filter(Boolean).join(" ");

  return (
    <div className={cls}>
      <canvas id="scene" ref={canvasRef} />
      <div ref={screenOverlayRef} className="screenOverlay">
        {screenEmbed && (
          <iframe
            src={toEmbeddableUrl(screenEmbed)}
            title="大螢幕內容"
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        )}
        {session?.featuredTopic ? (
          <button
            className="screenOverlay__btn"
            onClick={() => {
              const card = session.topics?.[session.featuredTopic - 1];
              if (card) setTopicCard(card);
            }}
          >
            🔍 內容
          </button>
        ) : null}
      </div>
      <Hud zoneLabel={broadcasting ? "📢 正在廣播給全場（所有人都聽得到你）" : zone} />
      <SessionPanel session={session} clockOffsetMs={clockOffset} />
      <RoundNotice notice={notice} />
      <HostCaption text={caption} />
      <MemberList
        open={membersOpen}
        myName={myName}
        myStatus={myStatus}
        others={roster}
        gone={gone}
        view={view}
        roomUnread={roomUnread}
        aiUnread={aiUnread}
        unreadOf={unreadOf}
        onOpen={(v) => openView(v)}
        onClose={() => setMembersOpen(false)}
      />
      <Conversation
        view={view}
        expanded={expanded}
        myName={myName}
        onExpand={setExpanded}
        onClose={() => setView(null)}
        focusKey={focusKey}
        room={room}
        onRoomSend={(body) => gameRef.current?.sendChat(body)}
        thread={thread}
        dmError={dmError ?? (anyFailed ? "沒送出的訊息：對方可能已離開，或 Go server 還沒重新啟動到最新版" : null)}
        onDmSend={sendDm}
        ai={aiPartner ? { ...aiPartner, color: aiColor } : null}
        aiLines={aiLines}
        aiError={aiError}
        aiThinking={aiThinking}
        aiLevel={aiLevel}
        onAiLevel={(level) => {
          setAiLevel(level);
          saveAiLevel(level);
          gameRef.current?.setAiLevel(level);
        }}
        onAiSend={(body) => {
          setAiError(null);
          setAiThinking(true);
          addAiLine({ fromMe: true, text: body, ts: Date.now() });
          gameRef.current?.sayToAiPartner(body);
        }}
        onAiDismiss={() => gameRef.current?.dismissAiPartner()}
        lastAi={lastAi ? { ...lastAi, color: lastAi.color ?? aiColor } : null}
        feedbackWaiting={feedbackWaiting}
        onFeedback={() => {
          setAiError(null);
          setFeedbackWaiting(true);
          gameRef.current?.requestFeedback();
          window.clearTimeout(feedbackTimer.current);
          feedbackTimer.current = window.setTimeout(() => {
            setFeedbackWaiting(false);
            setAiError("回饋報告沒有回應——伺服器可能需要重啟，或請再試一次");
          }, 100_000);
        }}
      />
      <BottomBar
        game={gameRef.current}
        name={myName}
        myStatus={myStatus}
        onStatus={changeStatus}
        status={status}
        online={online}
        mediaStatus={mediaStatus}
        micEnabled={micEnabled}
        cameraEnabled={cameraEnabled}
        screenShareEnabled={screenShareEnabled}
        headphonesMode={headphonesMode}
        firstPerson={firstPerson}
        onToggleMic={() => gameRef.current?.toggleMic()}
        onToggleCamera={() => gameRef.current?.toggleCamera()}
        onToggleScreenShare={() => gameRef.current?.toggleScreenShare()}
        onToggleHeadphones={() => gameRef.current?.toggleHeadphones()}
        onToggleView={() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyV" }))}
        aiActive={aiPartner !== null}
        seated={seated}
        onAiClick={onAiClick}
        membersOpen={membersOpen}
        onMembersClick={() => setMembersOpen((o) => !o)}
        chatOpen={view !== null}
        chatUnread={roomUnread + aiUnread + totalUnread(threads)}
        onChatClick={() => (view ? setView(null) : openView(lastView))}
        session={session}
        hostResult={hostResult}
      />
      <TopicLightbox card={topicCard} onClose={() => setTopicCard(null)} />
      <FeedbackCard feedback={feedback} onClose={() => setFeedback(null)} />
      <GuideCard
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        rules={guideRules}
        lines={guideLines}
        waiting={guideWaiting}
        error={guideError}
        onAsk={(q) => {
          setGuideError(null);
          setGuideWaiting(true);
          setGuideLines((prev) => [...prev, { fromMe: true, text: q }].slice(-40));
          gameRef.current?.askGuide(q);
        }}
      />
    </div>
  );
}
