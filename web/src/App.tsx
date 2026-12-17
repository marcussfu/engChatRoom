import { useCallback, useEffect, useRef, useState } from "react";
import { Game } from "./engine/Game";
import type { MediaStatus } from "./media/livekit";
import type { ConnStatus } from "./net/socket";
import type { SessionState, TopicCard } from "./net/types";
import { AiPartnerPanel, type AiLine, type AiPartnerInfo } from "./ui/AiPartnerPanel";
import type { PlayerProfile } from "./engine/profile";
import { Chat, type ChatEntry } from "./ui/Chat";
import { DeviceMenu } from "./ui/DeviceMenu";
import { PeoplePanel } from "./ui/PeoplePanel";
import {
  addPending,
  closeTab,
  DM_ACK_TIMEOUT_MS,
  failPending,
  markAllGone,
  markGone,
  openTab,
  receiveDm,
  totalUnread,
  type PersonTab,
} from "./ui/peopleTabs";
import { HostConsole } from "./ui/HostConsole";
import { Hud } from "./ui/Hud";
import { RoundNotice, type Notice } from "./ui/RoundNotice";
import { SessionPanel } from "./ui/SessionPanel";
import { StatusBar } from "./ui/StatusBar";
import { TopicLightbox, toEmbeddableUrl } from "./ui/TopicLightbox";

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

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const selfIdRef = useRef("");
  const sessionActiveRef = useRef(false);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const [status, setStatus] = useState<ConnStatus>("connecting");
  const [online, setOnline] = useState(1);
  const [firstPerson, setFirstPerson] = useState(false);
  const [zone, setZone] = useState<string | null>(null);
  const [broadcasting, setBroadcasting] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [mediaStatus, setMediaStatus] = useState<MediaStatus>("idle");
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [screenShareEnabled, setScreenShareEnabled] = useState(false);
  const [headphonesMode, setHeadphonesMode] = useState(false);
  const [session, setSession] = useState<SessionState | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hostResult, setHostResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [topicCard, setTopicCard] = useState<TopicCard | null>(null);
  const [screenEmbed, setScreenEmbed] = useState<string | null>(null);
  const screenOverlayRef = useRef<HTMLDivElement>(null);
  const [aiPartner, setAiPartner] = useState<AiPartnerInfo | null>(null);
  const [aiLines, setAiLines] = useState<AiLine[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  // Waiting on the partner's next line (a real model takes seconds — M2).
  const [aiThinking, setAiThinking] = useState(false);
  const [seated, setSeated] = useState(false);
  // The people window (2026-12-15 feedback): one tab per avatar clicked, and
  // per person who messaged us.
  const [people, setPeople] = useState<PersonTab[]>([]);
  const [peopleActive, setPeopleActive] = useState<string | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  // Read from Game callbacks, which are created once: whether the window is
  // open, and which tab is on screen (null when closed).
  const peopleOpenRef = useRef(false);
  const peopleViewRef = useRef<string | null>(null);

  useEffect(() => {
    peopleOpenRef.current = peopleOpen;
    peopleViewRef.current = peopleOpen ? peopleActive : null;
  }, [peopleOpen, peopleActive]);

  /** Bring `profile`'s tab to the front (adding it if new), marking it read. */
  const viewPerson = useCallback((profile: PlayerProfile) => {
    setPeople((prev) => openTab(prev, profile));
    setPeopleActive(profile.id);
    setPeopleOpen(true);
    setDmError(null);
    setFocusKey((k) => k + 1);
  }, []);

  /** Switch to an existing tab, refreshing its profile if they're still here. */
  const selectPerson = (id: string): void => {
    const tab = people.find((t) => t.id === id);
    if (!tab) return;
    viewPerson(tab.gone ? tab.profile : (gameRef.current?.profileOf(id) ?? tab.profile));
  };

  const closePerson = (id: string): void => {
    const rest = closeTab(people, id);
    setPeople(rest);
    if (id === peopleActive) {
      const next = rest[rest.length - 1];
      setPeopleActive(next ? next.id : null);
      if (!next) setPeopleOpen(false);
    }
  };

  const sendDm = (to: string, body: string): void => {
    const ts = Date.now();
    setPeople((prev) => addPending(prev, to, body, ts));
    gameRef.current?.sendDm(to, body);
    // No echo in time means it didn't arrive — the person left, or the server
    // is an older build that doesn't know "dm" yet (it ignores unknown types).
    window.setTimeout(() => setPeople((prev) => failPending(prev, to, ts)), DM_ACK_TIMEOUT_MS);
  };

  const onPeopleClick = (): void => {
    if (peopleOpen) {
      setPeopleOpen(false);
      return;
    }
    const t = people.find((x) => x.id === peopleActive) ?? people.find((x) => x.unread > 0) ?? people[0];
    if (t) selectPerson(t.id);
  };

  const anyFailed = people.some((t) => t.id === peopleActive && t.lines.some((l) => l.state === "failed"));

  const addAiLine = useCallback((line: AiLine) => {
    setAiLines((prev) => [...prev, line].slice(-MAX_AI_LINES));
  }, []);

  const onAiClick = (): void => {
    if (aiPartner) {
      setAiOpen((o) => !o);
      return;
    }
    setAiError(gameRef.current?.summonAiPartner() ?? null);
    setAiOpen(true);
  };

  // The server drops a partner when its owner disconnects, so a reconnect
  // always starts without one.
  useEffect(() => {
    if (status === "closed") {
      setAiPartner(null);
      setAiOpen(false);
      setAiThinking(false);
      // Player ids don't survive a reconnect, so neither can these.
      setPeople(markAllGone);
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

    const game = new Game(canvas, {
      name: guestName(),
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
          setAiPartner({ id: m.id, name: m.name ?? "AI", blurb: m.body ?? "" });
          setAiLines([]);
          setAiOpen(true);
          setAiThinking(true); // its greeting is on the way
        } else {
          setAiPartner(null);
          setAiOpen(false);
          setAiThinking(false);
          // It left on its own (M3) — say why; a dismissal needs no notice.
          const who = m.name ?? "AI 夥伴";
          if (m.body === "farewell") {
            showNotice({ title: `👋 ${who} 離開了`, body: "你們互相道別了。想再聊可以重新呼叫 AI 夥伴。" });
          } else if (m.body === "idle") {
            showNotice({ title: `👋 ${who} 先走了`, body: "你離開座位一段時間沒跟它說話，它就把位子讓出來了。" });
          }
        }
      },
      onAiSay: (m) => {
        setAiThinking(false);
        addAiLine({ fromMe: false, text: m.body, ts: m.ts });
      },
      onSeated: setSeated,
      onProfile: viewPerson,
      onDm: (m) => {
        if (m.error) {
          setDmError(m.error);
          setPeople((prev) => failPending(prev, m.to));
          return;
        }
        const self = selfIdRef.current;
        if (m.id === self) {
          setDmError(null);
        } else if (m.id && !peopleOpenRef.current) {
          // Someone messaged us while the window was closed: show their tab
          // (without taking keyboard focus — see PeoplePanel's focusKey).
          peopleOpenRef.current = true;
          peopleViewRef.current = m.id;
          setPeopleOpen(true);
          setPeopleActive(m.id);
        }
        const viewing = peopleViewRef.current;
        setPeople((prev) => receiveDm(prev, m, self, viewing, (id) => game.profileOf(id)));
      },
      onPlayerLeave: (id) => setPeople((prev) => markGone(prev, id)),
      onTopicBoardClick: setTopicCard,
      onFeaturedEmbed: setScreenEmbed,
      onChat: (msg) => {
        setMessages((prev) =>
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
      game.dispose();
      gameRef.current = null;
    };
  }, [showNotice, addAiLine, viewPerson]);

  return (
    <>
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
      <Hud
        status={status}
        online={online}
        firstPerson={firstPerson}
        zoneLabel={broadcasting ? "📢 正在廣播給全場（所有人都聽得到你）" : zone}
        mediaStatus={mediaStatus}
        micEnabled={micEnabled}
        cameraEnabled={cameraEnabled}
        screenShareEnabled={screenShareEnabled}
        headphonesMode={headphonesMode}
        onToggleCam={() => {
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyV" }));
        }}
        onToggleMic={() => gameRef.current?.toggleMic()}
        onToggleCamera={() => gameRef.current?.toggleCamera()}
        onToggleScreenShare={() => gameRef.current?.toggleScreenShare()}
        onToggleHeadphones={() => gameRef.current?.toggleHeadphones()}
      />
      <DeviceMenu game={gameRef.current} enabled={mediaStatus === "connected"} />
      <SessionPanel session={session} clockOffsetMs={clockOffset} />
      <RoundNotice notice={notice} />
      <HostConsole game={gameRef.current} session={session} result={hostResult} />
      <StatusBar
        game={gameRef.current}
        aiActive={aiPartner !== null}
        seated={seated}
        onAiClick={onAiClick}
        peopleAvailable={people.length > 0}
        peopleUnread={totalUnread(people)}
        onPeopleClick={onPeopleClick}
      />
      <PeoplePanel
        tabs={people}
        activeId={peopleActive}
        open={peopleOpen}
        error={dmError ?? (anyFailed ? "沒送出的訊息：對方可能已離開，或 Go server 還沒重新啟動到最新版" : null)}
        focusKey={focusKey}
        shifted={aiOpen && aiPartner !== null}
        onSelect={selectPerson}
        onCloseTab={closePerson}
        onSend={sendDm}
        onOpenAi={() => setAiOpen(true)}
        onClose={() => setPeopleOpen(false)}
      />
      <AiPartnerPanel
        partner={aiPartner}
        lines={aiLines}
        error={aiError}
        open={aiOpen}
        thinking={aiThinking}
        onSend={(body) => {
          setAiError(null);
          setAiThinking(true);
          addAiLine({ fromMe: true, text: body, ts: Date.now() });
          gameRef.current?.sayToAiPartner(body);
        }}
        onDismiss={() => gameRef.current?.dismissAiPartner()}
        onClose={() => setAiOpen(false)}
      />
      <Chat messages={messages} onSend={(body) => gameRef.current?.sendChat(body)} />
      <TopicLightbox card={topicCard} onClose={() => setTopicCard(null)} />
    </>
  );
}
