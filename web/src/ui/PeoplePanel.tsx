import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PlayerStatus } from "../net/types";
import type { PersonTab } from "./peopleTabs";

const STATUS_TEXT: Record<PlayerStatus, string> = {
  present: "🟢 有空聊天",
  meeting: "📅 開會中",
  lunch: "🍔 用餐中",
  focus: "🎯 專注中",
};

interface PeoplePanelProps {
  tabs: PersonTab[];
  activeId: string | null;
  open: boolean;
  error: string | null;
  /** Bumped whenever the user deliberately opens a tab, to focus its input.
   * An incoming message opens the window too, but must not steal focus from
   * whatever the user is typing into. */
  focusKey: number;
  /** Shift left so it doesn't cover the AI partner panel on the right edge. */
  shifted: boolean;
  onSelect: (id: string) => void;
  onCloseTab: (id: string) => void;
  onSend: (id: string, body: string) => void;
  onOpenAi: () => void;
  onClose: () => void;
}

/** One window for everyone you've clicked (2026-12-15 feedback), one tab
 * each along the bottom. A person's tab shows who they are plus your private
 * chat with them; an AI partner's tab shows its persona and who summoned it. */
export function PeoplePanel({
  tabs,
  activeId,
  open,
  error,
  focusKey,
  shifted,
  onSelect,
  onCloseTab,
  onSend,
  onOpenAi,
  onClose,
}: PeoplePanelProps) {
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const active = tabs.find((t) => t.id === activeId) ?? null;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [active?.lines.length, activeId, open]);

  useEffect(() => {
    if (focusKey > 0) inputRef.current?.focus();
  }, [focusKey]);

  if (!open || !active) return null;
  const p = active.profile;

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || active.gone) return;
    onSend(active.id, body);
    setDraft("");
  };

  return (
    <div className={`people${shifted ? " people--shifted" : ""}`} role="dialog" aria-label="人物">
      <div className="people__head">
        <span className="people__dot" style={{ background: p.color }} />
        <span className="people__name">
          {p.ai ? "🤖 " : ""}
          {p.name}
        </span>
        <button className="people__close" onClick={onClose} aria-label="收起">
          ✕
        </button>
      </div>

      <div className="people__info">
        {p.ai ? (
          <>
            <span className="people__tag">AI 對話夥伴</span>
            {p.blurb && <div>{p.blurb}</div>}
            {p.place && <div>{p.place}</div>}
            {p.ownerName && <div className="people__muted">由 {p.ownerName} 呼叫</div>}
          </>
        ) : (
          <>
            <div>
              {STATUS_TEXT[p.status]}
              {p.raisedHand ? " · ✋ 舉手中" : ""}
            </div>
            {p.place && <div>{p.place}</div>}
          </>
        )}
        {active.gone && <div className="people__warn">{p.name} 已經離開了</div>}
      </div>

      {p.ai ? (
        p.ownedByMe ? (
          <button className="people__action" onClick={onOpenAi}>
            💬 打開跟 {p.name} 的對話
          </button>
        ) : (
          <div className="people__muted">它的對話只有呼叫它的人看得到</div>
        )
      ) : (
        <>
          <div className="people__list" ref={listRef}>
            {active.lines.length === 0 && <div className="people__muted">私訊：只有你們兩個看得到這裡的訊息。</div>}
            {/* Append-only list, so the index is a stable key. */}
            {active.lines.map((l, i) => (
              <div
                key={i}
                className={`people__msg${l.fromMe ? " people__msg--me" : ""}${l.state !== "sent" ? ` people__msg--${l.state}` : ""}`}
              >
                {l.text}
                {l.state === "pending" && <span className="people__msgNote"> · 傳送中…</span>}
                {l.state === "failed" && <span className="people__msgNote"> · ⚠ 沒送出</span>}
              </div>
            ))}
          </div>
          {error && <div className="people__warn">{error}</div>}
          {!active.gone && (
            <form className="people__form" onSubmit={submit}>
              <input
                ref={inputRef}
                className="people__input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`私訊 ${p.name}…`}
                maxLength={500}
              />
              <button className="people__send" type="submit">
                送出
              </button>
            </form>
          )}
        </>
      )}

      <div className="people__tabs" role="tablist">
        {tabs.map((t) => (
          <div
            key={t.id}
            className={`people__tab${t.id === activeId ? " people__tab--active" : ""}${t.gone ? " people__tab--gone" : ""}`}
          >
            <button className="people__tabLabel" role="tab" aria-selected={t.id === activeId} onClick={() => onSelect(t.id)}>
              {t.profile.ai ? "🤖 " : ""}
              {t.profile.name}
              {t.unread > 0 && <span className="people__badge">{t.unread}</span>}
            </button>
            <button className="people__tabClose" onClick={() => onCloseTab(t.id)} aria-label={`關閉 ${t.profile.name}`}>
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
