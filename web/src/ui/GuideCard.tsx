import { useEffect, useRef, useState, type FormEvent } from "react";
import type { GuideRule } from "../net/types";

export interface GuideLine {
  fromMe: boolean;
  text: string;
}

interface GuideCardProps {
  open: boolean;
  onClose: () => void;
  /** The rules card from the server (realtime game.GuideRules); null until it arrives. */
  rules: GuideRule[] | null;
  /** This visit's questions and the guide's answers, oldest first. */
  lines: GuideLine[];
  waiting: boolean;
  error: string | null;
  onAsk: (question: string) => void;
}

/** Example questions a newcomer can click instead of typing. */
const SUGGESTIONS = ["How do I join a conversation?", "What are the black chairs for?", "黑椅和白椅差在哪？"];

/** What the entrance guide shows when clicked (docs/PLAN.md §8.3): the rules
 * card, and below it a small chat where the guide answers questions — from
 * those rules only (the server holds both, so they always agree). */
export function GuideCard({ open, onClose, rules, lines, waiting, error, onAsk }: GuideCardProps) {
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length, waiting]);

  if (!open) return null;

  const ask = (q: string) => {
    const body = q.trim();
    if (!body || waiting) return;
    onAsk(body);
    setDraft("");
    inputRef.current?.focus();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(draft);
  };

  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="lightbox__card guide__card" onClick={(e) => e.stopPropagation()}>
        <button className="lightbox__close" onClick={onClose} aria-label="關閉">
          ✕
        </button>
        <h2 className="lightbox__title">ℹ️ 歡迎來到英語咖啡廳 · Welcome!</h2>
        {rules ? (
          <ul className="guide__rules">
            {rules.map((r) => (
              <li key={r.en}>
                <span className="guide__icon">{r.icon}</span>
                <span>
                  <span className="guide__zh">{r.zh}</span>
                  <span className="guide__en">{r.en}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="guide__loading">規則載入中…（連上伺服器後就會出現）</p>
        )}

        <div className="guide__chat">
          <div className="guide__chatTitle">還有問題？問 Guide · Ask the Guide</div>
          <div className="guide__lines" ref={listRef}>
            {lines.length === 0 && !waiting && (
              <div className="guide__suggest">
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="guide__chip" onClick={() => ask(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {lines.map((l, i) => (
              <div key={i} className={`guide__line${l.fromMe ? " guide__line--me" : ""}`}>
                {l.text}
              </div>
            ))}
            {waiting && <div className="guide__line guide__line--waiting">Guide 正在想…</div>}
          </div>
          {error && <div className="guide__error">⚠ {error}</div>}
          <form className="guide__form" onSubmit={submit}>
            <input
              ref={inputRef}
              value={draft}
              maxLength={300}
              placeholder="用英文或中文問，例如 How do I call an AI partner?"
              onChange={(e) => setDraft(e.target.value)}
            />
            <button className="hud__btn" type="submit" disabled={waiting || !draft.trim()}>
              問
            </button>
          </form>
        </div>

        <button className="hud__btn guide__go" onClick={onClose}>
          知道了，進去找位子 →
        </button>
      </div>
    </div>
  );
}
