export interface Notice {
  title: string;
  body?: string;
}

/** A big transient banner ("Round 2 starts — move to table 5"). App owns when
 * it shows and hides. */
/** The AI host's latest announcement, shown like a subtitle above the bottom
 * bar (it's also in room chat). App owns when it shows and hides. */
export function HostCaption({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="hostCaption" role="status">
      <span className="hostCaption__who">🎙 AI Host</span>
      <span className="hostCaption__text">{text}</span>
    </div>
  );
}

export function RoundNotice({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return (
    <div className="notice" role="status">
      <div className="notice__title">{notice.title}</div>
      {notice.body && <div className="notice__body">{notice.body}</div>}
    </div>
  );
}
