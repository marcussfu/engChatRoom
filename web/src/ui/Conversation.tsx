import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Maximize2, MessageSquare, Minimize2, Send, X } from "lucide-react";
import { AI_HOST_ID, type AiLevel, type PlayerStatus } from "../net/types";
import { AI_LEVELS, toAiLevel } from "./aiLevel";
import type { ConvView } from "./convView";
import { Avatar } from "./MemberList";
import type { PersonTab } from "./peopleTabs";

const STATUS_TEXT: Record<PlayerStatus, string> = {
  present: "🟢 有空聊天",
  meeting: "📅 開會中",
  lunch: "🍔 用餐中",
  focus: "🎯 專注中",
};

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export interface ChatEntry {
  id: string;
  name: string;
  body: string;
  ts: number;
  self: boolean;
}

export interface AiPartnerInfo {
  id: string;
  name: string;
  blurb: string;
  color?: string;
}

export interface AiLine {
  fromMe: boolean;
  text: string;
  ts: number;
}

/** One line as the thread draws it, whatever conversation it came from. */
interface Line {
  key: string;
  who: string;
  mine: boolean;
  text: string;
  ts: number;
  note?: string;
  faded?: boolean;
  /** An AI host announcement (room chat only). */
  host?: boolean;
}

interface ConversationProps {
  view: ConvView | null;
  expanded: boolean;
  myName: string;
  onExpand: (on: boolean) => void;
  onClose: () => void;
  /** Bumped when the user deliberately opens a conversation, to focus its
   * input — an incoming message opens it too, but mustn't steal focus. */
  focusKey: number;

  room: ChatEntry[];
  onRoomSend: (body: string) => void;

  /** The private chat (or profile, for someone else's AI) of a "person" view. */
  thread: PersonTab | null;
  dmError: string | null;
  onDmSend: (id: string, body: string) => void;

  ai: AiPartnerInfo | null;
  aiLines: AiLine[];
  aiError: string | null;
  aiThinking: boolean;
  aiLevel: AiLevel;
  onAiLevel: (level: AiLevel) => void;
  onAiSend: (body: string) => void;
  onAiDismiss: () => void;
  /** The partner that just left, while its chat is still shown (null once a new one comes). */
  lastAi: AiPartnerInfo | null;
  onFeedback: () => void;
  feedbackWaiting: boolean;
}

/** The right sidebar: the one conversation you're looking at — the room's
 * chat, a private chat, or your AI partner — and it can grow to fill the
 * middle of the screen for a long talk. */
export function Conversation(props: ConversationProps) {
  const { view } = props;
  if (!view) return null;

  let head: ReactNode;
  let intro: ReactNode = null;
  let lines: Line[] = [];
  let composer: { placeholder: string; send: (body: string) => void; waiting?: boolean } | null = null;
  let extra: ReactNode = null;
  let error: string | null = null;

  if (view.kind === "room") {
    head = <Title icon={<MessageSquare size={18} />} title="房間聊天" sub="房間裡每個人都看得到" />;
    intro = <div className="conv__intro">這裡是整個房間的聊天。打聲招呼吧！</div>;
    lines = props.room.map((m) => ({
      key: `${m.id}-${m.ts}`,
      who: m.self ? props.myName : m.name,
      mine: m.self,
      text: m.body,
      ts: m.ts,
      host: m.id === AI_HOST_ID,
    }));
    composer = { placeholder: "對這個房間說些什麼…", send: props.onRoomSend };
  } else if (view.kind === "ai") {
    const ai = props.ai;
    head = (
      <Title
        icon={<Avatar name={ai?.name ?? "AI"} color={ai?.color ?? "#6e56cf"} ai />}
        title={ai ? ai.name : "AI 夥伴"}
        sub={ai?.blurb}
      />
    );
    if (ai) {
      intro = (
        <div className="conv__intro">
          你的 AI 對話夥伴，只有你看得到這段對話。
          <label className="conv__level">
            我的程度
            <select value={props.aiLevel} onChange={(e) => props.onAiLevel(toAiLevel(e.target.value))}>
              {AI_LEVELS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      );
      lines = props.aiLines.map((l, i) => ({
        key: String(i),
        who: l.fromMe ? props.myName : ai.name,
        mine: l.fromMe,
        text: l.text,
        ts: l.ts,
      }));
      if (props.aiThinking) {
        lines.push({ key: "thinking", who: ai.name, mine: false, text: `${ai.name} 正在想…`, ts: Date.now(), faded: true });
      }
      composer = { placeholder: `Say something to ${ai.name}…`, send: props.onAiSend, waiting: props.aiThinking };
      extra = (
        <>
          <FeedbackButton {...props} />
          <button className="conv__secondary" onClick={props.onAiDismiss}>
            👋 結束對話
          </button>
        </>
      );
    } else if (props.lastAi && props.aiLines.some((l) => l.fromMe)) {
      // The partner left, but its chat stays here so you can get feedback on it.
      const last = props.lastAi;
      intro = (
        <div className="conv__intro">
          {last.name} 已經離開了。這是你們剛才的對話——想知道哪裡可以說得更好，按下面的 📝 回饋報告。
          <br />
          想再聊，坐下後按工具列的 🤖 呼叫 AI 夥伴。
        </div>
      );
      lines = props.aiLines.map((l, i) => ({
        key: String(i),
        who: l.fromMe ? props.myName : last.name,
        mine: l.fromMe,
        text: l.text,
        ts: l.ts,
      }));
      extra = <FeedbackButton {...props} />;
    } else {
      intro = <div className="conv__intro">坐到座位上，再按工具列的 🤖 呼叫一位 AI 夥伴。</div>;
    }
    error = props.aiError;
  } else {
    const t = props.thread;
    const p = t?.profile;
    if (!t || !p) {
      head = <Title icon={null} title="找不到這個人" />;
    } else if (p.ai) {
      head = <Title icon={<Avatar name={p.name} color={p.color} ai />} title={p.name} sub={p.blurb} />;
      intro = (
        <div className="conv__intro">
          AI 對話夥伴{p.ownerName ? `，由 ${p.ownerName} 呼叫` : ""}。{p.place && ` ${p.place}。`}
          <br />
          它的對話只有呼叫它的人看得到。
        </div>
      );
    } else {
      head = (
        <Title
          icon={<Avatar name={p.name} color={p.color} status={p.status} />}
          title={p.name}
          sub={`${STATUS_TEXT[p.status]}${p.raisedHand ? " · ✋ 舉手中" : ""}${p.place ? ` · ${p.place}` : ""}`}
        />
      );
      intro = (
        <div className="conv__intro">
          你跟 {p.name} 的私訊，只有你們兩個看得到。
          {t.gone && <div className="conv__warn">{p.name} 已經離開了，訊息傳不出去。</div>}
        </div>
      );
      lines = t.lines.map((l, i) => ({
        key: String(i),
        who: l.fromMe ? props.myName : p.name,
        mine: l.fromMe,
        text: l.text,
        ts: l.ts,
        note: l.state === "pending" ? "傳送中…" : l.state === "failed" ? "⚠ 沒送出" : undefined,
        faded: l.state !== "sent",
      }));
      if (!t.gone) composer = { placeholder: `私訊 ${p.name}…`, send: (body) => props.onDmSend(t.id, body) };
      error = props.dmError;
    }
  }

  return (
    <aside className={`conv${props.expanded ? " conv--expanded" : ""}`} aria-label="對話">
      <div className="conv__head">
        {head}
        <button
          className="conv__iconBtn"
          onClick={() => props.onExpand(!props.expanded)}
          aria-label={props.expanded ? "縮回側邊欄" : "放大對話"}
          data-tip={props.expanded ? "縮回側邊欄" : "放大對話"}
        >
          {props.expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button className="conv__iconBtn" onClick={props.onClose} aria-label="收起" data-tip="收起">
          <X size={16} />
        </button>
      </div>
      <Thread intro={intro} lines={lines} />
      {error && <div className="conv__warn conv__warn--bar">{error}</div>}
      {composer && <Composer key={viewKey(view)} {...composer} focusKey={props.focusKey} />}
      {extra && <div className="conv__extra">{extra}</div>}
    </aside>
  );
}

function viewKey(v: ConvView): string {
  return v.kind === "person" ? `person:${v.id}` : v.kind;
}

function Title({ icon, title, sub }: { icon: ReactNode; title: string; sub?: string }) {
  return (
    <div className="conv__title">
      {icon}
      <div className="conv__titleText">
        <div className="conv__name">{title}</div>
        {sub && <div className="conv__sub">{sub}</div>}
      </div>
    </div>
  );
}

/** Messages, grouped like a chat app: a name and time when the speaker
 * changes, then just the text for their follow-up lines. */
function Thread({ intro, lines }: { intro: ReactNode; lines: Line[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = lines[lines.length - 1];
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length, last?.text]);

  return (
    <div className="conv__list" ref={ref}>
      {intro}
      {lines.map((l, i) => {
        const prev = lines[i - 1];
        const grouped = prev && prev.who === l.who && prev.mine === l.mine && l.ts - prev.ts < 5 * 60_000;
        return (
          <div key={l.key} className={`conv__msg${l.mine ? " conv__msg--mine" : ""}${l.faded ? " conv__msg--faded" : ""}${l.host ? " conv__msg--host" : ""}`}>
            {!grouped && (
              <div className="conv__meta">
                <span className="conv__who">{l.host ? `🎙 ${l.who}` : l.who}</span>
                <span className="conv__time">{timeFmt.format(l.ts)}</span>
              </div>
            )}
            <div className="conv__text">
              {l.text}
              {l.note && <span className="conv__note"> · {l.note}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FeedbackButton({ aiLines, onFeedback, feedbackWaiting }: ConversationProps) {
  const said = aiLines.some((l) => l.fromMe);
  return (
    <button
      className="conv__secondary"
      onClick={onFeedback}
      disabled={!said || feedbackWaiting}
      title={said ? "AI 老師看你剛才說的英文：要修改的句子、好用的說法、單字" : "先跟 AI 夥伴說幾句話"}
    >
      {feedbackWaiting ? "📝 正在寫回饋…" : "📝 回饋報告"}
    </button>
  );
}

function Composer({
  placeholder,
  send,
  waiting,
  focusKey,
}: {
  placeholder: string;
  send: (body: string) => void;
  waiting?: boolean;
  focusKey: number;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusKey > 0) inputRef.current?.focus();
  }, [focusKey]);

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || waiting) return;
    send(body);
    setDraft("");
  };

  return (
    <form className="conv__form" onSubmit={submit}>
      {/* Not disabled while waiting on the AI — you can type ahead; only sending waits. */}
      <input
        ref={inputRef}
        className="conv__input"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        maxLength={500}
      />
      <button className="conv__send" type="submit" aria-label="送出" disabled={!draft.trim() || waiting}>
        <Send size={16} />
      </button>
    </form>
  );
}
