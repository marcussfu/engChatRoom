import { useEffect, useRef, useState, type FormEvent } from "react";

export interface AiPartnerInfo {
  id: string;
  name: string;
  blurb: string;
}

export interface AiLine {
  fromMe: boolean;
  text: string;
  ts: number;
}

interface AiPartnerPanelProps {
  partner: AiPartnerInfo | null;
  lines: AiLine[];
  error: string | null;
  open: boolean;
  /** Waiting on the partner's next line; sending is paused meanwhile (the
   * server answers one line at a time). */
  thinking: boolean;
  onSend: (body: string) => void;
  onDismiss: () => void;
  onClose: () => void;
}

/** The private conversation with your AI partner (docs/PLAN.md 2026-12-02,
 * display option A) — only you see this; others just see the partner sitting
 * at your table. Its lines also pop up as a bubble above its head. */
export function AiPartnerPanel({ partner, lines, error, open, thinking, onSend, onDismiss, onClose }: AiPartnerPanelProps) {
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length, open, thinking]);

  if (!open || (!partner && !error)) return null;

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || thinking) return;
    onSend(body);
    setDraft("");
  };

  return (
    <div className="aiPartner">
      <div className="aiPartner__head">
        <div>
          <div className="aiPartner__title">{partner ? `🤖 跟 ${partner.name} 聊天中` : "🤖 AI 夥伴"}</div>
          {partner && <div className="aiPartner__blurb">{partner.blurb}</div>}
        </div>
        <button className="aiPartner__close" onClick={onClose} aria-label="收起">
          ✕
        </button>
      </div>

      {partner && (
        <div className="aiPartner__list" ref={listRef}>
          {/* Append-only list, so the index is a stable key. */}
          {lines.map((l, i) => (
            <div key={i} className={`aiPartner__msg${l.fromMe ? " aiPartner__msg--me" : ""}`}>
              {l.text}
            </div>
          ))}
          {thinking && <div className="aiPartner__msg aiPartner__msg--thinking">{partner.name} 正在想…</div>}
        </div>
      )}

      {error && <div className="aiPartner__error">{error}</div>}

      {partner && (
        <>
          <form className="aiPartner__form" onSubmit={submit}>
            {/* Not disabled while thinking — you can type your next line
                ahead; only sending waits. */}
            <input
              className="aiPartner__input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Say something to ${partner.name}…`}
              maxLength={500}
              autoFocus
            />
            <button className="aiPartner__send" type="submit" disabled={thinking}>
              送出
            </button>
          </form>
          <button className="aiPartner__dismiss" onClick={onDismiss}>
            👋 結束對話
          </button>
        </>
      )}
    </div>
  );
}
